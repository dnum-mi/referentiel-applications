import { mount } from "@vue/test-utils";
import { useColumnPreferences } from "@/composables/use-column-preferences";
import ColumnCustomization from "./ColumnCustomization.vue";

vi.mock("@/stores/userStore", () => ({ useUserStore: () => ({ authenticated: true, hasPermissions: () => true }) }));

it("associe chaque largeur à un libellé et actualise la préférence partagée", async () => {
  useColumnPreferences().resetToDefaults();
  const wrapper = mount(ColumnCustomization, {
    global: { stubs: { DsfrModal: { template: '<div><slot /><slot name="footer" /></div>' } } },
  });
  await wrapper.get('[data-testid="customize-columns-button"]').trigger("click");
  const input = wrapper.get('input[id$="-label"]');
  expect(wrapper.get(`label[for="${input.attributes("id")}"]`).text()).toBe("Nom — largeur en pixels");
  expect(input.attributes("aria-describedby")).toBeTruthy();
  await input.setValue("475");
  expect(useColumnPreferences().tableColumns.value.find((column) => column.field === "label")?.width).toBe("475px");
  expect(wrapper.get('[role="status"]').text()).toContain("475 pixels");
  await wrapper.get('[data-testid="reset-columns-button"]').trigger("click");
  expect((input.element as HTMLInputElement).value).toBe("300");
  wrapper.unmount();
  useColumnPreferences().resetToDefaults();
});
it("rejette une largeur hors limites, sélectionne les colonnes et ferme le dialogue", async () => {
  const prefs = useColumnPreferences();
  prefs.resetToDefaults();
  const w = mount(ColumnCustomization, {
    global: {
      stubs: {
        DsfrModal: { name: "DsfrModal", props: ["opened"], template: "<div><slot/><slot name='footer'/></div>" },
        DsfrCheckboxSet: true,
      },
    },
  });
  await w.get('[data-testid="customize-columns-button"]').trigger("click");
  const input = w.get<HTMLInputElement>('input[id$="-label"]');
  const invalid = vi.spyOn(input.element, "reportValidity");
  await input.setValue("-1");
  expect(invalid).toHaveBeenCalled();
  expect(prefs.getColumnWidth("label")).toBe(300);
  w.getComponent({ name: "DsfrCheckboxSet" }).vm.$emit("update:modelValue", ["label"]);
  await w.vm.$nextTick();
  expect(prefs.visibleColumnFields.value).toEqual(["label"]);
  await w.get('[data-testid="close-dialog-button"]').trigger("click");
  expect(w.getComponent({ name: "DsfrModal" }).props("opened")).toBe(false);
  w.unmount();
  prefs.resetToDefaults();
});
