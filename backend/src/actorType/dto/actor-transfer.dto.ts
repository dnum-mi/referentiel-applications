import { ApiProperty } from "@nestjs/swagger";
import { IsBoolean, IsHash, IsNotEmpty, IsString } from "class-validator";
import { ActorTypeDto } from "./actorType.dto";
import { AffectedApplicationDto } from "./role-reassignment.dto";

export class ManagedActorTypeDto extends ActorTypeDto {
  @ApiProperty()
  actorCount: number;
}

export class PreviewActorTransferDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  targetTypeId: string;

  @ApiProperty()
  @IsBoolean()
  deleteSource: boolean;
}

export class ConfirmActorTransferDto extends PreviewActorTransferDto {
  @ApiProperty()
  @IsHash("sha256")
  revision: string;
}

export class ActorTransferPreviewDto {
  @ApiProperty()
  source: string;
  @ApiProperty()
  target: string;
  @ApiProperty()
  individuals: number;
  @ApiProperty()
  groups: number;
  @ApiProperty()
  withoutApplication: number;
  @ApiProperty({ type: [AffectedApplicationDto] })
  applications: AffectedApplicationDto[];
  @ApiProperty({ type: [String] })
  conflicts: string[];
  @ApiProperty({ type: [String] })
  gains: string[];
  @ApiProperty({ type: [String] })
  losses: string[];
  @ApiProperty()
  revision: string;
}
