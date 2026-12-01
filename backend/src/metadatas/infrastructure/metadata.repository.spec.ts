import type { PrismaService } from "src/prisma/prisma.service";
import { MetadataRepository } from "./metadata.repository";
import { MetadataFiltersDto } from "../dto/metadata-filters.dto";

it.each([
  ["application.label", { application: { label: "asc" } }],
  ["createdBy.email", { createdBy: { email: "asc" } }],
  [
    "createdBy.organization.path",
    { createdBy: { organization: { path: "asc" } } },
  ],
  ["action", { action: "asc" }],
  ["createdAt", { createdAt: "asc" }],
  ["description", { description: "asc" }],
  ["inconnu", { createdAt: "asc" }],
])(
  "trie l'historique sur %s en conservant la période",
  async (sortBy: string, orderBy: object) => {
    const paginate = jest.fn();
    const repository = new MetadataRepository({
      metadata: { paginate },
    } as unknown as PrismaService);
    await repository.findAll({
      ...new MetadataFiltersDto(),
      sortBy,
      order: "asc",
      createdAtGte: "2026-01-01",
      createdAtLte: "2026-01-02",
    });
    expect(paginate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          action: { not: "export" },
          createdAt: {
            gte: new Date("2026-01-01"),
            lte: new Date("2026-01-02"),
          },
        },
        orderBy,
        pageSize: 15,
      }),
    );
  },
);
it("inclut l'auteur, l'application et l'impersonateur dans le détail", async () => {
  const findUnique = jest.fn().mockResolvedValue({ id: "m1" });
  const repository = new MetadataRepository({
    metadata: { findUnique },
  } as unknown as PrismaService);
  await expect(repository.findOne("m1")).resolves.toEqual({ id: "m1" });
  expect(findUnique).toHaveBeenCalledWith({
    where: { id: "m1" },
    include: {
      createdBy: { include: { organization: true } },
      impersonator: true,
      application: { select: { id: true, label: true } },
    },
  });
});

it.each(["createdAtGte", "createdAtLte"] as const)(
  "filtre une borne %s seule et utilise le tri descendant par défaut",
  async (bound) => {
    const paginate = jest.fn();
    const repository = new MetadataRepository({
      metadata: { paginate },
    } as unknown as PrismaService);
    await repository.findAll({
      ...new MetadataFiltersDto(),
      [bound]: "2026-01-01",
      sortBy: "createdAt",
      order: undefined,
    });
    expect(paginate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          action: { not: "export" },
          createdAt: {
            [bound === "createdAtGte" ? "gte" : "lte"]: new Date("2026-01-01"),
          },
        },
        orderBy: { createdAt: "desc" },
      }),
    );
  },
);
