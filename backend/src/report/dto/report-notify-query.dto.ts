import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsBoolean, IsOptional } from "class-validator";
import { stringToBoolean } from "src/utils/functions";

export class UpdateReportNotifyQuery {
  @ApiProperty({
    description: "Envoyer un e-mail de notification",
    example: "true",
  })
  @Transform(({ value }) => stringToBoolean(value))
  @IsOptional()
  @IsBoolean()
  notify: boolean;
}
