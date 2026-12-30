import { routeNames } from "./route-names";
import router, { isTabNavigation, setPageTitle } from "./index";

const { userStore, manager, resume, abandon, reload } = vi.hoisted(() => ({
  manager: {
    getUser: vi.fn().mockResolvedValue({}),
    signinRedirect: vi.fn(),
    signoutRedirect: vi.fn(),
    signinCallback: vi.fn(),
    signinSilentCallback: vi.fn().mockResolvedValue(undefined),
  },
  resume: vi.fn().mockResolvedValue(false),
  abandon: vi.fn(),
  reload: vi.fn(),
  userStore: {
    user: { id: "user-1" } as { id: string } | undefined,
    canListTechnologies: false,
    isAuthDowngraded: false,
    fetchUser: vi.fn(),
    hasPermissions: vi.fn().mockReturnValue(false),
  },
}));

const { addErrorMessage } = vi.hoisted(() => ({ addErrorMessage: vi.fn() }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage }) }));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => userStore }));
vi.mock("@/services/authentication", () => ({
  USER_MANAGER: manager,
  resumeStrongReauthAfterLogout: resume,
}));
vi.mock("@/composables/use-auth-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/use-auth-level")>()),
  consumeReauthAttempt: abandon,
}));
vi.mock("@/utils/stale-chunk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/stale-chunk")>()),
  reloadOnStaleChunk: reload,
}));
vi.mock("@/views/ApplicationSearchPage.vue", () => ({ default: { name: "ApplicationSearchPage" } }));
vi.mock("@/views/AdminPage.vue", () => ({ default: { name: "AdminPage" } }));
vi.mock("@/views/CreateApplicationPage.vue", () => ({ default: { name: "CreateApplicationPage" } }));
vi.mock("@/views/ReportsPage.vue", () => ({ default: { name: "ReportsPage" } }));
vi.mock("@/views/UserProfilePage.vue", () => ({ default: { name: "UserProfilePage" } }));
vi.mock("@/views/QualityPage.vue", () => ({ default: { name: "QualityPage" } }));
vi.mock("@/views/TimePage.vue", () => ({ default: { name: "TimePage" } }));
vi.mock("@/views/NotificationsPage.vue", () => ({ default: { name: "NotificationsPage" } }));
vi.mock("@/views/MetadataPage.vue", () => ({ default: { name: "MetadataPage" } }));
vi.mock("@/components/data-application/DataApplicationDetail.vue", () => ({ default: { name: "DataApplicationDetail" } }));
vi.mock("@/views/HomePage.vue", () => ({ default: { template: "<div>Accueil</div>" } }));
vi.mock("@/views/ApplicationPage.vue", () => ({ default: { template: "<div>Fiche</div>" } }));
vi.mock("@/views/EndOfLifePage.vue", () => ({ default: { template: "<div>Technologies</div>" } }));

describe("route Technologies — accès direct", () => {
  beforeEach(async () => {
    addErrorMessage.mockClear();
    userStore.canListTechnologies = false;
    await router.replace({ name: routeNames.ACCUEIL });
  });

  it.each(["/technologies", "/fins-de-vie?status=eol#resultats"])("explique le refus de l'URL directe %s", async (path) => {
    await router.push(path);
    expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL);
    expect(addErrorMessage).toHaveBeenCalledExactlyOnceWith(
      "Accès interdit : vous ne disposez pas des droits nécessaires pour consulter les technologies de ce périmètre.",
    );
  });

  it("ouvre l'URL directe avec l'autorisation de consultation", async () => {
    userStore.canListTechnologies = true;
    await router.push("/technologies");
    expect(router.currentRoute.value.name).toBe(routeNames.ENDOFLIFE);
    expect(addErrorMessage).not.toHaveBeenCalled();
  });

  it("redirige l’ancienne URL en conservant les paramètres et l’ancre", async () => {
    userStore.canListTechnologies = true;
    await router.push("/fins-de-vie?status=eol#resultats");
    expect(router.currentRoute.value.fullPath).toBe("/technologies?status=eol#resultats");
    expect(router.resolve({ name: routeNames.ENDOFLIFE }).path).toBe("/technologies");
  });

  it("revérifie l'autorisation lors d'une nouvelle navigation après révocation", async () => {
    userStore.canListTechnologies = true;
    await router.push("/technologies");
    await router.push({ name: routeNames.ACCUEIL });
    userStore.canListTechnologies = false;
    await router.push("/technologies");
    expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL);
  });
});

describe("fiche application — changement d'onglet (RGAA 8.6)", () => {
  beforeEach(async () => {
    await router.replace({ name: routeNames.ACCUEIL });
  });

  it("conserve le titre portant le nom de l'application lors d'un changement d'onglet", async () => {
    await router.push({ name: routeNames.PROFILEAPP, params: { id: "app-1", tab: "tab-infos" } });
    setPageTitle("Profil d'application : Mon appli");
    await router.replace({ name: routeNames.PROFILEAPP, params: { id: "app-1", tab: "tab-links" } });
    expect(document.title).toBe("Profil d'application : Mon appli - Référentiel des applications");
  });

  it("remet le titre par défaut en changeant d'application", async () => {
    await router.push({ name: routeNames.PROFILEAPP, params: { id: "app-1", tab: "tab-infos" } });
    setPageTitle("Profil d'application : Mon appli");
    await router.push({ name: routeNames.PROFILEAPP, params: { id: "app-2", tab: "tab-infos" } });
    expect(document.title).toBe("Profil d'application - Référentiel des applications");
  });
});

describe("isTabNavigation (RGAA 7.1 / 12.8 : pas de reprise du focus)", () => {
  const resolve = (id: string, tab?: string) => router.resolve({ name: routeNames.PROFILEAPP, params: { id, tab } });

  it("reconnaît un changement d'onglet sur la même fiche", () => {
    expect(isTabNavigation(resolve("app-1", "tab-links"), resolve("app-1", "tab-infos"))).toBe(true);
    expect(isTabNavigation(resolve("app-1", "tab-links"), resolve("app-1"))).toBe(true);
  });

  it("ne confond pas avec un changement de fiche ou de page", () => {
    expect(isTabNavigation(resolve("app-2", "tab-infos"), resolve("app-1", "tab-infos"))).toBe(false);
    expect(isTabNavigation(resolve("app-1", "tab-infos"), router.resolve({ name: routeNames.ACCUEIL }))).toBe(false);
  });
});

vi.mock("@/views/QualityCampaignTargetsPage.vue", () => ({ default: { template: "<div>Cibles</div>" } }));

describe("cibles qualité — accès direct", () => {
  afterEach(() => userStore.hasPermissions.mockReturnValue(false));
  it("refuse l'accès sans délégation QualityCampaignManage", async () => {
    userStore.hasPermissions.mockReturnValue(false);
    await router.push("/administration/campagnes-qualite/campaign/cibles");
    expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL);
  });
  it("accepte la délégation sans exiger de rôle administrateur", async () => {
    userStore.hasPermissions.mockImplementation((permissions: string[]) => permissions.includes("QualityCampaignManage"));
    await router.push("/administration/campagnes-qualite/campaign/cibles");
    expect(router.currentRoute.value.name).toBe(routeNames.QUALITY_CAMPAIGN_TARGETS);
  });
});

describe("Navigation entre les pages", () => {
  beforeEach(async () => {
    sessionStorage.clear();
    vi.clearAllMocks();
    userStore.user = { id: "user-1" };
    userStore.hasPermissions.mockReturnValue(true);
    userStore.isAuthDowngraded = false;
    await router.replace("/");
  });
  afterEach(() => {
    userStore.user = { id: "user-1" };
    userStore.hasPermissions.mockReturnValue(false);
    userStore.isAuthDowngraded = false;
    sessionStorage.clear();
  });

  it.each([
    ["/plan-du-site", routeNames.SITEMAP],
    ["/recherche-application", routeNames.SEARCHAPP],
    ["/applications/creer", routeNames.CREATEAPP],
    ["/accessibilite", routeNames.ACCESSIBILITE],
    ["/signalements", routeNames.REPORTS],
    ["/notifications", routeNames.NOTIFICATIONS],
    ["/profil", routeNames.PROFILE],
    ["/qualite-generale", routeNames.QUALITYPAGE],
    ["/time", routeNames.TIMEPAGE],
    ["/historique", routeNames.HISTORY],
    ["/metadatas/modif", routeNames.METADATADETAIL],
    ["/inconnu", routeNames.NOTFOUND],
  ])("charge la page et son titre pour %s", async (path, name) => {
    await router.push(path);
    expect(router.currentRoute.value.name).toBe(name);
    expect(document.title).toBe(router.currentRoute.value.meta.title);
    expect(document.title).toContain("Référentiel des applications");
  });
  it.each([
    { path: "/administration?tab=users", props: { initialTab: "users" } },
    { path: "/administration?tab=users&tab=other", props: { initialTab: undefined } },
    { path: "/applications/app/data/detail", props: { applicationId: "app", dataApplicationId: "detail" } },
  ])("transmet les paramètres attendus par la page $path", async ({ path, props }) => {
    await router.push(path);
    const route = router.currentRoute.value;
    const extract = route.matched[0].props.default;
    if (typeof extract !== "function") throw new Error("Paramètres de route manquants");
    expect(extract(route)).toEqual(props);
  });
  it.each(["/administration", "/historique"])("revient à l'accueil si l'accès à %s est refusé", async (path) => {
    userStore.hasPermissions.mockReturnValue(false);
    await router.push(path);
    expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL);
  });
  it("réserve la destination au retour de connexion, paramètres et ancre compris", async () => {
    manager.getUser.mockResolvedValueOnce(null);
    const path = "/applications/id?mode=lecture#titre";
    await router.push(path);
    expect(sessionStorage.getItem("redirectAfterLogin")).toBe(path);
    expect(manager.signinRedirect).toHaveBeenCalledOnce();
    await router.push("/oidc/callback");
    expect(manager.signinCallback).toHaveBeenCalledOnce();
    expect(router.currentRoute.value.fullPath).toBe(path);
    expect(sessionStorage.getItem("redirectAfterLogin")).toBeNull();
  });
  it("revient par défaut à l'accueil après le callback puis lance la déconnexion", async () => {
    await router.push("/profil");
    await router.push("/oidc/callback");
    expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL);
    await router.push("/oidc/logout");
    expect(manager.signoutRedirect).toHaveBeenCalledOnce();
  });
  it("efface la tentative lors d'une connexion annulée, sans recharger la page", async () => {
    manager.signinCallback.mockRejectedValueOnce(new Error("annulée"));
    await expect(router.push("/oidc/callback")).rejects.toThrow("annulée");
    expect(abandon).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });
  it("propose le rechargement de la destination si son module est périmé", async () => {
    const error = new Error("Failed to fetch dynamically imported module");
    const remove = router.addRoute({ path: "/module", component: () => Promise.reject(error) });
    try {
      await expect(router.push("/module?page=4")).rejects.toBe(error);
      expect(reload).toHaveBeenCalledWith("/module?page=4");
    } finally {
      remove();
    }
  });
  it("interrompt la navigation pendant une reconnexion puis pendant un rappel silencieux", async () => {
    resume.mockResolvedValueOnce(true);
    await router.push("/profil");
    expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL);
    manager.signinSilentCallback.mockRejectedValueOnce(new Error("interrompu"));
    await router.push("/oidc/silent-callback");
    expect(manager.signinSilentCallback).toHaveBeenCalledOnce();
    expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL);
  });
  it("rafraîchit un profil absent et conserve l'adresse lorsque le refus global doit s'afficher", async () => {
    userStore.user = undefined;
    userStore.isAuthDowngraded = true;
    userStore.hasPermissions.mockReturnValue(false);
    await router.push("/administration");
    expect(userStore.fetchUser).toHaveBeenCalledOnce();
    expect(router.currentRoute.value.name).toBe(routeNames.ADMINPAGE);
  });
  it("conserve le titre personnalisé sans titre de route", async () => {
    const remove = router.addRoute({ path: "/sans-titre", component: { template: "<div/>" } });
    try {
      setPageTitle(["Portail", "Onglet"]);
      await router.push("/sans-titre");
      expect(document.title).toBe("Portail - Onglet - Référentiel des applications");
    } finally {
      remove();
    }
  });
  it("distingue l'ajout ou le retrait d'un paramètre autre que l'onglet", () => {
    const base = router.resolve("/applications/fiche");
    const extended = { ...base, params: { ...base.params, section: "admin" } };
    expect(isTabNavigation(extended, base)).toBe(false);
    expect(isTabNavigation(base, extended)).toBe(false);
  });
});
