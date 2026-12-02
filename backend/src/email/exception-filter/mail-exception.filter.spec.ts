import { MailSendException } from "../error/mail-send.exception";
import { MailExceptionFilter } from "./mail-exception.filter";
it("journalise l'erreur de distribution comme une erreur serveur", () => {
  const exception = new MailSendException("Transport indisponible");
  const logger = { error: jest.fn() };
  new MailExceptionFilter(logger as never).catch(exception);
  expect(exception.getStatus()).toBe(500);
  expect(logger.error).toHaveBeenCalledWith(exception.message);
});
