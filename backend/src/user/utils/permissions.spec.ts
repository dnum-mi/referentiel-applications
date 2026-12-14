import { samePermissions } from "./permissions";

it("compare les permissions sans mutation et conserve les doublons", () => {
  const original = ["WRITE", "READ"];
  expect(samePermissions(original, ["READ", "WRITE"])).toBe(true);
  expect(original).toEqual(["WRITE", "READ"]);
  expect(samePermissions(original, ["READ", "READ"])).toBe(false);
  expect(samePermissions(original, ["WRITE"])).toBe(false);
  expect(samePermissions([], [])).toBe(true);
});
