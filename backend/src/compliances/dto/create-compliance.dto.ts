import { ApiProperty } from "@nestjs/swagger";
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
} from "class-validator";
import { BackupStorage, HomologationStatus, TestResult } from "src/enum";
import {
  DIMA_DURATION_HOURS_VALUES,
  PDMA_DURATION_HOURS_VALUES,
} from "../constants/compliance-metadata.constants";

export class CreateComplianceDto {
  // DIMA specific fields
  @ApiProperty({
    example: 4,
    description: "DIMA en heures (96, 72, 48, 24, 4, 1 ou 0)",
    required: false,
    enum: DIMA_DURATION_HOURS_VALUES,
  })
  @IsOptional()
  @IsInt()
  @IsIn(DIMA_DURATION_HOURS_VALUES)
  dima_duration_hours?: number;

  @ApiProperty({
    example: true,
    description: "DIMA HNO (Heure non ouvrée)",
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  dima_is_hno?: boolean;

  @ApiProperty({
    example: "Perte de revenu, impact client",
    description: "Impact métier d’une interruption (DIMA)",
    required: false,
  })
  @IsOptional()
  @IsString()
  dima_business_impact?: string;

  @ApiProperty({
    example: true,
    description: "Existence d’un plan de reprise (DIMA)",
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  dima_recovery_plan?: boolean;

  @ApiProperty({
    example: "Bascule sur serveur de secours",
    description: "Solutions de reprise (DIMA)",
    required: false,
  })
  @IsOptional()
  @IsString()
  dima_recovery_solutions?: string;

  @ApiProperty({
    example: "2023-01-01",
    description: "Date du dernier test de reprise (DIMA)",
    required: false,
  })
  @IsOptional()
  @IsDateString()
  dima_last_test_date?: string;

  @ApiProperty({
    enum: TestResult,
    description: "Résultat du test de reprise (DIMA)",
    required: false,
  })
  @IsOptional()
  @IsEnum(TestResult)
  dima_test_result?: TestResult;

  @ApiProperty({
    example: "Jean Dupont",
    description: "Responsable de la reprise (DIMA)",
    required: false,
  })
  @IsOptional()
  @IsString()
  dima_recovery_manager?: string;

  // PDMA specific fields
  @ApiProperty({
    example: 24,
    description: "PDMA en heures (48, 24, 2 ou 0)",
    required: false,
    enum: PDMA_DURATION_HOURS_VALUES,
  })
  @IsOptional()
  @IsInt()
  @IsIn(PDMA_DURATION_HOURS_VALUES)
  pdma_duration_hours?: number;

  @ApiProperty({
    example: "Transactions, logs, fichiers utilisateur",
    description: "Types de données concernés (PDMA)",
    required: false,
  })
  @IsOptional()
  @IsString()
  pdma_data_types?: string;

  @ApiProperty({
    example: "Toutes les heures",
    description: "Fréquence des sauvegardes (PDMA)",
    required: false,
  })
  @IsOptional()
  @IsString()
  pdma_backup_frequency?: string;

  @ApiProperty({
    example: "Snapshot, backup incrémental",
    description: "Méthode de sauvegarde (PDMA)",
    required: false,
  })
  @IsOptional()
  @IsString()
  pdma_backup_method?: string;

  @ApiProperty({
    enum: BackupStorage,
    description: "Stockage des sauvegardes (PDMA)",
    required: false,
  })
  @IsOptional()
  @IsEnum(BackupStorage)
  pdma_backup_storage?: BackupStorage;

  @ApiProperty({
    example: "2023-01-01",
    description: "Date du dernier test de restauration (PDMA)",
    required: false,
  })
  @IsOptional()
  @IsDateString()
  pdma_last_test_date?: string;

  @ApiProperty({
    enum: TestResult,
    description: "Résultat du test de restauration (PDMA)",
    required: false,
  })
  @IsOptional()
  @IsEnum(TestResult)
  pdma_test_result?: TestResult;

  @ApiProperty({
    example: "Marie Martin",
    description: "Responsable de la restauration (PDMA)",
    required: false,
  })
  @IsOptional()
  @IsString()
  pdma_restoration_manager?: string;

  @ApiProperty({
    enum: HomologationStatus,
    description: "Statut d’homologation",
    required: false,
  })
  @IsOptional()
  @IsEnum(HomologationStatus)
  homologation_status?: HomologationStatus;

  @ApiProperty({
    example: "2023-01-01",
    description: "Date de fin d’homologation",
    required: false,
  })
  @IsOptional()
  @IsDateString()
  homologation_date_end?: string;

  @ApiProperty({
    example: "uuid-of-rssi-actor",
    description: "Identifiant de l’acteur RSSI chargé de l’homologation",
    required: false,
  })
  @IsOptional()
  @IsString()
  homologation_rssi_id?: string;

  // DSFR specific fields
  @ApiProperty({
    example: true,
    description: "Mise en œuvre du DSFR",
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  dsfr_implemented?: boolean;

  @ApiProperty({
    example: "1.9.0",
    description: "Version du DSFR utilisée",
    required: false,
  })
  @IsOptional()
  @IsString()
  dsfr_version?: string;

  // RGPD specific fields
  @ApiProperty({
    example: true,
    description: "Existence d’une AIPD (RGPD)",
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  rgpd_has_aipd?: boolean;

  @ApiProperty({
    example: "Pierre Durand",
    description: "Nom du délégué à la protection des données (RGPD)",
    required: false,
  })
  @IsOptional()
  @IsString()
  rgpd_dpo_name?: string;

  @ApiProperty({
    example: "https://service.example.com",
    description: "URL analysée par EcoIndex",
    required: false,
  })
  @IsOptional()
  @IsString()
  eco_index_target_url?: string;
}

export class ComplianceDto extends CreateComplianceDto {
  @ApiProperty({
    example: "12345678-1234-1234-1234-123456789012",
    description: "Identifiant unique de la conformité",
    required: true,
  })
  @IsString()
  id: string;

  @ApiProperty({
    example: 72.5,
    description: "Score EcoIndex (de 0 à 100)",
    required: false,
  })
  eco_index_score?: number;

  @ApiProperty({
    example: 1.77,
    description: "Émissions de gaz à effet de serre selon EcoIndex (gCO2e)",
    required: false,
  })
  eco_index_ges?: number;

  @ApiProperty({
    example: 2.65,
    description: "Consommation d’eau selon EcoIndex (cl)",
    required: false,
  })
  eco_index_water?: number;

  @ApiProperty({
    type: String,
    format: "date-time",
    example: "2026-03-20T10:30:00.000Z",
    description: "Date et heure du dernier calcul EcoIndex",
    required: false,
  })
  eco_index_last_calculated_at?: Date;
}
