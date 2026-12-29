import { Permission, Roles } from "@prisma/client";
import * as ExcelJS from "exceljs";
import { JSDOM } from "jsdom";
import { ApplicationSearchService } from "src/applications/search/application-search.service";
import request from "supertest";
import { ApplicationFaker } from "./fakers/application.faker";
import { OrganizationFaker } from "./fakers/organization.faker";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("US-22 — Mes applications (#3648)", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  const prefix = `us22${Date.now()}`;
  const ids: Record<string, string> = {};
  const query = {
    search: prefix,
    myApplications: true,
    sortBy: "label",
    order: "asc",
  };
  const criteria = {
    q: `factures${prefix}`,
    currentStatus__in: "under_construction",
  };
  let scoped: string;
  let scopedGroup: string;
  let globalAdmin: string;
  let reader: string;

  beforeAll(async () => {
    const [scope, child, neighbor, outside] = await Promise.all(
      ["TUTU", "TUTU/FILLE", "TUTU2", "AUTRE"].map((branch) =>
        OrganizationFaker.create({ path: `${prefix}/TOTO/${branch}` }),
      ),
    );
    const admin = await UserFaker.create({
      role: Roles.ADMIN,
      additionalPermissions: [Permission.BetaFeatures],
    });
    await admin.update({
      organization: { connect: { id: outside.id } },
      scopeOrganization: { connect: { id: scope.id } },
    });
    const groupAdmin = await UserFaker.create({ role: Roles.ADMIN });
    await groupAdmin.update({
      organization: { connect: { id: neighbor.id } },
      scopeOrganization: { connect: { id: scope.id } },
    });
    scopedGroup = getToken(groupAdmin);
    const owner = await UserFaker.create({ role: Roles.ADMIN });
    const user = await UserFaker.create({ role: Roles.READER });
    await user.update({ organization: { connect: { id: child.id } } });
    scoped = getToken(admin);
    globalAdmin = getToken(owner);
    reader = getToken(user);

    for (const letter of "ABCDEF") {
      const { id } = await ApplicationFaker.create(owner);
      ids[letter] = id;
      await prisma.application.update({
        where: { id },
        data: {
          label: `${prefix} ${letter}`,
          description: letter === "C" ? "Budget" : criteria.q,
          currentStatus:
            letter === "B" ? { update: { status: "poc" } } : undefined,
          technicalDebtInfo: {
            create: {
              millesime: 2026,
              technicalMaturity: 2,
              businessMaturity: 3,
              costContainment: 4,
            },
          },
        },
      });
    }
    await prisma.actor.createMany({
      data: [
        { applicationId: ids.A, organizationId: scope.id, email: admin.email },
        { applicationId: ids.A, email: user.email },
        { applicationId: ids.B, organizationId: scope.id, isGroup: false },
        { applicationId: ids.C, organizationId: child.id, isGroup: true },
        { applicationId: ids.E, organizationId: neighbor.id, isGroup: true },
        {
          applicationId: ids.F,
          organizationId: outside.id,
          email: admin.email,
        },
      ],
    });
    await prisma.businessDivision.create({
      data: {
        label: prefix,
        organizations: { connect: { id: scope.id } },
        applications: { connect: { id: ids.D } },
      },
    });
    await prisma.relation.createMany({
      data: [
        {
          applicationSourceId: ids.A,
          applicationTargetId: ids.D,
          type: "is_part_of",
        },
        {
          applicationSourceId: ids.D,
          applicationTargetId: ids.F,
          type: "is_part_of",
        },
        {
          applicationSourceId: ids.E,
          applicationTargetId: ids.A,
          type: "is_part_of",
        },
      ],
    });
    await app().get(ApplicationSearchService).refreshIndex();
  });

  function get(path: string, token: string, filters = {}) {
    return request(app().getHttpServer())
      .get(path)
      .set("Authorization", `Bearer ${token}`)
      .query({ ...query, ...filters })
      .expect(200);
  }

  async function list(token: string, filters = {}) {
    const { body } = await get("/applications", token, filters);
    return { total: body.total, ids: body.results.map(({ id }) => id) };
  }

  it("réunit A à D et l’affectation personnelle F sans doublon, puis rétablit les six fiches", async () => {
    const catalogue = { total: 6, ids: Object.values(ids) };
    expect(await list(scoped, { myApplications: undefined })).toEqual(
      catalogue,
    );
    expect(await list(scoped)).toEqual({
      total: 5,
      ids: [ids.A, ids.B, ids.C, ids.D, ids.F],
    });
    expect(await list(scoped, { myApplications: false })).toEqual(catalogue);
  });

  it("inclut une affectation de groupe hors périmètre sans inclure les autres fiches", async () => {
    expect(await list(scopedGroup)).toEqual({
      total: 5,
      ids: [ids.A, ids.B, ids.C, ids.D, ids.E],
    });
  });

  it.each(["E", "F"])(
    "ne donne pas de droit de modification hors périmètre sur %s",
    async (letter) => {
      const response = await request(app().getHttpServer())
        .get(`/applications/${ids[letter]}/my-perms`)
        .set("Authorization", `Bearer ${scoped}`)
        .expect(200);
      expect(response.body).not.toContain(Permission.AppWrite);
    },
  );

  it("inclut les six applications pour l’administrateur global sans affectation", async () => {
    expect(await list(globalAdmin)).toEqual({
      total: 6,
      ids: Object.values(ids),
    });
  });

  it("limite le lecteur à ses affectations individuelle et de groupe", async () => {
    expect(await list(reader)).toEqual({ total: 2, ids: [ids.A, ids.C] });
  });

  it("retrouve D par sa relation avec la fiche F où l’administrateur est acteur", async () => {
    const relation = { is_part_of: "INCLUDE", relationAppId: ids.F };
    expect(await list(scoped, relation)).toEqual({ total: 1, ids: [ids.D] });
    expect(await list(globalAdmin, relation)).toEqual({
      total: 1,
      ids: [ids.D],
    });
  });

  it("conserve le statut et le texte à la désactivation pour le lecteur et l’administrateur local", async () => {
    const disabled = { ...criteria, myApplications: false };
    expect(await list(reader, criteria)).toEqual({ total: 1, ids: [ids.A] });
    expect(await list(scoped, criteria)).toEqual({
      total: 3,
      ids: [ids.A, ids.D, ids.F],
    });
    for (const token of [reader, scoped]) {
      expect(await list(token, disabled)).toEqual({
        total: 4,
        ids: [ids.A, ids.D, ids.E, ids.F],
      });
    }
  });

  it.each([true, false])(
    "aligne la liste, le compteur et les exports Excel et HTML (myApplications=%s)",
    async (myApplications) => {
      const filters = { ...criteria, myApplications };
      const page = { ...filters, page: 1, pageSize: 1 };
      const all = await list(scoped, filters);
      const expected = myApplications
        ? [ids.A, ids.D, ids.F]
        : [ids.A, ids.D, ids.E, ids.F];
      expect(all).toEqual({ total: expected.length, ids: expected });
      expect(await list(scoped, page)).toEqual({
        total: expected.length,
        ids: [ids.D],
      });

      const excel = await get("/applications/export/excel", scoped, page)
        .buffer(true)
        .parse((res, callback) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => callback(null, Buffer.concat(chunks)));
        });
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(excel.body as ArrayBuffer);
      expect(workbook.worksheets[0].getColumn(1).values.slice(2)).toEqual(
        all.ids,
      );
      expect(
        workbook
          .getWorksheet("Relations sortantes")!
          .getColumn(4)
          .values.slice(2),
      ).toEqual(myApplications ? [ids.D, ids.F] : [ids.D, ids.F, ids.A]);
      expect(
        workbook
          .getWorksheet("Relations entrantes")!
          .getColumn(4)
          .values.slice(2),
      ).toEqual(myApplications ? [ids.A, ids.D] : [ids.E, ids.A, ids.D]);

      const html = await get("/applications/export/html", scoped, page);
      if (myApplications) {
        expect(html.text).not.toContain(ids.E);
      }
      const document = new JSDOM(html.text).window.document;
      const cells = document.querySelectorAll(
        "#section-1 tbody tr:first-child td",
      );
      expect(Array.from(cells, (cell) => cell.textContent)).toEqual(all.ids);
    },
  );

  it.each([true, false])(
    "conserve les mêmes fiches dans TIME (myApplications=%s)",
    async (myApplications) => {
      for (const token of [scoped, globalAdmin, reader]) {
        const { body } = await get("/technical-debts", token, {
          millesime: 2026,
          myApplications,
        });
        expect(body.map(({ id }) => id)).toEqual(
          (await list(token, { myApplications })).ids,
        );
      }
    },
  );
});
