import type { ObjectDirective } from "vue";

const cleanup = new WeakMap<HTMLElement, () => void>();

/** Ne crée une étape de tabulation que lorsque le contenu défile. Le conteneur reste une cible de focus par script. */
export const vScrollable: ObjectDirective<HTMLElement> = {
  mounted(element) {
    function measure() {
      element.tabIndex = element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight ? 0 : -1;
    }

    const resize = globalThis.ResizeObserver && new ResizeObserver(measure);
    function observeContent() {
      if (resize) {
        resize.disconnect();
        resize.observe(element);
        for (const child of element.children) resize.observe(child);
      }
      measure();
    }

    // Certains graphes insèrent leur SVG après le montage ou le remplacent au changement de données.
    const children = new MutationObserver(observeContent);
    children.observe(element, { childList: true });
    observeContent();
    cleanup.set(element, () => {
      children.disconnect();
      if (resize) resize.disconnect();
    });
  },
  unmounted(element) {
    cleanup.get(element)?.();
    cleanup.delete(element);
  },
};
