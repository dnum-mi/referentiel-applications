import { useMditCampaigns } from "./use-mdit-campaigns";

const find = vi.hoisted(() => vi.fn());
vi.mock("@/api", () => ({ default: { mditCampaignControllerFindAll: find } }));

it("met en cache les campagnes actives et actualise l'année par défaut à la demande", async () => {
  const results = [
    { id: "current", year: 2026 },
    { id: "previous", year: 2025 },
  ];
  find.mockRejectedValueOnce(new Error("réseau")).mockResolvedValueOnce({ data: { results } }).mockResolvedValueOnce({});
  const first = useMditCampaigns();
  const second = useMditCampaigns();
  expect(first.latestYear.value).toBeUndefined();
  await expect(first.loadActiveCampaigns()).rejects.toThrow("réseau");
  await expect(first.loadActiveCampaigns()).resolves.toEqual(results);
  expect(find).toHaveBeenCalledWith({ query: { onlyActive: true, page: 0, pageSize: 100 }, throwOnError: true });
  await expect(second.loadActiveCampaigns()).resolves.toEqual(results);
  expect(find).toHaveBeenCalledTimes(2);
  expect(second.latestYear.value).toBe(2026);
  await expect(first.loadActiveCampaigns(true)).resolves.toEqual([]);
  expect(second.latestYear.value).toBeUndefined();
});
