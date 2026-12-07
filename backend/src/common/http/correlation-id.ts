import { v4 as uuidv4 } from "uuid";

const CORRELATION_HEADER = "X-Correlation-ID";

export function resolveCorrelationId(
  request: { headers?: Record<string, unknown> },
  response: {
    getHeader?: (name: string) => unknown;
    setHeader?: (name: string, value: string) => void;
  },
): string {
  const fromResponse = response.getHeader?.(CORRELATION_HEADER);
  if (typeof fromResponse === "string" && fromResponse !== "") {
    return fromResponse;
  }
  const fromRequest = request.headers?.["x-correlation-id"];
  const correlationId =
    typeof fromRequest === "string" && fromRequest !== ""
      ? fromRequest
      : uuidv4();
  response.setHeader?.(CORRELATION_HEADER, correlationId);
  return correlationId;
}
