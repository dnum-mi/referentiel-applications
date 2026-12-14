import { mount, enableAutoUnmount } from "@vue/test-utils";
import SponsorEmailsInput from "./SponsorEmailsInput.vue";
enableAutoUnmount(afterEach);
describe("SponsorEmailsInput — regroupement des adresses", () => {
  it("place le focus dans la nouvelle adresse, puis revient à Ajouter après suppression de la dernière ligne", async () => {
    const wrapper = mount(SponsorEmailsInput, { attachTo: document.body, global: { stubs: { VIcon: true } } });
    const add = wrapper.get<HTMLButtonElement>('[data-testid="sponsor-email-add"]');
    add.element.focus();
    await add.trigger("click");
    expect(wrapper.get("input").element).toHaveFocus();
    const remove = wrapper.get<HTMLButtonElement>('[data-testid="sponsor-email-remove-0"]');
    remove.element.focus();
    await remove.trigger("click");
    expect(wrapper.find("input").exists()).toBe(false);
    expect(add.element).toHaveFocus();
  });

  it("retrouve une adresse survivante avec sa valeur quand une ligne est supprimée", async () => {
    const wrapper = mount(SponsorEmailsInput, {
      attachTo: document.body,
      props: { modelValue: ["premier@example.test", "second@example.test"] },
      global: { stubs: { VIcon: true } },
    });
    const remove = wrapper.get<HTMLButtonElement>('[data-testid="sponsor-email-remove-0"]');
    remove.element.focus();
    await remove.trigger("click");
    expect(wrapper.get("input").element).toHaveValue("second@example.test");
    expect(wrapper.get("input").element).toHaveFocus();
    expect(wrapper.get("input").element).toHaveAccessibleName("Email du sponsor 1");
  });
  it("nomme le groupe de plusieurs champs et conserve leurs étiquettes distinctes", () => {
    const wrapper = mount(SponsorEmailsInput, {
      attachTo: document.body,
      props: { modelValue: ["premier@example.test", "second@example.test"] },
      global: { stubs: { VIcon: true } },
    });
    expect(wrapper.get("fieldset").element).toHaveAccessibleName("Adresses email des sponsors (optionnelles)");
    const fields = wrapper.findAll("input");
    expect(fields[0].element).toHaveAccessibleName("Email du sponsor 1");
    expect(fields[1].element).toHaveAccessibleName("Email du sponsor 2");
  });
});

it("associe l'erreur de format au vrai champ sponsor puis la retire après correction", async () => {
  const wrapper = mount(SponsorEmailsInput, {
    attachTo: document.body,
    props: { modelValue: ["incorrect", "valide@example.test"] },
    global: { stubs: { VIcon: true } },
  });
  const fields = wrapper.findAll<HTMLInputElement>("input");
  expect(fields[0].element).toHaveAttribute("aria-invalid", "true");
  expect(fields[0].element).toHaveAccessibleDescription("Email invalide. Format attendu – ex : exemple@mail.fr");
  expect(fields[1].attributes("aria-invalid")).toBeUndefined();
  expect(wrapper.emitted("update:valid")?.at(-1)).toEqual([false]);
  await fields[0].setValue("corrige@example.test");
  expect(fields[0].attributes("aria-invalid")).toBeUndefined();
  expect(fields[0].attributes("aria-describedby")).toBeUndefined();
  expect(fields[1].element).toHaveValue("valide@example.test");
  expect(wrapper.emitted("update:valid")?.at(-1)).toEqual([true]);
  expect(wrapper.text()).not.toContain("Email invalide.");
});

describe("SponsorEmailsInput — état invalide (#3322)", () => {
  it.each(["", "sponsor@example.test"])("retire l’erreur pour une adresse corrigée ou optionnelle : %s", async (corrected) => {
    const wrapper = mount(SponsorEmailsInput, {
      attachTo: document.body,
      props: { modelValue: ["invalide", "autre@example.test"] },
      global: { stubs: { VIcon: true } },
    });
    const fields = wrapper.findAll("input");
    expect(fields[0].element).toHaveAttribute("aria-invalid", "true");
    expect(fields[0].element).toHaveAccessibleDescription("Email invalide. Format attendu – ex : exemple@mail.fr");
    expect(fields[1].element).not.toHaveAttribute("aria-invalid");
    expect(wrapper.emitted("update:valid")?.at(-1)).toEqual([false]);
    await wrapper.setProps({ modelValue: [corrected, "autre@example.test"] });
    expect(fields[0].element).not.toHaveAttribute("aria-invalid");
    expect(fields[0].element).not.toHaveAttribute("aria-describedby");
    expect(wrapper.emitted("update:valid")?.at(-1)).toEqual([true]);
  });
});

it("remplace une valeur effacée par une chaîne vide sans modifier les autres adresses", () => {
  const wrapper = mount(SponsorEmailsInput, { props: { modelValue: ["ancien@example.fr", "autre@example.fr"] } });
  wrapper.getComponent({ name: "DsfrInputGroup" }).vm.$emit("update:modelValue", undefined);
  expect(wrapper.emitted("update:modelValue")).toEqual([[["", "autre@example.fr"]]]);
});
