import { emailConfig } from "./email.config";

describe("Activation des courriels", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ["true", "localhost", "1025", true],
    ["false", "localhost", "1025", false],
    ["true", "", "1025", false],
    ["true", "localhost", "", false],
  ] as const)(
    "SMTP_ENABLED=%s, hôte=%s, port=%s donne enabled=%s",
    (enabled, host, port, expected) => {
      jest.replaceProperty(process, "env", {
        ...process.env,
        SMTP_ENABLED: enabled,
        SMTP_HOST: host,
        SMTP_PORT: port,
      });
      expect(emailConfig().enabled).toBe(expected);
    },
  );
});
