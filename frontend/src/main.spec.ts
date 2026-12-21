import { vi } from "vitest";

const { app, create, router, matomo, silent, reload } = vi.hoisted(() => ({
  app: { use: vi.fn(), mount: vi.fn(), component: vi.fn(), directive: vi.fn() },
  create: vi.fn(),
  router: { install: vi.fn() },
  matomo: { install: vi.fn() },
  silent: vi.fn(),
  reload: vi.fn(),
}));

vi.mock("vue", async (importOriginal) => ({ ...(await importOriginal<typeof import("vue")>()), createApp: create }));
vi.mock("@gouvminint/vue-dsfr", () => ({ VIcon: {} }));
vi.mock("@primevue/themes/aura", () => ({ default: {} }));
vi.mock("primevue/config", () => ({ default: {} }));
vi.mock("vue-matomo", () => ({ default: matomo }));
vi.mock("./router/index", () => ({ default: router }));
vi.mock("./App.vue", () => ({ default: {} }));
vi.mock("@/composables/use-mermaid", () => ({ vUseMermaid: {} }));
vi.mock("@/services/authentication", () => ({ USER_MANAGER: { signinSilentCallback: silent } }));
vi.mock("./utils/stale-chunk", () => ({ reloadOnStaleChunk: reload }));

const host = "https://stats.example.org";
async function start() {
  const listen = vi.spyOn(window, "addEventListener");
  await import("./main");
  const handler = listen.mock.calls.find(([type]) => type === "vite:preloadError")?.[1];
  if (!handler) throw new Error("Gestionnaire de préchargement absent");
  window.removeEventListener("vite:preloadError", handler);
  return handler;
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  create.mockReturnValue(app);
  vi.stubEnv("MODE", "development");
  for (const name of ["VITE_MATOMO_URL", "VITE_MATOMO_SITE_ID", "VITE_RDA_MATOMO_URL", "VITE_RDA_MATOMO_SITE_ID", "VITE_ENABLE_MATOMO"])
    vi.stubEnv(name, undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("monte l'application une seule fois sans activer les statistiques par défaut", async () => {
  const listener = await start();
  expect(create).toHaveBeenCalledOnce();
  expect(app.use).toHaveBeenCalledWith(router);
  expect(app.mount).toHaveBeenCalledExactlyOnceWith("#app");
  expect(app.component).toHaveBeenCalledWith("VIcon", expect.anything());
  expect(app.directive).toHaveBeenCalledWith("use-mermaid", expect.anything());
  expect(console.log).toHaveBeenCalledWith(expect.stringMatching(/^DSFR version: \d/));
  expect(app.use).not.toHaveBeenCalledWith(matomo, expect.anything());
  expect(silent).not.toHaveBeenCalled();
  if (typeof listener !== "function") throw new Error("Rappel de préchargement attendu");
  reload.mockReturnValueOnce(true).mockReturnValueOnce(false);
  const event = () => new Event("vite:preloadError", { cancelable: true });
  const first = event();
  listener(first);
  expect(first.defaultPrevented).toBe(true);
  const repeated = event();
  listener(repeated);
  expect(repeated.defaultPrevented).toBe(false);
});

it.each([
  { mode: "production", fallback: false, enabled: false, installed: true },
  { mode: "development", fallback: false, enabled: false, installed: false },
  { mode: "development", fallback: true, enabled: true, installed: true },
])("applique le paramétrage Matomo en $mode (activation locale $enabled)", async ({ mode, fallback, enabled, installed }) => {
  vi.stubEnv("MODE", mode);
  vi.stubEnv(fallback ? "VITE_RDA_MATOMO_URL" : "VITE_MATOMO_URL", host);
  vi.stubEnv(fallback ? "VITE_RDA_MATOMO_SITE_ID" : "VITE_MATOMO_SITE_ID", "12");
  vi.stubEnv("VITE_ENABLE_MATOMO", String(enabled));
  await start();
  const options = app.use.mock.calls.filter(([plugin]) => plugin === matomo).map(([, settings]) => settings);
  expect(options).toEqual(installed ? [expect.objectContaining({ host, siteId: 12, router })] : []);
});

it("ne démarre pas le suivi si les paramètres de production sont encore à remplacer", async () => {
  vi.stubEnv("MODE", "production");
  await start();
  expect(app.mount).toHaveBeenCalledOnce();
  expect(app.use).not.toHaveBeenCalledWith(matomo, expect.anything());
});

it("traite le rappel silencieux en iframe sans dupliquer l'application", async () => {
  vi.stubGlobal("parent", {});
  vi.stubGlobal("location", { ...globalThis.location, pathname: "/oidc/silent-callback" });
  silent.mockRejectedValueOnce(new Error("déjà signalé au parent"));
  await start();
  expect(silent).toHaveBeenCalledOnce();
  expect(create).not.toHaveBeenCalled();
});
