import { backendErrorMessage, markApiErrorHandled } from "./api-error";

describe("backendErrorMessage", () => {
  it.each(["The token has expired.", "This token is no longer valid."])("traduit le code indépendamment du texte anglais", (message) => {
    expect(backendErrorMessage({ code: "TOKEN_EXPIRED", message })).toBe("Le token a expiré.");
  });
  it.each([{ code: "PERMISSION_DENIED", params: { permissions: ["TechnologyList"] } }, { code: "TECHNOLOGY_ROLE_REQUIRED" }])(
    "explique le refus de la vue Technologies ($code)",
    (payload) => {
      expect(backendErrorMessage(payload)).toBe(
        "Accès interdit : vous ne disposez pas des droits nécessaires pour consulter les technologies de ce périmètre.",
      );
    },
  );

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

describe("Détail des erreurs de validation", () => {
  const validation = (detail: unknown) => backendErrorMessage({ code: "VALIDATION_FAILED", details: [detail] });
  it("traduit les valeurs autorisées à partir du dictionnaire et conserve les valeurs numériques", () => {
    expect(validation({ path: "choix", params: { allowed: ["ADMIN", "DataExport", 3] } })).toBe(
      "Le champ « choix » doit contenir une valeur parmi les suivantes : Administrateur, Exporter les données, 3.",
    );
  });
  it.each([[], ["inconnue"], ["ADMIN", "inconnue"]])("garde la contrainte si les choix sont vides ou inconnus (%j)", (...allowed) => {
    expect(validation({ path: "liste", code: "isInt", params: { allowed, each: true } })).toBe(
      "Chaque élément du champ « liste » doit être un entier.",
    );
  });
  it("prévoit une erreur lisible sans champ ou règle exploitable", () => {
    expect(validation({})).toBe("Un champ est invalide.");
    expect(validation({ path: "" })).toBe("Un champ est invalide.");
    expect(validation({ path: "attribut", code: "aucune" })).toBe("Le champ « attribut » est invalide.");
    expect(backendErrorMessage({ code: "PERMISSION_DENIED", params: { permissions: ["inconnue"] } }, "Action refusée")).toBe(
      "Action refusée",
    );
  });
  it("traduit le statut de la corrélation et écarte les limites non numériques", () => {
    expect(backendErrorMessage({ code: "CORRELATION_ALREADY_REVIEWED", params: { status: "ACCEPTED" } })).toBe(
      "Suggestion de corrélation déjà revue (Acceptée)",
    );
    expect(backendErrorMessage({ code: "CAMPAIGN_YEAR_DUPLICATE", params: { year: "2024" } }, "Millésime inconnu")).toBe(
      "Millésime inconnu",
    );
    expect(backendErrorMessage({ statusCode: 418 })).toBeNull();
    expect(backendErrorMessage(markApiErrorHandled(null), "Erreur")).toBe("");
  });
});

it("retrouve le motif dans la cause d'une erreur et reste silencieux sans information exploitable", () => {
  expect(backendErrorMessage(new Error("refus", { cause: { stepDown: true, reason: "impersonation" } }))).toContain("interrompue");
  expect(backendErrorMessage(undefined)).toBeNull();
});
