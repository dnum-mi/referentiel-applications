import { faker } from "@faker-js/faker";
import { ActorTypeFaker } from "./actor-type.faker";
import { DataApplicationFaker } from "./data-application.faker";
import { DataDescriptionFaker } from "./data-description.faker";
import { DataSensibilityFaker } from "./data-sensibility.faker";
import { DataFamilyFaker } from "./data-family.faker";
import { getPrismaClient } from "./prisma";

jest.mock("./prisma");
const database = {
  actorType: { create: jest.fn() },
  appPermissions: { update: jest.fn() },
  dataDescription: { create: jest.fn() },
  dataApplication: { create: jest.fn() },
  dataExposure: { create: jest.fn() },
  dataSensibility: { create: jest.fn(), findFirst: jest.fn() },
  dataFamily: { create: jest.fn(), findFirst: jest.fn() },
};

beforeEach(() => {
  jest.resetAllMocks();
  faker.seed(719);
  jest
    .mocked(getPrismaClient)
    .mockReturnValue(database as unknown as ReturnType<typeof getPrismaClient>);
});

it("reports missing actor types and permission updates", async () => {
  database.actorType.create
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ id: "type" });
  await expect(ActorTypeFaker.create()).rejects.toThrow(
    "Actor type creation failed",
  );
  await ActorTypeFaker.create(["AppRead"]);
  database.appPermissions.update.mockResolvedValueOnce(null);
  await expect(ActorTypeFaker.update(["AppWrite"])).rejects.toThrow(
    "Actor type update failed",
  );
  expect(database.appPermissions.update).toHaveBeenCalledWith({
    where: { actorTypeId: "type" },
    data: expect.objectContaining({
      AppRead: true,
      AppWrite: true,
      ReportManage: false,
    }),
  });
});

it("keeps explicitly linked tags, source applications, families and exposures", async () => {
  await DataDescriptionFaker.create({
    familyIds: ["family"],
    tagIds: ["tag"],
    applicationSourceIds: ["source"],
    officialUrl: null,
  });
  expect(database.dataDescription.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      families: { connect: [{ id: "family" }] },
      tags: { connect: [{ id: "tag" }] },
      applicationsSource: { connect: [{ id: "source" }] },
      officialUrl: null,
    }),
  });
  database.dataApplication.create.mockResolvedValueOnce({ id: "usage" });
  await DataApplicationFaker.create({
    applicationId: "app",
    dataDescriptionId: "description",
    exposureIds: ["first", "second"],
  });
  expect(database.dataApplication.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      applicationId: "app",
      dataDescriptionId: "description",
      exposures: { connect: [{ id: "first" }, { id: "second" }] },
    }),
  });
});

it("reuses existing families and selects distinct members of the catalogue", async () => {
  database.dataFamily.findFirst.mockImplementation(({ where: { path } }) => ({
    path,
  }));
  const families = await DataFamilyFaker.createAll();
  expect(families.length).toBeGreaterThan(2);
  expect(database.dataFamily.create).not.toHaveBeenCalled();
  const selected = DataFamilyFaker.pickRandom(families, 2);
  expect(new Set(selected).size).toBe(2);
  expect(families).toEqual(expect.arrayContaining(selected));
});

it("reuses an existing sensitivity and creates only the missing one", async () => {
  const existing = { id: "sensitive", label: "Sensible" };
  const created = { id: "rgpd", label: "Rgpd" };
  database.dataSensibility.findFirst
    .mockResolvedValueOnce(existing)
    .mockResolvedValueOnce(null);
  database.dataSensibility.create.mockResolvedValueOnce(created);
  await expect(DataSensibilityFaker.createAll()).resolves.toEqual([
    existing,
    created,
  ]);
  expect(database.dataSensibility.create).toHaveBeenCalledTimes(1);
  expect(database.dataSensibility.create).toHaveBeenCalledWith({
    data: { label: "Rgpd", color: "#0063CB" },
  });
});
