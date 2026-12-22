import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { MetadatasService } from "src/metadatas/metadatas.service";
import { PaginatedResponseDto } from "src/common/dto";
import { forEachInSeries } from "src/common/utils/for-each-in-series";
import {
  CorrelationSignalsDto,
  CorrelationSuggestionDto,
  CorrelationSuggestionFilterDto,
  RunCorrelationDetectionResultDto,
} from "./application/dto/correlation-suggestion.dto";
import { CorrelationDetectionService } from "./correlation-detection.service";
import {
  CorrelationSuggestionWithApplications,
  ICorrelationSuggestionRepository,
} from "./infrastructure/repository/correlation-suggestion.repository.interface";

@Injectable()
export class CorrelationSuggestionService {
  constructor(
    @Inject("ICorrelationSuggestionRepository")
    private readonly correlationSuggestionRepository: ICorrelationSuggestionRepository,
    private readonly metadatasService: MetadatasService,
    private readonly correlationDetectionService: CorrelationDetectionService,
  ) {}

  async find(
    filters: CorrelationSuggestionFilterDto,
  ): Promise<PaginatedResponseDto<CorrelationSuggestionDto>> {
    const { results, total } =
      await this.correlationSuggestionRepository.findAllPaginated(filters);
    return { results: results.map(toCorrelationSuggestionDto), total };
  }

  accept(id: string, userId: string) {
    return this.review(id, "ACCEPTED", userId);
  }

  reject(id: string, userId: string) {
    return this.review(id, "REJECTED", userId);
  }

  /**
   * Déclenche manuellement la détection. 409 si un run est déjà en cours
   * (les exécutions sont sérialisées par le moteur).
   */
  async runDetection(): Promise<RunCorrelationDetectionResultDto> {
    const result = await this.correlationDetectionService.runDetectionSafely();
    if (result === null) {
      throw new ConflictException({
        code: "CORRELATION_DETECTION_RUNNING",
        message: "Correlation detection is already in progress.",
      });
    }
    return result;
  }

  private async review(
    id: string,
    status: "ACCEPTED" | "REJECTED",
    userId: string,
  ) {
    const { suggestion, applied, notifications } =
      await this.correlationSuggestionRepository.review(id, status, userId);
    if (!suggestion) {
      throw new NotFoundException({
        code: "CORRELATION_SUGGESTION_NOT_FOUND",
        message: "Correlation suggestion not found.",
      });
    }
    if (!applied) {
      throw new ConflictException({
        code: "CORRELATION_ALREADY_REVIEWED",
        message: `This correlation suggestion has already been reviewed (${suggestion.status}).`,
        params: { status: suggestion.status },
      });
    }
    await forEachInSeries(notifications, ({ applicationId, description }) =>
      this.metadatasService.notifyFollowedApplicationSubscribers(
        applicationId,
        userId,
        description,
      ),
    );
    return toCorrelationSuggestionDto(suggestion);
  }
}

export function toCorrelationSuggestionDto(
  suggestion: CorrelationSuggestionWithApplications,
): CorrelationSuggestionDto {
  return {
    id: suggestion.id,
    applicationSourceId: suggestion.applicationSourceId,
    applicationTargetId: suggestion.applicationTargetId,
    sourceApplication: suggestion.sourceApplication,
    targetApplication: suggestion.targetApplication,
    score: suggestion.score,
    // Colonne Json en base ; la forme est garantie par le moteur de détection
    signals: suggestion.signals as unknown as CorrelationSignalsDto,
    status: suggestion.status,
    createdAt: suggestion.createdAt,
    reviewedById: suggestion.reviewedById,
    reviewedAt: suggestion.reviewedAt,
  };
}
