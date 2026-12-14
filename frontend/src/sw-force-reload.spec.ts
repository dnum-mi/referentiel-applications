import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const workerModule = "../public/sw-force-reload.js";

function page(id: string) {
  return { id, url: "https://example.org/applications/" + id, navigate: vi.fn().mockResolvedValue(undefined) };
}

async function startWorker(update: boolean) {
  const events = new EventTarget();
  const matchAll = vi.fn();
  vi.stubGlobal(
    "self",
    Object.assign(events, {
      registration: { active: update ? {} : null },
      clients: { matchAll },
    }),
  );
  await import(workerModule);
  events.dispatchEvent(new Event("install"));
  return { matchAll, activate: () => events.dispatchEvent(new Event("activate")) };
}

describe("Rechargement des fenêtres antérieures à la mise à jour", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("laisse les fenêtres intactes lors de la première installation", async () => {
    const { activate, matchAll } = await startWorker(false);
    activate();
    await vi.advanceTimersByTimeAsync(5000);
    expect(matchAll).not.toHaveBeenCalled();
  });

  it("ne recharge après quatre secondes que les fenêtres encore ouvertes sous leur identifiant initial", async () => {
    const { activate, matchAll } = await startWorker(true);
    const previous = page("previous");
    const current = page("current");
    const legacy = page("legacy");
    const closing = page("closing");
    closing.navigate.mockRejectedValueOnce(new Error("fenêtre fermée"));
    matchAll.mockResolvedValueOnce([legacy, previous, closing]).mockResolvedValueOnce([current, closing, legacy]);
    activate();
    await vi.advanceTimersByTimeAsync(3999);
    expect(matchAll).toHaveBeenCalledExactlyOnceWith({ type: "window", includeUncontrolled: true });
    expect(legacy.navigate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(matchAll).toHaveBeenCalledTimes(2);
    expect(legacy.navigate).toHaveBeenCalledExactlyOnceWith(legacy.url);
    expect(closing.navigate).toHaveBeenCalledExactlyOnceWith(closing.url);
    expect(previous.navigate).not.toHaveBeenCalled();
    expect(current.navigate).not.toHaveBeenCalled();
  });

  it("signale un échec d'énumération sans retarder l'activation du worker", async () => {
    const { activate, matchAll } = await startWorker(true);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = new Error("fenêtres indisponibles");
    matchAll.mockRejectedValueOnce(error);
    activate();
    await vi.advanceTimersByTimeAsync(0);
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("anciennes fenêtres"), error);
    expect(vi.getTimerCount()).toBe(0);
  });
});
