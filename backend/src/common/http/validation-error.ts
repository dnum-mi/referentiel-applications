import { BadRequestException } from "@nestjs/common";
import { getMetadataStorage, ValidationError } from "class-validator";

function describeConstraint(code: string, constraints: unknown[]) {
  const [first, second] = constraints;
  switch (code) {
    case "maxLength":
      return {
        message: `must be at most ${first} characters long`,
        params: { max: first },
      };
    case "minLength":
      return {
        message: `must be at least ${first} characters long`,
        params: { min: first },
      };
    case "isLength":
      return {
        message: `must contain between ${first} and ${second} characters`,
        params: { min: first, max: second },
      };
    case "max":
      return { message: `must be at most ${first}`, params: { max: first } };
    case "min":
      return { message: `must be at least ${first}`, params: { min: first } };
    case "arrayMaxSize":
      return {
        message: `must contain at most ${first} items`,
        params: { max: first },
      };
    case "arrayMinSize":
      return {
        message: `must contain at least ${first} items`,
        params: { min: first },
      };
    case "isIn":
    case "isEnum": {
      const allowed = Object.values(first ?? {});
      return {
        message: `must be one of: ${allowed.join(", ")}`,
        params: { allowed },
      };
    }
    default:
      return { message: messages[code] ?? "is invalid" };
  }
}

const messages: Record<string, string> = {
  isArray: "must be an array",
  isBoolean: "must be a boolean",
  isDate: "must be a valid date",
  isDateString: "must be an ISO date",
  isEmail: "must be a valid email address",
  isInt: "must be an integer",
  isNotEmpty: "must not be empty",
  isNumber: "must be a number",
  isObject: "must be an object",
  isString: "must be a string",
  isUuid: "must be a UUID",
  isUrl: "must be a valid URL",
  matches: "has an invalid format",
  arrayNotEmpty: "must contain at least one item",
  arrayUnique: "must contain distinct items",
  nestedValidation: "must contain a valid object",
  whitelistValidation: "is not an allowed field",
  nonBlank: "must contain a non-whitespace character",
  isoCalendarDate: "must be a date in YYYY-MM-DD format",
  gristDocument: "must be a valid Grist document identifier",
  gristTable: "must be RefApp, RefApp2, RefApp3, etc.",
  noSpaces: "must not contain spaces",
  httpsUrl: "must be a valid HTTPS URL",
  httpUrl: "must be a valid HTTP or HTTPS URL",
  tagFormat:
    "may only contain lowercase letters, periods, underscores and hyphens",
  relativePath: "must be a relative application path",
};

export function validationException(errors: ValidationError[]) {
  const message: string[] = [];
  const details: { path: string; code: string; params?: object }[] = [];
  function visit(error: ValidationError, parent: string) {
    const path = parent ? `${parent}.${error.property}` : error.property;
    const metadata = error.target
      ? getMetadataStorage().getTargetValidationMetadatas(
          error.target.constructor,
          "",
          false,
          false,
        )
      : [];
    for (const constraint of Object.keys(error.constraints ?? {})) {
      const rule = metadata.find(
        (item) =>
          item.propertyName === error.property && item.name === constraint,
      );
      const code: string = error.contexts?.[constraint]?.code ?? constraint;
      const description = describeConstraint(code, rule?.constraints ?? []);
      const params = {
        ...description.params,
        ...(rule?.each && { each: true }),
      };
      details.push({
        path,
        code,
        ...(Object.keys(params).length > 0 && { params }),
      });
      message.push(
        `${rule?.each ? "Each item in " : ""}${path} ${description.message}.`,
      );
    }
    for (const child of error.children ?? []) visit(child, path);
  }
  for (const error of errors) visit(error, "");
  return new BadRequestException({
    code: "VALIDATION_FAILED",
    message,
    details,
  });
}
