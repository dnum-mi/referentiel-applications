import { ApiPropertyOptional, PickType } from "@nestjs/swagger";
import { CreateTechnicalDebtInfoDto } from "src/technical-debt-info/dto/create-technical-debt-info.dto";
import { ApplicationDto } from "./get-application.dto";

export class TechnicalDebtPointDto extends PickType(ApplicationDto, [
  "id",
  "label",
  "shortName",
] as const) {
  @ApiPropertyOptional({
    type: () => CreateTechnicalDebtInfoDto,
    description: "Informations de dette technique de l’application",
    nullable: true,
  })
  technicalDebtInfo?: CreateTechnicalDebtInfoDto | null;
}
