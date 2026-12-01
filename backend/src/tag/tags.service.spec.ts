import type { PrismaService } from "../prisma/prisma.service";
import { Tag } from "./entities/tag.entity";
import { PrismaQueryBuilder } from "./prisma-query-builder.service";
import { TagsService } from "./tags.service";

it("normalizes tag names and reports only the unknown names", async () => {
  const existing = Object.assign(new Tag(), { name: "portail" });
  const tag = { findMany: jest.fn().mockResolvedValue([existing]) };
  const service = new TagsService(
    { tag } as unknown as PrismaService,
    new PrismaQueryBuilder(),
  );
  await expect(
    service.findByNames([" Portail ", " ABSENT "]),
  ).rejects.toMatchObject({
    response: { tags_inexistant: ["absent"] },
  });
  expect(tag.findMany).toHaveBeenCalledWith({
    where: { name: { in: ["portail", "absent"] } },
  });
});

it("sorts tags by creation date or by name", () => {
  const builder = new PrismaQueryBuilder();
  expect(builder.buildOrderBy({ sortBy: "createdAt", order: "desc" })).toEqual({
    createdAt: "desc",
  });
  expect(builder.buildOrderBy({ sortBy: "name" })).toEqual({ name: "asc" });
});

it("recherche les tags par préfixe sans tenir compte de la casse", () => {
  const builder = new PrismaQueryBuilder();
  expect(builder.buildSearchWhere({ name: "SEC" })).toEqual({
    name: { startsWith: "SEC", mode: "insensitive" },
  });
  expect(builder.buildSearchWhere({})).toEqual({});
});
