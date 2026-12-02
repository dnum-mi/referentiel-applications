import { Reflector } from "@nestjs/core";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { Permission } from "@prisma/client";
import { PermissionGuard } from "./permission.guard";
import { REQUIRED_PERMISSIONS } from "../decorators/required-permissions.decorator";

it("refuse un appel anonyme à une route qui exige une permission", async () => {
  function handler() {}
  Reflect.defineMetadata(REQUIRED_PERMISSIONS, [Permission.AppList], handler);
  const context = new ExecutionContextHost([{}], undefined, handler);
  await expect(
    new PermissionGuard(new Reflector(), undefined).canActivate(context),
  ).resolves.toBe(false);
});
