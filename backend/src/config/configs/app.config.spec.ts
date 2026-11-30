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
