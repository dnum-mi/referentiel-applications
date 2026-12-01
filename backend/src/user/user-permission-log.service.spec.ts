import { Permission, Roles } from "@prisma/client";
import { UserPermissionLogService } from "./user-permission-log.service";

it("conserve l'historique lorsque les auteurs ont été supprimés ou sont absents", async () => {
  const date = new Date("2026-01-01");
  const row = {
    createdAt: date,
    role: Roles.READER,
    additionalPermissions: [Permission.DataExport],
  };
  const findMany = jest.fn().mockResolvedValue([
    {
      ...row,
      id: "known",
      changedById: "author",
      impersonatorId: "real-author",
    },
    {
      ...row,
      id: "deleted",
      changedById: "deleted-author",
      impersonatorId: "deleted-admin",
    },
    { ...row, id: "automatic", changedById: null, impersonatorId: null },
  ]);
  const users = jest.fn().mockResolvedValue([
    { id: "author", email: "author@example.org" },
    { id: "real-author", email: "admin@example.org" },
  ]);
  const service = new UserPermissionLogService({
    userPermissionLog: { findMany },
    user: { findMany: users },
  } as never);

  await expect(service.findAllForUser("target")).resolves.toEqual([
    {
      ...row,
      id: "known",
      changedByEmail: "author@example.org",
      impersonatorEmail: "admin@example.org",
    },
    { ...row, id: "deleted", changedByEmail: null, impersonatorEmail: null },
    { ...row, id: "automatic", changedByEmail: null, impersonatorEmail: null },
  ]);
  expect(users).toHaveBeenCalledWith({
    where: {
      id: { in: ["author", "real-author", "deleted-author", "deleted-admin"] },
    },
    select: { id: true, email: true },
  });
  findMany.mockResolvedValue([
    { ...row, id: "automatic", changedById: null, impersonatorId: null },
  ]);
  users.mockClear();
  await service.findAllForUser("target");
  expect(users).not.toHaveBeenCalled();
});
