import { createPinia, setActivePinia } from "pinia";
import { computed, defineComponent, ref, type PropType } from "vue";
import { enableAutoUnmount, flushPromises, mount, shallowMount } from "@vue/test-utils";
import { RelationType, type RelationDto } from "@/client";
import type { ApplicationWithPerms } from "@/models/Application";
import { useRelationStore } from "@/stores/relationStore";
import RelationshipsTab from "./RelationshipsTab.vue";
import RelationshipGraph from "./RelationShipGraph.vue";

const { fetchRelations, createRelation, updateRelation, addErrorMessage, addSuccessMessage } = vi.hoisted(() => ({
  fetchRelations: vi.fn(),
  createRelation: vi.fn(),
  updateRelation: vi.fn(),
  addErrorMessage: vi.fn(),
  addSuccessMessage: vi.fn(),
}));
vi.mock("@/api/index", () => ({
  default: {
    relationControllerFindAll: fetchRelations,
    relationControllerCreate: createRelation,
    relationControllerUpdate: updateRelation,
  },
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage, addSuccessMessage }) }));
vi.mock("@/composables/use-app-permission", () => ({
  useAppPermission: (get: () => Set<string>) => computed(() => get().has("RelationWrite")),
}));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => ({ hasApplicationAccess: true }) }));

type RelationsResponse = { response: { ok: boolean }; data: RelationDto[] };
function deferred() {
  let resolve!: (value: RelationsResponse) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<RelationsResponse>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
function relation(applicationId: string, label: string): RelationDto {
  return {
    id: `${applicationId}-${label}`,
    applicationSourceId: applicationId,
    applicationTargetId: `${applicationId}-target`,
    sourceApplication: { id: applicationId, label: applicationId },
    targetApplication: { id: `${applicationId}-target`, label },
    type: RelationType.IS_PART_OF,
  } as RelationDto;
}
function response(applicationId: string, label: string): RelationsResponse {
  return { response: { ok: true }, data: [relation(applicationId, label)] };
}
function application(id: string, edit = true) {
  return { id, label: id, myPerms: new Set(edit ? ["RelationWrite"] : []) } as ApplicationWithPerms;
}
function renderTab(id = "app-a") {
  return shallowMount(RelationshipsTab, {
    props: { application: application(id) },
    global: {
      stubs: {
        DsfrSegmentedSet: false,
        DsfrSegmented: false,
        RefAppTable: defineComponent({
          props: {
            items: { type: Array as PropType<{ originalRow: { id: string }; applicationCible: string }[]>, required: true },
          },
          template: '<ul><li v-for="item in items" :key="item.originalRow.id">{{ item.applicationCible }}</li></ul>',
        }),
      },
    },
  });
}
enableAutoUnmount(afterEach);
beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
});

describe("RelationshipsTab — vue principale", () => {
  it("affiche le tableau directement et active le graphe uniquement sur demande", async () => {
    fetchRelations.mockResolvedValueOnce(response("app-a", "Relation A"));
    const wrapper = renderTab();
    await flushPromises();
    const selector = wrapper.get("fieldset");
    expect(selector.get("legend").text()).toBe("Vue des relations");
    expect(selector.findAll("label").map((label) => label.text())).toEqual(["Liste", "Graphe"]);
    const [list, network] = selector.findAll<HTMLInputElement>('input[type="radio"]');
    expect(list.element.checked).toBe(true);
    expect(network.element.checked).toBe(false);
    const graph = wrapper.findComponent(RelationshipGraph);
    expect(graph.props("viewMode")).toBe("list");
    expect(wrapper.find('[data-testid="relations-table"]').exists()).toBe(true);
    await network.trigger("click");
    expect(network.element.checked).toBe(true);
    expect(list.element.checked).toBe(false);
    expect(graph.props("viewMode")).toBe("graph");
    expect(wrapper.find('[data-testid="relations-table"]').exists()).toBe(false);
    await list.trigger("click");
    expect(graph.props("viewMode")).toBe("list");
    expect(wrapper.find('[data-testid="relations-table"]').exists()).toBe(true);
  });
});

describe("RelationshipsTab — navigation concurrente (#2951)", () => {
  it("charge les nouvelles props et laisse le chargement de B visible quand A termine avant lui", async () => {
    const a = deferred();
    const b = deferred();
    fetchRelations.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const wrapper = renderTab();
    await wrapper.setProps({ application: application("app-b") });
    expect(fetchRelations).toHaveBeenNthCalledWith(2, { path: { applicationId: "app-b" } });
    a.resolve(response("app-a", "Ancienne relation A"));
    await flushPromises();
    expect(wrapper.find('[data-testid="relationship-loader"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Ancienne relation A");
    b.resolve(response("app-b", "Relation courante B"));
    await flushPromises();
    expect(wrapper.find('[data-testid="relationship-loader"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("Relation courante B");
    expect(wrapper.text()).not.toContain("Ancienne relation A");
  });

  it("retire les anciennes actions pendant le chargement puis l'échec de B", async () => {
    const b = deferred();
    fetchRelations.mockResolvedValueOnce(response("app-a", "Ancienne relation A")).mockReturnValueOnce(b.promise);
    const wrapper = renderTab();
    await flushPromises();
    expect(wrapper.text()).toContain("Ancienne relation A");
    await wrapper.setProps({ application: application("app-b") });
    expect(wrapper.text()).not.toContain("Ancienne relation A");
    expect(wrapper.findComponent({ name: "RefAppTable" }).exists()).toBe(false);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      b.reject(new Error("Accès refusé"));
      await flushPromises();
      expect(wrapper.find('[data-testid="relationship-loader"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="relations-empty"]').exists()).toBe(true);
      expect(wrapper.text()).not.toContain("Ancienne relation A");
      expect(addErrorMessage).toHaveBeenCalledOnce();
    } finally {
      consoleError.mockRestore();
    }
  });

  it("garde le dernier contexte A après A → B → A et ignore l'échec tardif de B", async () => {
    const firstA = deferred();
    const b = deferred();
    const lastA = deferred();
    fetchRelations.mockReturnValueOnce(firstA.promise).mockReturnValueOnce(b.promise).mockReturnValueOnce(lastA.promise);
    const wrapper = renderTab();
    await wrapper.setProps({ application: application("app-b") });
    await wrapper.setProps({ application: application("app-a") });
    lastA.resolve(response("app-a", "Nouvelle relation A"));
    await flushPromises();
    firstA.resolve(response("app-a", "Ancienne relation A"));
    b.reject(new Error("Ancien refus de B"));
    await flushPromises();
    expect(wrapper.text()).toContain("Nouvelle relation A");
    expect(wrapper.text()).not.toContain("Ancienne relation A");
    expect(wrapper.find('[data-testid="relationship-loader"]').exists()).toBe(false);
    expect(addErrorMessage).not.toHaveBeenCalled();
  });

  it("purge le contexte au démontage et ignore sa réponse encore en vol", async () => {
    const pending = deferred();
    fetchRelations.mockReturnValueOnce(pending.promise);
    const wrapper = renderTab();
    wrapper.unmount();
    pending.resolve(response("app-a", "Ancienne relation"));
    await flushPromises();
    expect(useRelationStore().activeApplicationId).toBeNull();
    expect(useRelationStore().relations).toEqual([]);
    expect(addErrorMessage).not.toHaveBeenCalled();
  });

  it("ne publie pas d'erreur après démontage sans purger une nouvelle instance du même contexte", async () => {
    const first = deferred();
    const current = deferred();
    fetchRelations.mockReturnValueOnce(first.promise).mockReturnValueOnce(current.promise);
    const oldWrapper = renderTab();
    const currentWrapper = renderTab();
    oldWrapper.unmount();
    current.resolve(response("app-a", "Instance courante"));
    first.reject(new Error("Ancienne instance"));
    await flushPromises();
    expect(currentWrapper.text()).toContain("Instance courante");
    expect(useRelationStore().activeApplicationId).toBe("app-a");
    expect(addErrorMessage).not.toHaveBeenCalled();
  });
});

const tableStub = {
  name: "RefAppTable",
  props: { items: Array, columns: Array, first: Number, rows: Number },
  emits: ["page"],
  template: `<section><div v-for="row in items" :key="row.selection"><slot v-for="col in columns" :key="col.field" :name="'body-'+col.field" :data="row"/></div></section>`,
};
const dialogStub = { props: ["opened", "relation"], template: '<div :data-open="opened" />' };
const stubs = {
  RefAppTable: tableStub,
  RelationShipGraph: true,
  AppLoader: true,
  RelationModal: { ...dialogStub, name: "RelationModal" },
  DeleteConfirmationModal: dialogStub,
  DsfrTag: { props: ["label"], template: "<span>{{label}}</span>" },
  DsfrButton: { props: ["label", "disabled"], template: "<button :disabled='disabled'>{{label}}<slot/></button>" },
  DsfrCard: {
    props: ["buttons", "title", "description", "link"],
    template: `<section><h4>{{title}}</h4><slot name="start-details"/><slot name="end-details"/><button v-for="action in buttons" @click="action.onClick" :disabled="action.disabled">{{action.label}}</button></section>`,
  },
};
async function renderRelations(isMobile = false, edit = true) {
  const first = { ...relation("a", "Cible"), mediationService: { id: "m", label: "Relais" } };
  const other = { ...relation("a", "Autre"), type: "" };
  fetchRelations.mockResolvedValueOnce({ response: { ok: true }, data: [first, other] });
  const w = mount(RelationshipsTab, { props: { application: application("a", edit), isMobile }, global: { stubs } });
  await flushPromises();
  return w;
}
it("relie la cible et la médiation, sélectionne, édite et change de page", async () => {
  const w = await renderRelations();
  expect(w.findAll("a").map((a) => a.attributes("href"))).toContain("/applications/m");
  expect(w.get("a").attributes("href")).toBe("/applications/a-target");
  expect(w.text()).toContain("Fait partie de");
  expect(w.text()).toContain("Type inconnu");
  expect(w.find('[data-testid="relation-delete-selected-btn"]').exists()).toBe(false);
  await w.get('input[type="checkbox"]').setValue(true);
  const remove = w.get<HTMLButtonElement>('[data-testid="relation-delete-selected-btn"]');
  expect(remove.element.disabled).toBe(false);
  await remove.trigger("click");
  expect(w.get('[data-testid="relation-delete-modal"]').attributes("data-open")).toBe("true");
  await w.get('[data-testid="relation-edit-btn"]').trigger("click");
  expect(w.get('[data-testid="relation-edit-modal"]').attributes("data-open")).toBe("true");
  const table = w.getComponent(tableStub);
  table.vm.$emit("page", { page: 2, rows: 5 });
  await flushPromises();
  expect(table.props("first")).toBe(10);
  expect(table.props("rows")).toBe(5);
});
it("maintient la fiche ouverte sur échec de création et notifie le parent après succès", async () => {
  const w = await renderRelations();
  const add = w.findAll("button").find((b) => b.text() === "Ajouter une relation")!;
  await add.trigger("click");
  const modal = w.findAllComponents({ name: "RelationModal" }).find((item) => item.attributes("data-testid") === "relation-add-modal")!;
  expect(modal.attributes("data-open")).toBe("true");
  const body = { applicationTargetId: "c", type: RelationType.IS_PART_OF };
  createRelation.mockResolvedValueOnce({ response: { ok: false } }).mockResolvedValueOnce({ response: { ok: true } });
  modal.vm.$emit("add-relation", body);
  await flushPromises();
  expect(w.emitted("update:application")).toBeUndefined();
  expect(modal.attributes("data-open")).toBe("true");
  fetchRelations.mockResolvedValueOnce(response("a", "Nouvelle cible"));
  modal.vm.$emit("add-relation", body);
  await flushPromises();
  expect(modal.attributes("data-open")).toBe("false");
  expect(w.emitted("update:application")).toHaveLength(1);
  expect(w.text()).toContain("Nouvelle cible");
});
it("conserve la modification refusée et ne notifie la fiche qu’après enregistrement du remplacement", async () => {
  const w = await renderRelations();
  await w.get('[data-testid="relation-edit-btn"]').trigger("click");
  const modal = w.findAllComponents({ name: "RelationModal" }).find((item) => item.attributes("data-testid") === "relation-edit-modal")!;
  const body = {
    applicationSourceId: "a-target",
    applicationTargetId: "a",
    type: RelationType.IN_REPLACEMENT_OF,
    mediationServiceId: null,
  };
  updateRelation.mockResolvedValueOnce({ response: { ok: false } }).mockResolvedValueOnce({ response: { ok: true } });
  modal.vm.$emit("update-relation", { id: "a-Cible", ...body });
  await flushPromises();
  expect(updateRelation).toHaveBeenCalledWith({ path: { applicationId: "a", id: "a-Cible" }, body });
  expect(modal.attributes("data-open")).toBe("true");
  expect(w.emitted("update:application")).toBeUndefined();
  fetchRelations.mockResolvedValueOnce(response("a", "Cible"));
  modal.vm.$emit("update-relation", { id: "a-Cible", ...body });
  await flushPromises();
  expect(modal.attributes("data-open")).toBe("false");
  expect(w.emitted("update:application")).toHaveLength(1);
});
it("affiche les actions mobiles, y compris pour un type non renseigné", async () => {
  const w = await renderRelations(true);
  expect(w.find("h2").exists()).toBe(false);
  expect(w.findAll("h4").map((h) => h.text())).toEqual(["Cible", "Autre"]);
  expect(w.text()).toContain("Type inconnu");
  const buttons = w.get('[data-testid="relation-card"]').findAll("button");
  for (const [index, mode] of ["edit", "delete"].entries()) {
    await buttons[index].trigger("click");
    expect(w.get('[data-testid="relation-' + mode + '-modal"]').attributes("data-open")).toBe("true");
  }
});
it("désactive les modifications pour un lecteur y compris après sélection", async () => {
  const w = await renderRelations(false, false);
  await w.get('input[type="checkbox"]').setValue(true);
  expect(w.find('[data-testid="relation-delete-selected-btn"]').exists()).toBe(false);
  expect(w.get('[data-testid="relation-edit-btn"]').element).toBeDisabled();
  await w.setProps({ isMobile: true });
  for (const button of w.get('[data-testid="relation-card"]').findAll("button")) expect(button.element).toBeDisabled();
});
it("rouvre la liste au retour sur l’onglet conservé en cache", async () => {
  const active = ref(true);
  fetchRelations.mockResolvedValueOnce(response("a", "Cible"));
  const w = mount(
    {
      components: { RelationshipsTab },
      setup: () => ({ active, app: application("a") }),
      template: '<KeepAlive><RelationshipsTab v-if="active" :application="app"/></KeepAlive>',
    },
    { global: { stubs } },
  );
  await flushPromises();
  await w.findAll('input[type="radio"]')[1].trigger("click");
  expect(w.find('[data-testid="relations-table"]').exists()).toBe(false);
  active.value = false;
  await flushPromises();
  active.value = true;
  await flushPromises();
  expect(w.find('[data-testid="relations-table"]').exists()).toBe(true);
});
it("ignore le rejet tardif du store après sortie du composant", async () => {
  const pending = Promise.withResolvers<boolean>();
  const store = useRelationStore();
  const fetch = vi.spyOn(store, "fetchRelationsByApplication").mockReturnValueOnce(pending.promise);
  try {
    const w = renderTab();
    w.unmount();
    pending.reject(new Error("lecture terminée hors contexte"));
    await flushPromises();
    expect(addErrorMessage).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
