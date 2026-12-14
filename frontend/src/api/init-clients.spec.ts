const { interceptors, assignMock, setConfigMock } = vi.hoisted(() => ({
  interceptors: {
    request: { use: vi.fn() },
    response: { use: vi.fn() },
    error: { use: vi.fn() },
  },
  assignMock: vi.fn(),
  setConfigMock: vi.fn(),
}));

vi.mock("@/client/client.gen", () => ({
  client: { interceptors, setConfig: setConfigMock },
}));
vi.mock("@/services/authentication", () => ({
  USER_MANAGER: { getUser: vi.fn().mockResolvedValue(null), signinSilent: vi.fn(), signinRedirect: vi.fn() },
}));

import { blockedAccessState, setBlockedAccess } from "@/composables/use-blocked-access";
import { maintenanceModeState, setMaintenanceMode } from "@/composables/use-maintenance-mode";
import { backendErrorMessage } from "@/utils/api-error";
import { configureClients } from "./init-clients";
import { fetchWithTimeout } from "./fetch-with-timeout";
import { USER_MANAGER } from "@/services/authentication";

type ResponseInterceptor = (response: Response, request?: Request) => Promise<Response>;

function forbidden(payload: unknown): Response {
  return {
    ok: false,
    status: 403,
    clone: () => ({ json: () => Promise.resolve(payload) }),
  } as unknown as Response;
}

describe("init-clients — 403 liés au niveau d'authentification (#1985)", () => {
  const toaster = { addErrorMessage: vi.fn() };
  const onStrongAuthRequired = vi.fn();
  let interceptor: ResponseInterceptor;
  let downgraded = false;

  beforeEach(() => {
    interceptors.response.use.mockReset();
    toaster.addErrorMessage.mockReset();
    assignMock.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    vi.mocked(USER_MANAGER.signinSilent).mockClear();
    vi.mocked(USER_MANAGER.signinRedirect).mockClear();
    downgraded = false;
    onStrongAuthRequired.mockReset();
    vi.mocked(USER_MANAGER.getUser).mockResolvedValue(null);
    vi.stubGlobal("location", { ...globalThis.location, assign: assignMock, pathname: "/", search: "" });
    configureClients(toaster, { isAuthDowngraded: () => downgraded, onStrongAuthRequired });
    interceptor = interceptors.response.use.mock.calls[0][0] as ResponseInterceptor;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setBlockedAccess(false);
    setMaintenanceMode(false);
    localStorage.clear();
  });

  it("explique une seule fois le token expiré pendant le renouvellement", async () => {
    const response = new Response(JSON.stringify({ code: "TOKEN_EXPIRED", message: "The token has expired." }), { status: 401 });
    await interceptor(response);
    expect(USER_MANAGER.signinSilent).toHaveBeenCalledOnce();
    expect(toaster.addErrorMessage).toHaveBeenCalledExactlyOnceWith("Le token a expiré.");
    const onError = interceptors.error.use.mock.calls.at(-1)![0];
    const error = onError({ code: "TOKEN_EXPIRED" }, response);
    expect(backendErrorMessage(error, "Échec de la sauvegarde.")).toBe("");
  });

  it("préserve une requête anonyme et renseigne les champs du profil simulé uniquement si présents", async () => {
    const prepare = interceptors.request.use.mock.calls.at(-1)![0];
    const request = new Request("https://example.invalid/");
    expect(await prepare(request)).toBe(request);
    expect([...request.headers.keys()]).toEqual([]);
    vi.mocked(USER_MANAGER.getUser).mockResolvedValueOnce({ access_token: "test" } as Awaited<ReturnType<typeof USER_MANAGER.getUser>>);
    localStorage.setItem("impersonatedUserId", "cible-test");
    const prepared = await prepare(new Request("https://example.invalid/"));
    expect(prepared.headers.get("Authorization")).toBe("Bearer test");
    expect(prepared.headers.get("x-impersonate-user-id")).toBe("cible-test");
  });

  it("laisse les succès et les autres erreurs métier aux appelants", async () => {
    const ok = new Response("résultat");
    const missing = new Response("absent", { status: 404 });
    expect(await interceptor(ok)).toBe(ok);
    expect(await interceptor(missing)).toBe(missing);
    const onError = interceptors.error.use.mock.calls.at(-1)![0];
    const error = { message: "absent" };
    expect(onError(error, missing)).toBe(error);
    expect(onError(error, undefined)).toBe(error);
    expect(toaster.addErrorMessage).not.toHaveBeenCalled();
  });

  it("n'annonce qu'une expiration lors de deux refus simultanés pendant le callback", async () => {
    vi.stubGlobal("location", { ...globalThis.location, pathname: "/oidc/callback" });
    vi.mocked(USER_MANAGER.signinSilent).mockRejectedValueOnce(new Error("indisponible"));
    vi.mocked(USER_MANAGER.signinRedirect).mockRejectedValueOnce(new Error("indisponible"));
    const expired = () => new Response(JSON.stringify({ code: "TOKEN_EXPIRED" }), { status: 401 });
    await Promise.all([interceptor(expired()), interceptor(expired())]);
    expect(USER_MANAGER.signinSilent).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem("redirectAfterLogin")).toBeNull();
    expect(toaster.addErrorMessage).toHaveBeenCalledExactlyOnceWith("Le token a expiré.");
  });

  it("réserve l'écran de blocage au refus explicite du service", async () => {
    await interceptor(new Response("refus", { status: 403 }));
    expect(blockedAccessState.value).toBe(false);
    expect(toaster.addErrorMessage).toHaveBeenCalledOnce();
    await interceptor(forbidden({ blocked: true }));
    expect(blockedAccessState.value).toBe(true);
    expect(toaster.addErrorMessage).toHaveBeenCalledOnce();
  });

  it.each([
    { body: "Service indisponible", expected: false },
    { body: '{"maintenance":false}', expected: false },
    { body: '{"maintenance":true}', expected: true },
  ])("active la maintenance sur réponse 503 explicite ($body)", async ({ body, expected }) => {
    const response = new Response(body, { status: 503 });
    expect(await interceptor(response)).toBe(response);
    expect(maintenanceModeState.value).toBe(expected);
    const onError = interceptors.error.use.mock.calls.at(-1)![0];
    expect(backendErrorMessage(onError({}, response), "indisponible")).toBe(expected ? "" : "indisponible");
  });

  it("branche le timeout sur le transport du client généré", () => {
    expect(setConfigMock).toHaveBeenLastCalledWith(expect.objectContaining({ fetch: fetchWithTimeout, credentials: "include" }));
  });

  it("explique l’échec de la reconnexion pour une ancienne réponse illisible", async () => {
    vi.mocked(USER_MANAGER.signinSilent).mockRejectedValueOnce(new Error("unavailable"));
    vi.mocked(USER_MANAGER.signinRedirect).mockRejectedValueOnce(new Error("unavailable"));
    await interceptor(new Response("Unauthorized", { status: 401 }));
    expect(toaster.addErrorMessage).toHaveBeenCalledExactlyOnceWith("Veuillez vous reconnecter.");
  });

  it("purge l'impersonation et recharge une fois sur un refus d'impersonation", async () => {
    localStorage.setItem("impersonatedUserId", "target");
    await interceptor(forbidden({ statusCode: 403, stepDown: true, reason: "impersonation", message: "…" }));
    expect(localStorage.getItem("impersonatedUserId")).toBeNull();
    expect(assignMock).toHaveBeenCalledWith("/");
    // Expliqué après le rechargement, pas par un toast immédiatement perdu.
    expect(sessionStorage.getItem("stepDownNotice")).toBe("impersonation");
    expect(toaster.addErrorMessage).not.toHaveBeenCalled();
  });

  it("affiche le message dédié pour un jeton personnel refusé", async () => {
    await interceptor(forbidden({ statusCode: 403, stepDown: true, reason: "personal-token" }));
    expect(toaster.addErrorMessage).toHaveBeenCalledWith(expect.stringContaining("token personnel"));
    expect(assignMock).not.toHaveBeenCalled();
  });

  it("enrichit le refus générique quand la session est rétrogradée", async () => {
    downgraded = true;
    await interceptor(forbidden({ statusCode: 403, message: "Forbidden" }));
    expect(toaster.addErrorMessage).toHaveBeenCalledWith(expect.stringContaining("sans authentification forte"));
  });

  it("conserve le refus générique pour une session forte", async () => {
    await interceptor(forbidden({ statusCode: 403, message: "Forbidden" }));
    expect(toaster.addErrorMessage).toHaveBeenCalledWith("Permission refusée : Vous n'avez pas la permission d'effectuer cette action.");
  });

  it.each(["current", "expired"])("ne bloque que la session concernée par le refus (%s)", async (token) => {
    const authLevel = { level: "weak", downgraded: true, reason: "weak-method" };
    vi.mocked(USER_MANAGER.getUser).mockResolvedValue({ access_token: "current" } as Awaited<ReturnType<typeof USER_MANAGER.getUser>>);
    const request = { headers: new Headers({ Authorization: `Bearer ${token}` }) } as Request;
    await interceptor(forbidden({ strongAuthRequired: true, authLevel }), request);
    if (token === "current") expect(onStrongAuthRequired).toHaveBeenCalledWith(authLevel);
    else expect(onStrongAuthRequired).not.toHaveBeenCalled();
    expect(toaster.addErrorMessage).not.toHaveBeenCalled();
    expect(assignMock).not.toHaveBeenCalled();
    expect(USER_MANAGER.signinSilent).not.toHaveBeenCalled();
    expect(USER_MANAGER.signinRedirect).not.toHaveBeenCalled();
  });
});
