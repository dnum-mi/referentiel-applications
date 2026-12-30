import { isStepDownResponse, STEP_DOWN_MESSAGES } from "@/composables/use-auth-level";
import {
  typeApplicationDictionary,
  statusApplicationDictionary,
  relationTypeLabels,
  homologationStatusDict,
  backupStorageDict,
  linkTypesDict,
} from "@/constants/dictionary";
import { correlationStatusLabels } from "@/components/admin/admin-correlations.utils";
import { RolesWording, PERMISSIONS_LABELS } from "@/utils/roles-utils";
import { Permission } from "@/client/types.gen";
import { errorMessages, TECHNOLOGY_ACCESS_DENIED } from "./api-error-messages";

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function lookup(labels: Record<string, string>, key: unknown): string | undefined {
  return typeof key === "string" && Object.hasOwn(labels, key) ? labels[key] : undefined;
}

const validationMessages: Record<string, string> = {
  maxLength: "ne peut pas dépasser {max} caractères",
  minLength: "doit contenir au moins {min} caractères",
  isLength: "doit contenir entre {min} et {max} caractères",
  max: "doit être inférieur ou égal à {max}",
  min: "doit être supérieur ou égal à {min}",
  arrayMaxSize: "doit contenir au maximum {max} éléments",
  arrayMinSize: "doit contenir au moins {min} éléments",
  isArray: "doit être une liste",
  isBoolean: "doit être vrai ou faux",
  isDate: "doit être une date valide",
  isDateString: "doit être une date au format ISO",
  isEmail: "doit être une adresse électronique valide",
  isInt: "doit être un entier",
  isNotEmpty: "doit contenir une valeur",
  isNumber: "doit être un nombre",
  isObject: "doit être un objet",
  isString: "doit être un texte",
  isUuid: "doit être un identifiant UUID",
  isUrl: "doit être une URL valide",
  matches: "doit respecter le format attendu",
  arrayNotEmpty: "doit contenir au moins un élément",
  arrayUnique: "doit contenir des éléments distincts",
  nestedValidation: "doit contenir un objet valide",
  whitelistValidation: "est un champ non autorisé",
  nonBlank: "doit contenir au moins un caractère autre qu’une espace",
  isoCalendarDate: "doit être une date au format AAAA-MM-JJ",
  gristDocument: "doit être un identifiant de document Grist valide",
  gristTable: "doit être RefApp, RefApp2, RefApp3…",
  noSpaces: "ne doit pas contenir d’espaces",
  httpsUrl: "doit être une URL HTTPS valide",
  httpUrl: "doit être une URL HTTP ou HTTPS valide",
  tagFormat: "ne peut contenir que des minuscules, des points, des tirets et des tirets bas",
  relativePath: "doit être un chemin relatif dans l’application",
  isIn: "doit contenir une valeur autorisée",
  isEnum: "doit contenir une valeur autorisée",
};

const fields: Record<string, string> = {
  technology: "La famille de technologie",
  product: "Le produit",
  version: "La version",
  docUrl: "Le lien documentaire",
  label: "Le label",
  description: "La description",
  email: "L’adresse électronique",
  additionalPermissions: "Les permissions supplémentaires",
  gristApiKey: "La clé d’API Grist",
  manualEolDate: "La date de fin de vie",
};

function interpolate(template: string, params: Record<string, unknown>): string | null {
  let complete = true;
  const message = template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = params[key];
    const numeric = ["max", "min", "count", "limit", "year"].includes(key);
    if ((typeof value === "number" && Number.isFinite(value)) || (!numeric && typeof value === "string")) return String(value);
    complete = false;
    return "";
  });
  return complete ? message : null;
}

function validationMessage(detail: unknown): string {
  const { path, code, params } = record(detail);
  if (typeof path !== "string" || !path) return "Un champ est invalide.";
  const values = record(params);
  const field = lookup(fields, path) ?? `Le champ « ${path} »`;
  const rule = lookup(validationMessages, code);
  const instruction = rule && interpolate(rule, values);
  if (Array.isArray(values.allowed)) {
    const labels = values.allowed.map((value) => {
      if (typeof value === "number") return String(value);
      for (const dictionary of [
        PERMISSIONS_LABELS,
        RolesWording,
        typeApplicationDictionary,
        statusApplicationDictionary,
        relationTypeLabels,
        homologationStatusDict,
        backupStorageDict,
        linkTypesDict,
      ]) {
        const label = lookup(dictionary, value);
        if (label) return label;
      }
    });
    if (labels.length && labels.every(Boolean)) return `${field} doit contenir une valeur parmi les suivantes : ${labels.join(", ")}.`;
  }
  return `${values.each ? `Chaque élément du champ « ${path} »` : field} ${instruction ?? "est invalide"}.`;
}

const statuses: Record<number, string> = {
  400: "La requête est invalide.",
  401: "Veuillez vous reconnecter.",
  403: "Permission refusée : Vous n'avez pas la permission d'effectuer cette action.",
  404: "La ressource demandée est introuvable.",
  409: "Un conflit empêche cette opération.",
  413: "Le fichier est trop volumineux.",
  422: "Les données saisies sont invalides.",
  429: "Trop de requêtes. Réessayez dans quelques instants.",
  500: errorMessages.INTERNAL_ERROR,
  502: "Le service distant est indisponible.",
  503: "Le service est momentanément indisponible.",
};

// Un refus déjà expliqué par le parcours global conserve son corps pour les appelants.
const handledErrors = new WeakSet<object>();
export function markApiErrorHandled(error: unknown) {
  const body = typeof error === "object" && error !== null ? error : {};
  handledErrors.add(body);
  return body;
}

export function backendErrorMessage(error: unknown, fallback: string): string;
export function backendErrorMessage(error: unknown): string | null;
export function backendErrorMessage(error: unknown, fallback?: string): string | null {
  const body = error instanceof Error ? error.cause : error;
  if (typeof body === "object" && body !== null && handledErrors.has(body)) return "";
  if (isStepDownResponse(body)) return STEP_DOWN_MESSAGES[body.reason];
  const { code, params, details, statusCode } = record(body);
  if (code === "VALIDATION_FAILED" && Array.isArray(details) && details.length) return details.map(validationMessage).join(" ");
  const values = record(params);
  if (code === "PERMISSION_DENIED" && Array.isArray(values.permissions)) {
    if (values.permissions.length === 1 && values.permissions[0] === Permission.TECHNOLOGY_LIST) return TECHNOLOGY_ACCESS_DENIED;
    const labels = values.permissions.map((key) => lookup(PERMISSIONS_LABELS, key)).filter(Boolean);
    if (labels.length) return `Permission requise : ${labels.join(" ou ")}.`;
  }
  const template = lookup(errorMessages, code);
  const translated =
    template &&
    interpolate(template, {
      ...values,
      permission: lookup(PERMISSIONS_LABELS, values.permission),
      status: code === "CORRELATION_ALREADY_REVIEWED" ? lookup(correlationStatusLabels, values.status) : values.status,
    });
  return translated ?? fallback ?? (typeof statusCode === "number" ? statuses[statusCode] : null) ?? null;
}
