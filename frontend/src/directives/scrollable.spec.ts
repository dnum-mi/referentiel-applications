import { enableAutoUnmount, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { vScrollable } from "./scrollable";

enableAutoUnmount(afterEach);
afterEach(() => vi.unstubAllGlobals());

function mountRegion() {
  return mount(
    {
      directives: { scrollable: vScrollable },
      template: '<section v-scrollable aria-label="Résultats"><table></table></section>',
    },
    { attachTo: document.body },
  );
}

describe("Zone défilante", () => {
  it("suit le débordement horizontal et vertical, les ajouts tardifs et le démontage", async () => {
    let measure!: () => void;
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          measure = callback;
        }
        observe = observe;
        disconnect = disconnect;
      },
    );
    const wrapper = mountRegion();
    const element = wrapper.element as HTMLElement;
    expect(element.tabIndex).toBe(-1);
    element.focus();
    expect(element).toHaveFocus();
    expect(observe).toHaveBeenCalledWith(element);
    expect(observe).toHaveBeenCalledWith(wrapper.get("table").element);
    let width = 310;
    let height = 180;
    Object.defineProperties(element, {
      clientWidth: { value: 300 },
      clientHeight: { value: 200 },
      scrollWidth: { get: () => width },
      scrollHeight: { get: () => height },
    });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    element.replaceChildren(svg);
    await nextTick();
    expect(observe).toHaveBeenCalledWith(svg);
    expect(element.tabIndex).toBe(0);
    width = 300;
    height = 220;
    measure();
    expect(element.tabIndex).toBe(0);
    height = 200;
    measure();
    expect(element.tabIndex).toBe(-1);
    disconnect.mockClear();
    observe.mockClear();
    wrapper.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    element.replaceChildren();
    await nextTick();
    expect(observe).not.toHaveBeenCalled();
  });

  it("mesure encore les changements de contenu sans ResizeObserver", async () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const wrapper = mountRegion();
    Object.defineProperty(wrapper.element, "scrollWidth", { value: 500 });
    wrapper.element.append(document.createElement("table"));
    await nextTick();
    expect(wrapper.attributes("tabindex")).toBe("0");
    wrapper.unmount();
  });
});
