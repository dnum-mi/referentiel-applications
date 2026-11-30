import { QualityCampaignCronService } from "./quality-campaign-cron.service";
describe("Envoi programmé des campagnes", () => {
  function setup(enabled: boolean) {
    const findMany = jest.fn().mockResolvedValue([]);
    const sendCampaign = jest.fn();
    const cron = new QualityCampaignCronService(
      { qualityCampaign: { findMany } } as never,
      { sendCampaign } as never,
      { get: () => enabled } as never,
    );
    return { cron, sendCampaign, findMany };
  }
  it("n'interroge pas la base quand les tâches planifiées sont désactivées", async () => {
    const { cron, findMany } = setup(false);
    await cron.onApplicationBootstrap();
    await cron.handleDailyCron();
    expect(findMany).not.toHaveBeenCalled();
  });
  it("cherche les échéances au démarrage et continue après un échec individuel", async () => {
    const { cron, findMany, sendCampaign } = setup(true);
    await cron.onApplicationBootstrap();
    expect(findMany).toHaveBeenCalledWith({
      where: { sentAt: null, startDate: { lte: expect.any(Date) } },
      select: { id: true, name: true },
    });
    findMany.mockResolvedValue([
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ]);
    sendCampaign
      .mockRejectedValueOnce(new Error("indisponible"))
      .mockResolvedValueOnce({});
    await cron.handleDailyCron();
    expect(sendCampaign.mock.calls).toEqual([["a"], ["b"]]);
  });
});
