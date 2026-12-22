import { enableAutoUnmount, flushPromises, shallowMount } from "@vue/test-utils";
import { Permission, Roles } from "@/client";
import { defineComponent, reactive } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import App from "./App.vue";
import { routeNames } from "./router/route-names";
import { getConfig } from "./services/config";
import { accessibilityDeclaration } from "./constants/accessibility-declaration";

const { session, resetStats, resetApplications, resetSuggestions, resetNotifications } = vi.hoisted(() => ({
  resetStats: vi.fn(),
  resetNotifications: vi.fn(),
  resetSuggestions: vi.fn(),
  resetApplications: vi.fn(),
  session: {
    user: { id: "user-1" },
    authenticated: false,
    sessionInitialized: true,
    hasApplicationAccess: false,
    canListTechnologies: false,
    hasPermissions: () => false,
  },
}));

vi.mock("@/stores/userStore", () => ({ useUserStore: () => reactive(session) }));
vi.mock("@/stores/applicationStore", () => ({ useApplicationStore: () => ({ resetApplications }) }));
vi.mock("@/stores/correlationStore", () => ({ useCorrelationStore: () => ({ resetSuggestions }) }));
vi.mock("@/stores/statisticsStore", () => ({ useStatisticsStore: () => ({ resetStats }) }));
vi.mock("@/stores/notificationStore", () => ({ useNotificationStore: () => ({ emailPreview: null, resetNotifications }) }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ messages: [] }) }));
vi.mock("@/services/authentication", () => ({
  USER_MANAGER: { getUser: vi.fn().mockResolvedValue({}), signinRedirect: vi.fn() },
  resumeStrongReauthAfterLogout: vi.fn().mockResolvedValue(false),
}));
vi.mock("@/services/config", () => ({ getConfig: vi.fn().mockResolvedValue({}) }));
vi.mock("@/api/init-clients", () => ({ configureClients: vi.fn() }));
vi.mock("@/composables/use-app-update", () => ({ useAppUpdate: () => ({ needRefresh: false, updateServiceWorker: vi.fn() }) }));
vi.mock("@/composables/use-notification-polling", () => ({ useNotificationPolling: vi.fn() }));
vi.mock("@/composables/use-maintenance-mode", () => ({ useMaintenanceMode: () => ({ maintenanceMode: false }) }));

enableAutoUnmount(afterEach);

const baseConfig = {
  betaFeatures: [],
  oidcConfigUrl: "https://idp.example.invalid/.well-known/openid-configuration",
  oidcClientId: "refapp",
  oidcScope: "openid profile email niveau",
  version: "test",
  footerLinks: [],
};

async function renderApp(renderFooter = false, path = "/") {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", name: routeNames.ACCUEIL, component: { name: "HomePage", template: "<h1>Accueil</h1>" } },
      {
        path: "/administration",
        name: routeNames.ADMINPAGE,
        component: {
          name: "ImportPage",
          data: () => ({ imported: false }),
          template: `<button v-if="!imported" @click="imported = true">Importer</button><button v-else>Rapport CSV</button>`,
        },
      },
      { path: "/applications/creer", name: routeNames.CREATEAPP, component: { name: "DraftPage", template: "<textarea />" } },
    ],
  });
  await router.push(path);
  const wrapper = shallowMount(App, {
    attachTo: document.body,
    global: {
      plugins: [router],
      stubs: {
        DsfrHeader: defineComponent({ template: '<header><slot name="mainnav" /></header>' }),
        RouterView: false,
        HomePage: false,
        DraftPage: false,
        ImportPage: false,
        RouterLink: renderFooter ? { template: "<a><slot /></a>" } : true,
        DsfrFooter: !renderFooter,
        DsfrFooterLink: !renderFooter,
        FooterVersionLink: !renderFooter,
      },
    },
  });
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(session, {
    user: { id: "user-1" },
    authenticated: false,
    sessionInitialized: true,
    hasApplicationAccess: false,
    canListTechnologies: false,
  });
  vi.mocked(getConfig).mockResolvedValue(baseConfig);
});

it("annonce la nouvelle fenêtre du lien Tchap dans le pied de page rendu", async () => {
  const wrapper = await renderApp(true);
  const link = wrapper.get('footer a[href^="https://www.tchap.gouv.fr/"]');

  expect(link.attributes("href")).toBe(
    "https://www.tchap.gouv.fr/#/room/!ydoKqFOXRAQPQYFvqa:agent.interieur.tchap.gouv.fr?via=agent.interieur.tchap.gouv.fr",
  );
  expect(link.attributes("target")).toBe("_blank");
  expect(link.attributes("title")).toBe("Contact Tchap - nouvelle fenêtre");
  expect(link.attributes("aria-label")).toBeUndefined();
  expect(link.get(".fr-sr-only").text()).toBe("- nouvelle fenêtre");
  expect(link.element).toHaveAccessibleName("Contact Tchap - nouvelle fenêtre");
});

it("rend le lien de version dans le pied de page de l’application", async () => {
  const wrapper = await renderApp(true);
  const link = wrapper.get("footer .fr-footer__content-desc a");
  expect(link.element).toHaveAccessibleName(`Version : ${__APP_VERSION__} sur GitHub (nouvelle fenêtre)`);
});

it("décrit le contact par e-mail sans annoncer une nouvelle fenêtre", async () => {
  const wrapper = await renderApp(true);
  const link = wrapper.get('footer a[href="mailto:support-referentiel-applications@interieur.gouv.fr"]');

  expect(link.attributes("target")).toBeUndefined();
  expect(link.attributes("rel")).toBeUndefined();
  expect(link.attributes("title")).toBe("Contacter l'équipe par e-mail");
  expect(link.element).toHaveAccessibleName("Contacter l'équipe");
  expect(link.element).not.toHaveAccessibleDescription(/nouvelle fenêtre/);
});

it.each([false, true])("retire le bandeau public et son lien d'évitement, session initialisée = %s", async (initialized) => {
  session.sessionInitialized = initialized;
  const wrapper = await renderApp();

  expect(wrapper.find('[data-testid="main-header"]').exists()).toBe(true);
  expect(wrapper.find('[data-testid="main-navigation"]').exists()).toBe(false);
  expect(wrapper.findComponent({ name: "DsfrSkipLinks" }).props("links")).not.toContainEqual(expect.objectContaining({ id: "header-nav" }));
  expect(wrapper.findComponent({ name: "DsfrFooter" }).props("mandatoryLinks")).toContainEqual(
    expect.objectContaining({ to: { name: routeNames.ACCESSIBILITE } }),
  );
});

it("conserve le menu métier et son lien d'évitement après validation de l'accès", async () => {
  Object.assign(session, { authenticated: true, hasApplicationAccess: true });
  const wrapper = await renderApp();

  const navigation = wrapper.getComponent({ name: "DsfrNavigation" });
  expect(navigation.props("navItems")).toContainEqual({ to: { name: routeNames.SEARCHAPP }, text: "Applications" });
  expect(wrapper.findComponent({ name: "DsfrSkipLinks" }).props("links")).toContainEqual({
    id: "header-nav",
    text: "Aller à la navigation",
  });
});

it("n'affiche pas le menu métier d'une session authentifiée sans accès à l'application", async () => {
  session.authenticated = true;
  const wrapper = await renderApp();
  expect(wrapper.find('[data-testid="main-navigation"]').exists()).toBe(false);
});

it("supprime les titres redondants et décrit l'accueil par le nom du logo", async () => {
  const wrapper = await renderApp(true);
  const brandLink = wrapper.get("footer .fr-footer__brand-link");
  const logoName = brandLink.get("img").attributes("alt");
  expect(brandLink.attributes("title")).toBe(`${logoName} - Retour à l'accueil`);

  for (const label of [accessibilityDeclaration.complianceMention, "Plan du site"]) {
    const link = wrapper.findAll("footer .fr-footer__bottom-link").find((item) => item.text() === label);
    expect(link).toBeDefined();
    expect(link?.attributes("title")).toBeUndefined();
  }
});

it("commence le titre de chaque lien externe par son intitulé, y compris les liens configurés", async () => {
  vi.mocked(getConfig).mockResolvedValue({
    ...baseConfig,
    footerLinks: [
      { label: "Documentation", title: "Guide du service", href: "https://example.invalid/docs" },
      { label: "Assistance", title: "Assistance - nouvelle fenêtre", href: "https://example.invalid/support" },
    ],
  });
  const wrapper = await renderApp(true);
  const links = wrapper.findAll("footer .fr-footer__content-link");
  expect(links).toHaveLength(5);
  for (const link of links) {
    expect(link.attributes("title")?.startsWith(link.text())).toBe(true);
  }
  expect(links[3]?.attributes("title")).toBe("Documentation - nouvelle fenêtre - Guide du service");
  expect(links[4]?.attributes("title")).toBe("Assistance - nouvelle fenêtre");
});

it("recharge la vue et écarte les données globales quand un administrateur devient restreint", async () => {
  const profile = reactive(session);
  Object.assign(profile, { authenticated: true, hasApplicationAccess: true, user: { id: "user-1", role: Roles.ADMIN } });
  const wrapper = await renderApp();
  const home = wrapper.get("h1").element;
  expect(wrapper.find('[data-testid="application-scope"]').exists()).toBe(false);

  Object.assign(profile.user, { scopeOrganizationId: "org-1", scopeOrganization: { path: "MI/SG" } });
  await flushPromises();

  expect(wrapper.get('[data-testid="application-scope"] output').text()).toContain("MI/SG");
  expect(wrapper.get("h1").element).not.toBe(home);
  expect(resetApplications).toHaveBeenCalled();
  expect(resetStats).toHaveBeenCalled();
  expect(resetSuggestions).toHaveBeenCalled();
  expect(resetNotifications).toHaveBeenCalled();
});

it("indique la restriction même si le libellé du périmètre manque", async () => {
  Object.assign(session, {
    authenticated: true,
    hasApplicationAccess: true,
    user: { id: "user-1", role: Roles.ADMIN, scopeOrganizationId: "org-1" },
  });
  const wrapper = await renderApp();
  expect(wrapper.get('[data-testid="application-scope"]').text()).toContain("Périmètre restreint");
});

it("ne présente pas le périmètre de contribution comme une restriction de visibilité", async () => {
  Object.assign(session, {
    authenticated: true,
    hasApplicationAccess: true,
    user: { id: "user-1", role: Roles.CONTRIBUTOR, scopeOrganizationId: "org-1", scopeOrganization: { path: "MI/SG" } },
  });
  const wrapper = await renderApp();
  expect(wrapper.find('[data-testid="application-scope"]').exists()).toBe(false);
});

it("conserve le brouillon et le focus à la revalidation du rôle mais purge les données chargées", async () => {
  const profile = reactive(session);
  Object.assign(profile, { authenticated: true, hasApplicationAccess: true, user: { id: "user-1", role: Roles.ADMIN } });
  const wrapper = await renderApp(false, "/applications/creer");
  const description = wrapper.get("textarea");
  await description.setValue("Description en cours");
  description.element.focus();

  Object.assign(profile, { user: { id: "user-1", role: Roles.READER } });
  await flushPromises();

  expect(wrapper.get("textarea").element.value).toBe("Description en cours");
  expect(document.activeElement).toBe(description.element);
  expect(resetApplications).toHaveBeenCalledOnce();
  expect(resetStats).toHaveBeenCalledOnce();
  expect(resetSuggestions).toHaveBeenCalledOnce();
  expect(resetNotifications).toHaveBeenCalledOnce();
});

it.each([{ id: "user-2" }, { id: "user-1", scopeOrganizationId: "org" }, { id: "user-1", organizationId: "org" }])(
  "abandonne le brouillon après un changement d’identité ou de périmètre (%j)",
  async (user) => {
    const profile = reactive(session);
    Object.assign(profile, { authenticated: true, hasApplicationAccess: true });
    const wrapper = await renderApp(false, "/applications/creer");
    await wrapper.get("textarea").setValue("Description en cours");
    profile.user = user;
    await flushPromises();
    expect(wrapper.get("textarea").element.value).toBe("");
    expect(resetApplications).toHaveBeenCalledOnce();
  },
);

it("recharge les données lorsqu’une permission est retirée à rôle et périmètre identiques", async () => {
  const profile = reactive(session);
  Object.assign(profile, { authenticated: true, hasApplicationAccess: true, user: { id: "user-1", permissions: [Permission.APP_READ] } });
  const wrapper = await renderApp();
  const home = wrapper.get("h1").element;
  Object.assign(profile.user, { permissions: [] });
  await flushPromises();
  expect(wrapper.get("h1").element).not.toBe(home);
  expect(resetApplications).toHaveBeenCalledOnce();
});

it("conserve le rapport CSV après retrait de la bêta et le purge à la perte de l’administration globale", async () => {
  const profile = reactive(session);
  const admin = { id: "user-1", role: Roles.ADMIN, permissions: [Permission.GLOBAL_ADMIN_MANAGE], additionalPermissions: [] };
  Object.assign(profile, {
    authenticated: true,
    hasApplicationAccess: true,
    user: { ...admin, permissions: [...admin.permissions, Permission.BETA_FEATURES], additionalPermissions: [Permission.BETA_FEATURES] },
  });
  const wrapper = await renderApp(false, "/administration");
  await wrapper.get("main button").trigger("click");
  expect(wrapper.get("main button").text()).toBe("Rapport CSV");

  profile.user = admin;
  await flushPromises();

  expect(wrapper.get("main button").text()).toBe("Rapport CSV");
  expect(resetApplications).toHaveBeenCalledOnce();
  Object.assign(profile.user, { permissions: [] });
  await flushPromises();

  expect(wrapper.get("main button").text()).toBe("Importer");
  expect(resetApplications).toHaveBeenCalledTimes(2);
});
