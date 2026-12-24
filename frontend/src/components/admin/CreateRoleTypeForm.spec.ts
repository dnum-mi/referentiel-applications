import { mount } from "@vue/test-utils";
import CreateRoleTypeForm from "./CreateRoleTypeForm.vue";

describe("CreateRoleTypeForm", () => {
  it("valide les champs, conserve la saisie après un doublon et permet de corriger le code", async () => {
    const wrapper = mount(CreateRoleTypeForm);
    const [code, label] = wrapper.findAll("input");
    const submit = wrapper.get('button[type="submit"]');
    expect(submit.element).toBeDisabled();
    await code.setValue("   ");
    await label.setValue(" Sécurité ");
    expect(submit.element).toBeDisabled();
    await code.setValue(" SSI ");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("submit")).toEqual([[{ code: "SSI", label: "Sécurité", description: undefined }]]);

    await wrapper.setProps({ codeError: "Ce code existe déjà." });
    expect(wrapper.text()).toContain("Ce code existe déjà.");
    expect(label.element.value).toBe(" Sécurité ");
    await code.setValue("SSI2");
    await wrapper.get("textarea").setValue("Description du rôle");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("submit")?.at(-1)).toEqual([{ code: "SSI2", label: "Sécurité", description: "Description du rôle" }]);
  });

  it("n’envoie aucune création incomplète ou déjà en cours et laisse annuler après une erreur", async () => {
    const wrapper = mount(CreateRoleTypeForm);
    const [code, label] = wrapper.findAll("input");
    const form = wrapper.get("form");
    await form.trigger("submit");
    await code.setValue("MOA");
    await label.setValue("  ");
    await form.trigger("submit");
    await label.setValue("Pilotage");
    await wrapper.setProps({ saving: true });
    await form.trigger("submit");
    expect(wrapper.get('button[type="button"]').element).toBeDisabled();
    expect(wrapper.emitted("submit")).toBeUndefined();
    await wrapper.setProps({ saving: false, error: "Création refusée" });
    expect(wrapper.get('form > [role="alert"]').text()).toBe("Création refusée");
    expect(label.element).toHaveValue("Pilotage");
    await wrapper.get('button[type="button"]').trigger("click");
    expect(wrapper.emitted("cancel")).toHaveLength(1);
  });
});
