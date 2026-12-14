import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type { MditCampaignDto } from "@/client/types.gen";
import MditCampaignActions from "./MditCampaignActions.vue";
const { save, remove, errorToast } = vi.hoisted(() => ({ save: vi.fn(), remove: vi.fn(), errorToast: vi.fn() }));
vi.mock("@/api", () => ({
  default: { mditCampaignControllerUpdate: save, mditCampaignControllerCreate: save, mditCampaignControllerRemove: remove },
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: errorToast, addSuccessMessage: vi.fn() }) }));
enableAutoUnmount(afterEach);
const fixture = { id: "campaign-qa", year: 2026, label: "Campagne fictive", isActive: true } satisfies MditCampaignDto;
beforeEach(() => {
  save.mockReset();
  remove.mockReset();
  errorToast.mockReset();
});
function renderActions(create = false) {
  return mount(MditCampaignActions, {
    attachTo: document.body,
    props: { campaign: create ? undefined : fixture },
    global: {
      stubs: {
        DsfrModal: {
          props: ["opened"],
          template:
            '<section v-if="opened" role="dialog"><button class="fr-btn--close">Fermer</button><slot/><slot name="footer"/></section>',
        },
      },
    },
  });
}
describe("MditCampaignActions — erreurs du millésime", () => {
  it.each([
    { create: true, year: "1999" },
    { create: false, year: "2101" },
    { create: false, year: "2026.5" },
    { create: true, year: "" },
  ])("refuse $year et permet sa correction, création=$create", async ({ create, year }) => {
    save.mockResolvedValue({ response: { ok: true } });
    const wrapper = renderActions(create);
    await wrapper.get(`[data-testid="${create ? "admin-create-campaign-btn" : "admin-campaign-edit-btn"}"]`).trigger("click");
    const input = wrapper.get<HTMLInputElement>('[data-testid="campaign-year"]');
    const label = wrapper.get<HTMLInputElement>('[data-testid="campaign-label"]');
    const submit = wrapper.get<HTMLButtonElement>('[data-testid="admin-campaign-save-btn"]');
    await label.setValue("Libellé à conserver");
    await input.setValue(year);
    expect(input.attributes("aria-invalid")).toBeUndefined();
    submit.element.focus();
    await submit.trigger("click");
    await flushPromises();

    expect(save).not.toHaveBeenCalled();
    expect(input.element).toHaveFocus();
    expect(input.element).toHaveAttribute("aria-invalid", "true");
    expect(input.element).toHaveAccessibleDescription("Le millésime doit être une année entre 2000 et 2100.");
    expect(input.element).toHaveAccessibleName(/Année sur 4 chiffres, entre 2000 et 2100/);
    expect(label.element).toHaveValue("Libellé à conserver");

    await input.setValue("2027");
    expect(input.attributes("aria-invalid")).toBeUndefined();
    expect(input.attributes("aria-describedby")).toBeUndefined();
    expect(wrapper.text()).not.toContain("Le millésime doit être une année entre 2000 et 2100.");
    expect(input.element).toHaveAccessibleName(/Année sur 4 chiffres, entre 2000 et 2100/);
    await submit.trigger("click");
    await flushPromises();
    expect(save).toHaveBeenCalledExactlyOnceWith({
      ...(create ? {} : { path: { id: fixture.id } }),
      body: { year: 2027, label: "Libellé à conserver", isActive: true },
    });
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });
});

describe("MditCampaignActions — erreurs associées au millésime (#3322)", () => {
  it.each(["1999", "2101", "", "2026.5"])("refuse %s, conserve l’aide et autorise la correction", async (value) => {
    save.mockResolvedValue({ response: { ok: true }, data: fixture });
    const wrapper = renderActions();
    await wrapper.get('[data-testid="admin-campaign-edit-btn"]').trigger("click");
    const input = wrapper.get<HTMLInputElement>('input[data-testid="campaign-year"]');
    expect(input.element).not.toHaveAttribute("aria-invalid");
    await input.setValue(value);
    await wrapper.get('[data-testid="admin-campaign-save-btn"]').trigger("click");
    expect(save).not.toHaveBeenCalled();
    expect(input.element.value).toBe(value);
    expect(input.element).toHaveAttribute("aria-invalid", "true");
    expect(input.element).toHaveAccessibleDescription("Le millésime doit être une année entre 2000 et 2100.");
    expect(document.getElementById(input.attributes("aria-describedby") ?? "")).toHaveTextContent("Le millésime");
    expect(input.element).toHaveAccessibleName(expect.stringContaining("Année sur 4 chiffres, entre 2000 et 2100"));
    await input.setValue("2000");
    expect(input.element).not.toHaveAttribute("aria-invalid");
    expect(input.element).not.toHaveAttribute("aria-describedby");
    await wrapper.get('[data-testid="admin-campaign-save-btn"]').trigger("click");
    await flushPromises();
    expect(save).toHaveBeenCalledExactlyOnceWith({ path: { id: fixture.id }, body: { year: 2000, label: fixture.label, isActive: true } });
  });

  it("valide aussi la création et réinitialise les erreurs à la réouverture", async () => {
    save.mockResolvedValue({ response: { ok: true }, data: fixture });
    const wrapper = renderActions();
    await wrapper.setProps({ campaign: undefined });
    await wrapper.get('[data-testid="admin-create-campaign-btn"]').trigger("click");
    await wrapper.get('[data-testid="campaign-year"]').setValue("1999");
    await wrapper.get('[data-testid="admin-campaign-save-btn"]').trigger("click");
    expect(save).not.toHaveBeenCalled();
    expect(wrapper.get('input[data-testid="campaign-year"]').element).toHaveAttribute("aria-invalid", "true");
    await wrapper.get('[data-testid="admin-campaign-cancel-btn"]').trigger("click");
    await wrapper.get('[data-testid="admin-create-campaign-btn"]').trigger("click");
    expect(wrapper.get('input[data-testid="campaign-year"]').element).not.toHaveAttribute("aria-invalid");
    await wrapper.get('[data-testid="campaign-year"]').setValue("2100");
    await wrapper.get('[data-testid="admin-campaign-save-btn"]').trigger("click");
    await flushPromises();
    expect(save).toHaveBeenCalledExactlyOnceWith({ body: { year: 2100, label: undefined, isActive: true } });
  });
});
