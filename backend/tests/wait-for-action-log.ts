import type { ActionLog, Prisma } from "@prisma/client";
import { getPrismaClient } from "./fakers/prisma";

/** L'écriture du log est asynchrone (fire-and-forget) : on poll jusqu'à 2 s. */
export async function waitForActionLog(
  where: Prisma.ActionLogWhereInput,
): Promise<ActionLog | null> {
  const prisma = getPrismaClient();
  for (let attempt = 0; attempt < 20; attempt++) {
    const log = await prisma.actionLog.findFirst({
      where,
      orderBy: { createdAt: "desc" },
    });
    if (log) return log;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}
