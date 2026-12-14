import { Logger } from "@nestjs/common";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { lastValueFrom, of } from "rxjs";
import type { LoggingService } from "./logging.service";
import { RequestLoggingInterceptor } from "./request-logging.interceptor";

it.each(["corr-7", undefined])(
  "corrèle la réponse et les journaux en masquant le jeton (%s)",
  async (id) => {
    const logRequest = jest.fn().mockResolvedValue(undefined);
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

it("rend la réponse même si la journalisation échoue", async () => {
  const interceptor = new RequestLoggingInterceptor({
    logRequest: jest.fn().mockRejectedValue(new Error("indisponible")),
  } as unknown as LoggingService);
  const context = new ExecutionContextHost([
    { method: "GET", url: "/status", headers: {} },
    { setHeader: jest.fn(), statusCode: 200 },
  ]);
  const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
  try {
    await expect(
      lastValueFrom(interceptor.intercept(context, { handle: () => of("ok") })),
    ).resolves.toBe("ok");
    expect(warn).toHaveBeenCalledWith(
      "Échec de la journalisation de la requête.",
    );
  } finally {
    warn.mockRestore();
  }
});
