import { Permission, Roles, UserType } from "@prisma/client";
import { UserService } from "./user.service";
import { Requestor } from "./entities/user.entity";
import { DELEGATED_AUTH } from "src/permissions/delegated-auth";
import {
  getFullNameFromMaia,
  getOrganizationPathFromMaia,
} from "./utils/maia.tools";

jest.mock("./utils/maia.tools");

function setup() {
  const row = {
    id: "user",
    email: "user@example.org",
    role: Roles.READER,
    organizationId: null,
    organization: null,
    additionalPermissions: [],
    lastPermissionChangedById: null,
    lastPermissionChangedByImpersonatorId: null,
  };
  const user = {
    findUnique: jest.fn().mockResolvedValue(row),
    update: jest.fn().mockResolvedValue(row),
    findMany: jest.fn().mockResolvedValue([]),
    paginate: jest.fn().mockResolvedValue({ results: [], total: 0 }),
    create: jest.fn(),
  };
  const email = {
    sendUserPermissionsChangedNotification: jest.fn(),
    sendUserOrganizationChangedNotification: jest.fn(),
    sendUserBlockedNotification: jest.fn(),
    sendUserUnblockedNotification: jest.fn(),
  };
  const notification = { create: jest.fn() };
  const scope = { assertCanUpdate: jest.fn(), assertCanBlock: jest.fn() };
  const references = { findOrganizationByMaiaRef: jest.fn() };
  const service = new UserService(
    { user } as never,
    { log: jest.fn() } as never,
    references as never,
    scope as never,
    { log: jest.fn(), warn: jest.fn(), error: jest.fn() } as never,
    email as never,
    notification as never,
  );
  const requestor = {
    id: "admin",
    email: "",
    role: Roles.ADMIN,
    additionalPermissions: [],
  } as Requestor;
  return { service, row, user, email, notification, references, requestor };
}

afterEach(() => jest.restoreAllMocks());

it("ne notifie aucun changement de droits lorsque le rôle et les permissions sont inchangés", async () => {
  const { service, row, requestor, email, notification } = setup();
  await service.update(
    row.id,
    {
      role: row.role,
      organizationId: null,
      scopeOrganizationId: null,
      additionalPermissions: [],
    },
    requestor,
  );
  expect(email.sendUserPermissionsChangedNotification).not.toHaveBeenCalled();
  expect(notification.create).not.toHaveBeenCalled();
});

it("décrit seulement les permissions lorsque le rôle reste identique", async () => {
  const { service, row, user, requestor, notification } = setup();
  user.update.mockResolvedValue({
    ...row,
    additionalPermissions: [Permission.DataExport],
  });
  await service.update(
    row.id,
    {
      role: row.role,
      organizationId: null,
      scopeOrganizationId: null,
      additionalPermissions: [Permission.DataExport],
    },
    requestor,
  );
  expect(notification.create).toHaveBeenCalledWith(
    row.id,
    expect.any(String),
    "Vos droits d'accès ont été modifiés (permissions supplémentaires : Exporter les données).",
    expect.any(Object),
  );
});

it("refuse l'impersonation depuis un compte de service ou une session déléguée", async () => {
  const { service, requestor, user } = setup();
  const delegated = {
    ...requestor,
    [DELEGATED_AUTH]: { human: requestor, service: requestor },
  } as Requestor;
  for (const principal of [{ ...requestor, type: UserType.bot }, delegated]) {
    await expect(
      service.startImpersonation(principal, "target"),
    ).rejects.toThrow("Impersonation requires a direct human login.");
  }
  expect(user.findUnique).not.toHaveBeenCalled();
});

it("propage une panne inattendue avant la création du compte", async () => {
  const { service, user } = setup();
  const error = new Error("runtime unavailable");
  jest.mocked(getOrganizationPathFromMaia).mockRejectedValueOnce(error);
  await expect(service.createUser("user@example.org")).rejects.toBe(error);
  expect(user.create).not.toHaveBeenCalled();
});

it("journalise le premier rôle lorsqu'un compte est apparu entre lecture et mise à jour", async () => {
  const { service, user, notification, email, requestor } = setup();
  user.findUnique.mockResolvedValue(null);
  await service.update(
    "user",
    { organizationId: null, scopeOrganizationId: null },
    requestor,
  );
  expect(user.update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ additionalPermissions: [] }),
    }),
  );
  expect(notification.create).toHaveBeenCalledWith(
    "user",
    expect.any(String),
    expect.stringContaining("Non renseigné → Lecture totale"),
    expect.any(Object),
  );
  expect(email.sendUserPermissionsChangedNotification).toHaveBeenCalledWith(
    expect.objectContaining({ changedByEmail: "" }),
  );
});

it.each(["block", "unblock"] as const)(
  "%s conserve une notification sans adresse du compte",
  async (action) => {
    const { service, user, row, email, notification, requestor } = setup();
    user.update.mockResolvedValue({ ...row, email: "" });
    await service[action](row.id, requestor);
    expect(email.sendUserBlockedNotification).not.toHaveBeenCalled();
    expect(email.sendUserUnblockedNotification).not.toHaveBeenCalled();
    expect(notification.create).toHaveBeenCalledWith(
      row.id,
      expect.any(String),
      action === "block"
        ? "Votre compte a été bloqué."
        : "Votre compte a été débloqué.",
      { emailLogId: undefined },
    );
  },
);

it("enregistre des documents Grist dédupliqués et l'origine HTTPS de l'instance", async () => {
  const { service, user } = setup();
  await service.updateOwnPreferences("user", {
    gristDocIds: ["abcdef", "abcdef", "ghijkl"],
    gristUrl: "https://grist.example.org/doc/abcdef",
  });
  expect(user.update).toHaveBeenCalledWith({
    where: { id: "user" },
    data: expect.objectContaining({
      gristDocIds: ["abcdef", "ghijkl"],
      gristUrl: "https://grist.example.org",
    }),
  });
});

it("trie par date de changement des droits avec les valeurs nulles en dernier", async () => {
  const { service, user, requestor } = setup();
  await service.findAll(
    { type: ["human"], sortBy: "lastPermissionChangeAt", order: "desc" },
    requestor,
  );
  expect(user.paginate).toHaveBeenCalledWith(
    expect.objectContaining({
      orderBy: { lastPermissionChangeAt: { sort: "desc", nulls: "last" } },
    }),
  );
  await service.findAll({ type: ["human"], sortBy: "organisation" }, requestor);
  expect(user.paginate).toHaveBeenLastCalledWith(
    expect.objectContaining({ orderBy: { organization: { path: "asc" } } }),
  );
});

it("tolère la suppression des auteurs de changements de permissions", async () => {
  const { service, user, row, requestor } = setup();
  user.paginate.mockResolvedValue({
    results: [
      {
        ...row,
        lastPermissionChangedById: "deleted",
        lastPermissionChangedByImpersonatorId: "deleted-admin",
      },
    ],
    total: 1,
  });
  const result = await service.findAll({ type: ["human"] }, requestor);
  expect(result.results[0]).toMatchObject({
    lastPermissionChangedByEmail: null,
    lastPermissionChangedByImpersonatorEmail: null,
  });
});

it("retourne une absence MAIA sans créer d'organisation pour un contact externe", async () => {
  const { service, references } = setup();
  jest.mocked(getOrganizationPathFromMaia).mockResolvedValueOnce(null);
  jest
    .mocked(getFullNameFromMaia)
    .mockResolvedValueOnce({ firstName: "", lastName: "", fullName: "" });
  await expect(
    service.syncOrganizationFromMaiaByEmail("external@example.org"),
  ).resolves.toEqual({
    organizationId: null,
    organizationPath: null,
    firstName: "",
    lastName: "",
    fullName: "",
  });
  expect(references.findOrganizationByMaiaRef).not.toHaveBeenCalled();
});

it("peut resynchroniser aussi les utilisateurs dont l'organisation est déjà renseignée", async () => {
  const { service, user } = setup();
  await expect(
    service.syncOrganizationsFromMaia({ onlyMissing: false }),
  ).resolves.toEqual({ processed: 0, synced: 0, notFound: 0, failed: 0 });
  expect(user.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: undefined }),
  );
});
