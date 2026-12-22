import { User } from "src/common/decorators/user.decorator";
import type { Requestor } from "src/user/entities/user.entity";
import { BadRequestException, Controller, Get, Query } from "@nestjs/common";
import { isISO8601 } from "class-validator";
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { GetIqAvgGroupedDto } from "../application/dto/get-iq-avg-grouped.dto";
import { StatsService } from "../application/stats.service";
import { GroupBy } from "./types/stats-entry.type";
import { ApiErrorDto } from "../../common/dto/api-error.dto";

function parseOptionalDate(
  value: unknown,
  field: "from" | "to",
): Date | undefined {
  const date = typeof value === "string" ? value.trim() : value;
  if (date === undefined || date === "") return undefined;
  if (typeof date !== "string" || !isISO8601(date, { strict: true })) {
    throw new BadRequestException(
      `Le paramètre ${field} doit être une date ISO valide (AAAA-MM-JJ).`,
    );
  }
  return new Date(date);
}

@ApiTags("Stats")
@Controller("stats")
export class StatsController {
  constructor(private readonly statsService: StatsService) {}

  @Get("iq-avg/period")
  @ApiOperation({
    summary: "Récupérer la moyenne des IQ par période",
    description: `
Permet de récupérer la moyenne des IQ par période.
Pour un administrateur de périmètre, seul le relevé du jour est disponible.
Il est calculé à la demande sur les applications visibles, si la période inclut ce jour.
Vous pouvez spécifier la période en utilisant les paramètres \`from\` et \`to\`,  
ainsi que le regroupement souhaité avec \`groupBy\`.  

**Valeurs possibles pour \`groupBy\` :**
- \`day\` (jour)
- \`week\` (semaine)
- \`month\` (mois)
- \`year\` (année)

**Exemple d’appel :**
\`\`\`http
GET /stats/iq-avg/period?from=2025-07-01&to=2025-07-23&groupBy=month
Authorization: Bearer <TOKEN>
\`\`\`
    `,
  })
  @ApiQuery({
    name: "from",
    required: false,
    description:
      "Date de début au format ISO (ex. 2025-07-01). Une valeur vide utilise la borne par défaut.",
    example: "2025-07-01",
  })
  @ApiQuery({
    name: "to",
    required: false,
    description:
      "Date de fin au format ISO (ex. 2025-07-23). Une valeur vide utilise la borne par défaut.",
    example: "2025-07-23",
  })
  @ApiQuery({
    name: "groupBy",
    required: false,
    description: "Regroupement souhaité (day, week, month, year)",
    enum: ["day", "week", "month", "year"],
    example: "month",
  })
  @ApiOkResponse({
    description: "Tableau de buckets avec label, moyenne, min, max, count",
    type: GetIqAvgGroupedDto,
    isArray: true,
  })
  @ApiBadRequestResponse({
    description: "Une borne de période n'est pas une date ISO valide.",
    type: ApiErrorDto,
  })
  async getIqAvgGrouped(
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("groupBy") groupBy?: GroupBy,
    @User() requestor?: Requestor,
  ) {
    return this.statsService.getIqAvgGrouped(
      parseOptionalDate(from, "from"),
      parseOptionalDate(to, "to"),
      groupBy,
      requestor,
    );
  }
}
