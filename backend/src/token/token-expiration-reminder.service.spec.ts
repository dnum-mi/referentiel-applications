import { Logger } from "@nestjs/common";
import type { PrismaService } from "src/prisma/prisma.service";
import { TokenExpirationReminderService } from "./token-expiration-reminder.service";

it("journalise les erreurs de rappel sans arrêter le cron", async () => {
  const log = jest
    .spyOn(Logger.prototype, "error")
    .mockImplementation(() => undefined);
  try {
    const service = new TokenExpirationReminderService({
      token: {
        findMany: jest.fn().mockRejectedValue(new Error("indisponible")),
      },
    } as unknown as PrismaService);
    await expect(service.handleCron()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("rappels d'expiration"),
    );
  } finally {
    log.mockRestore();
  }
});
