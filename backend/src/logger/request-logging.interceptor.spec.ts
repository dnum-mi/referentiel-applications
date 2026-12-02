import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { lastValueFrom, of } from "rxjs";
import type { LoggingService } from "./logging.service";
import { RequestLoggingInterceptor } from "./request-logging.interceptor";

it.each(["corr-7", undefined])(
  "corrèle la réponse et les journaux en masquant le jeton (%s)",
  async (id) => {
    const logRequest = jest.fn();
    const interceptor = new RequestLoggingInterceptor({
      logRequest,
    } as unknown as LoggingService);
    const setHeader = jest.fn();
    const context = new ExecutionContextHost([
      {
        method: "GET",
        url: "/status",
        headers: { authorization: "Bearer example", "x-correlation-id": id },
      },
      { setHeader, statusCode: 200 },
    ]);
    await expect(
      lastValueFrom(interceptor.intercept(context, { handle: () => of("ok") })),
    ).resolves.toBe("ok");
    const correlationId = setHeader.mock.calls[0][1];
    expect(setHeader).toHaveBeenCalledWith(
      "X-Correlation-ID",
      id ?? expect.stringMatching(/^[a-f0-9-]{36}$/),
    );
    expect(logRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        correlationId,
        result: "ok",
        statusCode: 200,
        headers: expect.objectContaining({ authorization: "Bearer ***" }),
      }),
    );
  },
);
