// @vitest-environment node
import { build, type Rollup } from "vite";
import { describe, expect, it } from "vitest";
import { manualChunks, splitMermaidParser } from "../vite/chunks";

const parser = "/app/node_modules/@mermaid-js/parser/dist";
const runtime = `
  const { step } = { step: 2 };
  class Reader { read(value) { return value + step; } }
  function parse(value) { return new Reader().read(value); }
  var base = 40;
  base++;
`;
const grammar = `
  var PieGrammar;
  PieGrammar = parse(base);
  export const MermaidGeneratedSharedModule = { PieGrammar };
`;

// Un vrai build en mémoire permet de vérifier aussi les imports et les liens entre chunks.
async function bundle(sources: Record<string, string>) {
  const chunks: Rollup.OutputChunk[] = [];
  await build({
    configFile: false,
    publicDir: false,
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input: "/entry.js",
        preserveEntrySignatures: "strict",
        output: { manualChunks, onlyExplicitManualChunks: true },
      },
    },
    plugins: [
      splitMermaidParser(),
      {
        name: "test-sources",
        resolveId(id) {
          if (Object.hasOwn(sources, id)) return id;
        },
        load(id) {
          return sources[id];
        },
        generateBundle(_, output) {
          for (const chunk of Object.values(output)) {
            if (chunk.type === "chunk") chunks.push(chunk);
          }
        },
      },
    ],
  });
  return chunks;
}

describe("Découpage des modules de production", () => {
  it.each([
    ["/app/node_modules/@primevue/icons/close/index.mjs", "table-icons"],
    ["/app/node_modules/@iconify/vue/dist/iconify.mjs", "dsfr"],
    ["/app/node_modules/@gouvminint/vue-dsfr/dist/vue-dsfr.js", "dsfr"],
    ["/app/node_modules/@gouvminint/vue-dsfr/dist/style.css", undefined],
    ["/app/node_modules/.pnpm/d3-shape@3.2.0/node_modules/d3-shape/src/index.js", "mermaid-layout"],
    ["/app/node_modules/vue/index.js", undefined],
    ["/app/src/views/HomePage.vue", undefined],
  ])("associe %s au groupe attendu", (id, expected) => {
    expect(manualChunks(id)).toBe(expected);
  });

  it("sépare le moteur des grammaires sans créer d’import circulaire", async () => {
    const source = parser + "/shared.mjs";
    const chunks = await bundle({
      "/entry.js": `export { MermaidGeneratedSharedModule } from "${source}";`,
      [source]: runtime + grammar,
    });
    const engine = chunks.find((chunk) => chunk.name === "mermaid-parser-runtime");
    const entry = chunks.find((chunk) => chunk.isEntry);
    expect(chunks).toHaveLength(2);
    expect(engine?.code).toContain("class Reader");
    expect(engine?.code).not.toContain("PieGrammar");
    expect(engine?.imports).toEqual([]);
    expect(entry?.imports).toEqual([engine?.fileName]);
    expect(entry?.code).toContain("PieGrammar");
    expect(entry?.exports).toContain("MermaidGeneratedSharedModule");
  });

  it("laisse les modules déjà séparés et les grammaires applicatives à Rollup", async () => {
    const chunks = await bundle({
      "/entry.js": `export * from "${parser}/index.mjs"; export * from "/app.js";`,
      [parser + "/index.mjs"]: `import { value } from "${parser}/values.mjs"; export const MermaidGeneratedSharedModule = value;`,
      [parser + "/values.mjs"]: "export const value = 5;",
      "/app.js": "var AppGrammar; export const marker = 'MermaidGeneratedSharedModule';",
    });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].exports).toEqual(expect.arrayContaining(["marker", "MermaidGeneratedSharedModule"]));
  });

  it("refuse deux moteurs concurrents au lieu d’écraser la première définition", async () => {
    await expect(
      bundle({
        "/entry.js": `export * as a from "${parser}/a.mjs"; export * as b from "${parser}/b.mjs";`,
        [parser + "/a.mjs"]: runtime + grammar,
        [parser + "/b.mjs"]: runtime.replace("step: 2", "step: 5") + grammar,
      }),
    ).rejects.toThrow("Plusieurs modules Mermaid définissent le moteur de grammaire");
  });
});
