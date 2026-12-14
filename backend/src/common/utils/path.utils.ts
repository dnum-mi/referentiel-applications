/** Conserve les séparateurs internes et le préfixe du chemin. */
export function trimTrailingSlashes(path: string): string {
  let end = path.length;
  while (path[end - 1] === "/") end--;
  return path.slice(0, end);
}
