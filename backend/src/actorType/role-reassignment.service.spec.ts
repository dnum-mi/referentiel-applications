import { Prisma } from "@prisma/client";
import { RoleReassignmentService } from "./role-reassignment.service";

it("signale un conflit de sérialisation et propage les autres erreurs Prisma", async () => {
  const $transaction = jest.fn();
  const service = new RoleReassignmentService({ $transaction } as never);
  const confirm = () =>
    service.confirm(
      "type",
      { roleTypeId: "role", revision: "preview" },
      "admin",
    );
  for (const code of ["P2034", "P2028"]) {
    const error = new Prisma.PrismaClientKnownRequestError("Transaction", {
      code,
      clientVersion: "test",
    });
    $transaction.mockRejectedValueOnce(error);
    if (code === "P2034")
      await expect(confirm()).rejects.toMatchObject({ status: 409 });
    else await expect(confirm()).rejects.toBe(error);
  }
});
