import { expect, test } from "@playwright/test";
import { statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url));

test("démarre la production et charge les diagrammes uniquement à la demande", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const outDir = testInfo.outputPath("dist");
  const scripts = new Map<string, string[]>();
  await build({
    root,
    mode: "production",
    build: { outDir, emptyOutDir: true },
    plugins: [
      {
        name: "production-test",
        generateBundle(_, bundle) {
          for (const entry of Object.values(bundle)) {
            if (entry.type === "chunk") scripts.set(entry.fileName, entry.moduleIds);
          }
        },
      },
    ],
  });

  // Mesurer les fichiers finaux, après la réécriture des imports dynamiques par Vite.
  const oversized = [...scripts.keys()].filter((name) => statSync(join(outDir, name)).size > 500_000);
  expect(oversized).toEqual([]);
  const renderer = [...scripts].find(([, modules]) => modules.some((id) => id.endsWith("/src/composables/mermaid-renderer.ts")));
  const runtime = [...scripts].find(([, modules]) => modules.includes("\0mermaid-parser-runtime"));
  if (!renderer || !runtime) throw new Error("Module de rendu ou moteur de grammaire Mermaid absent de la production");

  const server = await preview({
    root,
    configFile: false,
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "test-config",
        configurePreviewServer(server) {
          server.middlewares.use("/api/v2/config", (_, response) => {
            response.setHeader("Content-Type", "application/json");
            response.end(
              JSON.stringify({
                oidcConfigUrl: "http://localhost/.well-known/openid-configuration",
                oidcClientId: "test",
                oidcScope: "openid",
                betaFeatures: [],
                version: "test",
              }),
            );
          });
        },
      },
    ],
  });
  try {
    const base = server.resolvedUrls?.local[0];
    if (!base) throw new Error("Serveur de prévisualisation indisponible");
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base);
    await expect(page.getByTestId("home-title")).toBeVisible();
    const theme = page.getByRole("button", { name: /Paramètres d'affichage/ });
    await theme.click();
    await expect(page.locator("html")).toHaveAttribute("data-fr-theme", "dark");
    await page.getByRole("link", { name: "Plan du site" }).click();
    await expect(page.getByRole("heading", { name: "Plan du site" })).toBeVisible();

    // L’installation du service worker est asynchrone. Contrôler le contenu du
    // cache de ce contexte neuf sans demander ces scripts depuis le document.
    const urls = [renderer, runtime].map(([file]) => new URL(file, base).href);
    await expect
      .poll(
        () =>
          page.evaluate(async (sources) => {
            if ((await navigator.serviceWorker.getRegistration())?.active?.state !== "activated") return false;
            const entries = await Promise.all(sources.map((src) => caches.match(src, { ignoreSearch: true })));
            return entries.every((entry) => entry?.ok);
          }, urls),
        { timeout: 20_000, message: "Le rendu et le parseur Mermaid doivent être disponibles dans le cache PWA" },
      )
      .toBe(true);
    expect(await page.evaluate((sources) => sources.filter((src) => performance.getEntriesByName(src).length), urls)).toEqual([]);
    const svg = await page.evaluate(async (src) => {
      // Les exports internes au chunk sont renommés par Rollup.
      type Renderer = typeof import("mermaid");
      const module = await import(src);
      const engine: Renderer["default"] | undefined =
        module.default ?? Object.values<Renderer>(module).find((value) => typeof value?.default?.render === "function")?.default;
      if (!engine) throw new Error("Moteur Mermaid introuvable");
      // Le camembert utilise les grammaires de @mermaid-js/parser, contrairement au flowchart.
      return (await engine.render("production-pie", 'pie\n"Publiées" : 2\n"Brouillons" : 1')).svg;
    }, urls[0]);
    expect(svg).toContain("<path");
    expect(svg).toContain("Publiées");
    expect(svg).toContain("Brouillons");
    expect(errors).toEqual([]);
  } finally {
    await server.close();
  }
});
