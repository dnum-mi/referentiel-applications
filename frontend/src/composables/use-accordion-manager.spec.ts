import { useAccordionManager } from "./use-accordion-manager";

it("permet d'ouvrir et fermer les sections sans doublons", () => {
  const { openAccordions, open, close, toggle, openAllSections, closeAllSections } = useAccordionManager(3);
  expect(openAccordions.value).toEqual([]);
  open(0);
  open(0);
  toggle(2);
  expect(openAccordions.value).toEqual([0, 2]);
  toggle(0);
  expect(openAccordions.value).toEqual([2]);
  openAllSections();
  expect(openAccordions.value).toEqual([0, 1, 2]);
  close(1);
  expect(openAccordions.value).toEqual([0, 2]);
  closeAllSections();
  expect(openAccordions.value).toEqual([]);
  expect(useAccordionManager(2, true).openAccordions.value).toEqual([0, 1]);
});
