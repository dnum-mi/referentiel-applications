import { HttpException } from "@nestjs/common";

// Un même échec peut interrompre une route HTTP ou figurer dans le bilan français d'un document.
export function withReportMessage(error: HttpException, reportMessage: string) {
  return Object.assign(error, { reportMessage });
}

export function gristReportMessage(error: unknown): string {
  return error instanceof HttpException &&
    "reportMessage" in error &&
    typeof error.reportMessage === "string"
    ? error.reportMessage
    : "Erreur inattendue.";
}
