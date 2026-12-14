import { trimTrailingSlashes } from "./path.utils";

it.each([
  ["", ""],
  ["///", ""],
  ["/MI//DNUM///", "/MI//DNUM"],
  ["https://example.org/a/", "https://example.org/a"],
  ["https://example.org", "https://example.org"],
])("retire uniquement les séparateurs finaux de %s", (source, expected) => {
  expect(trimTrailingSlashes(source)).toBe(expected);
});
