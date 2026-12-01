import { plainToInstance } from "class-transformer";
import {
  ApplicationDto,
  QualitySummaryActorsDto,
  QualitySummaryCompliancesDto,
  QualitySummaryDto,
} from "./get-application.dto";
import { BusinessDivisionDTO } from "../../business-division/dto/business-division.dto";
import { ApplicationStatusDto } from "../../statuses/dto/application-status.dto";
import { TechnicalDebtInfoDto } from "../../technical-debt-info/dto/create-technical-debt-info.dto";
import { ApplicationSearchDto } from "./search-application.dto";
describe("Contrat de recherche du catalogue", () => {
  it("normalise les paramètres de requête", () => {
    const filters = plainToInstance(ApplicationSearchDto, {
      missingMoa: "true",
      missingMoe: "false",
      missingHosting: "true",
      currentStatus__isNull: "false",
      subscribersEmail: "true",
      isActor: true,
      iqGte: "0",
      iqLte: "45",
      priorityRestart: "R0,R1",
      compliancePresent__in: "rgaa",
      complianceAbsent__in: "pdma,dima",
      complianceUnset__in: ["dsfr"],
    });
    expect(filters).toMatchObject({
      missingMoa: true,
      missingMoe: false,
      missingHosting: true,
      currentStatus__isNull: false,
      subscribersEmail: true,
      isActor: true,
      iqGte: 0,
      iqLte: 45,
      priorityRestart: ["R0", "R1"],
      compliancePresent__in: ["rgaa"],
      complianceAbsent__in: ["pdma", "dima"],
      complianceUnset__in: ["dsfr"],
    });
  });
  it.each([
    ['["id","label"]', ["id", "label"]],
    ["id, label", ["id", "label"]],
    ['"id"', ['"id"']],
    [["label"], ["label"]],
    [12, [12]],
  ])("désérialise les colonnes %j", (columns, expected) => {
    expect(plainToInstance(ApplicationSearchDto, { columns }).columns).toEqual(
      expected,
    );
  });
  it("hydrate les objets imbriqués des fiches et du résumé de qualité", () => {
    const dto = plainToInstance(ApplicationDto, {
      currentStatus: {},
      technicalDebtInfo: {},
      businessDivisions: [{}],
    });
    expect(dto.currentStatus).toBeInstanceOf(ApplicationStatusDto);
    expect(dto.technicalDebtInfo).toBeInstanceOf(TechnicalDebtInfoDto);
    expect(dto.businessDivisions[0]).toBeInstanceOf(BusinessDivisionDTO);
    const quality = plainToInstance(QualitySummaryDto, {
      actors: {},
      compliances: {},
    });
    expect(quality.actors).toBeInstanceOf(QualitySummaryActorsDto);
    expect(quality.compliances).toBeInstanceOf(QualitySummaryCompliancesDto);
  });
});

it("normalise les listes de filtres nulles sans les transformer en chaîne null", () => {
  const dto = plainToInstance(ApplicationSearchDto, {
    tag: "alpha, beta",
    currentStatus__in: "in_production,decommissioned",
    compliancePresent__in: null,
    complianceAbsent__in: null,
    complianceUnset__in: null,
  });
  expect(dto.tag).toEqual(["alpha", "beta"]);
  expect(dto.currentStatus__in).toEqual(["in_production", "decommissioned"]);
  expect(dto.compliancePresent__in).toEqual([]);
  expect(dto.complianceAbsent__in).toEqual([]);
  expect(dto.complianceUnset__in).toEqual([]);
});
