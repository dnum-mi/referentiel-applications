import { nextTick } from "vue";

/** Après le retrait, conserver un point de reprise sans voler le focus déjà déplacé. */
export async function removeSelection(
  container: HTMLElement | undefined,
  index: number,
  values: string[],
  update: (remaining: string[]) => void,
) {
  const previousFocus = document.activeElement;
  const restoreFocus = previousFocus instanceof HTMLElement && !!container?.contains(previousFocus);
  update(values.filter((_, i) => i !== index));
  await nextTick();
  if (!restoreFocus || (document.activeElement !== previousFocus && document.activeElement !== document.body)) return;
  const remaining = container?.querySelectorAll<HTMLButtonElement>(".fr-tags-group button");
  const target = remaining?.[Math.min(index, remaining.length - 1)] ?? container?.querySelector<HTMLInputElement>('[role="combobox"]');
  target?.focus();
}
