<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, ref } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { PermissionDiagnosticDto } from "@/client/types.gen";
import AccessibleAutocomplete from "@/components/AccessibleAutocomplete.vue";
import { vScrollable } from "@/directives/scrollable";
import { RolesWording } from "@/utils/roles-utils";
import { formatDateFR } from "@/composables/use-date";

type UserChoice = { id: string; email: string };
type ApplicationChoice = { id: string; label: string };
const user = ref<UserChoice | null>(null);
const application = ref<ApplicationChoice | null>(null);
const diagnostic = ref<PermissionDiagnosticDto | null>(null);
const loading = ref(false);
const error = ref("");
let active = true;
let requestId = 0;

function groupPermissions(permissions: PermissionDiagnosticDto["permissions"]) {
  return [
    { title: "Droits applicatifs", rows: permissions.filter((row) => row.scope === "application") },
    { title: "Autres droits globaux", rows: permissions.filter((row) => row.scope === "global") },
  ];
}

async function searchUsers(search: string): Promise<UserChoice[]> {
  const response = await api.userControllerFindAll({ query: { search, pageSize: 20, type: ["human", "bot"] } });
  if (!isApiSuccess(response) || !response.data) throw new Error("Recherche des utilisateurs indisponible");
  return response.data.results.map(({ id, email }) => ({ id, email }));
}
async function searchApplications(search: string): Promise<ApplicationChoice[]> {
  const response = await api.applicationControllerSearch({ query: { search, pageSize: 20, iq__isNull: true } });
  if (!isApiSuccess(response) || !response.data) throw new Error("Recherche des applications indisponible");
  const results = response.data.results;
  const labels = new Map<string, number>();
  for (const { label } of results) labels.set(label, (labels.get(label) ?? 0) + 1);
  return results.map(({ id, label }) => ({
    id,
    label: labels.get(label) === 1 ? label : `${label} — ${id}`,
  }));
}
function invalidate() {
  requestId++;
  loading.value = false;
  diagnostic.value = null;
  error.value = "";
}
function selectUser(value: UserChoice) {
  invalidate();
  user.value = value;
}
function selectApplication(value: ApplicationChoice) {
  invalidate();
  application.value = value;
}
function editUser() {
  invalidate();
  user.value = null;
}
function editApplication() {
  invalidate();
  application.value = null;
}
async function inspect() {
  if (!user.value || !application.value || loading.value) return;
  const request = ++requestId;
  loading.value = true;
  diagnostic.value = null;
  error.value = "";
  try {
    const response = await api.permissionDiagnosticControllerInspect({
      query: { userId: user.value.id, applicationId: application.value.id },
    });
    if (!active || request !== requestId) return;
    if (!isApiSuccess(response) || !response.data) {
      error.value =
        response.response?.status === 409
          ? "Les droits ont changé pendant le calcul. Relancez le diagnostic."
          : "Impossible de charger le diagnostic. Vérifiez votre accès et réessayez.";
      return;
    }
    diagnostic.value = response.data;
  } catch {
    if (active && request === requestId) error.value = "Impossible de charger le diagnostic. Réessayez.";
  } finally {
    if (active && request === requestId) loading.value = false;
  }
}
onActivated(() => {
  active = true;
});
onDeactivated(() => {
  active = false;
  invalidate();
});
onBeforeUnmount(() => {
  active = false;
  invalidate();
});
</script>

<template>
  <section aria-labelledby="permission-diagnostic-title" data-testid="permission-diagnostic">
    <h2 id="permission-diagnostic-title" class="fr-h1">Diagnostic des droits effectifs</h2>
    <p>Consultez les droits d’un compte sur une application et identifiez chacune de leurs sources. Cet écran est en lecture seule.</p>
    <p class="fr-hint-text">Les restrictions propres à une session, à un jeton ou à une impersonation ne sont pas simulées.</p>
    <form aria-label="Sélection du compte et de l’application" @submit.prevent="inspect">
      <div class="fr-grid-row fr-grid-row--gutters">
        <div class="fr-col-12 fr-col-md-6 fr-input-group">
          <label for="diagnostic-user" class="fr-label">Utilisateur</label>
          <AccessibleAutocomplete
            id="diagnostic-user"
            :search="searchUsers"
            :display-label="(item: UserChoice) => item.email"
            :min-length="2"
            title="Utilisateur"
            list-label="Utilisateurs disponibles"
            display-no-result
            @on-change="selectUser"
            @input="editUser"
          />
        </div>
        <div class="fr-col-12 fr-col-md-6 fr-input-group">
          <label for="diagnostic-application" class="fr-label">Application</label>
          <AccessibleAutocomplete
            id="diagnostic-application"
            :search="searchApplications"
            :display-label="(item: ApplicationChoice) => item.label"
            :min-length="2"
            title="Application"
            list-label="Applications disponibles"
            display-no-result
            @on-change="selectApplication"
            @input="editApplication"
          />
        </div>
      </div>
      <DsfrButton
        type="submit"
        label="Consulter les droits"
        :disabled="loading || !user || !application"
        :aria-busy="loading"
        data-testid="diagnostic-submit"
      />
    </form>
    <output data-testid="diagnostic-status" aria-live="polite" aria-atomic="true">{{
      loading ? "Calcul du diagnostic…" : diagnostic ? "Diagnostic chargé." : ""
    }}</output>
    <div role="alert" aria-live="assertive" aria-atomic="true">
      <p v-if="error" class="fr-error-text">{{ error }}</p>
    </div>
    <section v-if="diagnostic" aria-label="Résultat du diagnostic" data-testid="diagnostic-result" class="fr-mt-3w">
      <h3 class="fr-h4">{{ diagnostic.user.email }} — {{ diagnostic.application.label }}</h3>
      <p class="fr-text--sm">Identifiant de l’application · {{ diagnostic.application.id }}</p>
      <p>
        Rôle global : <strong>{{ RolesWording[diagnostic.user.role] }}</strong>. Périmètre :
        {{ diagnostic.user.scopeOrganizationPath ?? "Tout le référentiel" }}.
      </p>
      <p class="fr-text--sm">
        Instantané du {{ formatDateFR(diagnostic.generatedAt) }}. Relancez la consultation après une modification des habilitations.
      </p>
      <p v-if="diagnostic.user.isBlocked" class="fr-error-text">
        <output>Ce compte est bloqué : aucun accès ne peut être exercé. Les sources ci-dessous décrivent sa configuration.</output>
      </p>
      <p v-if="diagnostic.applicationInScope === false" class="fr-error-text">
        <output
          >Cette application est hors du périmètre administratif du compte. Les droits applicatifs sont refusés, même si une source les
          accorde.</output
        >
      </p>
      <h4>Affectations applicables</h4>
      <div v-if="diagnostic.assignments.length" class="fr-table fr-table--bordered">
        <table v-scrollable>
          <caption class="fr-sr-only">
            Affectations de l’utilisateur sur l’application sélectionnée
          </caption>
          <thead>
            <tr>
              <th scope="col">Origine</th>
              <th scope="col">Type d’acteur</th>
              <th scope="col">Rôle fonctionnel</th>
              <th scope="col">Organisation</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="actor in diagnostic.assignments" :key="actor.id">
              <td>{{ actor.kind === "group" ? "Groupe" : "Individuelle" }}</td>
              <td>{{ actor.actorType?.label ?? "Sans type d’acteur" }}</td>
              <td>{{ actor.actorType?.role ? `${actor.actorType.role.label} (${actor.actorType.role.code})` : "Aucun rôle associé" }}</td>
              <td>{{ actor.organizationPath ?? "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else>
        {{
          diagnostic.user.type === "bot"
            ? "Compte machine : les affectations d’acteurs ne contribuent pas à ses droits."
            : "Aucune affectation applicable sur cette application."
        }}
      </p>
      <p v-if="diagnostic.defaultActorType">
        Type par défaut : {{ diagnostic.defaultActorType.label
        }}<template v-if="diagnostic.defaultActorType.role">
          — rôle {{ diagnostic.defaultActorType.role.label }} ({{ diagnostic.defaultActorType.role.code }})</template
        >.
      </p>
      <template v-for="group in groupPermissions(diagnostic.permissions)" :key="group.title">
        <h4>{{ group.title }}</h4>
        <div class="fr-table fr-table--bordered">
          <table v-scrollable>
            <caption class="fr-sr-only">
              {{
                group.title
              }}
              et sources configurées
            </caption>
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col">Décision</th>
                <th scope="col">Sources configurées</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in group.rows" :key="row.permission" :data-testid="`diagnostic-${row.permission}`">
                <th scope="row">{{ row.label }}</th>
                <td>
                  <span class="fr-badge fr-badge--sm fr-badge--no-icon" :class="row.granted ? 'fr-badge--success' : 'fr-badge--warning'">{{
                    row.granted ? "Accordé" : "Refusé"
                  }}</span>
                </td>
                <td>
                  <ul v-if="row.sources.length">
                    <li v-for="(source, index) in row.sources" :key="index">{{ source.label }}</li>
                  </ul>
                  <span v-else>Aucune source</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>
  </section>
</template>
