import type { Requestor } from "./entities/user.entity";
import { UserController } from "./user.controller";
import { UserService } from "./user.service";
import type { ContactAdminService } from "src/common/service/contact-admin.service";
import type { PrismaService } from "src/prisma/prisma.service";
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
