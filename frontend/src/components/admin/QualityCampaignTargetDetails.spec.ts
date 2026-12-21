import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import QualityCampaignTargetDetails from "./QualityCampaignTargetDetails.vue";
const { quality, actors } = vi.hoisted(() => ({ quality: vi.fn(), actors: vi.fn() }));
vi.mock("@/api", () => ({ default: { applicationControllerGetQualitySummary: quality, applicationActorsControllerFindAll: actors } }));
enableAutoUnmount(afterEach);
function render() {
  return mount(QualityCampaignTargetDetails, {
    props: { applicationId: "a", applicationLabel: "Application test" },
    global: {
      stubs: {
        Teleport: true,
        DsfrModal: {
          name: "DsfrModal",
          props: ["opened", "title", "origin", "modalId"],
          emits: ["close"],
          template: '<section v-if="opened" role="dialog"><h2>{{ title }}</h2><slot /><slot name="footer" /></section>',
        },
        QualityNextActions: true,
        OrgaLink: true,
        RefAppTable: {
          name: "RefAppTable",
          props: ["items", "loading", "first", "emptyMessage"],
          emits: ["page"],
          template: `<div><div v-for="row in items" :key="row.id" class="row"><slot v-for="(_, name) in $slots" :name="name" :data="row"/></div></div>`,
        },
        DsfrButton: { props: ["label"], template: "<button>{{ label }}</button>" },
      },
    },
  });
}
beforeEach(() => {
  quality.mockReset().mockResolvedValue({ data: {}, response: { ok: true } });
  actors.mockReset().mockResolvedValue({ data: { results: [], total: 0 }, response: { ok: true } });
});
it("charge à la demande et distingue acteurs interdits et absence d'acteurs", async () => {
  actors.mockResolvedValueOnce({ response: { ok: false, status: 403 } });
  const wrapper = render();
  expect(actors).not.toHaveBeenCalled();
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("Interlocuteurs non consultables");
  expect(wrapper.findComponent({ name: "QualityNextActions" }).exists()).toBe(true);
  expect(wrapper.findComponent({ name: "RefAppTable" }).exists()).toBe(false);
  await wrapper.findAll("button")[1].trigger("click");
  await flushPromises();
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  expect(wrapper.getComponent({ name: "RefAppTable" }).props("emptyMessage")).toBe("Aucun interlocuteur référencé.");
});
it("propose un réessai après une erreur réseau et transmet la pagination des acteurs", async () => {
  quality.mockRejectedValueOnce(new Error("network"));
  const wrapper = render();
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("Impossible de charger les critères");
  await wrapper.findAll("button")[1].trigger("click");
  await flushPromises();
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  wrapper.getComponent({ name: "RefAppTable" }).vm.$emit("page", { page: 1, rows: 10 });
  await flushPromises();
  expect(actors).toHaveBeenLastCalledWith({ path: { applicationId: "a" }, query: { page: 1, pageSize: 10 } });
});

it("ouvre les détails dans une modale nommée et permet de la fermer puis de les actualiser", async () => {
  const wrapper = render();
  const trigger = wrapper.get("button");
  expect(trigger.attributes("aria-haspopup")).toBe("dialog");
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  await trigger.trigger("click");
  await flushPromises();
  expect(wrapper.get('[role="dialog"] h2').text()).toBe("Détails de Application test");
  expect(wrapper.getComponent({ name: "DsfrModal" }).props("origin")).toBe(trigger.element);
  await wrapper.get('[role="dialog"] button').trigger("click");
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  await trigger.trigger("click");
  await flushPromises();
  expect(quality).toHaveBeenCalledTimes(2);
  wrapper.getComponent({ name: "DsfrModal" }).vm.$emit("close");
  await flushPromises();
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
});

it("rend les identités et organisations disponibles sans inventer les informations manquantes", async () => {
  actors.mockResolvedValueOnce({
    response: { ok: true },
    data: {
      total: 2,
      results: [
        {
          id: "1",
          firstname: "Jean",
          lastname: "Martin",
          email: "martin@example.test",
          isGroup: true,
          actorType: { label: "Pilote" },
          organizationId: "org-1",
        },
        { id: "2", lastname: "Dubois" },
      ],
    },
  });
  const wrapper = render();
  await wrapper.get("button").trigger("click");
  await flushPromises();
  const [pilot, other] = wrapper.findAll(".row");
  expect(pilot.text()).toContain("Jean Martin");
  expect(pilot.text()).toContain("martin@example.test");
  expect(pilot.text()).toContain("(Groupe)");
  expect(pilot.text()).toContain("Pilote");
  expect(pilot.get("orga-link-stub").attributes("organizationid")).toBe("org-1");
  expect(other.text().replace(/\s/g, "")).toBe("Dubois——");
});

it.each([
  [{ response: { ok: false, status: 403 } }, "Critères non consultables."],
  [{ response: { ok: false, status: 500 } }, "Impossible de charger les critères."],
  [{ error: new Error("hors ligne") }, "Impossible de charger les critères."],
])("distingue l’accès refusé des autres erreurs de chargement des critères (%o)", async (failure, message) => {
  quality.mockResolvedValueOnce(failure);
  actors.mockResolvedValueOnce({ error: new Error("indisponible") });
  const wrapper = render();
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain(message);
  expect(wrapper.text()).toContain("Impossible de charger les interlocuteurs.");
  expect(wrapper.findComponent({ name: "RefAppTable" }).exists()).toBe(false);
});

it.each(["réponse", "rejet"])("ignore la %s d’une ancienne page et permet de recharger la page demandée", async (type) => {
  const pending = Promise.withResolvers<unknown>();
  actors.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error("réseau"));
  const wrapper = render();
  await wrapper.get("button").trigger("click");
  const table = wrapper.getComponent({ name: "RefAppTable" });
  expect(table.props("loading")).toBe(true);
  table.vm.$emit("page", { page: 2, rows: 10 });
  await flushPromises();
  expect(wrapper.text()).toContain("Impossible de charger les interlocuteurs.");
  await wrapper.get('[role="alert"] button').trigger("click");
  await flushPromises();
  expect(actors).toHaveBeenLastCalledWith({ path: { applicationId: "a" }, query: { page: 2, pageSize: 10 } });
  if (type === "rejet") pending.reject(new Error("retard"));
  else pending.resolve({ response: { ok: false, status: 403 } });
  await flushPromises();
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  expect(wrapper.getComponent({ name: "RefAppTable" }).props("first")).toBe(20);
});
