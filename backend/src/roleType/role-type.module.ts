import { Module } from "@nestjs/common";
import { CommonModule } from "src/common/common.module";
import { PrismaModule } from "src/prisma/prisma.module";
import { RoleTypeController } from "./role-type.controller";
import { RoleTypeService } from "./role-type.service";

@Module({
  imports: [PrismaModule, CommonModule],
  controllers: [RoleTypeController],
  providers: [RoleTypeService],
  exports: [RoleTypeService],
})
export class RoleTypeModule {}
