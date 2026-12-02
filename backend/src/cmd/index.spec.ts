import { program } from "commander";

jest.mock("./user", () => ({ userCommand: jest.fn() }));

it("affiche la version de développement en l'absence de version de build", async () => {
  const env = { ...process.env };
  delete env.VERSION;
  const restore = jest.replaceProperty(process, "env", env);
  const parse = jest.spyOn(program, "parse").mockReturnValue(program);
  try {
    await import("./index");
    expect(program.version()).toBe("development");
    expect(parse).toHaveBeenCalledTimes(1);
  } finally {
    restore.restore();
    parse.mockRestore();
  }
});
