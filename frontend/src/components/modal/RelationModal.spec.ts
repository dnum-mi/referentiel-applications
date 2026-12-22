import { mount } from "@vue/test-utils";
import { DsfrTag } from "@gouvminint/vue-dsfr";
import { nextTick } from "vue";
import { RelationType, type RelationDto } from "@/client/types.gen";
import SuggestionsInput from "../SuggestionsInput.vue";
import RelationModal from "./RelationModal.vue";

const { searchApplications } = vi.hoisted(() => ({ searchApplications: vi.fn() }));
vi.mock("@/composables/use-application-search", () => ({
  useApplicationSearch: () => ({ searchApplications }),
}));

const relation: RelationDto = {
  id: "relation-1",
  applicationSourceId: "source",
  applicationTargetId: "target",
  sourceApplication: { id: "source", label: "Application source" },
  targetApplication: { id: "target", label: "Application cible" },
  type: RelationType.IS_PART_OF,
  mediationServiceId: "mediation",
  mediationService: { id: "mediation", label: "Service de médiation" },
};

function renderModal(mode: "add" | "edit", applicationId = "source") {
  return mount(RelationModal, {
    shallow: true,
    props: {
      mode,
      applicationId,
      applicationLabel: "Application source",
      opened: true,
      title: mode === "add" ? "Ajouter une relation" : "Modifier une relation",
      relation: mode === "edit" ? relation : null,
    },
    global: {
      stubs: {
        DsfrModal: { name: "DsfrModal", emits: ["close"], template: '<div><slot /><slot name="footer" /></div>' },
        DsfrButton: { props: ["label"], template: "<button>{{ label }}</button>" },
        DsfrAlert: { props: ["description"], template: "<div>{{ description }}</div>" },
        DsfrTag: { props: ["label"], template: "<span>{{ label }}</span>" },
      },
    },
  });
}

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("RelationModal", () => {
  it("retire la cible en un seul clic sans réafficher le tag de repli, avec annonce et focus", async () => {
    vi.useFakeTimers();
    searchApplications.mockResolvedValue({ results: [relation.targetApplication] });
    const wrapper = mount(RelationModal, {
      attachTo: document.body,
      props: { mode: "add", applicationId: "source", applicationLabel: "Application source", opened: true, title: "Ajouter une relation" },
      global: {
        components: { DsfrTag },
        stubs: {
          DsfrModal: { template: '<div><slot /><slot name="footer" /></div>' },
          DsfrSelect: true,
          DsfrTooltip: true,
        },
      },
    });
    try {
      const input = wrapper.get('[data-testid="relation-suggestions-input"] input');
      await input.setValue("app");
      await vi.advanceTimersByTimeAsync(300);
      const option = wrapper.get('[role="option"]').element;
      if (!(option instanceof HTMLElement)) throw new Error("Suggestion HTML absente.");
      option.scrollIntoView = vi.fn();
      await input.trigger("keydown", { key: "ArrowDown" });
      await input.trigger("keydown", { key: "Enter" });
      await wrapper.get("button.fr-tag").trigger("click");
      await nextTick();
      expect(wrapper.find("button.fr-tag").exists()).toBe(false);
      expect(document.activeElement).toBe(input.element);
      expect(wrapper.get('[data-testid="relation-suggestions-input"] output').text()).toBe("Sélection retirée : Application cible.");
      await wrapper.get('[data-testid="relation-save-btn"]').trigger("click");
      expect(wrapper.emitted("addRelation")).toBeUndefined();
      expect(wrapper.get('[role="alert"]').text()).toContain("L'application cible est requise.");
    } finally {
      wrapper.unmount();
    }
  });

  it("retire le service de médiation prérempli et met à jour le modèle sans perdre le focus", async () => {
    const wrapper = mount(RelationModal, {
      attachTo: document.body,
      props: {
        mode: "edit",
        applicationId: "source",
        applicationLabel: "Application source",
        opened: true,
        title: "Modifier une relation",
        relation,
      },
      global: {
        components: { DsfrTag },
        stubs: {
          DsfrModal: { template: '<div><slot /><slot name="footer" /></div>' },
          DsfrSelect: true,
          DsfrTooltip: true,
        },
      },
    });
    try {
      await wrapper.get("button.fr-tag").trigger("click");
      await nextTick();
      const input = wrapper.get('[data-testid="relation-suggestions-mediation-service-input"] input');
      expect(document.activeElement).toBe(input.element);
      expect(wrapper.find("button.fr-tag").exists()).toBe(false);
      expect(wrapper.get('[data-testid="relation-suggestions-mediation-service-input"] output').text()).toBe(
        "Sélection retirée : Service de médiation.",
      );
      await wrapper.get('[data-testid="edit-relation-save-btn"]').trigger("click");
      expect(wrapper.emitted("updateRelation")).toEqual([
        [
          {
            id: "relation-1",
            applicationSourceId: "source",
            applicationTargetId: "target",
            type: RelationType.IS_PART_OF,
            mediationServiceId: null,
          },
        ],
      ]);
    } finally {
      wrapper.unmount();
    }
  });

  it("valide la cible et crée la relation avec son service de médiation", async () => {
    const wrapper = renderModal("add");
    await wrapper.get('[data-testid="relation-save-btn"]').trigger("click");
    expect(wrapper.emitted("addRelation")).toBeUndefined();
    expect(wrapper.get('[role="alert"]').isVisible()).toBe(true);

    const [targetInput, mediationInput] = wrapper.findAllComponents(SuggestionsInput);
    targetInput.vm.$emit("update:selectedValue", relation.targetApplication);
    mediationInput.vm.$emit("update:selectedValue", relation.mediationService);
    await wrapper.get('[data-testid="relation-save-btn"]').trigger("click");

    expect(wrapper.emitted("addRelation")).toEqual([
      [
        {
          applicationTargetId: "target",
          type: RelationType.IS_PART_OF,
          mediationServiceId: "mediation",
        },
      ],
    ]);
    expect(wrapper.emitted("close")).toBeUndefined();
    wrapper.unmount();
  });

  it("prévisualise et conserve le sens de « Remplace »", async () => {
    const wrapper = renderModal("add");
    wrapper.getComponent({ name: "DsfrSelect" }).vm.$emit("update:modelValue", RelationType.IN_REPLACEMENT_OF);
    wrapper.findAllComponents(SuggestionsInput)[0].vm.$emit("update:selectedValue", { id: "c", label: "C" });
    await nextTick();
    expect(wrapper.text()).toContain("Application source remplace C");
    await wrapper.get('[data-testid="relation-save-btn"]').trigger("click");
    expect(wrapper.emitted("addRelation")).toEqual([
      [{ applicationTargetId: "c", type: RelationType.IN_REPLACEMENT_OF, mediationServiceId: null }],
    ]);
    wrapper.unmount();
  });

  it("met à jour la cible depuis la fiche source et permet d'effacer la médiation", async () => {
    const wrapper = renderModal("edit");
    const [targetInput, mediationInput] = wrapper.findAllComponents(SuggestionsInput);
    targetInput.vm.$emit("update:selectedValue", { id: "new-target", label: "Nouvelle cible" });
    mediationInput.vm.$emit("update:selectedValue", undefined);
    await wrapper.get('[data-testid="edit-relation-save-btn"]').trigger("click");

    expect(wrapper.emitted("updateRelation")).toEqual([
      [
        {
          id: "relation-1",
          applicationSourceId: "source",
          applicationTargetId: "new-target",
          type: RelationType.IS_PART_OF,
          mediationServiceId: null,
        },
      ],
    ]);
    wrapper.unmount();
  });

  it("préserve le sens d’un remplacement entrant sans fermer avant la réponse du serveur", async () => {
    const wrapper = renderModal("edit", "target");
    await wrapper.setProps({ relation: { ...relation, type: RelationType.IN_REPLACEMENT_OF } });
    expect(wrapper.getComponent({ name: "DsfrSelect" }).props("modelValue")).toBe("successor");
    await wrapper.get('[data-testid="edit-relation-save-btn"]').trigger("click");
    expect(wrapper.emitted("updateRelation")).toEqual([
      [
        expect.objectContaining({
          applicationSourceId: "source",
          applicationTargetId: "target",
          type: RelationType.IN_REPLACEMENT_OF,
        }),
      ],
    ]);
    expect(wrapper.emitted("close")).toBeUndefined();
    wrapper.unmount();
  });

  it("garde la source en lecture seule et le sens de stockage depuis la fiche cible", async () => {
    const wrapper = renderModal("edit", "target");
    expect(wrapper.get('[data-testid="relation-linked-application"]').text()).toContain("Application source");
    expect(wrapper.findAllComponents(SuggestionsInput)).toHaveLength(1);
    await wrapper.get('[data-testid="edit-relation-save-btn"]').trigger("click");

    expect(wrapper.emitted("updateRelation")).toEqual([
      [
        {
          id: "relation-1",
          applicationSourceId: "source",
          applicationTargetId: "target",
          type: RelationType.IS_PART_OF,
          mediationServiceId: "mediation",
        },
      ],
    ]);
    wrapper.unmount();
  });

  it("réinitialise la sélection et l'erreur quand la modale d'ajout est rouverte", async () => {
    const wrapper = renderModal("add");
    wrapper.findAllComponents(SuggestionsInput)[0].vm.$emit("update:selectedValue", relation.targetApplication);
    await wrapper.setProps({ opened: false });
    await wrapper.setProps({ opened: true });
    expect(wrapper.get('[role="alert"]').text()).toBe("");
    await wrapper.get('[data-testid="relation-save-btn"]').trigger("click");
    expect(wrapper.emitted("addRelation")).toBeUndefined();
    expect(wrapper.get('[role="alert"]').text()).toBe("L'application cible est requise.");
    await wrapper.setProps({ opened: false });
    await wrapper.setProps({ opened: true });
    expect(wrapper.get('[role="alert"]').text()).toBe("");
    wrapper.unmount();
  });

  it("neutralise tous les filtres de relations dans les deux champs de recherche", async () => {
    searchApplications.mockResolvedValue({ results: [relation.targetApplication] });
    const wrapper = renderModal("add");
    for (const input of wrapper.findAllComponents(SuggestionsInput)) {
      const results = await input.props("searchDataFunction")!("application");
      expect(results).toEqual([relation.targetApplication]);
      expect(searchApplications).toHaveBeenLastCalledWith(
        {
          search: "application",
          pageSize: 10,
          relationAppId: undefined,
          is_part_of: "NEUTRAL",
          is_data_user_of: "NEUTRAL",
          is_service_user_of: "NEUTRAL",
          in_replacement_of: "NEUTRAL",
          use_sso_of: "NEUTRAL",
          is_correlated_with: "NEUTRAL",
          is_mediation_service: "NEUTRAL",
        },
        false,
      );
    }
    await nextTick();
    wrapper.unmount();
  });
});

it("exige un type et une source, et distingue une relation disparue en édition", async () => {
  const wrapper = renderModal("add", "");
  wrapper.findAllComponents(SuggestionsInput)[0].vm.$emit("update:selectedValue", relation.targetApplication);
  const type = wrapper.getComponent({ name: "DsfrSelect" });
  type.vm.$emit("update:modelValue", "");
  await wrapper.get('[data-testid="relation-save-btn"]').trigger("click");
  expect(wrapper.text()).toContain("type de relation est requis");
  type.vm.$emit("update:modelValue", RelationType.IS_PART_OF);
  await wrapper.get('[data-testid="relation-save-btn"]').trigger("click");
  expect(wrapper.text()).toContain("source est introuvable");
  await wrapper.setProps({ mode: "edit", applicationId: "source", relation: null });
  await wrapper.get('[data-testid="edit-relation-save-btn"]').trigger("click");
  expect(wrapper.text()).toContain("relation à mettre à jour est introuvable");
  await wrapper.get('[data-testid="edit-relation-cancel-btn"]').trigger("click");
  wrapper.getComponent({ name: "DsfrModal" }).vm.$emit("close");
  expect(wrapper.emitted("close")).toHaveLength(2);
  wrapper.unmount();
});

it("refuse l’auto-succession puis émet la relation orientée et relaie une interdiction", async () => {
  const wrapper = renderModal("add");
  const target = wrapper.findAllComponents(SuggestionsInput)[0];
  const type = wrapper.getComponent({ name: "DsfrSelect" });
  target.vm.$emit("update:selectedValue", relation.sourceApplication);
  type.vm.$emit("update:modelValue", "successor");
  await wrapper.get('[data-testid="relation-save-btn"]').trigger("click");
  expect(wrapper.text()).toContain("propre successeur");
  target.vm.$emit("update:selectedValue", relation.targetApplication);
  await wrapper.get('[data-testid="relation-save-btn"]').trigger("click");
  expect(wrapper.emitted("addRelation")).toEqual([[{ successorId: "target", mediationServiceId: null }]]);
  await wrapper.setProps({ successorForbidden: true });
  expect(wrapper.text()).toContain("personne habilitée");
  type.vm.$emit("update:modelValue", RelationType.IS_PART_OF);
  await nextTick();
  expect(wrapper.text()).not.toContain("personne habilitée");
  wrapper.unmount();
});
