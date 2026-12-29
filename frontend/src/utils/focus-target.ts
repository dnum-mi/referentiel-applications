/** Mémorise uniquement une cible HTML sur laquelle restaurer le focus après une modale. */
export function focusTarget(target: EventTarget | null = document.activeElement) {
  return target instanceof HTMLElement ? target : null;
}

/** Rend la cellule entière visible quand on atteint une de ses commandes au clavier. */
export function revealOnKeyboardFocus(event: FocusEvent) {
  if (event.target instanceof HTMLElement && event.target.matches(":focus-visible")) {
    (event.currentTarget as HTMLElement).scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}
