import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { computed, defineComponent, nextTick, reactive } from "vue";
import type { ApplicationWithPerms } from "@/models/Application";
import type { HostingDto, LabelDto } from "@/client/types.gen";
import InformationsGenerales from "./InformationsGenerales.vue";

const mocks = vi.hoisted(() => ({
  requestCancel: vi.fn(),
  debt: vi.fn(),
  allowed: true,
  fetchHostings: vi.fn(),
  resetHostings: vi.fn(),
  deleteHosting: vi.fn(),
  findLabels: vi.fn(),
  deleteLabel: vi.fn(),
  addErrorMessage: vi.fn(),
  addSuccessMessage: vi.fn(),
}));
const hosting: HostingDto = {
  id: "hosting-at",
  applicationId: "app-at",
  label: "Hébergement fictif",
  hostingOptionId: "option-at",
  isActive: true,
  hostingOption: { id: "option-at", provider: "Fournisseur AT", platform: "Plateforme AT", site: "Site AT" },
};
const hostingState = reactive({
  hostings: [hosting],
  fetchHostings: mocks.fetchHostings,
  resetHostings: mocks.resetHostings,
  deleteHosting: mocks.deleteHosting,
});
vi.mock("@/stores/hostingStore", () => ({ useHostingStore: () => hostingState }));
vi.mock("@/api/index.js", () => ({
  default: {
    labelsControllerFindAllSorted: mocks.findLabels,
    labelsControllerDelete: mocks.deleteLabel,
    applicationTechnicalDebtInfoControllerFind: mocks.debt,
  },
}));
vi.mock("@/composables/use-app-permission", () => ({
  useAppPermission: (get: () => unknown) =>
    computed(() => {
      get();
      return mocks.allowed;
    }),
}));
vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => ({ addErrorMessage: mocks.addErrorMessage, addSuccessMessage: mocks.addSuccessMessage }),
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ resolve: () => ({ fullPath: "/recherche-application" }) }) }));
vi.mock("@/router", () => ({ default: { push: vi.fn(), resolve: () => ({ fullPath: "/recherche-application" }) }, setPageTitle: vi.fn() }));

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.allowed = true;
  mocks.debt.mockResolvedValue({ response: { ok: true }, data: { results: [] } });
  hostingState.hostings = [hosting];
  mocks.fetchHostings.mockResolvedValue(undefined);
  mocks.findLabels.mockResolvedValue({ response: { ok: true }, data: [] });
  mocks.deleteHosting.mockReset();
  mocks.deleteLabel.mockReset();
});

async function renderInfo() {
  const application: ApplicationWithPerms = {
    id: "app-at",
    label: "Application fictive",
    shortName: null,
    description: "Description",
    logo: null,
    purposes: [],
    targetPopulations: [],
    quality: null,
    tags: [],
    myPerms: new Set(),
  };
  const wrapper = mount(InformationsGenerales, {
    attachTo: document.body,
    props: { application },
    global: {
      directives: { "use-mermaid": {} },
      stubs: {
        ApplicationForm: defineComponent({
          emits: ["cancel", "success"],
          setup(_, { expose }) {
            expose({ requestCancel: mocks.requestCancel });
          },
          template: `<div data-testid="test-form"><button data-testid="test-confirm-cancel" @click="$emit('cancel')">Abandonner</button><button data-testid="test-success" @click="$emit('success')">Enregistré</button></div>`,
        }),
        TechnicalDebtModal: { name: "TechnicalDebtModal", emits: ["saved", "close"], template: "<dialog/>" },
        TechnicalDebtCard: { name: "TechnicalDebtCard", props: ["technicalDebtInfo"], emits: ["edit", "create"], template: "<article/>" },
        LabelModal: {
          name: "LabelModal",
          props: ["initialLabel"],
          emits: ["labelCreated", "labelUpdated", "close"],
          template: "<dialog/>",
        },
        HostingModal: {
          name: "HostingModal",
          emits: ["close", "hostingUpdated", "hostingCreated"],
          template:
            '<dialog open data-testid="hosting-modal"><button data-testid="test-hosting-save" @click="$emit(\'hostingUpdated\')">Modifier</button><button data-testid="test-hosting-close" @click="$emit(\'close\')">Annuler</button></dialog>',
        },
        DsfrModal: {
          props: ["opened"],
          template: `<div v-show="opened" role="dialog"><button data-testid="test-modal-close" @click="$emit('close')">Fermer</button><slot /></div>`,
        },
      },
    },
  });
  await flushPromises();
  return wrapper;
}

it("rend le focus au nouveau bouton de la même ligne après le rafraîchissement", async () => {
  const wrapper = await renderInfo();
  const original = wrapper.get('[data-testid="hosting-edit-btn"]');
  (original.element as HTMLButtonElement).focus();
  await original.trigger("click");
  hostingState.hostings = [];
  await nextTick();
  expect(original.element.isConnected).toBe(false);
  hostingState.hostings = [{ ...hosting, label: "Hébergement modifié" }];
  await nextTick();
  const submit = wrapper.get('[data-testid="test-hosting-save"]');
  (submit.element as HTMLButtonElement).focus();
  await submit.trigger("click");
  await flushPromises();
  expect(wrapper.find('[data-testid="hosting-modal"]').exists()).toBe(false);
  expect(wrapper.get('[data-testid="hosting-edit-btn"]').element).toHaveFocus();
});

it("rend le focus au bouton original après annulation", async () => {
  const wrapper = await renderInfo();
  const original = wrapper.get('[data-testid="hosting-edit-btn"]');
  (original.element as HTMLButtonElement).focus();
  await original.trigger("click");
  const cancel = wrapper.get('[data-testid="test-hosting-close"]');
  (cancel.element as HTMLButtonElement).focus();
  await cancel.trigger("click");
  await flushPromises();
  expect(original.element).toHaveFocus();
});

it("respecte un déplacement volontaire du focus avant la fermeture tardive", async () => {
  const wrapper = await renderInfo();
  const original = wrapper.get('[data-testid="hosting-edit-btn"]');
  (original.element as HTMLButtonElement).focus();
  await original.trigger("click");
  const outside = document.createElement("button");
  document.body.append(outside);
  outside.focus();
  await wrapper.get('[data-testid="test-hosting-save"]').trigger("click");
  await flushPromises();
  expect(outside).toHaveFocus();
  outside.remove();
});

it.each(["hosting", "label"] as const)("rend le focus à Ajouter après la suppression du dernier %s", async (kind) => {
  const label = { id: "label-at", applicationId: "app-at", value: "Nom AT" } satisfies LabelDto;
  if (kind === "label") mocks.findLabels.mockResolvedValueOnce({ response: { ok: true }, data: [label] });
  mocks.deleteHosting.mockImplementation(async () => {
    hostingState.hostings = [];
  });
  mocks.deleteLabel.mockResolvedValue({ response: { ok: true } });
  const wrapper = await renderInfo();
  const original = wrapper.get(`[data-testid="${kind}-delete-btn"]`);
  (original.element as HTMLButtonElement).focus();
  await original.trigger("click");
  const confirmation = wrapper.get('[data-testid="delete-confirm-btn"]');
  (confirmation.element as HTMLButtonElement).focus();
  await confirmation.trigger("click");
  await flushPromises();
  expect(original.element.isConnected).toBe(false);
  expect(wrapper.get(`[data-testid="info-add-${kind}-btn"]`).element).toHaveFocus();
});

it.each(["hosting", "label"] as const)("respecte le focus déplacé pendant la suppression de %s", async (kind) => {
  const label = { id: "label-at", applicationId: "app-at", value: "Nom AT" } satisfies LabelDto;
  if (kind === "label") mocks.findLabels.mockResolvedValueOnce({ response: { ok: true }, data: [label] });
  let complete = () => {};
  if (kind === "hosting")
    mocks.deleteHosting.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          complete = () => {
            hostingState.hostings = [];
            resolve();
          };
        }),
    );
  else
    mocks.deleteLabel.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = () => resolve({ response: { ok: true } });
        }),
    );
  const wrapper = await renderInfo();
  const original = wrapper.get(`[data-testid="${kind}-delete-btn"]`);
  (original.element as HTMLButtonElement).focus();
  await original.trigger("click");
  const confirmation = wrapper.get('[data-testid="delete-confirm-btn"]');
  (confirmation.element as HTMLButtonElement).focus();
  await confirmation.trigger("click");
  const outside = document.createElement("button");
  document.body.append(outside);
  outside.focus();
  complete();
  await flushPromises();
  expect(outside).toHaveFocus();
  outside.remove();
});

it("délègue la fermeture au formulaire et ne démonte que sur annulation confirmée", async () => {
  const wrapper = await renderInfo();
  expect(wrapper.find('[data-testid="info-edit-form"]').exists()).toBe(false);
  const opener = wrapper.get('[data-testid="info-edit-btn"]');
  await opener.trigger("click");
  const firstForm = wrapper.get('[data-testid="info-edit-form"]').element;
  await wrapper.get('[data-testid="info-edit-modal"]').trigger("cancel");
  await wrapper.get('[data-testid="info-edit-modal"] [data-testid="test-modal-close"]').trigger("click");
  expect(mocks.requestCancel).toHaveBeenCalledOnce();
  expect(firstForm.isConnected).toBe(true);
  await wrapper.get('[data-testid="test-confirm-cancel"]').trigger("click");
  expect(firstForm.isConnected).toBe(false);
  expect(opener.element).toHaveFocus();
  await opener.trigger("click");
  expect(wrapper.get('[data-testid="info-edit-form"]').element).not.toBe(firstForm);
  await wrapper.get('[data-testid="test-success"]').trigger("click");
  await flushPromises();
  expect(wrapper.find('[data-testid="info-edit-form"]').exists()).toBe(false);
  expect(wrapper.emitted("update:application")).toHaveLength(1);
});
it("reprend les directions, les tags et la priorité après actualisation de la fiche", async () => {
  const w = await renderInfo();
  for (const priorityRestart of ["R0", "R3"] as const) {
    await w.setProps({
      application: {
        ...w.props("application"),
        priorityRestart,
        shortName: "Sigle",
        purposes: ["Gestion"],
        targetPopulations: ["Agents"],
        tags: ["Tag"],
        businessDivisions: [{ id: "dir", label: "Direction" }],
      },
    });
    expect(w.get('[data-testid="info-short-name"]').text()).toBe("Sigle");
    expect(w.get('[data-testid="info-purposes"]').text()).toContain("Gestion");
    expect(w.get('[data-testid="info-populations"]').text()).toContain("Agents");
    expect(w.get('[data-testid="info-tags"]').text()).toContain("Tag");
    expect(w.get('[data-testid="info-business-divisions"]').text()).toContain("Direction");
    expect(w.get('[data-testid="info-priority-badge"]').text()).toContain(priorityRestart);
  }
});
it.each([404, 500, 200])("charge la dette technique puis conserve la dernière saisie (%i)", async (status) => {
  mocks.debt.mockResolvedValueOnce({ response: { status, ok: status === 200 }, data: { results: [{ id: "avant" }] } });
  const w = await renderInfo();
  const card = w.getComponent({ name: "TechnicalDebtCard" });
  expect(card.props("technicalDebtInfo")).toEqual(status === 200 ? { id: "avant" } : null);
  expect(mocks.addErrorMessage).toHaveBeenCalledTimes(status === 500 ? 1 : 0);
  card.vm.$emit("create");
  await nextTick();
  w.getComponent({ name: "TechnicalDebtModal" }).vm.$emit("saved", { id: "après" });
  await nextTick();
  expect(card.props("technicalDebtInfo")).toEqual({ id: "après" });
  card.vm.$emit("edit");
  await nextTick();
  w.getComponent({ name: "TechnicalDebtModal" }).vm.$emit("close");
  await nextTick();
  expect(w.findComponent({ name: "TechnicalDebtModal" }).exists()).toBe(false);
});
it("n’expose pas les hébergements lors du refus de lecture", async () => {
  mocks.findLabels.mockResolvedValueOnce({ response: { ok: false } });
  const w = await renderInfo();
  w.unmount();
  expect(mocks.addErrorMessage).toHaveBeenCalledOnce();
  mocks.allowed = false;
  mocks.fetchHostings.mockClear();
  mocks.findLabels.mockResolvedValueOnce({ response: { ok: true } });
  const readonly = await renderInfo();
  expect(mocks.resetHostings).toHaveBeenCalledOnce();
  expect(mocks.fetchHostings).not.toHaveBeenCalled();
  expect(readonly.find('[data-testid="info-hostings"]').exists()).toBe(false);
});
it("termine le chargement après une erreur de transport", async () => {
  mocks.fetchHostings.mockRejectedValueOnce(new Error("réseau"));
  mocks.debt.mockResolvedValueOnce({ response: { ok: true } });
  const w = await renderInfo();
  expect(w.find('[data-testid="informations-generales-loader"]').exists()).toBe(false);
  expect(mocks.addErrorMessage).toHaveBeenCalledExactlyOnceWith("Erreur lors du chargement des informations de l'application.");
});
it("ferme la création d’un hébergement après validation ou annulation", async () => {
  const w = await renderInfo();
  for (const event of ["hostingCreated", "close"]) {
    await w.get('[data-testid="info-add-hosting-btn"]').trigger("click");
    w.getComponent({ name: "HostingModal" }).vm.$emit(event);
    await nextTick();
    expect(w.findComponent({ name: "HostingModal" }).exists()).toBe(false);
  }
});
it("recharge les noms uniquement après validation d’une création ou modification", async () => {
  const label = { id: "nom", value: "Nom", applicationId: "app-at" };
  mocks.findLabels.mockResolvedValue({ response: { ok: true }, data: [label] });
  const w = await renderInfo();
  for (const action of ["close", "labelCreated", "labelUpdated"]) {
    const edit = action === "labelUpdated";
    await w.get(edit ? '[data-testid="label-edit-btn"]' : '[data-testid="info-add-label-btn"]').trigger("click");
    const modal = w.getComponent({ name: "LabelModal" });
    expect(modal.props("initialLabel")).toEqual(edit ? label : undefined);
    modal.vm.$emit(action);
    await flushPromises();
    expect(w.findComponent({ name: "LabelModal" }).exists()).toBe(false);
  }
  expect(mocks.findLabels).toHaveBeenCalledTimes(3);
});
it.each(["label", "hosting"])("annule une suppression puis annonce le refus pour %s", async (kind) => {
  mocks.findLabels.mockResolvedValueOnce({ response: { ok: true }, data: [{ id: "l", value: "L" }] });
  mocks.deleteLabel.mockResolvedValue({ response: { ok: false } });
  mocks.deleteHosting.mockRejectedValue(new Error("refus"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const w = await renderInfo();
    const button = w.get('[data-testid="' + kind + '-delete-btn"]');
    (button.element as HTMLElement).focus();
    await button.trigger("click");
    await w.get('[data-testid="delete-cancel-btn"]').trigger("click");
    await flushPromises();
    expect(mocks.deleteHosting).not.toHaveBeenCalled();
    expect(mocks.deleteLabel).not.toHaveBeenCalled();
    await button.trigger("click");
    await w.get('[data-testid="delete-confirm-btn"]').trigger("click");
    await flushPromises();
    expect(mocks.addSuccessMessage).not.toHaveBeenCalled();
    expect(mocks.addErrorMessage).toHaveBeenCalledOnce();
    expect(button.element.isConnected).toBe(true);
  } finally {
    log.mockRestore();
  }
});
it("rend le focus à Ajouter quand l’hébergement a disparu et ignore une fermeture en double", async () => {
  const w = await renderInfo();
  const edit = w.get('[data-testid="hosting-edit-btn"]');
  (edit.element as HTMLElement).focus();
  await edit.trigger("click");
  hostingState.hostings = [];
  await nextTick();
  (w.get('[data-testid="test-hosting-save"]').element as HTMLElement).focus();
  const dialog = w.getComponent({ name: "HostingModal" });
  dialog.vm.$emit("hostingUpdated");
  dialog.vm.$emit("close");
  await flushPromises();
  expect(w.get('[data-testid="info-add-hosting-btn"]').element).toHaveFocus();
});
it.each(["edit", "delete"])("préserve le nouveau focus pendant le démontage du dialogue %s", async (action) => {
  const w = await renderInfo();
  const origin = w.get('[data-testid="hosting-' + action + '-btn"]');
  (origin.element as HTMLElement).focus();
  await origin.trigger("click");
  const close = w.get('[data-testid="' + (action === "edit" ? "test-hosting-close" : "delete-cancel-btn") + '"]');
  (close.element as HTMLElement).focus();
  const pending = close.trigger("click");
  const outside = w.get('[data-testid="info-edit-btn"]').element as HTMLElement;
  outside.focus();
  await pending;
  await flushPromises();
  expect(outside).toHaveFocus();
});
it("rend le focus au bouton de suppression après une annulation dans la modale", async () => {
  const w = await renderInfo();
  const origin = w.get('[data-testid="hosting-delete-btn"]');
  (origin.element as HTMLElement).focus();
  await origin.trigger("click");
  const close = w.get('[data-testid="delete-cancel-btn"]');
  (close.element as HTMLElement).focus();
  await close.trigger("click");
  await flushPromises();
  expect(origin.element).toHaveFocus();
});
