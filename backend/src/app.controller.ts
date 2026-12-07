import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { AppService } from "./app.service";

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get("/")
  @ApiOperation({
    summary: "Consulter le message d’accueil",
    description: "Renvoie le message d’accueil de l’application.",
  })
  @ApiOkResponse({
    description: "Renvoie un message d’accueil.",
    type: String,
  })
  getHello(): string {
    return this.appService.getHello();
  }
}
