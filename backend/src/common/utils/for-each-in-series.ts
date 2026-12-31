/** Attend chaque opération et interrompt la série dès le premier échec. */
export function forEachInSeries<T>(
  items: Iterable<T>,
  action: (item: T) => Promise<unknown>,
): Promise<void> {
  return Array.from(items).reduce(async (previous, item) => {
    await previous;
    await action(item);
  }, Promise.resolve());
}
