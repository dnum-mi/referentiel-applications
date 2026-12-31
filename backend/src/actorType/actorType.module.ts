import { ActorModule } from "src/actor/actor.module";
import { ActorTransferService } from "./actor-transfer.service";
import { RoleReassignmentService } from "./role-reassignment.service";
import { Module } from "@nestjs/common";
import { CommonModule } from "src/common/common.module";
import { PrismaModule } from "src/prisma/prisma.module";
import { ActorTypeController } from "./actorType.controller";
import { ActorTypeService } from "./actorType.service";

@Module({
  imports: [PrismaModule, CommonModule, ActorModule],
  controllers: [ActorTypeController],
  providers: [ActorTypeService, RoleReassignmentService, ActorTransferService],
  exports: [ActorTypeService],
})
export class ActorTypeModule {}
