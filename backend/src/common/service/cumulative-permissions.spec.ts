import { Permission, Roles } from "@prisma/client";
import { CheckPermissions } from "./check-permissions.service";
import type { Requestor } from "src/user/entities/user.entity";

it("cumule sans doublons les sources applicatives et réévalue chaque contrôle (#3483)", async () => {
  let matrices = [
    { ComplianceRead: true, TechnologyWrite: true },
    { ComplianceRead: true },
  ];
  const prisma = {
    actor: {
      findMany: jest.fn(async () =>
        matrices.map((matrix) => ({ actorType: { appPermissions: [matrix] } })),
      ),
    },
    actorType: { findFirst: jest.fn().mockResolvedValue(null) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const checker = new CheckPermissions(prisma as never, {} as never);
  const user = {
    email: "actor@example.test",
    role: Roles.VISITOR,
    permissions: [],
    additionalPermissions: [],
  } as unknown as Requestor;
  expect(await checker.resolveAppPermissions("A", user)).toEqual([
    Permission.ComplianceRead,
    Permission.TechnologyWrite,
  ]);
  matrices = [{ ComplianceRead: true }];
  expect(await checker.resolveAppPermissions("A", user)).toEqual([
    Permission.ComplianceRead,
  ]);
  expect(
    await checker.can(
      [Permission.TechnologyWrite],
      { ...user, additionalPermissions: [Permission.TechnologyWrite] },
      "A",
    ),
  ).toBe(true);
  matrices = [{ ComplianceRead: true, TechnologyWrite: true }];
  expect(
    await checker.resolveAppPermissions("A", {
      ...user,
      authLevel: { downgraded: true },
    } as Requestor),
  ).toEqual([Permission.ComplianceRead]);
});
