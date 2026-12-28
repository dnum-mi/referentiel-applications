import {
  ForbiddenException,
  CanActivate,
  ExecutionContext,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Permission } from "@prisma/client";
import { Requestor } from "src/user/entities/user.entity";
import { REQUIRED_PERMISSIONS } from "../decorators/required-permissions.decorator";
import { CheckPermissions } from "../service/check-permissions.service";

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly checkPermissions: CheckPermissions,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.get<Permission[]>(
      REQUIRED_PERMISSIONS,
      context.getHandler(),
    );
    const request = context
      .switchToHttp()
      .getRequest<{ user?: Requestor; params?: { applicationId?: string } }>();
    const user = request.user;
    const applicationId = request.params?.applicationId;
    if (applicationId && user) {
      // Un droit global ou supplémentaire ne peut pas étendre le périmètre.
      await this.checkPermissions.assertApplicationInScope(user, applicationId);
    }
    if (!required?.length) return true;
    if (!user) return false;
    if (await this.checkPermissions.can(required, user, applicationId))
      return true;
    throw new ForbiddenException({
      code: "PERMISSION_DENIED",
      message: `Missing required permission: ${required.join(" or ")}.`,
      params: { permissions: required },
    });
  }
}
