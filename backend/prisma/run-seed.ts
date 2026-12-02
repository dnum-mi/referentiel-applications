import type { PrismaClient } from "@prisma/client";

/** Exécute le seed, actualise la recherche puis libère son client Prisma. */
export function runSeed(
  prisma: Pick<PrismaClient, "$executeRawUnsafe" | "$disconnect">,
  seed: () => Promise<void>,
) {
  return seed()
    .then(async () => {
      // Les applications sont insérées directement via Prisma (sans passer par le
      // hook applicatif), donc on rafraîchit explicitement l'index full-text pour
      // que la recherche reflète les données seedées.
      try {
        await prisma.$executeRawUnsafe(
          "REFRESH MATERIALIZED VIEW application_search_index",
        );
      } catch (error) {
        console.warn(
          "Impossible de rafraîchir application_search_index (migration non appliquée ?)",
          error,
        );
      }
      await prisma.$disconnect();
    })
    .catch(async (e) => {
      console.error(e);
      await prisma.$disconnect();
      process.exit(1);
    });
}
