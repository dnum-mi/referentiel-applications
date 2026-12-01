jest.mock("src/metadatas/metadatas.service", () => ({
  MetadatasService: class {},
}));
import { BusinessDivisionService } from "./business-division.service";
import { PrismaQueryBuilder } from "./prisma-query-builder.service";

it("ne trie pas sans clé et utilise l'ordre croissant par défaut", () => {
  const builder = new PrismaQueryBuilder();
  expect(builder.buildOrderBy({})).toEqual({});
  expect(builder.buildOrderBy({ sortBy: "label" })).toEqual({ label: "asc" });
  expect(builder.buildSearchWhere({})).toEqual({
    AND: [{ label: { startsWith: undefined, mode: "insensitive" } }],
  });
});
it("une mise à jour sans libellé conserve le nom existant", async () => {
  const businessDivision = {
    findUnique: jest.fn().mockResolvedValue({ id: "d", label: "Direction" }),
    update: jest.fn().mockResolvedValue({ id: "d", label: "Direction" }),
  };
  const service = new BusinessDivisionService(new PrismaQueryBuilder(), {
    businessDivision,
  } as never);
  await expect(service.updateDivision("d", {})).resolves.toMatchObject({
    label: "Direction",
  });
  expect(businessDivision.findUnique).toHaveBeenCalledTimes(1);
  expect(businessDivision.findUnique).toHaveBeenCalledWith({
    where: { id: "d" },
    include: undefined,
  });
  expect(businessDivision.update).toHaveBeenCalledWith({
    where: { id: "d" },
    data: {},
    include: undefined,
  });
});
