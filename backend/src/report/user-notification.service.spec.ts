import { NotificationType, ReportStatus } from "@prisma/client";
import type { EmailService } from "src/email/email.service";
import type { NotificationService } from "src/notification/notification.service";
import { UserNotificationService } from "./user-notification.service";

const report = {
  id: "report-1",
  status: ReportStatus.done,
  description: "desc",
  notes: "notes",
  applicationId: "app-1",
  notifierId: "notifier-1",
  notifier: { id: "notifier-1", email: "declarant@example.com" },
  application: { shortName: "APP", label: "Application" },
};

const makeService = () => {
  const sendSignalementUpdateEmail = jest.fn();
  const recipientIdsForApplication = jest
    .fn()
    .mockResolvedValue([report.notifierId]);
  const create = jest.fn().mockResolvedValue(undefined);
  const service = new UserNotificationService(
    { sendSignalementUpdateEmail } as unknown as EmailService,
    { create, recipientIdsForApplication } as unknown as NotificationService,
  );
  return {
    service,
    sendSignalementUpdateEmail,
    create,
    recipientIdsForApplication,
  };
};

describe("UserNotificationService — notification de changement de statut (#2377)", () => {
  it("lie l'emailLog à la notification quand l'email réussit", async () => {
    const { service, sendSignalementUpdateEmail, create } = makeService();
    sendSignalementUpdateEmail.mockResolvedValue({ id: "email-log-1" });

    await service.notifyUserOnStatusChange(true, report as never);

    expect(create).toHaveBeenCalledWith(
      "notifier-1",
      NotificationType.report_status_changed,
      expect.any(String),
      expect.objectContaining({ emailLogId: "email-log-1" }),
    );
  });

  // Cœur du correctif : SMTP indisponible ne doit ni propager d'erreur (500 à l'admin, mise à jour
  // du statut cassée), ni empêcher la notification in-app — seul canal qui prévient le déclarant.
  it("crée quand même la notification in-app quand l'email échoue, sans propager l'erreur", async () => {
    const { service, sendSignalementUpdateEmail, create } = makeService();
    sendSignalementUpdateEmail.mockRejectedValue(new Error("SMTP down"));

    await expect(
      service.notifyUserOnStatusChange(true, report as never),
    ).resolves.toBeUndefined();

    expect(create).toHaveBeenCalledWith(
      "notifier-1",
      NotificationType.report_status_changed,
      expect.any(String),
      expect.objectContaining({ emailLogId: undefined }),
    );
  });

  it("ne communique ni courriel ni notification au déclarant sorti du périmètre", async () => {
    const {
      service,
      sendSignalementUpdateEmail,
      create,
      recipientIdsForApplication,
    } = makeService();
    recipientIdsForApplication.mockResolvedValue([]);
    await service.notifyUserOnStatusChange(true, report as never);
    expect(recipientIdsForApplication).toHaveBeenCalledWith(
      [report.notifier],
      report.applicationId,
    );
    expect(sendSignalementUpdateEmail).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("ne notifie pas quand le statut ne l'exige pas", async () => {
    const { service, sendSignalementUpdateEmail, create } = makeService();

    await service.notifyUserOnStatusChange(true, {
      ...report,
      status: ReportStatus.in_pending,
    } as never);

    expect(sendSignalementUpdateEmail).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});

it("notifie une prise en compte globale malgré un rejet email non Error", async () => {
  const { service, sendSignalementUpdateEmail, create } = makeService();
  sendSignalementUpdateEmail.mockRejectedValue("smtp indisponible");
  await service.notifyUserOnStatusChange(true, {
    ...report,
    status: ReportStatus.in_progress,
    application: null,
    applicationId: null,
  } as never);
  expect(create).toHaveBeenCalledWith(
    "notifier-1",
    NotificationType.report_status_changed,
    "Votre signalement a été pris en compte.",
    expect.objectContaining({
      applicationId: undefined,
      emailLogId: undefined,
    }),
  );
});

it("affiche le libellé complet lorsque l'application n'a pas de sigle", async () => {
  const { service, create } = makeService();
  await service.notifyUserOnStatusChange(true, {
    ...report,
    application: { shortName: null, label: "Application complète" },
  } as never);
  expect(create).toHaveBeenCalledWith(
    "notifier-1",
    NotificationType.report_status_changed,
    "Votre signalement sur Application complète a été traité.",
    expect.any(Object),
  );
});

it.each([
  { application: null, applicationId: null, suffix: "" },
  {
    application: { shortName: null, label: "Application complète" },
    applicationId: "app-1",
    suffix: " sur Application complète",
  },
  {
    application: report.application,
    applicationId: "app-1",
    suffix: " sur APP",
  },
])(
  "prévient les gestionnaires sans renvoyer le signalement à son déclarant : $suffix",
  async ({ application, applicationId, suffix }) => {
    const findUsersWithReportManagePermission = jest
      .fn()
      .mockResolvedValue([report.notifierId, "manager"]);
    const createForUsers = jest.fn().mockResolvedValue(undefined);
    const service = new UserNotificationService(
      {} as EmailService,
      {
        findUsersWithReportManagePermission,
        createForUsers,
      } as unknown as NotificationService,
    );
    await service.notifyManagersOnReportCreated({
      ...report,
      application,
      applicationId,
    } as never);
    expect(findUsersWithReportManagePermission).toHaveBeenCalledWith(
      applicationId ?? undefined,
    );
    expect(createForUsers).toHaveBeenCalledWith(
      ["manager"],
      NotificationType.report_created,
      `Nouveau signalement${suffix}.`,
      expect.objectContaining({ applicationId: applicationId ?? undefined }),
    );
  },
);
