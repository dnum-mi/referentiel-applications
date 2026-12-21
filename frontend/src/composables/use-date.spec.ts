import { formatDate, formatDateFR, formatRelativeDate, toDateInputValue, toISODateTime } from "./use-date";

it("convertit sans décaler le jour local entre formulaires et dates ISO", () => {
  const day = new Date(2026, 1, 3);
  const iso = day.toISOString();
  expect(toDateInputValue(day)).toBe("2026-02-03");
  expect(toDateInputValue(iso)).toBe("2026-02-03");
  expect(toISODateTime("2026-02-03")).toBe(iso);
  expect(toDateInputValue(null)).toBe("");
  expect(toISODateTime("")).toBeUndefined();
  expect(formatDate(iso)).toContain("03/02/2026");
  expect(formatDateFR(day)).toBe("03/02/2026");
  expect(formatDateFR(iso)).toBe("03/02/2026");
  vi.useFakeTimers({ now: new Date(2026, 1, 5) });
  try {
    expect(formatRelativeDate(day)).toBe("il y a 2 jours");
    expect(formatRelativeDate(iso)).toBe("il y a 2 jours");
  } finally {
    vi.useRealTimers();
  }
});
