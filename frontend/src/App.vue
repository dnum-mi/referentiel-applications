<script setup lang="ts">
import { Permission, type ConfigDto } from "@/client";
import { ref, computed, nextTick, watch } from "vue";
import { useTitle } from "@vueuse/core";
import { useApplicationScope, useSearchAccessContext } from "@/composables/use-search-access-context";
import { useAppUpdate } from "./composables/use-app-update";
import { useToasterStore } from "./stores/toasterStore";
import { routeNames } from "./router/route-names";
import { isTabNavigation } from "./router";
import { buildNavItems } from "./router/nav-items";
import { getConfig } from "./services/config";
import { useRoute, useRouter } from "vue-router";
import { useUserStore } from "@/stores/userStore";
import { useApplicationStore } from "@/stores/applicationStore";
import { useCorrelationStore } from "@/stores/correlationStore";
import { useStatisticsStore } from "@/stores/statisticsStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { useNotificationPolling } from "./composables/use-notification-polling";
import { configureClients } from "./api/init-clients";
import SearchHeader from "./components/search/SearchHeader.vue";
import NotificationBell from "./components/notification/NotificationBell.vue";
import EmailPreviewModal from "./components/EmailPreviewModal.vue";
import ImpersonationBanner from "./components/ImpersonationBanner.vue";
import WeakAuthBanner from "./components/WeakAuthBanner.vue";
import AppToaster from "./components/AppToaster.vue";
import AppUpdateNotice from "./components/AppUpdateNotice.vue";
import FooterVersionLink from "./components/FooterVersionLink.vue";
import { useScheme } from "@gouvminint/vue-dsfr";
import { useRgaaGlobalA11y } from "./composables/use-rgaa-a11y";
import { accessibilityDeclaration } from "./constants/accessibility-declaration";
import MaintenanceBanner from "./components/MaintenanceBanner.vue";
import { useMaintenanceMode } from "./composables/use-maintenance-mode";
import BlockedAccessScreen from "./components/BlockedAccessScreen.vue";
import { blockedAccessState } from "./composables/use-blocked-access";

const route = useRoute();
const router = useRouter();

const pageTitleAnnouncer = ref<HTMLElement | null>(null);
// Le nom d'une fiche peut arriver après le montage et la reprise du focus.
const currentPageTitle = useTitle(undefined, { observe: true });

// 12.8 / 7.1 : simuler un rechargement de page pour les TA après chaque navigation SPA.
// RGAA 9.1 : l'annonceur n'est pas un titre, pour garder un seul h1 (celui de la page).
// Il reste synchronisé avec le titre réel, même lorsque la vue charge ses données après le montage.
// On ignore les navigations qui ne changent que la query string (ex. filtres de recherche mis à jour
// via router.replace) : sinon le focus est repris pendant que l'utilisateur saisit dans un champ.
// Idem pour un changement d'onglet : le focus doit rester sur la liste d'onglets.
router.afterEach(async (to, from) => {
  if (to.path === from.path || isTabNavigation(to, from)) return;
  await nextTick();
  currentPageTitle.value = document.title;
  await nextTick();
  pageTitleAnnouncer.value?.focus();
});

const userStore = useUserStore();
const notificationStore = useNotificationStore();
const applicationScope = useApplicationScope();

// Les vues et les données déjà chargées doivent suivre les changements de profil,
// même si le compte et l’URL restent identiques. L’API seule décide des accès.
const applicationContext = useSearchAccessContext();

// Le rapport CSV reste disponible à l’administrateur global quand seul l’export
// HTML bêta est révoqué. AdminBatchData revalide cette capacité à chaque clic.
const adminViewContext = useSearchAccessContext((permission) => permission !== Permission.BETA_FEATURES);

// Le brouillon de création appartient à l’utilisateur et à son périmètre. Une
// revalidation du rôle purge les données chargées sans détruire sa saisie.
const viewContext = computed(() => {
  if (route.name === routeNames.ADMINPAGE) return adminViewContext.value;
  if (route.name !== routeNames.CREATEAPP) return applicationContext.value;
  const user = userStore.user;
  return JSON.stringify([
    user?.id,
    user?.organizationId,
    user?.organization?.path,
    user?.scopeOrganizationId,
    user?.scopeOrganization?.path,
  ]);
});
watch(
  applicationContext,
  () => {
    useApplicationStore().resetApplications();
    useStatisticsStore().resetStats();
    useCorrelationStore().resetSuggestions();
    notificationStore.resetNotifications();
  },
  { flush: "sync" },
);

const appConfig = ref<ConfigDto>();
const toaster = useToasterStore();
const { maintenanceMode } = useMaintenanceMode();

configureClients(toaster, {
  isAuthDowngraded: () => userStore.isAuthDowngraded,
  onStrongAuthRequired: userStore.requireStrongAuth,
});

useNotificationPolling(applicationContext);

const appVersion = __APP_VERSION__;
const environmentLabel = computed(() => appConfig.value?.environmentLabel);

interface QuickLink {
  label: string;
  to: { name: string } | string;
  icon?: string;
}

getConfig()
  .then((config) => {
    if (!(config instanceof Error)) appConfig.value = config;
  })
  .catch(() => toaster.addErrorMessage("Impossible de charger la configuration de l’application."));

const authenticatedQuickLinks = computed<QuickLink[]>(() => {
  const baseLinks: QuickLink[] = [
    {
      label: "Mon profil",
      to: { name: routeNames.PROFILE },
      icon: "fr-icon-user-line",
    },
    {
      label: "Déconnexion",
      to: { name: routeNames.LOGOUT },
      icon: "fr-icon-logout-box-r-line",
    },
  ];
  if (userStore.hasPermissions([Permission.ADMIN_PANEL_MANAGE, Permission.QUALITY_CAMPAIGN_MANAGE, Permission.MDIT_CAMPAIGN_MANAGE])) {
    baseLinks.unshift({
      label: "Admin",
      to: { name: routeNames.ADMINPAGE },
      icon: "fr-icon-user-setting-line",
    });
  }
  return baseLinks;
});

const operatorImgSrc = "/assets/logo.svg";
const operatorImgAlt = "Ministère de l'intérieur - Référentiel des Applications";
const operatorImgStyle = {
  maxHeight: "none",
  width: "5rem",
};

const unauthenticatedQuickLinks = computed<QuickLink[]>(() => [
  {
    label: "Se connecter",
    to: { name: routeNames.SIGNIN },
    icon: "fr-icon-lock-line",
  },
]);

const quickLinks = computed<QuickLink[]>(() => {
  if (!userStore.authenticated) {
    return unauthenticatedQuickLinks.value;
  }
  if (!userStore.hasApplicationAccess) {
    return authenticatedQuickLinks.value.filter((link) => typeof link.to !== "string" && link.to.name === routeNames.LOGOUT);
  }
  return authenticatedQuickLinks.value;
});

const baseNavItems = computed(() =>
  buildNavItems(userStore.hasPermissions([Permission.GLOBAL_ADMIN_MANAGE]), userStore.canListTechnologies),
);

const hasMainNavigation = computed(() => userStore.hasApplicationAccess);

function focusSkipLinkTarget(event: MouseEvent) {
  if (!(event.target instanceof Element)) return;
  const href = event.target.closest("a")?.getAttribute("href");
  if (href === "#app-search-shortcut") {
    // DSFR donne déjà le focus à la cible, qui ouvre la recherche mobile.
    // Le saut natif vers l'ancre reprendrait ensuite le focus hors du dialogue.
    event.preventDefault();
    return;
  }
  if (href !== "#header-nav") return;
  // Sur mobile, le menu est masqué : rejoindre sa commande d'ouverture, plutôt
  // que l'ancre invisible qui fait poursuivre la tabulation dans le contenu.
  const menuButton = document.getElementById("button-menu");
  const target = menuButton?.getClientRects().length ? menuButton : document.querySelector<HTMLElement>("#header-nav a[href]");
  if (!target) return;
  event.preventDefault();
  target.focus();
}

const logoText = ["Ministère", "de l'intérieur"];
const serviceDescription = "Une application pour les réunir toutes";
const serviceTitle = "Référentiel des Applications";
const homeLink = { name: routeNames.ACCUEIL };
const ecosystemLinks = computed(() => {
  const links = [
    {
      label: "Cadre de Cohérence Technique (CCT)",
      title: "Aller au Cadre de Cohérence Technique (CCT)",
      href: "http://cct.sg.minint.fr/accueil/Accueil.html",
    },
    { label: "Code source", title: "Aller au code source de l'application", href: "http://github.com/dnum-mi/referentiel-applications" },
    {
      label: "Api du référentiel",
      title: "Aller à la documentation de l'API du référentiel",
      href: "/api/v2/swagger/",
    },
  ];
  if (appConfig.value?.footerLinks) {
    links.push(...appConfig.value.footerLinks);
  }
  // Une destination non renseignée ne doit pas ouvrir la page courante sous un autre intitulé.
  return links
    .map((link) => ({ ...link, href: link.href.trim() }))
    .filter((link) => link.href && link.href !== "#")
    .map((link) => {
      // Reprendre aussi l'annonce ajoutée au contenu par DsfrFooter, avant tout complément.
      const name = `${link.label} - nouvelle fenêtre`;
      const detail = link.title?.replace(/ - nouvelle fenêtre$/, "").trim();
      return {
        ...link,
        title: detail && detail !== link.label ? `${name} - ${detail}` : name,
      };
    });
});
const mandatoryLinks = [
  { label: accessibilityDeclaration.complianceMention, to: { name: routeNames.ACCESSIBILITE } },
  { label: "Plan du site", to: { name: routeNames.SITEMAP } },
  {
    // L'annonce de nouvelle fenêtre est ajoutée dans le contenu par DsfrFooterLink.
    label: "Contact Tchap",
    title: "Contact Tchap - nouvelle fenêtre",
    href: "https://www.tchap.gouv.fr/#/room/!ydoKqFOXRAQPQYFvqa:agent.interieur.tchap.gouv.fr?via=agent.interieur.tchap.gouv.fr",
    target: "_blank",
    to: undefined,
  },
  {
    label: "Contacter l'équipe",
    title: "Contacter l'équipe par e-mail",
    href: "mailto:support-referentiel-applications@interieur.gouv.fr",
    icon: "fr-icon-mail-line",
    to: undefined,
  },
];
const scheme = useScheme();
function changeTheme() {
  if (!scheme) return;
  scheme.setScheme(scheme.theme.value === "light" ? "dark" : "light");
}

// RGAA-017 : le bouton « Paramètres d'affichage » doit restituer son état (mode courant).
const themeButtonTitle = computed(() =>
  scheme?.theme.value === "dark"
    ? "Paramètres d'affichage : actuellement en mode sombre, passer en mode clair"
    : "Paramètres d'affichage : actuellement en mode clair, passer en mode sombre",
);

const afterMandatoryLinks = computed(() => [
  {
    label: "Paramètres d'affichage",
    button: true,
    "aria-label": themeButtonTitle.value,
    type: "button",
    class: "fr-icon-theme-fill fr-link--icon-left fr-px-2v",
    onClick: changeTheme,
  },
]);

useRgaaGlobalA11y();

const { needRefresh, updateServiceWorker } = useAppUpdate();
</script>

<template>
  <DsfrSkipLinks
    @click="focusSkipLinkTarget"
    :links="[
      ...(userStore.hasApplicationAccess ? [{ id: 'app-search-shortcut', text: 'Aller à la recherche' }] : []),
      ...(hasMainNavigation ? [{ id: 'header-nav', text: 'Aller à la navigation' }] : []),
      { id: 'main-content', text: 'Aller au contenu principal' },
      { id: 'footer', text: 'Aller au pied de page' },
    ]"
  />
  <ImpersonationBanner v-if="userStore.hasApplicationAccess" />
  <MaintenanceBanner :active="maintenanceMode" />
  <BlockedAccessScreen :active="blockedAccessState" />
  <DsfrHeader
    :service-description="serviceDescription"
    :service-title="serviceTitle"
    :logo-text="logoText"
    :quick-links="quickLinks"
    data-testid="main-header"
  >
    <div v-if="userStore.hasApplicationAccess" class="header-container">
      <SearchHeader />
    </div>

    <template v-if="environmentLabel" #before-quick-links>
      <DsfrBadge :label="environmentLabel" type="warning" data-testid="environment-badge" />
    </template>

    <!-- DsfrHeaderMenuLinks (quick-links) rend son propre <ul class="fr-btns-group"> et ne
         permet pas d'y injecter un <li> personnalisé : on reproduit la même classe ici pour
         que la cloche s'aligne visuellement dans le même groupe qu'Admin/Mon profil/Déconnexion. -->
    <template v-if="userStore.hasApplicationAccess" #after-quick-links>
      <ul class="fr-btns-group">
        <li>
          <NotificationBell :key="applicationContext" />
        </li>
      </ul>
    </template>

    <template #mainnav>
      <DsfrNavigation v-if="hasMainNavigation" :nav-items="baseNavItems" id="header-nav" data-testid="main-navigation" />
    </template>
  </DsfrHeader>
  <AppUpdateNotice :available="needRefresh" :update="() => updateServiceWorker(true)" />
  <main class="fr-mt-3w fr-mt-md-5w fr-mb-5w" id="main-content" role="main">
    <p ref="pageTitleAnnouncer" class="fr-sr-only" tabindex="-1" data-testid="page-title-announcer">
      {{ currentPageTitle }}
    </p>
    <div v-if="userStore.hasApplicationAccess && applicationScope" class="fr-container" data-testid="application-scope">
      <p class="fr-highlight fr-mb-3w">
        <output
          ><strong>Périmètre des applications : {{ applicationScope }}</strong> (organisations rattachées incluses)</output
        >
      </p>
    </div>
    <WeakAuthBanner v-if="userStore.isAuthDowngraded" />
    <RouterView
      v-else-if="userStore.hasApplicationAccess || (userStore.sessionInitialized && !userStore.authenticated && !route.meta.requiresAuth)"
      :key="`${viewContext}:${String(route.params.id ?? '')}`"
    />
    <div v-else class="fr-container" data-testid="access-verification">
      <p><output>Vérification de votre accès au référentiel…</output></p>
      <button type="button" class="fr-btn fr-btn--secondary" @click="userStore.fetchUser()">Réessayer</button>
    </div>
  </main>

  <DsfrFooter
    id="footer"
    :logo-text="logoText"
    :operator-img-src="operatorImgSrc"
    :operator-img-alt="operatorImgAlt"
    :operator-img-style="operatorImgStyle"
    :home-link="homeLink"
    :home-title="`${operatorImgAlt} - Retour à l'accueil`"
    :ecosystem-links="ecosystemLinks"
    :mandatory-links="mandatoryLinks"
    :after-mandatory-links="afterMandatoryLinks"
    :operator-to="homeLink"
    data-testid="footer"
  >
    <template #description>
      Référentiel des applications du ministère de l'Intérieur : recensement des applications, de leurs données et de leurs relations.
      <br />
      <FooterVersionLink :version="appVersion" />
    </template>
  </DsfrFooter>

  <AppToaster
    v-if="userStore.hasApplicationAccess || (!userStore.authenticated && !userStore.isAuthDowngraded)"
    :messages="toaster.messages"
    data-testid="app-toaster"
    @close-message="toaster.removeMessage($event)"
  />

  <!-- Monté une seule fois ici : `emailPreview` est un état global du store, un montage par
       page/composant (cloche + page notifications) ouvrirait deux modales superposées. -->
  <EmailPreviewModal
    v-if="userStore.hasApplicationAccess"
    :log="notificationStore.emailPreview"
    :opened="!!notificationStore.emailPreview"
    @close="notificationStore.closeEmailPreview()"
  />
</template>

<style>
@import "./main.css";
</style>
