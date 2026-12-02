import { getRequestSize } from "./request-size.util";

describe("getRequestSize", () => {
  it("counts UTF-8 bytes in the serialized request", () => {
    expect(getRequestSize({ text: "é" })).toBe(
      Buffer.byteLength('{"text":"é"}'),
    );
  });

  it("returns zero for an absent or unserializable body", () => {
    expect(getRequestSize(undefined)).toBe(0);
    expect(getRequestSize({ value: 1n })).toBe(0);
  });
});
