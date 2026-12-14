import { mount } from "@vue/test-utils";
import {
  useMaintenanceMode,
  isMaintenanceResponse,
  maintenanceModeState,
  refreshMaintenanceMode,
  setMaintenanceMode,
} from "./use-maintenance-mode";

describe("useMaintenanceMode", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setMaintenanceMode(false);
  });

  it("updates the shared state from the health check", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          maintenance: true,
          version: "v1.86.0",
          etat: "OK",
        }),
      }),
    );

    await refreshMaintenanceMode();

    expect(maintenanceModeState.value).toBe(true);
  });

  it("keeps the last known state when the health check fails", async () => {
    setMaintenanceMode(true);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    await refreshMaintenanceMode();

    expect(maintenanceModeState.value).toBe(true);
  });

  it("only accepts responses with a boolean maintenance flag", () => {
    expect(isMaintenanceResponse({ maintenance: false })).toBe(true);
    expect(isMaintenanceResponse({ maintenance: "false" })).toBe(false);
    expect(isMaintenanceResponse(null)).toBe(false);
  });
});

describe("Actualisation périodique de la maintenance", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setMaintenanceMode(false);
  });

  it("partage une seule interrogation et conserve la dernière valeur fiable", async () => {
    vi.useFakeTimers();
    const check = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ maintenance: true }) })
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ maintenance: "absent" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ maintenance: false }) });
    vi.stubGlobal("fetch", check);
    const render = () =>
      mount({
        setup() {
          useMaintenanceMode();
          return () => null;
        },
      });
    const first = render();
    const second = render();
    await vi.advanceTimersByTimeAsync(0);
    expect(check).toHaveBeenCalledExactlyOnceWith("/api/v2/health-check", expect.objectContaining({ cache: "no-store" }));
    expect(maintenanceModeState.value).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(maintenanceModeState.value).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(maintenanceModeState.value).toBe(false);
    first.unmount();
    second.unmount();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(check).toHaveBeenCalledTimes(4);
  });
});
