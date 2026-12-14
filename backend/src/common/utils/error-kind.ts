/** Catégorie pour les journaux de fond, sans réexposer les données contenues dans le message. */
export function errorKind(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
