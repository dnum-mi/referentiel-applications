import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { computed } from "vue";
import type { ApplicationStatusDto } from "@/client/types.gen";
import type { ApplicationWithPerms } from "@/models/Application";
import StatusTab from "./StatusTab.vue";

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
  mobile: false,
  canEdit: true,
  update: vi.fn(),
  fetchApplication: vi.fn(),
  addSuccessMessage: vi.fn(),
  addErrorMessage: vi.fn(),
}));
vi.mock("@/api/index", () => ({
  default: {
    statusesControllerFind: mocks.find,
    statusesControllerCreate: mocks.create,
    statusesControllerDelete: mocks.remove,
    statusesControllerUpdate: mocks.update,
  },
}));
vi.mock("@/stores/applicationStore", () => ({ useApplicationStore: () => ({ fetchApplication: mocks.fetchApplication }) }));
vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => ({ addSuccessMessage: mocks.addSuccessMessage, addErrorMessage: mocks.addErrorMessage }),
}));
vi.mock("@vueuse/core", async (original) => ({
  ...(await original<typeof import("@vueuse/core")>()),
  useMediaQuery: () => computed(() => mocks.mobile),
}));
vi.mock("@/composables/use-app-permission", () => ({
  useAppPermission: (perms: () => unknown) =>
    computed(() => {
      perms();
      return mocks.canEdit;
    }),
}));
const status: ApplicationStatusDto = {
  id: "status-at",
  applicationId: "app-at",
  status: "in_production",
  statusDate: new Date("2026-01-01T00:00:00.000Z"),
  version: "Version initiale",
};
enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.mobile = false;
  mocks.canEdit = true;
  mocks.create.mockReset().mockResolvedValue({ response: { ok: true } });
  mocks.remove.mockReset().mockResolvedValue({ response: { ok: true } });
  mocks.find.mockReset().mockResolvedValue({ response: { ok: true }, data: [status] });
  mocks.update.mockReset().mockResolvedValue({ response: { ok: true } });
  mocks.fetchApplication.mockReset().mockResolvedValue(undefined);
});

async function renderStatuses() {
  const application: ApplicationWithPerms = {
    id: "app-at",
    label: "Application fictive",
    description: "Description",
    shortName: null,
    logo: null,
    purposes: [],
    targetPopulations: [],
    quality: null,
    myPerms: new Set(),
  };
  const wrapper = mount(StatusTab, {
    attachTo: document.body,
    props: { application },
    global: {
      stubs: {
        RefAppTable: {
          name: "RefAppTable",
          props: ["items", "columns"],
          template: '<div><div v-for="row in items" :key="row.id"><slot v-if="row.Actions" name="body-Actions" :data="row" /></div></div>',
        },
        DsfrCard: { name: "DsfrCard", props: ["buttons", "description"], template: "<article/>" },
        DsfrModal: { name: "DsfrModal", props: ["opened", "actions"], template: '<dialog :open="opened"><slot /></dialog>' },
        StatusForm: {
          name: "StatusForm",
          inheritAttrs: false,
          emits: ["submit", "cancel"],
          template:
            "<button data-testid=\"test-status-save\" @click=\"$emit('submit', {status:'in_production',version:'Version modifiée'})\">Enregistrer</button>",
        },
      },
    },
  });
  await flushPromises();
  return wrapper;
}

it("retrouve le bouton d'édition de la même ligne après un enregistrement et rechargement", async () => {
  const wrapper = await renderStatuses();
  const original = wrapper.get('[data-testid="status-edit-btn"]');
  (original.element as HTMLButtonElement).focus();
  await original.trigger("click");
  let release!: (value: { response: { ok: true }; data: ApplicationStatusDto[] }) => void;
  mocks.find.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
  const submit = wrapper.get('[data-testid="test-status-save"]');
  (submit.element as HTMLButtonElement).focus();
  await submit.trigger("click");
  await flushPromises();
  expect(original.element.isConnected).toBe(false);
  release({ response: { ok: true }, data: [{ ...status, version: "Version modifiée" }] });
  await flushPromises();
  expect(wrapper.get('[data-testid="status-edit-btn"]').element).toHaveFocus();
  expect(mocks.update).toHaveBeenCalledOnce();
  expect(mocks.addSuccessMessage).toHaveBeenCalledWith("Statut modifié avec succès");
});

it("ne reprend pas le focus déplacé volontairement pendant le rechargement", async () => {
  const wrapper = await renderStatuses();
  const original = wrapper.get('[data-testid="status-edit-btn"]');
  (original.element as HTMLButtonElement).focus();
  await original.trigger("click");
  let release!: (value: { response: { ok: true }; data: ApplicationStatusDto[] }) => void;
  mocks.find.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
  const submit = wrapper.get('[data-testid="test-status-save"]');
  (submit.element as HTMLButtonElement).focus();
  await submit.trigger("click");
  await flushPromises();
  const outside = document.createElement("button");
  document.body.append(outside);
  outside.focus();
  release({ response: { ok: true }, data: [status] });
  await flushPromises();
  expect(outside).toHaveFocus();
  outside.remove();
});
it.each([{}, { data: {} }, { data: [], response: { ok: false } }])("restitue l’état du chargement pour %j", async (response) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    mocks.find.mockResolvedValueOnce({ response: { ok: true }, ...response });
    const w = await renderStatuses();
    if (response.response || !response.data) expect(w.get('[data-testid="statuses-error"]').text()).toContain("Erreur");
    else expect(w.find('[data-testid="statuses-empty"]').exists()).toBe(true);
  } finally {
    log.mockRestore();
  }
});
it.each([false, true])("conserve le formulaire refusé puis recharge après réussite, édition %s", async (edit) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const w = await renderStatuses();
    const method = edit ? mocks.update : mocks.create;
    method.mockResolvedValueOnce({ response: { ok: false } });
    await w.get(edit ? '[data-testid="status-edit-btn"]' : '[data-testid="add-status-btn"]').trigger("click");
    const form = w.getComponent({ name: "StatusForm" });
    form.vm.$emit("submit", { status: status.status, statusDate: null });
    await flushPromises();
    expect(w.get('[data-testid="status-form-error"]').text()).toContain("conservée");
    expect(method).toHaveBeenLastCalledWith(expect.objectContaining({ body: { status: status.status, statusDate: null } }));
    form.vm.$emit("submit", { status: status.status, statusDate: "2026-04-04", version: "V3" });
    await flushPromises();
    expect(method).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: { status: status.status, statusDate: new Date("2026-04-04"), version: "V3" } }),
    );
    expect(mocks.fetchApplication).toHaveBeenCalledExactlyOnceWith("app-at");
    expect(w.find('[data-testid="test-status-save"]').exists()).toBe(false);
  } finally {
    log.mockRestore();
  }
});
it("n’autorise pas une suppression sans statut et permet une reprise après refus", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const w = await renderStatuses();
    const modal = w.findAllComponents({ name: "DsfrModal" })[1];
    const confirm = () => modal.props("actions")[1].onClick();
    await confirm();
    expect(mocks.remove).not.toHaveBeenCalled();
    await w.get('[data-testid="status-delete-btn"]').trigger("click");
    mocks.remove.mockResolvedValueOnce({ response: { ok: false } });
    await confirm();
    expect(modal.props("opened")).toBe(true);
    expect(mocks.addErrorMessage).toHaveBeenCalledTimes(1);
    await confirm();
    await flushPromises();
    expect(mocks.remove).toHaveBeenLastCalledWith({ path: { applicationId: "app-at", statusId: "status-at" } });
    expect(modal.props("opened")).toBe(false);
    expect(mocks.addSuccessMessage).toHaveBeenCalledWith("Statut supprimé avec succès");
  } finally {
    log.mockRestore();
  }
});
it("masque les actions en lecture seule et restitue un statut inconnu sans date", async () => {
  mocks.canEdit = false;
  mocks.find.mockResolvedValueOnce({ response: { ok: true }, data: [{ id: "s", status: "autre" }] });
  const w = await renderStatuses();
  const table = w.getComponent({ name: "RefAppTable" });
  expect(table.props("columns")).toHaveLength(3);
  expect(table.props("items")[0]).toMatchObject({ Statut: "autre", Version: "Non renseignée", "Date du statut": "Non renseignée" });
});
it.each([true, false])("respecte les droits des commandes mobiles (%s)", async (editable) => {
  mocks.mobile = true;
  mocks.canEdit = editable;
  mocks.find.mockResolvedValueOnce({ response: { ok: true }, data: [{ ...status, statusDate: null, version: null }, status] });
  const w = await renderStatuses();
  const card = w.getComponent({ name: "DsfrCard" });
  expect(card.props("description")).toContain("Non renseignée");
  const modals = w.findAllComponents({ name: "DsfrModal" });
  for (const [index, action] of card.props("buttons").entries()) {
    const event = new MouseEvent("click");
    action.onClick(event);
    await flushPromises();
    expect(action.disabled).toBe(!editable);
    expect(modals[index].props("opened")).toBe(editable);
    if (editable && index === 0) w.getComponent({ name: "StatusForm" }).vm.$emit("cancel");
    else modals[index].vm.$emit("close");
    await flushPromises();
  }
});
it("retrouve Ajouter quand le statut modifié a disparu après actualisation", async () => {
  const w = await renderStatuses();
  const edit = w.get('[data-testid="status-edit-btn"]');
  (edit.element as HTMLElement).focus();
  await edit.trigger("click");
  mocks.find.mockResolvedValueOnce({ response: { ok: true }, data: [] });
  const save = w.get('[data-testid="test-status-save"]');
  (save.element as HTMLElement).focus();
  await save.trigger("click");
  await flushPromises();
  expect(w.get('[data-testid="add-status-btn"]').element).toHaveFocus();
});
