import { ApiProperty } from "@nestjs/swagger";
import { IsString } from "class-validator";
import { CreateLabelDto } from "./create-label.dto";

export class LabelDto extends CreateLabelDto {
  @ApiProperty({
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    description: "Identifiant du label",
  })
  @IsString()
  id: string;

  @ApiProperty({
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    description: "Identifiant de l’application à laquelle appartient le label",
  })
  @IsString()
  applicationId: string;
}
