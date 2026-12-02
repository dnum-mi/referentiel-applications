import { Command } from "commander";
import { userCommand } from "./index";

const mockUpsert = jest.fn();
jest.mock("@prisma/client", () => ({
  ...jest.requireActual("@prisma/client"),
  PrismaClient: jest.fn(() => ({
    user: { upsert: (args: unknown) => mockUpsert(args) },
  })),
}));

function createUser(email: string, role: string) {
  const program = new Command();
  userCommand(program);
  return program.parseAsync(
    ["user", "create", "--email", email, "--admin-level", role],
    { from: "user" },
  );
}

afterEach(() => {
  jest.restoreAllMocks();
  mockUpsert.mockReset();
});

it("creates or updates the requested role using a normalized e-mail", async () => {
  mockUpsert.mockResolvedValue({ id: "user-id" });
  const log = jest.spyOn(console, "log").mockImplementation();
  await createUser(" Agent@Example.org ", "READER");
  expect(mockUpsert).toHaveBeenCalledWith({
    where: { email: "agent@example.org" },
    update: { role: "READER" },
    create: { email: "agent@example.org", role: "READER" },
  });
  expect(log).toHaveBeenCalledWith("User created:", { id: "user-id" });
});

it("reports a write failure", async () => {
  const error = new Error("write failed");
  mockUpsert.mockRejectedValue(error);
  const report = jest.spyOn(console, "error").mockImplementation();
  await createUser("agent@example.org", "READER");
  expect(report).toHaveBeenCalledWith("Error creating user:", error);
});

it("stops before writing when the role is invalid", async () => {
  const report = jest.spyOn(console, "error").mockImplementation();
  jest.spyOn(process, "exit").mockImplementation((code) => {
    throw new Error(`exit ${code}`);
  });
  await expect(createUser("agent@example.org", "absent")).rejects.toThrow(
    "exit 1",
  );
  expect(report).toHaveBeenCalledWith("role arg must be Roles enum");
  expect(mockUpsert).not.toHaveBeenCalled();
});

it("registers the user command on the executable program", async () => {
  // Keep the CLI from parsing Jest's argv.
  const { program } = await import("commander");
  const parse = jest.spyOn(program, "parse").mockReturnValue(program);
  await import("../index");
  expect(program.name()).toBe("refapp-cli");
  expect(program.commands.map((command) => command.name())).toContain("user");
  expect(parse).toHaveBeenCalled();
});
