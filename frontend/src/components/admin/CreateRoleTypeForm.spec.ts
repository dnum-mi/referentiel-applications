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
});
