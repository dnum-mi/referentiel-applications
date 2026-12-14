import { Module } from "@nestjs/common";
import { CommonModule } from "src/common/common.module";
import { EmailModule } from "src/email/email.module";
import { LoggerService } from "src/logger/logger.service";
import { NotificationModule } from "src/notification/notification.module";
import { OrganizationMaiaReferencesModule } from "src/organization-maia-references/organization-maia-references.module";
import { PrismaModule } from "src/prisma/prisma.module";
import { UserController } from "./user.controller";
import { UserService } from "./user.service";
import { UserPermissionLogService } from "./user-permission-log.service";
import { UserConnexionLogService } from "./user-connexion-log.service";
import { ScopedPermissionService } from "./scope-permission/scoped-permission.service";
import { PermissionDiagnosticController } from "./permission-diagnostic.controller";
import { PermissionDiagnosticService } from "./permission-diagnostic.service";

@Module({
  imports: [
    PrismaModule,
    CommonModule,
    OrganizationMaiaReferencesModule,
    EmailModule,
    NotificationModule,
  ],
  controllers: [UserController, PermissionDiagnosticController],
  providers: [
    UserService,
    LoggerService,
    UserPermissionLogService,
    UserConnexionLogService,
    ScopedPermissionService,
    PermissionDiagnosticService,
  ],
  exports: [UserService, UserConnexionLogService, ScopedPermissionService],
})
export class UserModule {}
