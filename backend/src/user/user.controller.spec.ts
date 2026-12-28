import type { Requestor } from "./entities/user.entity";
import { UserController } from "./user.controller";
import { UserService } from "./user.service";
import type { ContactAdminService } from "src/common/service/contact-admin.service";
import type { PrismaService } from "src/prisma/prisma.service";
import { Roles } from "@prisma/client";

it("préserve les droits effectifs de la session lors d'un changement de préférences", async () => {
  const updated = {
    emailNotificationsEnabled: false,
    gristDocIds: ["abcdef"],
    gristUrl: "https://grist.example.org",
    role: Roles.ADMIN,
    gristApiKey: "encrypted",
  };
  const updateOwnPreferences = jest.fn().mockResolvedValue(updated);
  const getCurrentUser = jest.fn((user: Requestor) => ({
    ...user,
    hasGristApiKey: true,
  }));
  const controller = new UserController(
    { updateOwnPreferences, getCurrentUser } as unknown as UserService,
    undefined,
    undefined,
    undefined,
  );
  const user = {
    id: "user",
    role: Roles.VISITOR,
    permissions: [],
    additionalPermissions: [],
  } as Requestor;
  const preferences = { emailNotificationsEnabled: false };
  await expect(controller.updateMe(user, preferences)).resolves.toEqual({
    ...user,
    emailNotificationsEnabled: false,
    gristDocIds: ["abcdef"],
    gristUrl: "https://grist.example.org",
    hasGristApiKey: true,
  });
  expect(updateOwnPreferences).toHaveBeenCalledWith(user.id, preferences);
  expect(getCurrentUser).toHaveBeenCalledWith(
    expect.objectContaining({ id: user.id, role: user.role }),
  );
});

it("ajoute puis retire uniquement l'application suivie en conservant l'identité et les droits", async () => {
  const update = jest
    .fn()
    .mockResolvedValueOnce({ followedApplications: [{ id: "app" }] })
    .mockResolvedValueOnce({ followedApplications: [] });
  const service = new UserService(
    { user: { update } } as unknown as PrismaService,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  );
  const resolveByOrganizationPaths = jest
    .fn()
    .mockResolvedValue({ emails: [] });
  const controller = new UserController(service, undefined, undefined, {
    resolveByOrganizationPaths,
  } as unknown as ContactAdminService);
  const user = { id: "u", organization: { path: "ORG" } } as Requestor;
  await controller.getMyContactAdmin(user);
  expect(resolveByOrganizationPaths).toHaveBeenCalledWith(["ORG"], {
    excludeUserId: "u",
  });
  await controller.getMyContactAdmin({ ...user, organization: null });
  expect(resolveByOrganizationPaths).toHaveBeenLastCalledWith([], {
    excludeUserId: "u",
  });
  await expect(controller.subscribe(user, "app")).resolves.toEqual({
    ...user,
    followedApplications: [{ id: "app" }],
  });
  await expect(controller.unsubscribe(user, "app")).resolves.toEqual({
    ...user,
    followedApplications: [],
  });
  for (const [index, action] of ["connect", "disconnect"].entries()) {
    expect(update).toHaveBeenNthCalledWith(
      index + 1,
      expect.objectContaining({
        where: { id: "u" },
        data: { followedApplications: { [action]: { id: "app" } } },
      }),
    );
  }
});
