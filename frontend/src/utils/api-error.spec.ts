import { backendErrorMessage, markApiErrorHandled } from "./api-error";

describe("backendErrorMessage", () => {
  it.each(["The token has expired.", "This token is no longer valid."])("traduit le code indépendamment du texte anglais", (message) => {
    expect(backendErrorMessage({ code: "TOKEN_EXPIRED", message })).toBe("Le token a expiré.");
  });
  it("affiche les permissions et les paramètres numériques", () => {
    expect(backendErrorMessage({ code: "PERMISSION_DENIED", params: { permissions: ["DataExport"] } })).toBe(
      "Permission requise : Exporter les données.",
    );
    expect(backendErrorMessage({ code: "ACTIVE_TOKEN_LIMIT_REACHED", params: { limit: 5, count: 6 } })).toBe(
      "Limite de 5 tokens actifs atteinte. Vous en avez 6. Révoquez un token inutilisé avant d’en créer un autre.",
    );
  });
  it("explique chaque contrainte du formulaire, y compris les champs imbriqués", () => {
    expect(
      backendErrorMessage({
        code: "VALIDATION_FAILED",
        message: ["too long", "invalid"],
        details: [
          { path: "version", code: "maxLength", params: { max: 50 } },
          { path: "targets.0.docId", code: "gristDocument" },
        ],
      }),
    ).toBe(
      "La version ne peut pas dépasser 50 caractères. Le champ « targets.0.docId » doit être un identifiant de document Grist valide.",
    );
  });
  it.each([
    { message: "Bad request" },
    { code: "NEW_ERROR", message: ["English"] },
    { code: "toString" },
    { code: "ACTIVE_TOKEN_LIMIT_REACHED", params: {} },
    "<html>proxy failure</html>",
    null,
  ])("utilise le repli de l’action", (error) => {
    expect(backendErrorMessage(error, "Échec de la sauvegarde.")).toBe("Échec de la sauvegarde.");
  });
  it("utilise le statut en l’absence de contexte et évite un doublon après traitement global", () => {
    expect(backendErrorMessage({ statusCode: 404, message: "Not Found" })).toBe("La ressource demandée est introuvable.");
    expect(backendErrorMessage(markApiErrorHandled({ statusCode: 403 }), "Échec.")).toBe("");
  });
  it("masque les détails des erreurs internes", () => {
    expect(backendErrorMessage({ code: "INTERNAL_ERROR", message: "An internal error occurred." })).toBe(
      "Une erreur interne est survenue. Contactez le support en précisant l'identifiant de corrélation.",
    );
  });
});
