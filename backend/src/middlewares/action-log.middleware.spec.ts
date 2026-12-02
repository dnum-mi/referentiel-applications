import { EventEmitter } from "node:events";
import type { Request, Response } from "express";
import type { PrismaService } from "src/prisma/prisma.service";
import type { LoggerService } from "src/logger/logger.service";
import { ActionLogMiddleware } from "./action-log.middleware";

it("laisse finir une requête sans utilisateur ou dont la journalisation échoue", async () => {
  const failure = new Error("base indisponible");
  const create = jest.fn().mockRejectedValue(failure);
  const error = jest.fn();
  const middleware = new ActionLogMiddleware(
    { actionLog: { create } } as unknown as PrismaService,
    { error } as unknown as LoggerService,
  );
  const next = jest.fn();
  for (const user of [undefined, { id: "u" }]) {
    const res = Object.assign(new EventEmitter(), { statusCode: 204 });
    middleware.use(
      { method: "PATCH", url: "/applications/1", user } as Request,
      res as unknown as Response,
      next,
    );
    res.emit("finish");
  }
  await Promise.resolve();
  expect(next).toHaveBeenCalledTimes(2);
  expect(create).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith(expect.any(String), failure);
});
