import type * as DatabaseUtils from "./test-database.utils";
// The global Jest setup imports these helpers before this suite can mock pg.
jest.resetModules();
jest.mock("pg", () => ({ Client: jest.fn() }));
const {
  cleanTestDatabase,
  createTestDatabase,
  dropTestDatabase,
  getTestDatabaseUrl,
} = jest.requireActual<typeof DatabaseUtils>("./test-database.utils");

const { Client } = jest.requireMock<{ Client: jest.Mock }>("pg");
const databaseUrl = "postgres://localhost:5432/test_catalog?sslmode=disable";
const query = jest.fn();
const client = { connect: jest.fn(), query, end: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  Client.mockImplementation(() => client);
  jest.spyOn(console, "log").mockImplementation();
});
afterEach(() => jest.restoreAllMocks());

it("derives an isolated database while preserving connection parameters", () => {
  expect(
    getTestDatabaseUrl("postgres://localhost:5432/catalog?sslmode=disable"),
  ).toBe(databaseUrl);
});

it.each([0, 1])(
  "only creates the database when absent (%i matches)",
  async (rowCount) => {
    query.mockResolvedValueOnce({ rowCount });
    await createTestDatabase(databaseUrl);
    expect(Client).toHaveBeenCalledWith({
      connectionString: databaseUrl.replace("/test_catalog", "/postgres"),
    });
    expect(query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("pg_database"),
      ["test_catalog"],
    );
    if (rowCount === 0)
      expect(query).toHaveBeenNthCalledWith(
        2,
        'CREATE DATABASE "test_catalog"',
      );
    else expect(query).toHaveBeenCalledTimes(1);
    expect(client.end).toHaveBeenCalled();
  },
);

it("disconnects sessions before dropping the test database", async () => {
  await dropTestDatabase(databaseUrl);
  expect(query).toHaveBeenNthCalledWith(
    1,
    expect.stringContaining("pg_terminate_backend"),
    ["test_catalog"],
  );
  expect(query).toHaveBeenNthCalledWith(
    2,
    'DROP DATABASE IF EXISTS "test_catalog"',
  );
  expect(client.end).toHaveBeenCalled();
});

it("truncates each public data table and keeps migrations", async () => {
  query.mockResolvedValueOnce({
    rows: [{ tablename: "Tag" }, { tablename: "Application" }],
  });
  await cleanTestDatabase(databaseUrl);
  expect(Client).toHaveBeenCalledWith({ connectionString: databaseUrl });
  expect(query).toHaveBeenNthCalledWith(
    1,
    expect.stringContaining("tablename != '_prisma_migrations'"),
  );
  expect(query).toHaveBeenNthCalledWith(2, 'TRUNCATE TABLE "Tag" CASCADE');
  expect(query).toHaveBeenNthCalledWith(
    3,
    'TRUNCATE TABLE "Application" CASCADE',
  );
  expect(client.end).toHaveBeenCalled();
});

it.each([createTestDatabase, dropTestDatabase, cleanTestDatabase])(
  "closes the client on errors",
  async (operation) => {
    query.mockRejectedValueOnce(new Error("database offline"));
    await expect(operation(databaseUrl)).rejects.toThrow("database offline");
    expect(client.end).toHaveBeenCalled();
  },
);
