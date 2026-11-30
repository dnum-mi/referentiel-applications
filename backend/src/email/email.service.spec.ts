import * as nodemailer from "nodemailer";
import { Permission, ReportStatus, Roles } from "@prisma/client";
import type { ConfigService } from "@nestjs/config";
import { EmailTemplateService } from "./email-templates.services";
import type { EmailLogService } from "./email-log.service";
import type { LoggerService } from "src/logger/logger.service";
import { EmailService } from "./email.service";

jest.mock("nodemailer");

const sendMail = jest.fn();

(nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail });

const makeService = (
  enabled: boolean,
  { port = 587, secure = false, realTemplates = false } = {},
) => {
  const configValues: Record<string, unknown> = {
    "email.host": "smtp.example.com",
    "email.port": port,
    "email.secure": secure,
    "email.from": "noreply@example.com",
    "email.enabled": enabled,
    BASE_URL: "http://localhost:5173",
  };
  const configService = {
    get: jest.fn((key: string, fallback?: unknown) => {
      const value = configValues[key];
      return value !== undefined ? value : fallback;
    }),
  } as unknown as ConfigService;

  const templateService = {
    render: jest.fn().mockReturnValue("<html></html>"),
    htmlToText: jest.fn().mockReturnValue("text"),
  } as unknown as EmailTemplateService;

  const log = jest
    .fn()
    .mockImplementation(({ wasSent }) =>
      Promise.resolve({ id: "email-log-1", wasSent }),
    );
  const emailLogService = { log } as unknown as EmailLogService;

  const logger = {
    log: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  } as unknown as LoggerService;

  const service = new EmailService(
    configService,
    realTemplates ? new EmailTemplateService(logger) : templateService,
    emailLogService,
    logger,
  );

  return { service, emailLogService, logger };
};

describe("EmailService — #2411 e-mail journalisé même quand les envois sont désactivés", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    { mode: "TLS implicite", port: 465, secure: true },
    { mode: "STARTTLS", port: 587, secure: false },
    { mode: "SMTP local", port: 1025, secure: false },
  ])("vérifie les certificats TLS en mode $mode", ({ port, secure }) => {
    makeService(true, { port, secure });

    expect(nodemailer.createTransport).toHaveBeenCalledWith({
      host: "smtp.example.com",
      port,
      secure,
      tls: { rejectUnauthorized: true },
    });
  });

  describe("sendSignalementUpdateEmail", () => {
    const args = {
      recipientEmail: "declarant@example.com",
      description: "desc",
      status: ReportStatus.done,
      applicationName: "APP",
      notes: "notes",
    };

    it("journalise l'e-mail avec wasSent: false sans appeler le transporteur quand les emails sont désactivés", async () => {
      const { service, emailLogService } = makeService(false);

      const result = await service.sendSignalementUpdateEmail(args);

      expect(sendMail).not.toHaveBeenCalled();
      expect(emailLogService.log).toHaveBeenCalledWith(
        expect.objectContaining({ wasSent: false }),
      );
      expect(result).toEqual({ id: "email-log-1", wasSent: false });
    });

    it("envoie l'e-mail et le journalise avec wasSent: true quand les emails sont activés", async () => {
      sendMail.mockResolvedValueOnce(undefined);
      const { service, emailLogService } = makeService(true);

      const result = await service.sendSignalementUpdateEmail(args);

      expect(sendMail).toHaveBeenCalled();
      expect(emailLogService.log).toHaveBeenCalledWith(
        expect.objectContaining({ wasSent: true }),
      );
      expect(result).toEqual({ id: "email-log-1", wasSent: true });
    });

    it("retourne null sans propager d'erreur quand l'envoi échoue réellement", async () => {
      sendMail.mockRejectedValueOnce(new Error("SMTP down"));
      const { service, logger, emailLogService } = makeService(true);

      await expect(
        service.sendSignalementUpdateEmail(args),
      ).resolves.toBeNull();
      expect(logger.warn).toHaveBeenCalled();
      expect(emailLogService.log).not.toHaveBeenCalled();
    });
  });

  // Verrou de non-régression : `deliver()` (le point de passage commun à toutes les méthodes
  // d'envoi) journalise toujours l'e-mail, même désactivé — c'est ce qui garantit que son contenu
  // reste consultable depuis la notification in-app et depuis l'historique admin des e-mails,
  // même quand SMTP est coupé.
  it("sendActorAddedNotification journalise l'e-mail avec wasSent: false sans l'envoyer quand désactivé", async () => {
    const { service, emailLogService } = makeService(false);

    const result = await service.sendActorAddedNotification(
      "actor@example.com",
      "Jean Dupont",
      "Une application",
    );

    expect(sendMail).not.toHaveBeenCalled();
    expect(emailLogService.log).toHaveBeenCalledWith(
      expect.objectContaining({ wasSent: false }),
    );
    expect(result).toEqual({ id: "email-log-1", wasSent: false });
  });

  it("sendActorAddedNotification retourne null sans journaliser quand le destinataire est vide", async () => {
    const { service, emailLogService } = makeService(true);

    const result = await service.sendActorAddedNotification("", "Jean Dupont");

    expect(sendMail).not.toHaveBeenCalled();
    expect(emailLogService.log).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });
});

describe("Traduction des droits dans les e-mails", () => {
  it.each([
    [Roles.VISITOR, "Utilisateur"],
    [Roles.READER, "Lecture totale"],
    [Roles.CONTRIBUTOR, "Écriture totale"],
    [Roles.ADMIN, "Administrateur"],
  ])("traduit %s en HTML et en texte", async (role, label) => {
    const { service, emailLogService } = makeService(false, {
      realTemplates: true,
    });
    await service.sendUserPermissionsChangedNotification({
      to: "user@example.com",
      userEmail: "user@example.com",
      role,
      additionalPermissions: [Permission.DataExport, Permission.BetaFeatures],
      changedByEmail: null,
    });
    const { html, text } = jest.mocked(emailLogService.log).mock.calls[0][0];
    for (const content of [html, text]) {
      expect(content).toContain(label);
      expect(content).toContain("Exporter les données");
      expect(content).toContain("Accéder aux fonctionnalités bêta");
      expect(content).not.toContain(role);
      expect(content).not.toContain("DataExport");
      expect(content).not.toContain("BetaFeatures");
    }
  });

  it("affiche Aucune sans permission supplémentaire", async () => {
    const { service, emailLogService } = makeService(false, {
      realTemplates: true,
    });
    await service.sendUserPermissionsChangedNotification({
      to: "user@example.com",
      userEmail: "user@example.com",
      role: Roles.READER,
      additionalPermissions: [],
      changedByEmail: null,
    });
    const { html, text } = jest.mocked(emailLogService.log).mock.calls[0][0];
    expect(html).toContain("Aucune");
    expect(text).toContain("Aucune");
  });
});

describe("Anomalies de distribution", () => {
  const contact = { userEmail: "user@example.org", changedByEmail: null };
  const campagne = {
    applicationId: "app",
    applicationLabel: "Alpha",
    campaignName: "Qualité",
    currentIq: 50,
    message: "À vérifier",
  };
  const bilan = {
    campaignName: "Qualité",
    averageIqAtStart: 10,
    averageIqCurrent: 25,
    averageDelta: 15,
    targets: [
      {
        applicationId: "app",
        applicationLabel: "Alpha",
        iqAtStart: 10,
        iqCurrent: 25,
        completedActions: ["Renseigner les contacts"],
      },
    ],
  };
  const notifications: [
    string,
    (service: EmailService, to: string) => Promise<unknown>,
  ][] = [
    ["ajout acteur", (s, to) => s.sendActorAddedNotification(to, "Acteur")],
    [
      "modification acteur",
      (s, to) => s.sendActorModifiedNotification(to, "Acteur"),
    ],
    [
      "organisation",
      (s, to) =>
        s.sendUserOrganizationChangedNotification({
          ...contact,
          to,
          oldOrganization: null,
          newOrganization: "Unité",
        }),
    ],
    [
      "permissions",
      (s, to) =>
        s.sendUserPermissionsChangedNotification({
          ...contact,
          to,
          role: Roles.READER,
          additionalPermissions: [],
        }),
    ],
    ["blocage", (s, to) => s.sendUserBlockedNotification({ ...contact, to })],
    [
      "déblocage",
      (s, to) => s.sendUserUnblockedNotification({ ...contact, to }),
    ],
    [
      "relance qualité",
      (s, to) =>
        s.sendQualityCampaignReminderEmail({ ...campagne, recipientEmail: to }),
    ],
    [
      "bilan qualité",
      (s, to) =>
        s.sendQualityCampaignSponsorReportEmail({
          ...bilan,
          recipientEmails: to ? [to] : [],
        }),
    ],
  ];
  beforeEach(() => jest.clearAllMocks());
  it.each(notifications)(
    "ignore un destinataire absent et isole la panne SMTP pour %s",
    async (_name, send) => {
      const { service, logger, emailLogService } = makeService(true);
      await expect(send(service, "")).resolves.toBeNull();
      expect(sendMail).not.toHaveBeenCalled();
      const error = new Error("SMTP indisponible");
      sendMail.mockRejectedValueOnce(error);
      await expect(send(service, contact.userEmail)).resolves.toBeNull();
      expect(logger.error).toHaveBeenCalledWith(expect.any(String), error);
      expect(emailLogService.log).not.toHaveBeenCalled();
    },
  );
  it("journalise la relance qualité et rend le message texte dans son modèle", async () => {
    const { service, emailLogService } = makeService(false, {
      realTemplates: true,
    });
    await expect(
      service.sendQualityCampaignReminderEmail({
        ...campagne,
        recipientEmail: contact.userEmail,
      }),
    ).resolves.toMatchObject({ wasSent: false });
    const { html, text } = jest.mocked(emailLogService.log).mock.calls[0][0];
    expect(html).toContain(campagne.applicationLabel);
    expect(text).toContain(campagne.message);
  });
  it("conserve le gain en points et les actions dans le bilan sponsor", async () => {
    const { service, emailLogService } = makeService(false, {
      realTemplates: true,
    });
    await service.sendQualityCampaignSponsorReportEmail({
      ...bilan,
      recipientEmails: [contact.userEmail],
    });
    const { text } = jest.mocked(emailLogService.log).mock.calls[0][0];
    expect(text).toContain("+15 pts");
    expect(text).toContain("Renseigner les contacts");
  });
  it("journalise la relance de validation et propage les erreurs pour le cron", async () => {
    const { service, emailLogService } = makeService(true);
    const reminder = {
      recipientEmail: contact.userEmail,
      applicationId: "app",
      applicationLabel: "Alpha",
      lastModifiedDate: new Date(),
    };
    await expect(
      service.sendApplicationValidationReminderEmail({
        ...reminder,
        recipientEmail: "",
      }),
    ).resolves.toBeNull();
    await service.sendApplicationValidationReminderEmail(reminder);
    expect(emailLogService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        to: contact.userEmail,
        subject: expect.stringContaining("Alpha"),
      }),
    );
    const error = new Error("SMTP indisponible");
    sendMail.mockRejectedValueOnce(error);
    await expect(
      service.sendApplicationValidationReminderEmail(reminder),
    ).rejects.toBe(error);
  });
  it("écarte les résumés vides et permet au cron de réessayer un échec SMTP", async () => {
    const { service } = makeService(true, { realTemplates: true });
    const changes = ["add", "update", "delete"].map((action) => ({
      action,
      description: "Fiche",
      createdAt: new Date(),
    }));
    const digest = [
      { applicationId: "app", applicationLabel: "Alpha", changes },
    ];
    await service.sendDailyDigestNotification("", digest);
    await service.sendDailyDigestNotification(contact.userEmail, []);
    expect(sendMail).not.toHaveBeenCalled();
    const error = new Error("SMTP indisponible");
    sendMail.mockRejectedValueOnce(error);
    await expect(
      service.sendDailyDigestNotification(contact.userEmail, digest),
    ).rejects.toBe(error);
    const [{ text }] = sendMail.mock.calls[0];
    for (const word of ["Ajout", "Modification", "Suppression"])
      expect(text).toContain(word);
  });
});
