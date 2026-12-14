/** Mémorise uniquement une cible HTML sur laquelle restaurer le focus après une modale. */
export function focusTarget(target: EventTarget | null = document.activeElement) {
  return target instanceof HTMLElement ? target : null;
}
