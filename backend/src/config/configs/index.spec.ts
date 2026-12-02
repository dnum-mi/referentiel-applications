import * as configuration from "./index";

it("enregistre chaque configuration publique une seule fois dans le module", () => {
  const expected = [
    configuration.appConfig,
    configuration.emailConfig,
    configuration.databaseConfig,
    configuration.oidcConfig,
    configuration.jwtValidationConfig,
    configuration.maiaConfig,
    configuration.authLevelConfig,
    configuration.correlationConfig,
    configuration.technologyConfig,
    configuration.gristConfig,
  ];
  expect(configuration.configs).toEqual(expected);
  expect(new Set(configuration.configs).size).toBe(expected.length);
  expect(
    configuration.configs.every((factory) => typeof factory === "function"),
  ).toBe(true);
});
