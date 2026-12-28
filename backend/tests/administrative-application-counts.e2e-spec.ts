import { Roles } from "@prisma/client";
import request from "supertest";
import { ApplicationFaker } from "./fakers/application.faker";
import { OrganizationFaker } from "./fakers/organization.faker";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Compteurs des référentiels pour un administrateur de périmètre", () => {
  const app = setupTestSuite();
  const prefix = `scope-count-${Date.now()}-`;
  const first = `${prefix}a`;
  const last = `${prefix}z`;
  let globalToken: string;
  let scopedToken: string;

  beforeAll(async () => {
    const prisma = getPrismaClient();
    const admin = await UserFaker.create({ role: Roles.ADMIN });
    const scopedAdmin = await UserFaker.create({ role: Roles.ADMIN });
    const scope = await OrganizationFaker.create({ path: prefix });
    const outside = await OrganizationFaker.create({
      path: `${prefix}outside`,
    });
    await scopedAdmin.update({
      scopeOrganization: { connect: { id: scope.id } },
    });
    globalToken = await getToken(admin);
    scopedToken = await getToken(scopedAdmin);

    const visible = await ApplicationFaker.create(admin);
    const hidden = await ApplicationFaker.create(admin);
    const anotherHidden = await ApplicationFaker.create(admin);
    await prisma.actor.create({
      data: { applicationId: visible.id, organizationId: scope.id },
    });

    await prisma.tag.create({
      data: { name: first, applications: { connect: { id: visible.id } } },
    });
    await prisma.tag.create({
      data: {
        name: last,
        applications: {
          connect: [{ id: hidden.id }, { id: anotherHidden.id }],
        },
      },
    });
    await prisma.businessDivision.create({
      data: {
        label: first,
        organizations: { connect: { id: outside.id } },
        applications: { connect: [{ id: visible.id }, { id: hidden.id }] },
      },
    });
    await prisma.businessDivision.create({
      data: { label: last, applications: { connect: { id: hidden.id } } },
    });
  });

  function list(
    path: string,
    token: string,
    query: Record<string, string | number>,
  ) {
    return request(app().getHttpServer())
      .get(path)
      .set("Authorization", `Bearer ${token}`)
      .query(query)
      .expect(200);
  }

  it("conserve tous les tags sans révéler la popularité globale par le tri ou le compteur", async () => {
    const query = { name: prefix };
    const global = await list("/tags", globalToken, query);
    expect(global.body).toMatchObject({
      total: 2,
      results: [
        { name: last, _count: { applications: 2 } },
        { name: first, _count: { applications: 1 } },
      ],
    });
    const scoped = await list("/tags", scopedToken, query);
    expect(scoped.body).toMatchObject({
      total: 2,
      results: [
        { name: first, _count: { applications: 1 } },
        { name: last, _count: { applications: 0 } },
      ],
    });
    const sorted = await list("/tags", scopedToken, {
      ...query,
      sortBy: "name",
      order: "desc",
      pageSize: 1,
    });
    expect(sorted.body).toMatchObject({
      total: 2,
      results: [{ name: last, _count: { applications: 0 } }],
    });
  });

  it("conserve les directions et les totaux d’organisations en filtrant uniquement les applications", async () => {
    const query = { label: prefix, sortBy: "label" };
    const global = await list("/business-division", globalToken, query);
    expect(global.body).toMatchObject({
      total: 2,
      results: [
        { label: first, _count: { applications: 2, organizations: 1 } },
        { label: last, _count: { applications: 1, organizations: 0 } },
      ],
    });
    const scoped = await list("/business-division", scopedToken, query);
    expect(scoped.body).toMatchObject({
      total: 2,
      results: [
        { label: first, _count: { applications: 1, organizations: 1 } },
        { label: last, _count: { applications: 0, organizations: 0 } },
      ],
    });
  });
});
