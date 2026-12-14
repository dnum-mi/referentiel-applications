import { defineComponent, h, reactive } from "vue";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type { TechnicalDebtPoint } from "./use-application-search";
import { useTechnicalDebtChart } from "./use-technical-debt-chart";

enableAutoUnmount(afterEach);
const first: TechnicalDebtPoint = {
  id: "1",
  label: "Première",
  shortName: null,
  technicalDebtInfo: { technicalMaturity: 4, businessMaturity: 3 },
};
const second: TechnicalDebtPoint = { ...first, id: "2", label: "Deuxième" };
const observe = vi.fn();
const disconnect = vi.fn();
beforeEach(() => {
  observe.mockClear();
  disconnect.mockClear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = observe;
      disconnect = disconnect;
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

function render(withContainer = true) {
  const props = reactive<{ data: TechnicalDebtPoint[]; height?: number }>({ data: [first, second] });
  const component = defineComponent({
    setup() {
      const { containerRef, svgRef } = useTechnicalDebtChart(props);
      return () =>
        withContainer
          ? h("div", { ref: containerRef }, [h("section", { tabindex: -1 }, [h("svg", { ref: svgRef, id: "portefeuille" })])])
          : null;
    },
  });
  const wrapper = mount(component, { attachTo: document.body });
  return { props, wrapper };
}

it("rend le focus à la zone du diagramme quand le point sélectionné disparaît", async () => {
  const { props, wrapper } = render();
  await flushPromises();
  const link = wrapper.get<SVGAElement>('[data-application-id="1"]').element;
  link.focus();
  expect(link).toHaveFocus();
  props.data = [second];
  await flushPromises();
  expect(wrapper.get("section").element).toHaveFocus();
  expect(wrapper.find('[data-application-id="1"]').exists()).toBe(false);
  expect(wrapper.get('[data-application-id="2"]').element).not.toHaveFocus();
});

it("recalcule le tracé à hauteur modifiée sans créer de seconde légende", async () => {
  const { props, wrapper } = render();
  await flushPromises();
  expect(observe).toHaveBeenCalledWith(wrapper.element);
  const svg = wrapper.get("svg");
  expect(svg.attributes("viewBox")).toBe("0 0 640 700");
  const before = wrapper.get("circle").attributes("cy");
  props.height = 840;
  await flushPromises();
  expect(svg.attributes("viewBox")).toBe("0 0 640 840");
  expect(wrapper.get("circle").attributes("cy")).not.toBe(before);
  expect(wrapper.findAll("linearGradient")).toHaveLength(1);
  props.height = 20;
  await flushPromises();
  expect(svg.attributes("viewBox")).toBe("0 0 640 600");
  expect(wrapper.findAll('[role="tooltip"]')).toHaveLength(1);
  wrapper.unmount();
  expect(disconnect).toHaveBeenCalledTimes(1);
});

it("ne tente pas d’observer ni de dessiner un conteneur absent", async () => {
  const { props, wrapper } = render(false);
  props.data = [];
  await flushPromises();
  expect(observe).not.toHaveBeenCalled();
  expect(wrapper.find("svg").exists()).toBe(false);
  wrapper.unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});
