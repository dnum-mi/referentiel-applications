/** Compare les codes sans tenir compte de leur ordre ni trier les données en place. */
export function samePermissions(
  left: readonly string[],
  right: readonly string[],
): boolean {
  const ordered = (values: readonly string[]) =>
    [...values].sort((a, b) => a.localeCompare(b, "en"));
  const sorted = ordered(right);
  return (
    left.length === right.length &&
    ordered(left).every((code, i) => code === sorted[i])
  );
}
