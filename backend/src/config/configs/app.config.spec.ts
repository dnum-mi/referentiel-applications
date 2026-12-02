import appConfig from "./app.config";
import databaseConfig from "./database.config";

afterEach(() => jest.restoreAllMocks());

it("retire les liens de pied de page si leur JSON est invalide", () => {
  jest.replaceProperty(process, "env", { ...process.env, FOOTER_LINKS: "{" });
  expect(appConfig().footerLinks).toEqual([]);
});

it("signale l'absence d'URL de base de données au démarrage", () => {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  jest.replaceProperty(process, "env", env);
  expect(databaseConfig).toThrow("DATABASE_URL is not defined");
});

it("applique les valeurs par défaut sans environnement de déploiement", () => {
  const env = { ...process.env };
  for (const key of [
    "NODE_ENV",
    "PORT",
    "HOST",
    "VERSION",
    "MAINTENANCE_CACHE_TTL_MS",
    "FOOTER_LINKS",
    "MAINTENANCE_MODE",
  ])
    delete env[key];
  jest.replaceProperty(process, "env", env);
  expect(appConfig()).toMatchObject({
    env: "development",
    port: 3500,
    host: "0.0.0.0",
    version: "development",
    maintenanceCacheTtlMs: 30000,
    footerLinks: [],
    maintenanceMode: false,
  });
});

it("lit les liens et la maintenance fournis par le déploiement", () => {
  const footerLinks = [
    { label: "Documentation", href: "/docs", title: "Documentation" },
  ];
  jest.replaceProperty(process, "env", {
    ...process.env,
    FOOTER_LINKS: JSON.stringify(footerLinks),
    MAINTENANCE_MODE: "yes",
  });
  expect(appConfig()).toMatchObject({ footerLinks, maintenanceMode: true });
});

it.each([
  ["2500", 2500],
  ["0", 30000],
  ["invalid", 30000],
])("valide le délai de cache %s", (value, expected) => {
  jest.replaceProperty(process, "env", {
    ...process.env,
    MAINTENANCE_CACHE_TTL_MS: value,
  });
  expect(appConfig().maintenanceCacheTtlMs).toBe(expected);
});
