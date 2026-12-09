import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { Prisma } from "@prisma/client";
import { resolveCorrelationId } from "../http/correlation-id";
import { describeFetchError } from "../http/outbound-dispatcher";

/** Message rendu au client quand l'erreur n'a pas été prévue : le détail reste dans les logs. */
export const INTERNAL_ERROR_MESSAGE =
  "An internal error occurred. Contact support with the correlation ID.";

interface PrismaMapping {
  code: string;
  status: HttpStatus;
  message: string;
}

/**
 * Codes d'erreur Prisma qui traduisent une situation métier, et non un bug. Les autres codes
 * restent des 500 : un `P2021` (table absente) est un schéma désaligné, pas une faute du client.
 * Les messages sont volontairement génériques — un nom de table ou de colonne renseignerait un
 * appelant sur le schéma interne. Le service qui sait nommer la cause lève son exception
 * explicite en amont (cf. la suppression d'application, #2542).
 */
const PRISMA_ERROR_MAPPING: Record<string, PrismaMapping> = {
  P2000: {
    status: HttpStatus.BAD_REQUEST,
    code: "VALUE_TOO_LONG",
    message: "A value exceeds the maximum length.",
  },
  P2001: {
    status: HttpStatus.NOT_FOUND,
    code: "RESOURCE_NOT_FOUND",
    message: "The requested resource was not found.",
  },
  P2002: {
    status: HttpStatus.CONFLICT,
    code: "DUPLICATE_RECORD",
    message: "A record with the same values already exists.",
  },
  P2003: {
    status: HttpStatus.CONFLICT,
    code: "RELATED_DATA_CONFLICT",
    message: "Related data prevents this operation.",
  },
  P2011: {
    status: HttpStatus.BAD_REQUEST,
    code: "REQUIRED_FIELD_MISSING",
    message: "A required field is missing.",
  },
  P2014: {
    status: HttpStatus.CONFLICT,
    code: "REQUIRED_RELATION_CONFLICT",
    message: "This operation would break a required relation.",
  },
  P2025: {
    status: HttpStatus.NOT_FOUND,
    code: "RESOURCE_NOT_FOUND",
    message: "The requested resource was not found.",
  },
};

/**
 * Corps produit par le mapping, avant enrichissement. Type distinct de `NormalizedErrorBody` :
 * `Omit` sur un type portant une signature d'index efface les propriétés nommées, et le spread
 * ne prouverait plus la présence de `statusCode` ni de `message`.
 */
export interface ErrorBodyCore {
  code: string;
  statusCode: number;
  message: string | string[];
  error?: string;
  [key: string]: unknown;
}

export interface NormalizedErrorBody extends ErrorBodyCore {
  correlationId: string;
  timestamp: string;
  path: string;
}

/**
 * Filtre global (#2292). Trois raisons d'exister :
 *
 * 1. **Ne jamais renvoyer un détail interne.** Toute erreur non prévue devenait un 500 portant le
 *    message brut (nom de table Prisma, chemin de fichier, message d'un service tiers).
 * 2. **Traduire les erreurs Prisma** qui traduisent une situation métier (unicité, contrainte,
 *    ressource absente) en statuts HTTP corrects plutôt qu'en 500.
 * 3. **Corréler la réponse et les logs** : l'identifiant posé par `RequestLoggingInterceptor` est
 *    repris dans le corps d'erreur, ce qui permet de retrouver la trace complète à partir d'une
 *    capture d'écran.
 *
 * Une exception métier codée conserve son message et ses champs d’authentification.
 * Les autres erreurs serveur exposent uniquement un message générique.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const ctx = host.switchToHttp();
    const request = ctx.getRequest();
    const response = ctx.getResponse();

    const correlationId = resolveCorrelationId(request, response);
    const path: string = httpAdapter.getRequestUrl(request) ?? "";

    const { status, body } = this.describe(exception);

    if (
      status >= HttpStatus.INTERNAL_SERVER_ERROR &&
      exception instanceof Error
    ) {
      (response as { err?: Error }).err = exception;
    }

    this.trace(exception, status, correlationId, path);

    const payload: NormalizedErrorBody = {
      ...body,
      correlationId,
      timestamp: new Date().toISOString(),
      path,
    };

    httpAdapter.reply(response, payload, status);
  }

  private describe(exception: unknown): {
    status: number;
    body: ErrorBodyCore;
  } {
    if (exception instanceof HttpException) {
      return {
        status: exception.getStatus(),
        body: this.fromHttpException(exception),
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapping = PRISMA_ERROR_MAPPING[exception.code];
      if (mapping) {
        return {
          status: mapping.status,
          body: {
            statusCode: mapping.status,
            code: mapping.code,
            message: mapping.message,
            error: STATUS_LABELS[mapping.status],
          },
        };
      }
    }

    if (
      exception instanceof Prisma.PrismaClientInitializationError ||
      exception instanceof Prisma.PrismaClientRustPanicError
    ) {
      return {
        status: HttpStatus.SERVICE_UNAVAILABLE,
        body: {
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          code: "DATA_SERVICE_UNAVAILABLE",
          message: "The data service is temporarily unavailable.",
          error: "Service Unavailable",
        },
      };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        code: "INTERNAL_ERROR",
        message: INTERNAL_ERROR_MESSAGE,
        error: "Internal Server Error",
      },
    };
  }

  /**
   * Le corps d'une `HttpException` est repris intégralement : Nest y place `message` (texte ou
   * tableau de la validation) et `error`, et le code métier y ajoute ses propres champs.
   */
  private fromHttpException(exception: HttpException): ErrorBodyCore {
    const status = exception.getStatus();
    const payload = exception.getResponse();
    const code = HttpStatus[status] ?? "HTTP_ERROR";

    if (
      status >= 500 &&
      (typeof payload === "string" || !("code" in payload))
    ) {
      return {
        statusCode: status,
        code,
        error: STATUS_LABELS[status],
        message:
          status === 500
            ? INTERNAL_ERROR_MESSAGE
            : (STATUS_LABELS[status] ?? "Service unavailable."),
      };
    }
    if (typeof payload === "string") {
      return {
        statusCode: status,
        code,
        message: payload,
        error: STATUS_LABELS[status] ?? exception.name,
      };
    }

    const body = payload as Record<string, unknown>;
    return {
      ...body,
      code: typeof body.code === "string" ? body.code : code,
      error:
        typeof body.error === "string"
          ? body.error
          : (STATUS_LABELS[status] ?? exception.name),
      statusCode:
        typeof body.statusCode === "number" ? body.statusCode : status,
      message: normalizeMessage(body.message, exception.message),
    };
  }

  /**
   * Un 5xx est un incident : message et pile complète. Un 4xx est un refus attendu ; seuls ceux
   * issus d'une erreur brute (donc d'un code qui ne les avait pas prévus) méritent une trace.
   */
  private trace(
    exception: unknown,
    status: number,
    correlationId: string,
    path: string,
  ): void {
    const prefix = `[${correlationId}] ${path} → ${status}`;

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const stack = exception instanceof Error ? exception.stack : undefined;
      this.logger.error(`${prefix} ${describeCause(exception)}`, stack);
      return;
    }

    if (!(exception instanceof HttpException)) {
      this.logger.warn(`${prefix} ${describeCause(exception)}`);
    }
  }
}

const STATUS_LABELS: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: "Bad Request",
  [HttpStatus.UNAUTHORIZED]: "Unauthorized",
  [HttpStatus.FORBIDDEN]: "Forbidden",
  [HttpStatus.NOT_FOUND]: "Not Found",
  [HttpStatus.CONFLICT]: "Conflict",
  [HttpStatus.UNPROCESSABLE_ENTITY]: "Unprocessable Entity",
  [HttpStatus.BAD_GATEWAY]: "Bad Gateway",
  [HttpStatus.SERVICE_UNAVAILABLE]: "Service Unavailable",
  [HttpStatus.INTERNAL_SERVER_ERROR]: "Internal Server Error",
};

function normalizeMessage(
  candidate: unknown,
  fallback: string,
): string | string[] {
  if (typeof candidate === "string" && candidate !== "") return candidate;
  if (Array.isArray(candidate)) {
    const parts = candidate.filter(
      (part): part is string => typeof part === "string",
    );
    if (parts.length > 0) return parts;
  }
  return fallback;
}

/** Décrit la cause pour les logs — jamais pour la réponse. */
function describeCause(exception: unknown): string {
  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    return `PrismaClientKnownRequestError ${exception.code}: ${exception.message}`;
  }
  if (exception instanceof Error) {
    const details: string[] = [];
    const upstreamStatus = (exception as { upstreamStatus?: unknown })
      .upstreamStatus;
    if (typeof upstreamStatus === "number") {
      details.push(`upstreamStatus=${upstreamStatus}`);
    }
    if (exception.cause !== undefined) {
      details.push(`cause=${describeFetchError(exception.cause)}`);
    }
    const suffix = details.length > 0 ? ` (${details.join(", ")})` : "";
    return `${exception.name}: ${exception.message}${suffix}`;
  }
  return String(exception);
}
