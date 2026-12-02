it("journalise en JSON en production sans transport pretty", async () => {
  const env = jest.replaceProperty(process, "env", {
    ...process.env,
    NODE_ENV: "production",
    LOG_LEVEL: "warn",
  });
  try {
    await jest.isolateModulesAsync(async () => {
      const { httpLoggerOptions } = await import("./logger.module");
      expect(httpLoggerOptions.transport).toBeUndefined();
      expect(httpLoggerOptions.enabled).toBe(true);
      expect(httpLoggerOptions.level).toBe("warn");
    });
  } finally {
    env.restore();
  }
});

it("utilise le niveau info lorsque LOG_LEVEL n'est pas renseigné", async () => {
  const environment: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "test" };
  delete environment.LOG_LEVEL;
  const env = jest.replaceProperty(process, "env", environment);
  try {
    await jest.isolateModulesAsync(async () => {
      const { httpLoggerOptions } = await import("./logger.module");
      expect(httpLoggerOptions.level).toBe("info");
      expect(httpLoggerOptions.enabled).toBe(false);
    });
  } finally {
    env.restore();
  }
});
