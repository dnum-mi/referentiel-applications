import type { UserFakerReturnType } from "./fakers/user.faker";
import { Roles } from "@prisma/client";
import request from "supertest";
import { OrganizationFaker } from "./fakers/organization.faker";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Types de rôles fonctionnels — consultation et création (#3474, #3475)", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  const suffix = Date.now();

  const createdRoleIds: string[] = [];
  const createdActorTypeIds: string[] = [];

  let visitor: UserFakerReturnType;
  let reader: UserFakerReturnType;
  let contributor: UserFakerReturnType;
  let scopedAdmin: UserFakerReturnType;
  let globalAdmin: UserFakerReturnType;

  let VISITOR_TOKEN: string;
  let READER_TOKEN: string;
  let CONTRIBUTOR_TOKEN: string;
  let SCOPED_ADMIN_TOKEN: string;
  let GLOBAL_ADMIN_TOKEN: string;

  beforeAll(async () => {
    const scopeOrg = await OrganizationFaker.create({
      path: `E2E/ROLETYPE/DTNUM-${suffix}`,
    });

    visitor = await UserFaker.create({ role: Roles.VISITOR });
    reader = await UserFaker.create({ role: Roles.READER });
    contributor = await UserFaker.create({ role: Roles.CONTRIBUTOR });
    scopedAdmin = await UserFaker.create({ role: Roles.ADMIN });
    await scopedAdmin.update({
      scopeOrganization: { connect: { id: scopeOrg.id } },
    });
    globalAdmin = await UserFaker.create({ role: Roles.ADMIN });

    VISITOR_TOKEN = await getToken(visitor);
    READER_TOKEN = await getToken(reader);
    CONTRIBUTOR_TOKEN = await getToken(contributor);
    SCOPED_ADMIN_TOKEN = await getToken(scopedAdmin);
    GLOBAL_ADMIN_TOKEN = await getToken(globalAdmin);
  });

  afterAll(async () => {
    if (createdActorTypeIds.length > 0) {
      await prisma.actorType.deleteMany({
        where: { id: { in: createdActorTypeIds } },
      });
    }
    if (createdRoleIds.length > 0) {
      await prisma.roleType.deleteMany({
        where: { id: { in: createdRoleIds } },
      });
    }
  });

  it("refuse l'accès (403) aux profils non habilités (visiteur, lecteur, contributeur, administrateur scopé)", async () => {
    for (const token of [
      VISITOR_TOKEN,
      READER_TOKEN,
      CONTRIBUTOR_TOKEN,
      SCOPED_ADMIN_TOKEN,
    ]) {
      await request(app().getHttpServer())
        .get("/role-types")
        .set("Authorization", `Bearer ${token}`)
        .expect(403);

      await request(app().getHttpServer())
        .get("/role-types/00000000-0000-0000-0000-000000000000")
        .set("Authorization", `Bearer ${token}`)
        .expect(403);

      await request(app().getHttpServer())
        .post("/role-types")
        .set("Authorization", `Bearer ${token}`)
        .send({ code: `DENIED_${suffix}`, label: "Interdit" })
        .expect(403);
    }
  });

  it("permet à un administrateur global de créer un rôle initialisé sans droit et refuse les codes en doublon (API et index PostgreSQL insensible à la casse)", async () => {
    const code = `CREATE_${suffix}`;
    const createRes = await request(app().getHttpServer())
      .post("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .send({
        code: ` ${code} `,
        label: " Rôle créé via API ",
      })
      .expect(201);

    createdRoleIds.push(createRes.body.id);
    expect(createRes.body).toMatchObject({
      code,
      label: "Rôle créé via API",
      description: null,
      isSystem: false,
      actorTypesCount: 0,
      actorTypes: [],
    });
    expect(
      Object.values(createRes.body.permissions).every((v) => v === false),
    ).toBe(true);
    expect(createRes.body.permissions).not.toHaveProperty("AppWritePriority");
    expect(createRes.body.permissions).not.toHaveProperty("roleTypeId");

    // Doublon insensible à la casse via API -> 409 Conflict
    const conflictRes = await request(app().getHttpServer())
      .post("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .send({
        code: code.toLowerCase(),
        label: "Doublon",
      })
      .expect(409);

    expect(conflictRes.body).toMatchObject({
      code: "DUPLICATE_ROLE_TYPE_CODE",
    });

    // Contrainte unique fonctionnelle PostgreSQL `RoleType_code_lower_idx` en cas d'écriture directe / concurrente
    await expect(
      prisma.roleType.create({
        data: { code: code.toLowerCase(), label: "Doublon SQL" },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("affiche dans la liste et dans le détail les permissions et le nombre de types d'acteurs associés (0 et 2)", async () => {
    const freeCode = `FREE_${suffix}`;
    const sharedCode = `SSI_${suffix}`;

    const freeRes = await request(app().getHttpServer())
      .post("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .send({
        code: freeCode,
        label: "Rôle libre sans type d'acteur",
      })
      .expect(201);
    const freeRoleId: string = freeRes.body.id;
    createdRoleIds.push(freeRoleId);

    const sharedRes = await request(app().getHttpServer())
      .post("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .send({
        code: sharedCode,
        label: "Sécurité des SI",
        description: "Rôle partagé entre RSI et ALS",
      })
      .expect(201);
    const sharedRoleId: string = sharedRes.body.id;
    createdRoleIds.push(sharedRoleId);

    const [rsi, als] = await Promise.all([
      prisma.actorType.create({
        data: {
          code: `RSI_${suffix}`.slice(0, 45),
          label: "Responsable Sécurité SI",
          roleTypeId: sharedRoleId,
        },
      }),
      prisma.actorType.create({
        data: {
          code: `ALS_${suffix}`.slice(0, 45),
          label: "Animateur Local Sécurité",
          roleTypeId: sharedRoleId,
        },
      }),
    ]);
    createdActorTypeIds.push(rsi.id, als.id);

    await prisma.rolePermissions.update({
      where: { roleTypeId: sharedRoleId },
      data: {
        AppRead: true,
        ComplianceRead: true,
        ComplianceWrite: true,
        MetadataRead: true,
      },
    });

    const listRes = await request(app().getHttpServer())
      .get("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    const freeSummary = listRes.body.find(
      (r: { id: string }) => r.id === freeRoleId,
    );
    const sharedSummary = listRes.body.find(
      (r: { id: string }) => r.id === sharedRoleId,
    );

    expect(freeSummary).toEqual({
      id: freeRoleId,
      code: freeCode,
      label: "Rôle libre sans type d'acteur",
      description: null,
      isSystem: false,
      actorTypesCount: 0,
    });
    expect(sharedSummary).toEqual({
      id: sharedRoleId,
      code: sharedCode,
      label: "Sécurité des SI",
      description: "Rôle partagé entre RSI et ALS",
      isSystem: false,
      actorTypesCount: 2,
    });

    const detailRes = await request(app().getHttpServer())
      .get(`/role-types/${sharedRoleId}`)
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(detailRes.body).toMatchObject({
      id: sharedRoleId,
      code: sharedCode,
      label: "Sécurité des SI",
      description: "Rôle partagé entre RSI et ALS",
      actorTypesCount: 2,
      permissions: {
        AppRead: true,
        AppWrite: false,
        ComplianceRead: true,
        ComplianceWrite: true,
        MetadataRead: true,
        HostingRead: false,
      },
    });
    expect(
      detailRes.body.actorTypes.map((at: { label: string }) => at.label),
    ).toEqual(["Animateur Local Sécurité", "Responsable Sécurité SI"]);

    // Contrainte d'intégrité référentielle ON DELETE RESTRICT tant que des ActorType y sont rattachés
    await expect(
      prisma.roleType.delete({ where: { id: sharedRoleId } }),
    ).rejects.toThrow();

    await request(app().getHttpServer())
      .get("/role-types/00000000-0000-0000-0000-000000000000")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(404);
  });
});
