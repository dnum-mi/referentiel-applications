import { enableAutoUnmount, mount } from "@vue/test-utils";
import TechnicalDebtCard from "./TechnicalDebtCard.vue";

enableAutoUnmount(afterEach);
const info = { id: "dette", applicationId: "application" };
const global = {
  stubs: {
    DsfrBadge: { props: ["type", "label"], template: '<span :data-type="type">{{label}}</span>' },
    DsfrButton: { props: ["label", "disabled"], template: '<button :disabled="disabled">{{label}}</button>' },
  },
};

it("propose l’ajout ou l’édition selon l’existence des informations et les droits", async () => {
  const wrapper = mount(TechnicalDebtCard, { global, props: { technicalDebtInfo: null, canEdit: false } });
  expect(wrapper.get("button").element).toBeDisabled();
  expect(wrapper.text()).toContain("Aucune information");
  await wrapper.setProps({ canEdit: true });
  await wrapper.get("button").trigger("click");
  expect(wrapper.emitted("create")).toHaveLength(1);
  await wrapper.setProps({ technicalDebtInfo: info });
  expect(wrapper.findAll("span").map((badge) => badge.text())).toEqual(["Non notée", "Non notée", "Non notée"]);
  await wrapper.get("button").trigger("click");
  expect(wrapper.emitted("edit")).toHaveLength(1);
});

it("affiche les notes précises, les seuils de couleur et le millésime", async () => {
  const wrapper = mount(TechnicalDebtCard, {
    global,
    props: {
      canEdit: true,
      technicalDebtInfo: { ...info, millesime: 2026, technicalMaturity: 1, businessMaturity: 2, costContainment: 2.7 },
    },
  });
  expect(wrapper.text()).toContain("Millésime 2026");
  expect(wrapper.get('[data-type="error"]').text()).toBe("1/5 - Faible");
  expect(wrapper.get('[data-type="warning"]').text()).toBe("2/5 - Moyen");
  expect(wrapper.get('[data-testid="costContainment-badge"]').text()).toBe("2.7/5 - Correct");
  await wrapper.setProps({ technicalDebtInfo: { ...info, technicalMaturity: 4.7, businessMaturity: Number.NaN } });
  expect(wrapper.get('[data-type="success"]').text()).toBe("4.7/5 - Excellent");
  expect(wrapper.get('[data-testid="businessMaturity-badge"]').text()).toContain("Non défini");
});
