import * as fs from "node:fs";
import type { LoggerService } from "src/logger/logger.service";
import { EmailTemplateService } from "./email-templates.services";

jest.mock("node:fs");

const readFileSync = fs.readFileSync as jest.Mock;

const logger = {
  log: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
} as unknown as LoggerService;

describe("EmailTemplateService.render (#2380)", () => {
  afterEach(() => jest.clearAllMocks());

  it("insère les valeurs littéralement, sans réinterpréter les motifs $ de String.replace", () => {
    readFileSync
      .mockReturnValueOnce("{{content}}") // base template (constructeur)
      .mockReturnValueOnce("<div>{{messageBlock}}</div>"); // template de contenu

    const service = new EmailTemplateService(logger);
    const html = service.render("whatever", {
      messageBlock: "AVANT $' $` $& APRES",
    });

    // $' (reste), $` (avant), $& (match) doivent rester littéraux
    expect(html).toContain("AVANT $' $` $& APRES");
    // aucune duplication du contenu autour du placeholder
    expect(html.match(/APRES/g)?.length).toBe(1);
  });

  it("conserve les accolades utilisateur sans substitution récursive ni suppression de texte", () => {
    readFileSync
      .mockReturnValueOnce("{{content}}")
      .mockReturnValueOnce("<p>{{actorName}}</p>");
    const service = new EmailTemplateService(logger);
    const html = service.render("whatever", {
      actorName: "Nom {{applicationName}} & <test>",
      applicationName: "Remplacement indésirable",
    });
    expect(html).toBe("<p>Nom {{applicationName}} &amp; &lt;test&gt;</p>");
    expect(html).not.toContain("Remplacement indésirable");
  });
});

it("produit un message lisible quand la base et le modèle sont indisponibles", () => {
  readFileSync
    .mockImplementationOnce(() => {
      throw new Error("base absente");
    })
    .mockImplementationOnce(() => {
      throw new Error("modèle absent");
    });
  const service = new EmailTemplateService(logger);
  const html = service.render("absent", { title: "Alerte" });
  expect(html).toContain('<html lang="fr">');
  expect(html).toContain("<h1>Alerte</h1>");
  expect(service.htmlToText(html)).toContain("Message automatique");
});

it("retire les liens non sûrs des variables textuelles", () => {
  readFileSync
    .mockReturnValueOnce("{{content}}")
    .mockReturnValueOnce("<p>{{applicationUrl}}</p>");
  const service = new EmailTemplateService(logger);
  expect(
    service.render("test", { applicationUrl: "javascript:alert(1)" }),
  ).toBe("<p></p>");
});
