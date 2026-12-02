import type { Requestor } from "src/user/entities/user.entity";
import { TokenController } from "./token.controller";
import type { TokenService } from "./token.service";

it("limite les jetons personnels au demandeur", async () => {
  const list = jest.fn().mockResolvedValue([{ id: "t" }]);
  const requestor = { id: "u" } as Requestor;
  await expect(
    new TokenController({ list } as unknown as TokenService).findPersonal(
      requestor,
    ),
  ).resolves.toEqual([{ id: "t" }]);
  expect(list).toHaveBeenCalledWith({ requestor });
});
