import { Prisma } from "@prisma/client";
import { ActorTransferService } from "./actor-transfer.service";

it("signale le conflit concurrent sans déclencher de notifications et préserve les autres erreurs", async () => {
  const $transaction = jest.fn();
  const afterTransfer = jest.fn();
  const service = new ActorTransferService(
    { $transaction } as never,
    {} as never,
    { afterTransfer } as never,
  );
  const confirm = () =>
    service.confirm(
      "source",
      { targetTypeId: "target", deleteSource: false, revision: "preview" },
      "admin",
    );
  $transaction.mockRejectedValueOnce(
    new Prisma.PrismaClientKnownRequestError("Concurrent write", {
      code: "P2034",
      clientVersion: "test",
    }),
  );
  await expect(confirm()).rejects.toMatchObject({ status: 409 });
  const failure = new Error("Write failed");
  $transaction.mockRejectedValueOnce(failure);
  await expect(confirm()).rejects.toBe(failure);
  expect(afterTransfer).not.toHaveBeenCalled();
});
