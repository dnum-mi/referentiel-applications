import { NotFoundException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import { Link } from "./entities/link.entity";
import { LinksService } from "./links.service";

it("checks the owning application before removing a link", async () => {
  const row = Object.assign(new Link(), { id: "link", applicationId: "owner" });
  const externalRessource = {
    findUnique: jest.fn().mockResolvedValue(row),
    delete: jest.fn(),
  };
  const service = new LinksService(
    { externalRessource } as unknown as PrismaService,
    undefined,
    undefined,
  );
  await expect(
    service.deleteLink(row.id, "other", "user"),
  ).rejects.toBeInstanceOf(NotFoundException);
  expect(externalRessource.delete).not.toHaveBeenCalled();
});
