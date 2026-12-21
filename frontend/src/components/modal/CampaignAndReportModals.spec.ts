import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, ref } from "vue";
import CreateQualityCampaignModal from "./CreateQualityCampaignModal.vue";
import ReportModal from "./ReportModal.vue";
import DeleteConfirmationModal from "./DeleteConfirmationModal.vue";

const createCampaign = vi.fn();
const proposeReport = vi.fn();
const proposeGlobalReport = vi.fn();
const addSuccessMessage = vi.fn();
vi.mock("@/stores/qualityCampaignStore", () => ({ useQualityCampaignStore: () => ({ createCampaign }) }));
vi.mock("@/composables/use-application-search", () => ({
  useApplicationSearch: () => ({ filters: ref({ search: "service" }), total: ref(18) }),
}));
vi.mock("@/stores/reportStore", () => ({ useReportStore: () => ({ proposeReport, proposeGlobalReport }) }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage }) }));

enableAutoUnmount(afterEach);
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());
const field = {
  props: { label: String, modelValue: String, placeholder: String },
  emits: ["update:modelValue"],
  template:
    '<input :value="modelValue" :placeholder="placeholder" :aria-label="label" @input="$emit(\'update:modelValue\',$event.target.value)"/>',
};
const Sponsors = defineComponent({ props: { modelValue: Array }, emits: ["update:modelValue", "update:valid"], template: "<div/>" });
const global = {
  stubs: {
    Teleport: true,
    DsfrModal: {
      props: ["opened", "title"],
      emits: ["close"],
      template:
        '<section v-if="opened"><button class="fr-btn--close" @click="$emit(\'close\')">Fermer</button>{{title}}<slot/><slot name="footer"/></section>',
    },
    DsfrInputGroup: field,
    DsfrInput: field,
    SponsorEmailsInput: Sponsors,
    DsfrButton: { props: ["label", "disabled"], template: '<button :disabled="disabled">{{label}}<slot/></button>' },
    DsfrButtonGroup: { template: "<ul><slot/></ul>" },
    DsfrAlert: { props: ["description"], template: "<div>{{description}}</div>" },
  },
};

describe("Création d’une campagne qualité", () => {
  function render() {
    const wrapper = mount(CreateQualityCampaignModal, { props: { opened: true }, global });
    const [name, message, start, end] = wrapper.findAll("input");
    const submit = wrapper.get('[data-testid="create-quality-campaign-confirm-btn"]');
    return { wrapper, name, message, start, end, submit };
  }

  it("annonce les champs obligatoires et les adresses invalides avant d’enregistrer", async () => {
    const { wrapper, name, start, submit } = render();
    expect(wrapper.text()).toContain("18 application(s)");
    await submit.trigger("click");
    expect(wrapper.text()).toContain("nom de la campagne est requis");
    await name.setValue("Campagne");
    await submit.trigger("click");
    expect(wrapper.text()).toContain("date de début est requise");
    await start.setValue("2026-01-10");
    wrapper.getComponent(Sponsors).vm.$emit("update:valid", false);
    await submit.trigger("click");
    expect(wrapper.text()).toContain("sponsors sont invalides");
    expect(createCampaign).not.toHaveBeenCalled();
    await wrapper.get('[data-testid="create-quality-campaign-cancel-btn"]').trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect(name.element.value).toBe("");
  });

  it("conserve la saisie après erreur puis envoie les filtres et les options renseignées", async () => {
    const pending = Promise.withResolvers<{ id: string }>();
    createCampaign.mockResolvedValueOnce(undefined).mockReturnValueOnce(pending.promise);
    const { wrapper, name, message, start, end, submit } = render();
    await name.setValue(" Bilan ");
    await start.setValue("2026-01-10");
    await submit.trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("Erreur lors de la création");
    expect(name.element.value.trim()).toBe("Bilan");
    expect(createCampaign).toHaveBeenLastCalledWith({
      name: "Bilan",
      filters: { search: "service" },
      startDate: new Date("2026-01-10"),
      endDate: undefined,
      sponsorEmails: undefined,
      message: undefined,
    });
    await message.setValue(" Merci ");
    await end.setValue("2026-01-31");
    wrapper.getComponent(Sponsors).vm.$emit("update:modelValue", [" test@example.test ", " "]);
    await submit.trigger("click");
    expect(submit.text()).toBe("Création…");
    expect(createCampaign).toHaveBeenLastCalledWith({
      name: "Bilan",
      filters: { search: "service" },
      startDate: new Date("2026-01-10"),
      endDate: new Date("2026-01-31"),
      sponsorEmails: ["test@example.test"],
      message: "Merci",
    });
    pending.resolve({ id: "1" });
    await flushPromises();
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect(name.element.value).toBe("");
  });
});

describe("Signalements", () => {
  it("demande une description puis envoie le signalement global une seule fois", async () => {
    const pending = Promise.withResolvers<void>();
    proposeGlobalReport.mockReturnValueOnce(pending.promise);
    const wrapper = mount(ReportModal, { props: { opened: true }, global });
    const submit = wrapper.get('[data-testid="report-submit-btn"]');
    await submit.trigger("click");
    expect(wrapper.get('[role="alert"]').text()).toContain("Veuillez décrire");
    await wrapper.get("input").setValue(" Exemple ");
    await submit.trigger("click");
    expect(submit.text()).toBe("Envoi…");
    expect(submit.element).toBeDisabled();
    expect(proposeGlobalReport).toHaveBeenCalledExactlyOnceWith("Exemple");
    pending.resolve();
    await flushPromises();
    expect(addSuccessMessage).toHaveBeenCalledOnce();
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect(wrapper.get("input").element.value).toBe("");
  });

  it("conserve la saisie sans identifiant d’application puis transmet la correction ciblée", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const wrapper = mount(ReportModal, { props: { opened: true, context: "application" }, global });
    const submit = wrapper.get('[data-testid="report-submit-btn"]');
    await wrapper.get("input").setValue("Correction");
    await submit.trigger("click");
    expect(error).toHaveBeenCalledOnce();
    expect(wrapper.get('[role="alert"]').text()).toContain("saisie est conservée");
    expect(wrapper.get("input").element.value).toBe("Correction");
    await wrapper.setProps({ applicationId: "app" });
    await submit.trigger("click");
    await flushPromises();
    expect(proposeReport).toHaveBeenCalledExactlyOnceWith("app", "Correction");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });
});

it("rend le focus à la fermeture de suppression et refuse les doubles confirmations", async () => {
  const wrapper = mount(DeleteConfirmationModal, { props: { opened: false, itemName: "une entrée" }, attachTo: document.body, global });
  await wrapper.setProps({ opened: true });
  await flushPromises();
  expect(wrapper.get(".fr-btn--close").element).toHaveFocus();
  const confirm = wrapper.get('[data-testid="delete-confirm-btn"]');
  await confirm.trigger("click");
  await wrapper.setProps({ isSubmitting: true, errorMessage: "Erreur" });
  await confirm.trigger("click");
  expect(wrapper.emitted("confirm")).toHaveLength(1);
  expect(wrapper.text()).toContain("Erreur");
  await wrapper.get('[data-testid="delete-cancel-btn"]').trigger("click");
  expect(wrapper.emitted("cancel")).toHaveLength(1);
  await wrapper.setProps({ opened: false });
  expect(wrapper.find(".fr-btn--close").exists()).toBe(false);
});
