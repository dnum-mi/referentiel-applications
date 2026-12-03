import { ServiceUnavailableException } from "@nestjs/common";

const messages = {
  configuration: {
    code: "MAIA_CONFIGURATION_ERROR",
    message: "MAIA is not configured.",
  },
  timeout: {
    code: "MAIA_TIMEOUT_ERROR",
    message: "MAIA did not respond in time.",
  },
  network: { code: "MAIA_NETWORK_ERROR", message: "MAIA is unreachable." },
  http: { code: "MAIA_HTTP_ERROR", message: "MAIA returned an HTTP error." },
  response: {
    code: "MAIA_RESPONSE_ERROR",
    message: "MAIA returned an invalid response.",
  },
};

export class MaiaUnavailableException extends ServiceUnavailableException {
  constructor(
    readonly reason: keyof typeof messages,
    cause?: unknown,
    readonly upstreamStatus?: number,
  ) {
    super(messages[reason], { cause });
  }
}
