import { OrganizationMaiaReferencesService } from "./organization-maia-references.service";
import type { PrismaService } from "src/prisma/prisma.service";

it("vérifie l'organisation puis remonte les erreurs de création hors doublon", async () => {
  const error = new Error("indisponible");
  const findUnique = jest
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ id: "org" });
  const create = jest.fn().mockRejectedValue(error);
  const service = new OrganizationMaiaReferencesService({
    organization: { findUnique },
    organizationMaiaReference: { create },
  } as unknown as PrismaService);
  const reference = { organizationId: "org", maiaRef: "MAIA" };
  await expect(service.createReference(reference)).rejects.toThrow(
    "Organisation org non trouvée",
  );
  expect(create).not.toHaveBeenCalled();
  await expect(service.createReference(reference)).rejects.toBe(error);
});
