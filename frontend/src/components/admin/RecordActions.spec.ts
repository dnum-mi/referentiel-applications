import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { effectScope } from "vue";
import BusinessDivisionActions from "./BusinessDivisionActions.vue";
import LabelSourceActions from "./LabelSourceActions.vue";
import TagActions from "./TagActions.vue";
import MditCampaignActions from "./MditCampaignActions.vue";
import { useRecordActions } from "./useRecordActions";

const { create, update, remove, success, error } = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/api", () => ({
  default: {
    businessDivisionControllerCreate: create,
    businessDivisionControllerUpdate: update,
    businessDivisionControllerRemove: remove,
    labelSourceControllerCreate: create,
    labelSourceControllerUpdate: update,
    labelSourceControllerRemove: remove,
    tagsControllerCreate: create,
    tagsControllerUpdate: update,
    tagsControllerDelete: remove,
    mditCampaignControllerCreate: create,
    mditCampaignControllerUpdate: update,
    mditCampaignControllerRemove: remove,
  },
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage: success, addErrorMessage: error }) }));
enableAutoUnmount(afterEach);
const ok = { response: { ok: true, status: 200 } };
beforeEach(() => {
  vi.resetAllMocks();
  for (const action of [create, update, remove]) action.mockResolvedValue(ok);
});

const global = {
  stubs: {
    DsfrModal: { props: ["opened"], template: '<div v-if="opened" role="dialog"><slot/><slot name="footer"/></div>' },
    DsfrButtonGroup: { template: "<ul><slot/></ul>" },
    DsfrButton: { props: ["label", "disabled"], template: '<button :disabled="disabled">{{label}}</button>' },
    DsfrInputGroup: {
      props: ["modelValue", "errorMessage"],
      emits: ["update:modelValue"],
      template: '<label><input :value="modelValue" @input="$emit(\'update:modelValue\',$event.target.value)"/>{{errorMessage}}</label>',
    },
    DsfrToggleSwitch: { template: '<input type="checkbox" @change="$emit(\'update:modelValue\',false)"/>' },
    DsfrAlert: { props: ["description"], template: "<div>{{description}}</div>" },
  },
};
const records = [
  {
    name: "direction",
    render: (existing: boolean) =>
      mount(BusinessDivisionActions, { global, props: { businessDivision: existing ? { id: "id", label: "Avant" } : undefined } }),
    value: " Après ",
    body: { label: "Après" },
    event: "fetchBusinessDivisions",
    conflict: "existe déjà avec ce nom",
  },
  {
    name: "source",
    render: (existing: boolean) =>
      mount(LabelSourceActions, { global, props: { labelSource: existing ? { id: "id", source: "AVANT" } : undefined } }),
    value: "APRÈS",
    body: { source: "APRÈS" },
    event: "fetchLabelSources",
    conflict: "valeur est incorrecte",
  },
  {
    name: "tag",
    render: (existing: boolean) =>
      mount(TagActions, { global, props: { tag: existing ? { id: "id", name: "avant", createdAt: "2026-01-02" } : undefined } }),
    value: "apres",
    body: { name: "apres" },
    event: "fetchTags",
    conflict: "Erreur lors de la sauvegarde",
  },
  {
    name: "campagne",
    render: (existing: boolean) =>
      mount(MditCampaignActions, {
        global,
        props: { campaign: existing ? { id: "id", year: 2026, label: "Exemple", isActive: true } : undefined },
      }),
    value: "2027",
    body: { year: 2027, label: "Après", isActive: false },
    event: "fetchCampaigns",
    conflict: "existe déjà pour ce millésime",
  },
];

describe.each(records)("Gestion $name", ({ name, render, value, body, event, conflict }) => {
  it.each([false, true])("sauvegarde, ferme la modale et actualise la liste (édition %s)", async (existing) => {
    const wrapper = render(existing);
    await wrapper.get("button").trigger("click");
    await wrapper.get("input").setValue(value);
    if (name === "campagne") {
      await wrapper.findAll("input")[1].setValue("Après");
      await wrapper.get('input[type="checkbox"]').trigger("change");
    }
    await wrapper
      .get('[role="dialog"] button[data-testid*="save"], [role="dialog"] button[data-testid*="delete-confirm"]')
      .trigger("click");
    await flushPromises();
    if (existing) expect(update).toHaveBeenCalledExactlyOnceWith({ path: { id: "id" }, body });
    else expect(create).toHaveBeenCalledExactlyOnceWith({ body });
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(wrapper.emitted(event)).toHaveLength(1);
    expect(success).toHaveBeenCalledWith(expect.stringContaining("succès"));
  });

  it("affiche l’explication de l’erreur tout en conservant la modification", async () => {
    update.mockResolvedValueOnce({ response: { ok: false, status: name === "source" ? 400 : 409 } });
    const wrapper = render(true);
    await wrapper.get("button").trigger("click");
    await wrapper
      .get('[role="dialog"] button[data-testid*="save"], [role="dialog"] button[data-testid*="delete-confirm"]')
      .trigger("click");
    await flushPromises();
    expect(wrapper.get('[role="dialog"]').text()).toContain(conflict);
    expect(wrapper.emitted(event)).toBeUndefined();
    await wrapper.get('[role="dialog"] button').trigger("click");
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });

  it("demande confirmation, permet d’annuler puis supprime et recharge", async () => {
    const wrapper = render(true);
    const open = wrapper.findAll("button")[1];
    await open.trigger("click");
    await wrapper.get('[role="dialog"] button').trigger("click");
    expect(remove).not.toHaveBeenCalled();
    await open.trigger("click");
    await wrapper
      .get('[role="dialog"] button[data-testid*="save"], [role="dialog"] button[data-testid*="delete-confirm"]')
      .trigger("click");
    await flushPromises();
    expect(remove).toHaveBeenCalledExactlyOnceWith({ path: { id: "id" } });
    expect(wrapper.emitted(event)).toHaveLength(1);
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });
});

it("refuse un libellé de direction vide sans requête", async () => {
  const wrapper = records[0].render(false);
  await wrapper.get("button").trigger("click");
  await wrapper.get('[role="dialog"] button[data-testid*="save"], [role="dialog"] button[data-testid*="delete-confirm"]').trigger("click");
  expect(wrapper.text()).toContain("obligatoire");
  expect(create).not.toHaveBeenCalled();
});

it("évite les envois concurrents, accepte l’absence de réponse et réactive les commandes après incident", async () => {
  const scope = effectScope();
  let id: string | undefined;
  const refresh = vi.fn();
  const operations = scope.run(() =>
    useRecordActions({
      id: () => id,
      remove,
      refresh,
      closeEditor: vi.fn(),
      messages: {
        created: "créé",
        updated: "modifié",
        deleted: "supprimé",
        saveFailed: "sauvegarde impossible",
        deleteFailed: "suppression impossible",
        byStatus: { 400: "données invalides" },
      },
    }),
  )!;
  try {
    await operations.deleteRecord();
    expect(remove).not.toHaveBeenCalled();
    id = "id";
    const pending = Promise.withResolvers<never>();
    update.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ error: {} });
    const save = operations.save(update);
    await operations.save(update);
    expect(update).toHaveBeenCalledOnce();
    pending.reject(new Error("réseau"));
    await save;
    expect(operations.isSaving.value).toBe(false);
    expect(operations.errorMessage.value).toBe("sauvegarde impossible");
    await operations.save(update);
    expect(operations.errorMessage.value).toBe("sauvegarde impossible");
    remove.mockRejectedValueOnce(new Error("réseau"));
    await Promise.all([operations.deleteRecord(), operations.deleteRecord()]);
    expect(remove).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith("suppression impossible");
    expect(operations.isDeleting.value).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  } finally {
    scope.stop();
  }
});
