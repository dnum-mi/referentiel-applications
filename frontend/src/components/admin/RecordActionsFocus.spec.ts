import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";

import BusinessDivisionActions from "./BusinessDivisionActions.vue";
import LabelSourceActions from "./LabelSourceActions.vue";
import MditCampaignActions from "./MditCampaignActions.vue";
const { save, remove, errorToast } = vi.hoisted(() => ({ save: vi.fn(), remove: vi.fn(), errorToast: vi.fn() }));
vi.mock("@/api", () => ({
  default: {
    businessDivisionControllerUpdate: save,
    businessDivisionControllerRemove: remove,
    labelSourceControllerUpdate: save,
    labelSourceControllerRemove: remove,
    mditCampaignControllerUpdate: save,
    mditCampaignControllerRemove: remove,
  },
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: errorToast, addSuccessMessage: vi.fn() }) }));
enableAutoUnmount(afterEach);

const options = {
  attachTo: document.body,
  global: {
    stubs: {
      DsfrModal: {
        props: ["opened"],
        template:
          '<section v-if="opened" role="dialog"><button class="fr-btn--close">Fermer</button><slot/><slot name="footer"/></section>',
      },
    },
  },
};
const cases = [
  {
    name: "Direction métier",
    render: () =>
      mount(BusinessDivisionActions, { ...options, props: { businessDivision: { id: "business-qa", label: "Direction fictive" } } }),
    prefix: "admin-business-division-",
    save: "admin-business-division-save-btn",
    subject: "direction métier",
  },
  {
    name: "Source",
    render: () => mount(LabelSourceActions, { ...options, props: { labelSource: { id: "source-qa", source: "SOURCE_QA" } } }),
    prefix: "admin-label-source-",
    save: "admin-save-perms-btn",
    subject: "source",
  },
  {
    name: "Campagne",
    render: () =>
      mount(MditCampaignActions, {
        ...options,
        props: { campaign: { id: "campaign-qa", year: 2026, label: "Campagne fictive", isActive: true } },
      }),
    prefix: "admin-campaign-",
    save: "admin-campaign-save-btn",
    subject: "campagne",
  },
];
beforeEach(() => {
  save.mockReset();
  remove.mockReset();
  errorToast.mockReset();
});
describe.each(cases)("$name — mutation différée et focus", ({ prefix, save: saveId, render, subject }) => {
  const confirmPrefix = subject === "source" ? "admin-" : prefix;
  it.each([
    { action: "save", moveFocus: false },
    { action: "save", moveFocus: true },
    { action: "delete", moveFocus: false },
    { action: "delete", moveFocus: true },
  ] as const)("$action : restaure le contexte, choix volontaire=$moveFocus", async ({ action, moveFocus }) => {
    const pending = Promise.withResolvers<unknown>();
    const mutation = action === "save" ? save : remove;
    mutation.mockReturnValueOnce(pending.promise);
    const wrapper = render();
    await wrapper.get('[data-testid="' + (action === "save" ? prefix + "edit-btn" : prefix + "delete-btn") + '"]').trigger("click");
    const button = wrapper.get<HTMLButtonElement>(
      '[data-testid="' + (action === "save" ? saveId : confirmPrefix + "delete-confirm-btn") + '"]',
    );
    button.element.focus();
    await button.trigger("click");
    expect(button.element).toBeDisabled();
    // Simuler la perte de focus du bouton désactivé pendant la requête.
    const transient = document.createElement("button");
    document.body.append(transient);
    transient.focus();
    transient.remove();
    await flushPromises();
    const close = wrapper.get<HTMLButtonElement>(".fr-btn--close");
    expect(close.element).toHaveFocus();
    const cancel = wrapper.get<HTMLButtonElement>(
      '[data-testid="' + (action === "save" ? confirmPrefix + "cancel-btn" : confirmPrefix + "delete-cancel-btn") + '"]',
    );
    if (moveFocus) cancel.element.focus();
    pending.resolve({ response: { ok: false, status: 500 }, error: "refus fictif" });
    await flushPromises();
    expect(moveFocus ? cancel.element : button.element).toHaveFocus();
    expect(button.element).not.toBeDisabled();
    if (action === "save") expect(wrapper.get('[role="dialog"]').text()).toContain("Erreur lors de la sauvegarde de la " + subject);
    else expect(errorToast).toHaveBeenCalledWith("Erreur lors de la suppression de la " + subject);
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
  });
});
