import type { PrismaService } from "../prisma/prisma.service";
import type { CheckPermissions } from "../common/service/check-permissions.service";
import type { UserNotificationService } from "./user-notification.service";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { ApplicationDto } from "../applications/dto/get-application.dto";
import { Requestor } from "../user/entities/user.entity";
import { ReportDto } from "./dto/report.dto";
import { ReportFiltersDto } from "./dto/report-filters.dto";
import { UpdateReportNotifyQuery } from "./dto/report-notify-query.dto";
import {
  ApplicationReportsController,
  ReportsController,
} from "./report.controller";
import { ReportsService } from "./report.service";

const user = Object.assign(new Requestor(), { id: "user" });
function setup() {
  const item = { id: "report", applicationId: "app", description: "Coquille" };
  const report = {
    findUnique: jest.fn().mockResolvedValue(item),
    update: jest.fn().mockResolvedValue(item),
    paginate: jest.fn().mockResolvedValue({ results: [item] }),
    delete: jest.fn().mockResolvedValue(item),
    create: jest.fn().mockResolvedValue(item),
  };
  const can = jest.fn().mockResolvedValue(true);
  const service = new ReportsService(
    { report } as unknown as PrismaService,
    { can } as unknown as CheckPermissions,
  );
  const notifications = {
    notifyManagersOnReportCreated: jest.fn(),
    notifyUserOnStatusChange: jest.fn(),
  };
  return {
    item,
    report,
    can,
    service,
    notifications,
    app: new ApplicationReportsController(
      service,
      notifications as unknown as UserNotificationService,
    ),
    global: new ReportsController(
      service,
      undefined,
      notifications as unknown as UserNotificationService,
    ),
  };
}

describe("Gestion des signalements", () => {
  it("refuse la création si le droit requis manque dans le périmètre demandé", async () => {
    const { can, report, service } = setup();
    can.mockResolvedValue(false);
    for (const appId of ["app", undefined]) {
      await expect(
        service.create({ description: "Coquille" }, user, appId),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(report.create).not.toHaveBeenCalled();
  });
  it("filtre la liste par application, déclarant et recherche", async () => {
    const { item, report, app } = setup();
    const filters = plainToInstance(ReportFiltersDto, {
      page: "2",
      limit: "3",
      all: "false",
      searchReport: "alpha",
    });
    await expect(app.findAll(filters, user, "app")).resolves.toEqual({
      results: [item],
    });
    expect(report.paginate).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 2,
        pageSize: 3,
        where: {
          AND: [
            { notifierId: { equals: user.id } },
            { applicationId: { equals: "app" } },
            {
              OR: expect.arrayContaining([
                { description: { contains: "alpha", mode: "insensitive" } },
              ]),
            },
          ],
        },
      }),
    );
  });
  it("notifie les gestionnaires à la création et respecte notify à la mise à jour", async () => {
    const { report, app, global, notifications, item } = setup();
    await expect(
      app.create(user, { description: item.description }, "app"),
    ).resolves.toEqual(item);
    expect(notifications.notifyManagersOnReportCreated).toHaveBeenCalledWith(
      item,
    );
    await expect(app.findOne(item.id, user, "app")).resolves.toEqual(item);
    await expect(
      app.update(
        item.id,
        "app",
        { status: "done" },
        plainToInstance(UpdateReportNotifyQuery, { notify: "true" }),
        user,
      ),
    ).resolves.toEqual(item);
    await expect(
      global.update(item.id, { status: "done" }, { notify: false }, user),
    ).resolves.toEqual(item);
    expect(notifications.notifyUserOnStatusChange.mock.calls).toEqual([
      [true, item],
      [false, item],
    ]);
    await expect(app.remove(item.id, "app", user)).resolves.toEqual(item);
    expect(report.delete).toHaveBeenCalledWith({
      where: { id: item.id, applicationId: "app" },
    });
    expect(
      plainToInstance(ReportDto, { application: { id: "app" } }).application,
    ).toBeInstanceOf(ApplicationDto);
  });
  it("protège les signalements invisibles ou d'une autre application", async () => {
    const { report, app, can } = setup();
    can.mockResolvedValue(false);
    report.findUnique.mockResolvedValueOnce(null);
    await expect(app.findOne("missing", user, "app")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(report.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "missing", notifierId: user.id, applicationId: "app" },
      }),
    );
    report.findUnique.mockResolvedValueOnce(null);
    await expect(app.remove("report", "other", user)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(report.findUnique).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: "report", applicationId: "other" },
      }),
    );
    expect(report.delete).not.toHaveBeenCalled();
  });
});
