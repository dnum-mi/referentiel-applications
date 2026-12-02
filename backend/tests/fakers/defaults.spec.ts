import { faker } from "@faker-js/faker";
import { StatsFaker } from "./stats.faker";
import { TagFaker } from "./tag.faker";
import { TechnicalDebtInfoFaker } from "./technical-debt-info.faker";
import { getPrismaClient } from "./prisma";
import type { UserFakerReturnType } from "./user.faker";

jest.mock("./prisma");
afterEach(() => jest.restoreAllMocks());

it("utilise la date courante pour les statistiques sans date forcée", async () => {
  const upsert = jest.fn();
  jest
    .mocked(getPrismaClient)
    .mockReturnValue({ stats: { upsert } } as unknown as ReturnType<
      typeof getPrismaClient
    >);
  await StatsFaker.create();
  expect(upsert).toHaveBeenCalledWith(
    expect.objectContaining({
      create: expect.objectContaining({ date: expect.any(Date) }),
    }),
  );
});

it("fournit un nom de tag si le mot généré ne contient aucun caractère autorisé", async () => {
  const upsert = jest.fn();
  jest
    .mocked(getPrismaClient)
    .mockReturnValue({ tag: { upsert } } as unknown as ReturnType<
      typeof getPrismaClient
    >);
  jest.spyOn(faker.word, "noun").mockReturnValue("123!");
  await TagFaker.create();
  expect(upsert).toHaveBeenCalledWith({
    where: { name: "tag-faker" },
    update: {},
    create: { name: "tag-faker" },
  });
});

it("laisse la base choisir le millésime lorsqu'aucun n'est imposé", async () => {
  const create = jest.fn();
  jest
    .mocked(getPrismaClient)
    .mockReturnValue({ technicalDebtInfo: { create } } as unknown as ReturnType<
      typeof getPrismaClient
    >);
  await TechnicalDebtInfoFaker.create({
    application: { id: "app" },
    user: { id: "u" } as UserFakerReturnType,
  });
  expect(create.mock.calls[0][0].data).not.toHaveProperty("millesime");
});
