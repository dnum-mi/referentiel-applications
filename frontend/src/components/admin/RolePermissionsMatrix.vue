<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, ref } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { RolePermissionsDto, RoleMatrixRowDto } from "@/client/types.gen";
import ActorTypePermissions from "./ActorTypePermissions.vue";
import RolePermissionInput from "./RolePermissionInput.vue";
import RolePermissionsTable from "./RolePermissionsTable.vue";
import { domainKeys, domains, duplicateRoleLabels, visibleRoleCode, type Domain } from "./role-permissions";

const props = defineProps<{ targetRoleId?: string }>();
const roles = ref<RoleMatrixRowDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const preview = ref(false);
const saving = ref(false);
const notice = ref("");
const confirmationError = ref("");
const errorNotice = ref<HTMLElement>();
const matrixStatus = ref<HTMLElement>();
const selectedActorType = ref<string | null>(null);
const drafts = ref<Record<string, Partial<RolePermissionsDto>>>({});

function changed(domain: Domain, before: RolePermissionsDto, after: RolePermissionsDto) {
  if (before[`${domain}Read`] !== after[`${domain}Read`]) return true;
  if (domain === "Report") return before.ReportPost !== after.ReportPost || before.ReportManage !== after.ReportManage;
  return domain !== "Metadata" && before[`${domain}Write`] !== after[`${domain}Write`];
}

const duplicates = computed(() => duplicateRoleLabels(roles.value));
const rows = computed(() =>
  roles.value.map((role) => {
    const draft = drafts.value[role.id];
    const permissions = draft ? { ...role.permissions, ...draft } : role.permissions;
    return {
      role,
      permissions,
      code: visibleRoleCode(role, duplicates.value),
      actors: role.actorTypes.map(({ id, label, code }) => ({ id, name: code ? `${label} (${code})` : label })),
      changes: domainKeys.filter((key) => changed(key, role.permissions, permissions)),
    };
  }),
);
const modified = computed(() => rows.value.filter((row) => row.changes.length));
const changeCount = computed(() => modified.value.reduce((sum, row) => sum + row.changes.length, 0));

function edit(role: RoleMatrixRowDto, patch: Partial<RolePermissionsDto>) {
  notice.value = "";
  // Conserver le niveau complet de la cellule si la lecture change pendant une réactivation.
  const keys = Object.keys(patch) as (keyof RolePermissionsDto)[];
  const draft = (drafts.value[role.id] ??= {});
  if (keys.some((key) => patch[key] !== role.permissions[key])) Object.assign(draft, patch);
  else for (const key of keys) delete draft[key];
}

function revealPermission(event: FocusEvent) {
  if (event.target instanceof HTMLElement && event.target.matches(":focus-visible")) {
    (event.currentTarget as HTMLElement).scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function cancel() {
  drafts.value = {};
  preview.value = false;
  notice.value = "";
}

function openPreview() {
  confirmationError.value = "";
  preview.value = true;
}

function closePreview() {
  if (!saving.value) preview.value = false;
}

let generation = 0;
async function readMatrix() {
  const current = generation;
  const response = await api.roleTypeControllerGetMatrix();
  if (current !== generation) return;
  if (!isApiSuccess(response) || !response.data) throw new Error("Matrice indisponible");
  roles.value = response.data;
  // Une cellule déjà appliquée par un autre administrateur ne doit plus revenir dans le brouillon.
  drafts.value = Object.fromEntries(
    modified.value.map(({ role, changes }) => {
      const pending = Object.entries(drafts.value[role.id]).filter(([field]) => changes.some((domain) => field.startsWith(domain)));
      return [role.id, Object.fromEntries(pending)];
    }),
  );
}

async function load() {
  if (loading.value || saving.value) return;
  const current = generation;
  notice.value = "";
  preview.value = false;
  loading.value = true;
  failed.value = false;
  try {
    await readMatrix();
  } catch {
    if (current === generation) failed.value = true;
  } finally {
    if (current === generation) loading.value = false;
  }
  await nextTick();
  if (current !== generation || failed.value || !props.targetRoleId) return;
  const header = document.getElementById(`matrix-role-${props.targetRoleId}`);
  if (header) {
    header.focus({ preventScroll: true });
    header.scrollIntoView({ block: "center", inline: "nearest" });
  } else {
    notice.value = "Le rôle demandé ne figure plus dans la matrice.";
    matrixStatus.value?.focus();
  }
}

async function refreshPreview() {
  try {
    await readMatrix();
  } catch {
    preview.value = false;
    failed.value = true;
    return;
  }
  if (!changeCount.value) {
    cancel();
    notice.value = "La matrice a changé. Aucune modification ne reste à appliquer.";
    return;
  }
  confirmationError.value =
    "Les droits ou les types d’acteurs ont changé. Aucun changement appliqué. Vérifiez cet aperçu actualisé avant de confirmer à nouveau.";
}

async function confirmChanges() {
  if (saving.value || !changeCount.value) return;
  saving.value = true;
  confirmationError.value = "";
  const changes = modified.value.map(({ role }) => ({
    roleTypeId: role.id,
    revision: role.revision,
    permissions: drafts.value[role.id],
  }));
  try {
    const response = await api.roleTypeControllerUpdateMatrix({ body: { changes } });
    if (response.response?.status === 409) {
      await refreshPreview();
    } else {
      if (!isApiSuccess(response) || response.data?.length !== changes.length) throw new Error("Confirmation impossible");
      const updated = new Map(response.data.map((role) => [role.id, role]));
      roles.value = roles.value.map((role) => updated.get(role.id) ?? role);
      cancel();
      notice.value = "Les permissions ont été enregistrées.";
    }
  } catch {
    confirmationError.value = "Impossible de confirmer l’enregistrement. Votre saisie est conservée. Réessayez.";
  } finally {
    saving.value = false;
    await nextTick();
    if (preview.value) errorNotice.value?.focus();
    else matrixStatus.value?.focus();
  }
}

onMounted(load);
onActivated(load);
onDeactivated(() => {
  generation++;
  loading.value = false;
  selectedActorType.value = null;
  preview.value = false;
});
</script>

<template>
  <section data-testid="role-matrix">
    <h2 class="fr-h4 fr-mb-1w">Permissions par rôle</h2>
    <p class="fr-text--sm fr-mb-1w">
      Chaque ligne indique les droits propres au rôle. Les droits globaux, dont la lecture des informations générales et des données, s’y
      ajoutent.
    </p>
    <slot name="actions" />
    <output ref="matrixStatus" tabindex="-1" class="matrix-status" aria-live="polite" data-testid="role-matrix-status">
      <template v-if="loading">Chargement des permissions…</template>
      <template v-else-if="notice">{{ notice }}</template>
      <template v-else-if="!failed && !roles.length">Aucun rôle enregistré.</template>
      <template v-else-if="!failed && changeCount"
        >{{ changeCount }} modification{{ changeCount > 1 ? "s" : "" }} en attente sur {{ modified.length }} rôle{{
          modified.length > 1 ? "s" : ""
        }}.</template
      >
    </output>
    <div v-if="failed" role="alert">
      <p class="fr-error-text">Impossible de charger les permissions des rôles.</p>
      <DsfrButton label="Réessayer" data-testid="role-matrix-retry" @click="load" />
    </div>
    <template v-else-if="!loading && rows.length">
      <p class="fr-text--sm fr-mb-1w" id="role-matrix-legend" data-testid="role-matrix-legend">
        <strong>Écriture</strong> inclut la lecture. La gestion des signalements inclut la lecture et la publication. Utilisez
        <strong>Tabulation</strong> pour passer d’un champ à l’autre.
      </p>
      <div class="fr-table fr-table--bordered fr-mb-2w role-grid">
        <table tabindex="0" aria-describedby="role-matrix-legend" data-testid="role-matrix-table">
          <caption class="fr-sr-only">
            Droits propres à chaque rôle par domaine
          </caption>
          <thead>
            <tr>
              <th scope="col">Rôle et types d’acteurs associés</th>
              <th v-for="key in domainKeys" :key="key" scope="col">{{ domains[key] }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.role.id" :data-testid="`role-matrix-row-${row.role.id}`">
              <th :id="`matrix-role-${row.role.id}`" scope="row" tabindex="-1">
                <strong>{{ row.role.label }}</strong><span v-if="row.code"> ({{ row.code }})</span>
                <ul v-if="row.actors.length" class="actors">
                  <li v-for="actor in row.actors" :key="actor.id">
                    <button
                      type="button"
                      class="fr-link fr-link--sm"
                      :data-testid="`role-matrix-actor-${actor.id}`"
                      @click="selectedActorType = actor.id"
                    >
                      {{ actor.name }}
                    </button>
                  </li>
                </ul>
                <span v-else class="actors">Aucun type d’acteur associé</span>
              </th>
              <td v-for="key in domainKeys" :key="key" :data-testid="`role-matrix-${row.role.id}-${key}`">
                <div class="permission-cell" @focusin="revealPermission">
                  <RolePermissionInput
                    :id="`matrix-${row.role.id}-${key}`"
                    :context="`${domains[key]}, ${row.role.label}${row.code ? ` (${row.code})` : ''}`"
                    :domain="key"
                    :original="row.role.permissions"
                    :permissions="row.permissions"
                    @change="edit(row.role, $event)"
                  />
                  <span v-if="row.changes.includes(key)" class="fr-badge fr-badge--sm fr-badge--info fr-badge--no-icon">Modifié</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="matrix-actions">
        <DsfrButton secondary label="Annuler" data-testid="role-matrix-cancel" :disabled="!changeCount" @click="cancel" />
        <DsfrButton label="Enregistrer" data-testid="role-matrix-save" :disabled="!changeCount" @click="openPreview" />
      </div>
      <DsfrModal :opened="preview" title="Aperçu des modifications" data-testid="role-matrix-preview" size="lg" @close="closePreview">
        <template v-if="preview">
          <p v-if="confirmationError" ref="errorNotice" role="alert" tabindex="-1" class="fr-alert fr-alert--error fr-mb-2w">
            {{ confirmationError }}
          </p>
          <p>La confirmation applique toutes les modifications ci-dessous en une seule fois.</p>
          <section v-for="row in modified" :key="row.role.id">
            <h3 class="fr-h5 fr-mb-1w">
              {{ row.role.label }}<span v-if="row.code"> ({{ row.code }})</span>
            </h3>
            <ul v-if="row.actors.length" class="actors">
              <li v-for="actor in row.actors" :key="actor.id">{{ actor.name }}</li>
            </ul>
            <p v-else>Aucun type d’acteur associé</p>
            <p v-if="row.role.actorTypes.some((type) => type.isDefault)">
              Profil par défaut — ces droits s’appliquent aux utilisateurs sans affectation.
            </p>
            <RolePermissionsTable :permissions="row.permissions" :previous="row.role.permissions" />
          </section>
          <div class="matrix-actions">
            <DsfrButton secondary label="Revenir à la saisie" data-testid="role-matrix-back" :disabled="saving" @click="closePreview" />
            <DsfrButton
              :label="saving ? 'Enregistrement en cours…' : 'Confirmer les modifications'"
              data-testid="role-matrix-confirm"
              :disabled="saving"
              @click="confirmChanges"
            />
          </div>
        </template>
      </DsfrModal>
      <DsfrModal :opened="!!selectedActorType" title="Droits du type d’acteur" @close="selectedActorType = null">
        <ActorTypePermissions
          v-if="selectedActorType"
          :key="selectedActorType"
          :actor-type-id="selectedActorType"
          :duplicate-labels="duplicates"
          from-matrix
        />
      </DsfrModal>
    </template>
  </section>
</template>

<style scoped>
.matrix-status {
  display: block;
  min-block-size: 1lh;
}
.matrix-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 1rem;
}
.role-grid table {
  scroll-padding-inline-start: min(16rem, 35vw);
  scroll-padding-block-start: 6rem;
}
.role-grid :is(th, td) {
  padding: 0.75rem 0.375rem;
  white-space: normal;
}
.role-grid td {
  vertical-align: middle;
}
.role-grid tbody td + td {
  border-inline-start: 1px solid var(--border-default-grey);
}
.role-grid thead th:not(:first-child) {
  text-align: center;
}
.role-grid th:first-child {
  min-width: min(13rem, 35vw);
  max-width: min(16rem, 35vw);
  overflow-wrap: anywhere;
  position: sticky;
  left: 0;
  z-index: 1;
  background-color: var(--background-alt-grey);
}
.role-grid thead th:first-child {
  z-index: 3;
}
.permission-cell {
  scroll-margin: 0.25rem;
  display: grid;
  justify-items: center;
  row-gap: 0.5rem;
  /* Réserver la place du badge « Modifié ». */
  grid-template-rows: auto minmax(1.25rem, auto);
  min-width: 4rem;
}
.permission-cell :deep(.fr-select-group) {
  width: 6.25rem;
  margin: 0;
}
.permission-cell :deep(.fr-select-group.report-level) {
  width: 12rem;
}
.permission-cell :deep(.fr-select) {
  margin: 0;
  font-size: 0.875rem;
  padding: 0.5rem 1.75rem 0.5rem 0.625rem;
  background-position: calc(100% - 0.5rem) 50%;
}
@media (max-width: 600px) {
  .permission-cell :deep(.fr-select-group) {
    width: 6.125rem;
  }
}
.actors {
  display: block;
  margin: 0.25rem 0 0;
  list-style: disc;
  font-size: 0.875rem;
  font-weight: normal;
}
ul.actors {
  padding-inline-start: 1.25rem;
}
.actors li {
  padding-bottom: 0;
}
.actors button {
  display: block;
  text-align: left;
  overflow-wrap: anywhere;
}
</style>
