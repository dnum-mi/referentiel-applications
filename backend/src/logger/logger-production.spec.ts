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
