import { defineComponent } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import QualityCampaignTargetsPage from "./QualityCampaignTargetsPage.vue";
import { routeNames } from "@/router/route-names";

const { findTargets, findCampaign } = vi.hoisted(() => ({ findTargets: vi.fn(), findCampaign: vi.fn() }));
vi.mock("@/api", () => ({
  default: { qualityCampaignControllerFindTargets: findTargets, qualityCampaignControllerFindOne: findCampaign },
}));
const Table = defineComponent({
  props: { items: Array, first: Number, rows: Number, totalRecords: Number },
  emits: ["page", "sort"],
  template: `<div><div v-for="item in items" :key="item.applicationId">
    <slot name="body-label" :data="item" /><slot name="body-iqAtStart" :data="item" />
    <slot name="body-iqCurrent" :data="item" /><slot name="body-delta" :data="item" /><slot name="body-details" :data="item" />
    </div></div>`,
});
const rows = [
  { applicationId: "a", label: "Améliorée", iqAtStart: 50, iqCurrent: 65, delta: 15 },
  { applicationId: "b", label: "Stable", iqAtStart: 50, iqCurrent: 50, delta: 0 },
  { applicationId: "c", label: "Inconnue", iqAtStart: null, iqCurrent: 40, delta: null },
];
async function render(url = "/campaign/cibles") {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/:id/cibles", component: QualityCampaignTargetsPage },
      { path: "/applications/:id", name: routeNames.PROFILEAPP, component: { template: "<p>Fiche</p>" } },
      { path: "/administration", name: routeNames.ADMINPAGE, component: { template: "<p>Administration</p>" } },
    ],
  });
  await router.push(url);
  await router.isReady();
  const wrapper = mount(
    { template: "<RouterView />" },
    {
      attachTo: document.body,
      global: {
        plugins: [router],
        stubs: {
          RefAppTable: Table,
          QualityCampaignTargetDetails: true,
        },
      },
    },
  );
  await flushPromises();
  return { wrapper, router };
}
enableAutoUnmount(afterEach);
beforeEach(() => {
  findTargets.mockReset().mockResolvedValue({ data: { results: rows, total: 3 }, response: { ok: true } });
  findCampaign
    .mockReset()
    .mockResolvedValue({ data: { name: "Campagne novembre", sentAt: "2026-11-10T12:00:00Z" }, response: { ok: true } });
});

it("affiche +15, zéro et non comparable sans confondre un IQ inconnu", async () => {
  const { wrapper } = await render();
  expect(wrapper.text()).toContain("+15");
  expect(wrapper.text()).toContain("Stable (0)");
  expect(wrapper.text()).toContain("Inconnu40");
  expect(wrapper.text()).toContain("Non comparable");
  expect(wrapper.get('a[href="/applications/a"]').text()).toBe("Améliorée");
});
it("conserve filtre, tri et page au retour de fiche et recharge les valeurs", async () => {
  const { wrapper, router } = await render();
  await wrapper.get("select").setValue("stable_or_declining");
  await flushPromises();
  wrapper.getComponent(Table).vm.$emit("sort", { sortField: "delta", sortOrder: -1 });
  await flushPromises();
  wrapper.getComponent(Table).vm.$emit("page", { page: 2, rows: 5 });
  await flushPromises();
  const url = router.currentRoute.value.fullPath;
  expect(findTargets).toHaveBeenLastCalledWith({
    path: { id: "campaign" },
    query: { progression: "stable_or_declining", sortBy: "delta", order: "desc", page: 2, pageSize: 5 },
  });
  await wrapper.get('a[href="/applications/a"]').trigger("click");
  await flushPromises();
  router.back();
  await flushPromises();
  expect(router.currentRoute.value.fullPath).toBe(url);
  expect(wrapper.getComponent(Table).props("first")).toBe(10);
  expect(findTargets).toHaveBeenCalledTimes(5);
});
it("normalise les paramètres invalides et permet de réessayer après une erreur réseau", async () => {
  findTargets.mockRejectedValueOnce(new Error("network"));
  const { wrapper } = await render("/campaign/cibles?page=-1&pageSize=0&order=oops&progression=oops");
  expect(findTargets).toHaveBeenLastCalledWith({
    path: { id: "campaign" },
    query: { page: 0, pageSize: 15, order: "asc", sortBy: "delta", progression: undefined },
  });
  expect(wrapper.get('[role="alert"]').text()).toContain("Impossible de charger");
  expect(wrapper.find('[role="status"]').exists()).toBe(false);
  expect(wrapper.findComponent(Table).exists()).toBe(false);
  await wrapper.get('[role="alert"] button').trigger("click");
  await flushPromises();
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  expect(wrapper.text()).toContain("Améliorée");
});
it("ne montre aucune cible lorsque la consultation est refusée", async () => {
  findTargets.mockResolvedValue({ response: { ok: false, status: 403 } });
  const { wrapper } = await render();
  expect(wrapper.text()).toContain("Vous n’avez pas accès");
  expect(wrapper.find('a[href="/applications/a"]').exists()).toBe(false);
});

it("affiche le contexte et permet d’actualiser sans perdre sa sélection", async () => {
  const { wrapper, router } = await render("/campaign/cibles?progression=positive&page=2&pageSize=5&order=desc");
  expect(wrapper.get("h1").text()).toBe("Campagne novembre");
  expect(wrapper.text()).toContain("10/11/2026");
  expect(wrapper.get('a[href="/administration?tab=tab-quality-campaigns"]').text()).toBe("Retour aux campagnes qualité");
  const url = router.currentRoute.value.fullPath;
  await wrapper
    .findAll("button")
    .find((button) => button.text() === "Actualiser")!
    .trigger("click");
  await flushPromises();
  expect(router.currentRoute.value.fullPath).toBe(url);
  expect(findTargets).toHaveBeenCalledTimes(2);
  expect(findCampaign).toHaveBeenCalledTimes(2);
  await wrapper
    .findAll("button")
    .find((button) => button.text() === "Toutes les progressions")!
    .trigger("click");
  await flushPromises();
  expect(router.currentRoute.value.query).toEqual({ page: "0", pageSize: "5", order: "desc" });
});
it("laisse consulter les cibles si les informations de campagne ne se chargent pas", async () => {
  findCampaign.mockRejectedValueOnce(new Error("network"));
  const { wrapper } = await render();
  expect(wrapper.text()).toContain("Le nom et la date de la campagne n’ont pas pu être chargés");
  expect(wrapper.get('a[href="/applications/a"]').text()).toBe("Améliorée");
});

it("attend aussi les informations de campagne avant d'autoriser une nouvelle actualisation", async () => {
  const { wrapper } = await render();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  findCampaign.mockImplementationOnce(async () => {
    await pending;
    return { data: { name: "Campagne actualisée" }, response: { ok: true } };
  });
  const refresh = wrapper.get('[data-testid="campaign-targets-refresh"]');
  await refresh.trigger("click");
  await flushPromises();
  expect(refresh.attributes("aria-disabled")).toBe("true");
  expect(refresh.attributes("disabled")).toBeUndefined();
  await refresh.trigger("click");
  expect(findTargets).toHaveBeenCalledTimes(2);
  expect(findCampaign).toHaveBeenCalledTimes(2);
  release();
  await flushPromises();
  expect(refresh.attributes("aria-disabled")).toBe("false");
  expect(wrapper.get("h1").text()).toBe("Campagne actualisée");
});

it("garde Réessayer pendant l'attente et ne relance pas une requête concurrente", async () => {
  findTargets.mockRejectedValueOnce(new Error("network"));
  const { wrapper } = await render();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  findTargets.mockImplementationOnce(async () => {
    await pending;
    return { data: { results: rows, total: 3 }, response: { ok: true } };
  });
  const retry = wrapper.get('[role="alert"] button');
  await retry.trigger("click");
  expect(wrapper.get('[role="alert"]').text()).toContain("Impossible de charger");
  expect(retry.attributes("aria-disabled")).toBe("true");
  expect(retry.attributes("disabled")).toBeUndefined();
  await retry.trigger("click");
  expect(findTargets).toHaveBeenCalledTimes(2);
  release();
  await flushPromises();
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  expect(wrapper.text()).toContain("Améliorée");
});

it.each(["label", "iqAtStart", "iqCurrent"])("trie par %s et restaure ce tri depuis l’URL", async (sortBy) => {
  const { wrapper, router } = await render(`/campaign/cibles?sortBy=${sortBy}&page=2&order=desc`);
  expect(findTargets).toHaveBeenLastCalledWith(
    expect.objectContaining({ query: expect.objectContaining({ sortBy, page: 2, order: "desc" }) }),
  );
  wrapper.getComponent(Table).vm.$emit("sort", { sortField: sortBy, sortOrder: 1 });
  await flushPromises();
  expect(router.currentRoute.value.query).toEqual({ sortBy, page: "0", order: "asc" });
  expect(findTargets).toHaveBeenLastCalledWith(
    expect.objectContaining({ query: expect.objectContaining({ sortBy, page: 0, order: "asc" }) }),
  );
});

it.each([
  { status: 404, text: "Campagne introuvable" },
  { status: 400, text: "ne sont figées" },
  { status: 200, text: "Impossible de charger" },
  { status: 500, text: "Impossible de charger" },
])("indique la cause d'une réponse sans cibles de statut $status", async ({ status, text }) => {
  const result = { response: { ok: status === 200, status } };
  findCampaign.mockResolvedValueOnce(result);
  findTargets.mockResolvedValueOnce(result);
  const { wrapper } = await render();
  expect(wrapper.text()).toContain("Le nom et la date de la campagne");
  expect(wrapper.get('[role="alert"]').text()).toContain(text);
});

it("affiche la baisse et l'IQ courant inconnu, puis retire le filtre depuis le sélecteur", async () => {
  findTargets.mockResolvedValueOnce({
    response: { ok: true },
    data: {
      results: [
        { applicationId: "d", label: "En baisse", iqAtStart: 40, iqCurrent: 24, delta: -16 },
        { applicationId: "e", label: "En attente", iqAtStart: 20, iqCurrent: null, delta: null },
      ],
      total: 2,
    },
  });
  const { wrapper, router } = await render("/a/cibles?progression=positive");
  expect(wrapper.get(".fr-badge--warning").text()).toBe("-16 points");
  expect(wrapper.text()).toContain("20Inconnu");
  expect(wrapper.findAll("quality-campaign-target-details-stub")).toHaveLength(2);
  await wrapper.get("select").setValue("");
  await flushPromises();
  expect(router.currentRoute.value.query.progression).toBeUndefined();
});

it.each(["succès", "erreur"])("écarte un ancien retour de chargement après changement de campagne (%s)", async (outcome) => {
  let finish!: () => void;
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const delayed = async () => {
    await wait;
    if (outcome === "erreur") throw new Error("ancienne campagne");
    return { response: { ok: true }, data: { name: "Ancienne", results: [], total: 0 } };
  };
  findTargets.mockImplementationOnce(delayed);
  findCampaign.mockImplementationOnce(delayed);
  const { wrapper, router } = await render();
  await router.push("/next/cibles");
  await flushPromises();
  finish();
  await flushPromises();
  expect(wrapper.get("h1").text()).toBe("Campagne novembre");
  expect(wrapper.text()).toContain("Améliorée");
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  expect(wrapper.text()).not.toContain("n’ont pas pu être chargés");
});

it("ne reprend pas le focus déplacé pendant un réessai", async () => {
  findTargets.mockRejectedValueOnce(new Error("réseau"));
  let finish!: () => void;
  findTargets.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({ response: { ok: true }, data: { results: rows, total: 3 } });
    }),
  );
  const { wrapper } = await render();
  const retry = wrapper.get<HTMLButtonElement>('[role="alert"] button');
  retry.element.focus();
  await retry.trigger("click");
  document.body.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  const filter = wrapper.get<HTMLSelectElement>("select");
  filter.element.focus();
  finish();
  await flushPromises();
  expect(document.activeElement).toBe(filter.element);
});
