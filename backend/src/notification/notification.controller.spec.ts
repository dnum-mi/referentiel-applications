import { NotificationController } from "./notification.controller";
import type { NotificationService } from "./notification.service";
import type { Requestor } from "src/user/entities/user.entity";

it("limite les accès au mail et aux suppressions à l'utilisateur connecté", async () => {
  const methods = {
    findEmailForNotification: jest
      .fn()
      .mockResolvedValue({ subject: "Rappel" }),
    delete: jest.fn(),
    deleteMany: jest.fn(),
  };
  const controller = new NotificationController(
    methods as unknown as NotificationService,
  );
  const user = { id: "u" } as Requestor;
  await expect(controller.findEmail(user, "n1")).resolves.toEqual({
    subject: "Rappel",
  });
  await controller.deleteMany(user, { ids: ["n1", "n2"] });
  await controller.delete(user, "n3");
  expect(methods.findEmailForNotification).toHaveBeenCalledWith(user, "n1");
  expect(methods.deleteMany).toHaveBeenCalledWith(user, ["n1", "n2"]);
  expect(methods.delete).toHaveBeenCalledWith(user, "n3");
});
