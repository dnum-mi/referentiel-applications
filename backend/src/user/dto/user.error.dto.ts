import { ApiErrorDto } from "src/common/dto/api-error.dto";
import { ApiProperty } from "@nestjs/swagger";

export class ScopePermissionsErrorDto extends ApiErrorDto {
  @ApiProperty({ type: String, description: "Message d’erreur en anglais." })
  message: string;
}
