import { ApplicationCompliancesController } from "./compliances.controller";
import type { CompliancesService } from "./compliances.service";

it("n'annonce aucune section lors d'une création sans champs de conformité", async () => {
  const createOrUpdateByApplicationId = jest
    .fn()
    .mockResolvedValue({ applicationId: "app" });
  const controller = new ApplicationCompliancesController({
    createOrUpdateByApplicationId,
  } as unknown as CompliancesService);
  await expect(controller.create("user", {}, "app")).resolves.toEqual({
    applicationId: "app",
  });
  expect(createOrUpdateByApplicationId).toHaveBeenCalledWith(
    "app",
    {},
    expect.objectContaining({ applicationId: "app" }),
  );
  const options = createOrUpdateByApplicationId.mock.calls[0][2];
  expect(options.metadata.getColumn()).toBe("");
});
