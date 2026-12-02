import { stringToBoolean } from "./functions";
it.each([
  ["TRUE", true],
  ["FaLsE", false],
  ["0", undefined],
  ["", undefined],
] as const)("parses %j as %j", (input, expected) =>
  expect(stringToBoolean(input)).toBe(expected),
);
