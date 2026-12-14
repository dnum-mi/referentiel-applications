import { Logger } from "@nestjs/common";
import { describeFetchError } from "src/common/http/outbound-dispatcher";
import { getMaiaTimeoutMs } from "src/config/configs/maia.config";
import { MaiaUnavailableException } from "../errors/maia-unavailable.exception";

type MaiaStructureRecord = {
  values?: {
    fullCode?: string | null;
  } | null;
};

type MaiaPersonValues = {
  structure?: MaiaStructureRecord | MaiaStructureRecord[] | null;
  mail?: string | string[] | null;
  fullName?: string | null;
  lastName?: string | null;
  firstName?: string | null;
};

type MaiaPersonEntry = {
  values?: MaiaPersonValues | null;
};

type MaiaFinderResponse = {
  data: MaiaPersonEntry[];
};

const logger = new Logger("Maia");

type MaiaOperation = "organization" | "fullName";

const inFlightRequests = new Map<string, Promise<MaiaFinderResponse>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidStructureRecord(value: unknown): value is MaiaStructureRecord {
  if (!isRecord(value)) return false;
  if (value.values == null) return true;
  if (!isRecord(value.values)) return false;
  const fullCode = value.values.fullCode;
  return fullCode == null || typeof fullCode === "string";
}

function isValidStructureField(
  structure: unknown,
): structure is MaiaStructureRecord | MaiaStructureRecord[] | null | undefined {
  if (structure == null) return true;
  if (Array.isArray(structure)) {
    return structure.every(isValidStructureRecord);
  }
  return isValidStructureRecord(structure);
}

function isValidPersonValues(
  values: Record<string, unknown> | MaiaPersonValues | null | undefined,
): values is MaiaPersonValues {
  if (values == null) return true;
  const record = values as Record<string, unknown>;
  if (
    ["fullName", "lastName", "firstName"].some(
      (key) => record[key] != null && typeof record[key] !== "string",
    )
  ) {
    return false;
  }
  return isValidStructureField(record.structure);
}

function isMaiaEnvelope(payload: unknown): payload is { data: unknown[] } {
  if (!isRecord(payload) || !Array.isArray(payload.data)) return false;
  return payload.data.every(
    (entry) =>
      isRecord(entry) && (entry.values == null || isRecord(entry.values)),
  );
}

function entryMatchesEmail(
  entry: MaiaPersonEntry,
  targetLower: string,
): boolean {
  const mail = entry.values?.mail;
  if (typeof mail === "string") {
    return mail.trim().toLowerCase() === targetLower;
  }
  if (Array.isArray(mail)) {
    return mail.some(
      (candidate) =>
        typeof candidate === "string" &&
        candidate.trim().toLowerCase() === targetLower,
    );
  }
  return false;
}

function selectTargetEntry(
  entries: MaiaPersonEntry[],
  email: string,
): MaiaPersonEntry | undefined {
  if (entries.length === 0) return undefined;
  const targetLower = email.toLowerCase();
  return (
    entries.find((entry) => entryMatchesEmail(entry, targetLower)) ?? entries[0]
  );
}

function isMockEnabled(): boolean {
  const value = process.env.MOCK_MAIA_SERVICE;
  return value === "true" || value === "1";
}

function normalizeOrganizationPath(path: string): string | null {
  const trimmed = path.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractStructureFullCode(
  structure: MaiaStructureRecord | MaiaStructureRecord[] | null | undefined,
): string | null {
  if (!structure) return null;
  const records = Array.isArray(structure) ? structure : [structure];
  for (const record of records) {
    const fullCode = record.values?.fullCode;
    if (typeof fullCode === "string") {
      const normalized = normalizeOrganizationPath(fullCode);
      if (normalized) return normalized;
    }
  }
  return null;
}

function extractOrganizationPath(
  payload: MaiaFinderResponse,
  email: string,
): string | null {
  const target = selectTargetEntry(payload.data, email);
  return extractStructureFullCode(target?.values?.structure);
}

function extractFirstAndLastname(payload: MaiaFinderResponse, email: string) {
  const target = selectTargetEntry(payload.data, email);
  const lastName = target?.values?.lastName;
  const firstName = target?.values?.firstName;
  const fullName = target?.values?.fullName;

  return {
    lastName: lastName ?? "",
    firstName: firstName ?? "",
    fullName: fullName ?? "",
  };
}

export async function getOrganizationPathFromMaia(
  email: string,
): Promise<string | null> {
  const normalizedEmail = email.trim();
  if (!normalizedEmail) return null;

  if (isMockEnabled()) {
    return process.env.MOCK_MAIA_ORGANIZATION?.trim() || "ORGANISATION";
  }

  const payload = await callMaia(normalizedEmail, "organization");
  return extractOrganizationPath(payload, normalizedEmail);
}

/**
 * #3021 : une ligne `maia_api_call` par appel réellement envoyé à l'annuaire MAIA, comptée
 * dans Grafana (Loki). `outcome` vaut `success` ou la raison de l'échec. L'email
 * recherché n'est jamais journalisé.
 *
 * #3488 : deux appels simultanés pour le même email (ex. `Promise.all([getOrganizationPathFromMaia,
 * getFullNameFromMaia])` lors de la création d'application ou d'acteur) partagent la même requête
 * HTTP en vol afin de ne pas doubler la charge ni déclencher d'échec 503 concurrent.
 */
async function callMaia(
  email: string,
  operation: MaiaOperation,
): Promise<MaiaFinderResponse> {
  const maiaUrl = process.env.MAIA_API_URL?.trim();
  if (!maiaUrl) throw new MaiaUnavailableException("configuration");

  const key = `${maiaUrl}\n${email.toLowerCase()}`;
  const existing = inFlightRequests.get(key);
  if (existing !== undefined) {
    return existing;
  }

  const pending = executeLoggedMaiaCall(maiaUrl, email, operation).finally(
    () => {
      inFlightRequests.delete(key);
    },
  );
  inFlightRequests.set(key, pending);
  return pending;
}

async function executeLoggedMaiaCall(
  maiaUrl: string,
  email: string,
  operation: MaiaOperation,
): Promise<MaiaFinderResponse> {
  const started = Date.now();
  let outcome = "success";
  let upstreamStatus: number | undefined;
  try {
    return await requestMaia(maiaUrl, email);
  } catch (error) {
    const unavailable = error instanceof MaiaUnavailableException;
    outcome = unavailable ? error.reason : "error";
    upstreamStatus = unavailable ? error.upstreamStatus : undefined;
    const durationMs = Date.now() - started;
    const detail = unavailable
      ? error.cause !== undefined
        ? describeFetchError(error.cause)
        : error.upstreamStatus !== undefined
          ? `HTTP ${error.upstreamStatus}`
          : error.reason
      : describeFetchError(error);
    logger.warn(
      `Échec appel MAIA (${operation}, ${outcome}, ${durationMs} ms) : ${detail}`,
    );
    throw error;
  } finally {
    logger.log({
      msg: "maia_api_call",
      operation,
      outcome,
      upstreamStatus,
      durationMs: Date.now() - started,
    });
  }
}

async function requestMaia(
  maiaUrl: string,
  email: string,
): Promise<MaiaFinderResponse> {
  const signal = AbortSignal.timeout(getMaiaTimeoutMs());

  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/json",
  };

  // `fetch` global à dessein : MAIA est interne au SI et ne doit pas passer par le
  // proxy sortant (cf. src/common/http/outbound-dispatcher.ts).
  let response: Response;
  try {
    response = await fetch(maiaUrl, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        objectType: "Person",
        criteria: [
          {
            displayFilter: {
              label: { fr: "Courriel" },
              value: email,
            },
            field: "mail",
            operator: "contains",
            value: email,
          },
        ],
        fields: [
          "fullName",
          "phoneNumber.number",
          "structure.fullCode",
          "mail",
          "lastName",
          "firstName",
        ],
        metadata: ["pagination"],
        ordering: [{ mode: "asc", field: "fullName" }],
        pagination: {
          range: {
            start: 0,
            limit: 20,
          },
        },
      }),
    });
  } catch (error) {
    throw new MaiaUnavailableException(
      signal.aborted ? "timeout" : "network",
      error,
    );
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new MaiaUnavailableException("http", undefined, response.status);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    throw new MaiaUnavailableException(
      signal.aborted ? "timeout" : "response",
      error,
    );
  }
  if (!isMaiaEnvelope(payload)) {
    throw new MaiaUnavailableException("response");
  }
  const entries = payload.data as MaiaPersonEntry[];
  const target = selectTargetEntry(entries, email);
  if (target && !isValidPersonValues(target.values)) {
    throw new MaiaUnavailableException("response");
  }
  return { data: entries };
}

export async function getFullNameFromMaia(email: string) {
  const normalizedEmail = email.trim();
  if (!normalizedEmail) {
    return { lastName: "", firstName: "", fullName: "" };
  }

  if (isMockEnabled()) {
    return {
      lastName: "DOE",
      firstName: "John",
      fullName: "John DOE",
    };
  }

  const payload = await callMaia(normalizedEmail, "fullName");
  return extractFirstAndLastname(payload, normalizedEmail);
}
