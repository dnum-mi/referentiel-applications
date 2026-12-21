import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { defineComponent, h, KeepAlive } from "vue";
import type { Application } from "@/models/Application";
import QualityTab from "./QualityTab.vue";

enableAutoUnmount(afterEach);
const { summary, campaigns, notify } = vi.hoisted(() => ({ summary: vi.fn(), campaigns: vi.fn(), notify: vi.fn() }));
vi.mock("@/api/index", () => ({
  default: {
    applicationControllerGetQualitySummary: summary,
    applicationControllerGetQualityCampaignActions: campaigns,
  },
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: notify }) }));
function render(quality: number | null) {
  const application = { id: "app", quality } as Application;
  return mount(defineComponent({ setup: () => () => h(KeepAlive, null, { default: () => h(QualityTab, { application }) }) }), {
    global: {
      stubs: {
        AppLoader: true,
        DsfrBadge: true,
        VIcon: true,
        RouterLink: RouterLinkStub,
        DsfrHighlight: { template: "<div><slot/></div>" },
      },
    },
  });
}
function criteria(done: boolean, optional: boolean | null) {
  return {
    hasDescription: done,
    hasHosting: done,
    hasSnapvisu: done,
    actors: { MOE: done, MOA: done, HEB: done, REP: done, TMA: done },
    compliances: { DIMA: done, PDMA: done, RGAA: done, HOMOLOGATION: done, DSFR: optional, RGPD: optional },
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  campaigns.mockResolvedValue({ data: [] });
});
it.each([
  { quality: 100, done: true, optional: true, dsfr: "oui", rgpd: "oui" },
  { quality: 0, done: false, optional: false, dsfr: "non implémenté", rgpd: "non réalisée" },
  { quality: null, done: false, optional: null, dsfr: "non configuré", rgpd: "non configuré" },
])("traduit les critères, les acteurs et le score $quality", async ({ quality, done, optional, dsfr, rgpd }) => {
  summary.mockResolvedValue({ data: criteria(done, optional) });
  const w = render(quality);
  await w.vm.$nextTick();
  expect(w.find('[data-testid="quality-loader"]').exists()).toBe(true);
  await flushPromises();
  expect(summary).toHaveBeenCalledWith({ path: { applicationId: "app" } });
  expect(w.get('[data-testid="quality-dsfr"]').text()).toContain(dsfr);
  expect(w.get('[data-testid="quality-rgpd"]').text()).toContain(rgpd);
  expect(w.get('[data-testid="quality-general"]').text()).toContain(done ? "oui" : "non");
  expect(w.get('[data-testid="quality-actors"]').text()).toContain(done ? "oui" : "non");
  expect(w.find('[data-testid="quality-next-actions-complete"]').exists()).toBe(done);
  expect(w.find('[role="progressbar"]').exists()).toBe(quality !== null);
  if (quality === null) return;
  expect(w.get('[role="progressbar"]').attributes("aria-valuenow")).toBe(String(quality));
  expect(w.get(".quality-score-bar-fill").attributes("style")).toContain(done ? "rgb(48, 164, 108)" : "rgb(229, 72, 77)");
  expect(w.get(".quality-score-caption").text()).toContain(done ? "Tous les critères" : "actions pour progresser");
});
it("oriente vers le dernier champ à compléter et restitue la campagne", async () => {
  summary.mockResolvedValue({ data: { ...criteria(true, true), hasDescription: false } });
  campaigns.mockResolvedValue({
    data: [
      { campaignId: "c", actionKey: "hosting", actionLabel: "Hébergement", campaignName: "Bilan", completedAt: "2026-03-20T12:00:00Z" },
    ],
  });
  const w = render(90);
  await flushPromises();
  expect(w.get(".quality-score-caption").text()).toContain("Encore 1 action");
  expect(w.getComponent(RouterLinkStub).props("to")).toMatchObject({ params: { id: "app", tab: "tab-infos" } });
  expect(w.get('[data-testid="quality-campaign-actions"]').text()).toContain("Bilan");
  expect(w.text()).toContain("20/03/2026");
});
it.each([false, true])("ne fabrique aucun critère absent en cas de rejet (%s)", async (rejected) => {
  if (rejected) summary.mockRejectedValue(new Error("réseau"));
  else summary.mockResolvedValue({});
  campaigns.mockResolvedValue({});
  const w = render(50);
  await flushPromises();
  expect(w.find('[data-testid="quality-general"]').exists()).toBe(false);
  expect(w.find('[data-testid="quality-loader"]').exists()).toBe(false);
  expect(notify).toHaveBeenCalledTimes(rejected ? 1 : 0);
});
