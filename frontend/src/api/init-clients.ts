import { backendErrorMessage, markApiErrorHandled } from "@/utils/api-error";
import type { AuthLevelDto } from "@/client";
import { client } from "@/client/client.gen";
import { fetchWithTimeout } from "@/api/fetch-with-timeout";
import { USER_MANAGER } from "@/services/authentication";
import { IMPERSONATE_HEADER, clearImpersonationState, getImpersonatedUserId } from "@/services/impersonation";
import { isMaintenanceResponse, setMaintenanceMode } from "@/composables/use-maintenance-mode";
import { isBlockedAccessResponse, setBlockedAccess } from "@/composables/use-blocked-access";
import {
  STEP_DOWN_MESSAGES,
  WEAK_AUTH_PERMISSION_MESSAGE,
  isStepDownResponse,
  isStrongAuthRequiredResponse,
  markStepDownNotice,
} from "@/composables/use-auth-level";

type ReqInterceptor = Parameters<typeof client.interceptors.request.use>[0];
const requestInterceptor: ReqInterceptor = async (req) => {
  const user = await USER_MANAGER.getUser();
  const token = user?.access_token;
  if (token) {
    req.headers.set("Authorization", `Bearer ${token}`);
  }
  const impersonatedUserId = getImpersonatedUserId();
  if (impersonatedUserId) {
    req.headers.set(IMPERSONATE_HEADER, impersonatedUserId);
  }
  return req;
};

type ResInterceptor = Parameters<typeof client.interceptors.response.use>[0];

// Évite de déclencher plusieurs redirections de ré-authentification quand
// plusieurs appels renvoient 401 simultanément.
let isReauthenticating = false;

export interface ConfigureClientsOptions {
  /** #1985 : vrai quand la session courante est rétrogradée (message de refus enrichi). */
  isAuthDowngraded?: () => boolean;
  onStrongAuthRequired?: (authLevel: AuthLevelDto) => void;
}

export function configureClients(toaster: { addErrorMessage: (message: string) => void }, options: ConfigureClientsOptions = {}) {
  const handled = new WeakSet<Response>();
  const responseInterceptor: ResInterceptor = async (response, request) => {
    if (response.ok) {
      return response;
    }

    // 401 → token expiré/invalide : on ré-authentifie SANS logout dur. Si la session SSO
    // Keycloak est encore valide (cas normal d'un simple token expiré), on tente d'abord un
    // renouvellement silencieux ; à défaut, une redirection de connexion — qui, session SSO
    // valide, revient sans ressaisie. La route courante est mémorisée pour y revenir ensuite,
    // au lieu de repartir de l'accueil. (#2382)
    if (response.status === 401) {
      handled.add(response);
      if (!isReauthenticating) {
        isReauthenticating = true;
        const currentPath = `${globalThis.location.pathname}${globalThis.location.search}`;
        if (!currentPath.startsWith("/oidc/")) {
          sessionStorage.setItem("redirectAfterLogin", currentPath);
        }
        const payload: unknown = await response
          .clone()
          .json()
          .catch(() => undefined);
        const expired = payload && typeof payload === "object" && "code" in payload && payload.code === "TOKEN_EXPIRED";
        if (expired) {
          toaster.addErrorMessage(backendErrorMessage(payload, "Veuillez vous reconnecter."));
        }
        try {
          // Renouvellement silencieux (iframe caché) : transparent si la session SSO est valide.
          await USER_MANAGER.signinSilent();
          isReauthenticating = false;
        } catch {
          try {
            await USER_MANAGER.signinRedirect();
          } catch {
            isReauthenticating = false;
            if (!expired) toaster.addErrorMessage(backendErrorMessage(payload, "Veuillez vous reconnecter."));
          }
        }
      }
      return response;
    }

    // 403 → l'utilisateur est connecté mais non autorisé : on le notifie. Cas particulier :
    // un accès bloqué par un administrateur (cf. AuthMiddleware côté back) renvoie un payload
    // dédié — pas de ré-authentification (la session SSO reste valide, elle rebouclerait
    // aussitôt), mais un écran bloquant plutôt que le toast générique de permission refusée.
    if (response.status === 403) {
      handled.add(response);
      const payload: unknown = await response
        .clone()
        .json()
        .catch(() => undefined);
      if (isStrongAuthRequiredResponse(payload)) {
        // Un refus provenant d'un ancien jeton ne doit pas bloquer la nouvelle session.
        const currentUser = await USER_MANAGER.getUser();
        if (currentUser?.access_token && request.headers.get("Authorization") === `Bearer ${currentUser.access_token}`) {
          options.onStrongAuthRequired?.(payload.authLevel);
        }
        return response;
      }
      if (isBlockedAccessResponse(payload)) {
        setBlockedAccess(true);
        return response;
      }
      // #1985 : refus propre au niveau d'authentification. Une impersonation refusée est
      // rejouée à chaque requête depuis le localStorage : on la purge et on recharge une fois,
      // plutôt qu'un toast par appel. Les autres motifs ont leur message dédié.
      if (isStepDownResponse(payload)) {
        if (payload.reason === "impersonation") {
          clearImpersonationState();
          markStepDownNotice("impersonation"); // expliqué après le rechargement (userStore)
          globalThis.location.assign("/");
          return response;
        }
        toaster.addErrorMessage(STEP_DOWN_MESSAGES[payload.reason]);
        return response;
      }
      toaster.addErrorMessage(
        options.isAuthDowngraded?.()
          ? WEAK_AUTH_PERMISSION_MESSAGE
          : backendErrorMessage(payload, "Permission refusée : Vous n'avez pas la permission d'effectuer cette action."),
      );
      return response;
    }

    if (response.status === 503) {
      const payload: unknown = await response
        .clone()
        .json()
        .catch(() => undefined);
      if (isMaintenanceResponse(payload) && payload.maintenance) {
        handled.add(response);
        setMaintenanceMode(true);
      }
      return response;
    }

    // Autres erreurs (404, 5xx…) : on laisse les stores/composants gérer (ils
    // vérifient la réponse et lèvent au besoin). Pas de redirection globale sur un
    // 404 d'API — un 404 de page relève du routeur, pas de l'interceptor.
    return response;
  };

  // Le SDK généré utilise fetch ; sa configuration est centralisée ici.
  client.interceptors.request.use(requestInterceptor);

  client.setConfig({
    fetch: fetchWithTimeout,
    credentials: "include",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    // Serialize arrays as CSV (e.g. currentStatus__in=a,b,c) instead of repeating keys.
    // Some proxies/query parsers only keep the last repeated key.
    querySerializer: {
      array: {
        explode: false,
        style: "form",
      },
    },
  });

  client.interceptors.response.use(responseInterceptor);
  client.interceptors.error.use((error, response) => (response && handled.has(response) ? markApiErrorHandled(error) : error));
}
