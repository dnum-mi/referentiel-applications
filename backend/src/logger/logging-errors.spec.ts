import { decodeJwt } from "jose";
import { LoggingService } from "./logging.service";
import type { LoggerService } from "./logger.service";

jest.mock("jose", () => ({
  ...jest.requireActual("jose"),
  decodeJwt: jest.fn(),
}));

it("ignore les schémas d'authentification différents de Bearer", () => {
  const logger = { error: jest.fn() };
  expect(
    new LoggingService(logger as unknown as LoggerService).extractUserFromToken(
      "Basic secret",
      "id",
    ),
  ).toEqual({});
  expect(decodeJwt).not.toHaveBeenCalled();
  expect(logger.error).not.toHaveBeenCalled();
});

it("journalise aussi une erreur non standard du décodeur", () => {
  jest.mocked(decodeJwt).mockImplementationOnce(() => {
    throw "invalid token";
  });
  const logger = { error: jest.fn() };
  expect(
    new LoggingService(logger as unknown as LoggerService).extractUserFromToken(
      "Bearer broken",
      "id",
    ),
  ).toEqual({});
  expect(logger.error).toHaveBeenCalledWith(
    "[id] JWT decode error: invalid token",
  );
});
