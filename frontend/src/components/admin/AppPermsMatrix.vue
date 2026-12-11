<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useActorTypeStore } from "@/stores/actorTypeStore";
import { useToasterStore } from "@/stores/toasterStore";
import type { AppPermsDto } from "@/client/types.gen";
import AppPermsMatrixHistory from "./AppPermsMatrixHistory.vue";
import ReassignActorRole from "./ReassignActorRole.vue";
import CreateActorTypeForm from "./CreateActorTypeForm.vue";
import ActorTypePermissions from "./ActorTypePermissions.vue";

const props = defineProps<{
  appPermsMatrix: AppPermsDto[];
  isSaving?: boolean;
}>();

const emits = defineEmits<{
  (e: "update:appPermsMatrix", value: AppPermsDto[]): void;
  (e: "reload"): void;
}>();
const actorTypeStore = useActorTypeStore();
const toaster = useToasterStore();

// Colonnes dans l’ordre des onglets de la fiche ; « Héberg. » reste accolée à « Infos ».
const permissionSuffixes = {
  App: { label: "Infos", title: "Informations (la lecture est acquise à tout utilisateur authentifié)" },
  Hosting: { label: "Héberg.", title: "Hébergements" },
  Link: { label: "Liens", title: "Liens" },
  Compliance: { label: "Conformités", title: "Conformités" },
  Actor: { label: "Acteurs", title: "Acteurs" },
  Technology: { label: "Techno.", title: "Technologie" },
  Relation: { label: "Relations", title: "Relations" },
  Data: { label: "Données", title: "Données (la lecture est acquise à tout utilisateur authentifié)" },
  Metadata: { label: "Modifications", title: "Modifications" },
} as const satisfies Record<string, { label: string; title: string }>;
const permissionKeys = Object.keys(permissionSuffixes) as (keyof typeof permissionSuffixes)[];
// « Modifications » (Metadata) est rendue à part, APRÈS la colonne Signalements, pour suivre
// l'ordre des onglets de la fiche (Signalements avant Modifications).
const gridKeys = permissionKeys.filter((k) => k !== "Metadata");

// Clone la prop : c'est un brouillon local d'édition, il ne doit jamais muter l'état
// du parent (`AdminPermsMatrixTab.vue`) tant que l'utilisateur n'a pas cliqué « Enregistrer ».
const updatedMatrix = ref<AppPermsDto[]>(props.appPermsMatrix.map((perms) => ({ ...perms })));
let lastLoadedMatrix = props.appPermsMatrix.map((perms) => ({ ...perms }));
const submittedMatrix = ref<AppPermsDto[] | null>(null);

// Intégrer les valeurs et nouvelles lignes renvoyées par le serveur, tout en
// gardant les changements saisis après la soumission ou pendant un autre reload.
watch(
  () => props.appPermsMatrix,
  (newMatrix) => {
    const baseline = submittedMatrix.value ?? lastLoadedMatrix;
    updatedMatrix.value = newMatrix.map((perms) => {
      const draft = updatedMatrix.value.find((row) => row.actorTypeId === perms.actorTypeId);
      const previous = baseline.find((row) => row.actorTypeId === perms.actorTypeId);
      const changes: Partial<AppPermsDto> = {};
      if (draft && previous && !inheritedTypes.value.has(perms.actorTypeId)) {
        for (const key of Object.keys(draft) as (keyof AppPermsDto)[]) {
          if (key !== "actorTypeId" && draft[key] !== previous[key]) changes[key] = draft[key];
        }
      }
      return { ...perms, ...changes };
    });
    lastLoadedMatrix = newMatrix.map((perms) => ({ ...perms }));
    submittedMatrix.value = null;
  },
);
watch(
  () => props.isSaving,
  (saving) => {
    if (!saving) submittedMatrix.value = null;
  },
  { flush: "post" },
);

// Lignes triées par ordre alphabétique du type d'acteur, comme dans la modale create/edit acteur.
const sortedMatrix = computed(() =>
  [...updatedMatrix.value].sort((a, b) => {
    const labelA = actorTypeStore.actorTypes.find((at) => at.id === a.actorTypeId)?.label ?? "";
    const labelB = actorTypeStore.actorTypes.find((at) => at.id === b.actorTypeId)?.label ?? "";
    return labelA.localeCompare(labelB, "fr");
  }),
);

const inheritedTypes = computed(() => new Set(actorTypeStore.actorTypes.filter((type) => type.roleTypeId).map((type) => type.id)));
type PermissionValue = "none" | "Read" | "Write";
function updateMatrix(actorTypeId: string, permission: keyof typeof permissionSuffixes, value: PermissionValue) {
  const actorTypeIdx = updatedMatrix.value.findIndex((at) => at.actorTypeId === actorTypeId);
  if (actorTypeIdx === -1) return;
  updatedMatrix.value[actorTypeIdx][`${permission}Read`] = value === "Read" || value === "Write";
  // Seul « Metadata » n'a pas d'écriture (historique auto-généré). « Data » — et « Technology » —
  // ont bien un couple lecture/écriture : les exclure faisait que passer la colonne en RW ne
  // persistait jamais le `Write` (bug d'enregistrement de la colonne Données).
  if (permission !== "Metadata") {
    updatedMatrix.value[actorTypeIdx][`${permission}Write`] = value === "Write";
  }
}

type ReportPermissionValue = "Read" | "Post" | "Manage";
function updateReportMatrix(actorTypeId: string, values: ReportPermissionValue[]) {
  const actorTypeIdx = updatedMatrix.value.findIndex((at) => at.actorTypeId === actorTypeId);
  if (actorTypeIdx === -1) return;

  updatedMatrix.value[actorTypeIdx].ReportRead = values.includes("Read") || values.includes("Manage");
  updatedMatrix.value[actorTypeIdx].ReportPost = values.includes("Post") || values.includes("Manage");
  updatedMatrix.value[actorTypeIdx].ReportManage = values.includes("Manage");
}

function saveAppPermsMatrix() {
  if (props.isSaving) return;
  submittedMatrix.value = updatedMatrix.value.filter((row) => !inheritedTypes.value.has(row.actorTypeId)).map((perms) => ({ ...perms }));
  emits("update:appPermsMatrix", submittedMatrix.value);
}

function reloadAppPermsMatrix() {
  if (props.isSaving) return;
  emits("reload");
}

const reassigning = ref(false);
function roleChanged() {
  reassigning.value = false;
  toaster.addSuccessMessage("Le rôle du type d’acteur a été modifié.");
  emits("reload");
}

const isHistoryModalOpen = ref(false);
const selectedActorType = ref<string | null>(null);

const isCreateActorTypeModalOpen = ref(false);
function openCreateActorTypeModal() {
  isCreateActorTypeModalOpen.value = true;
}
function closeCreateActorTypeModal() {
  isCreateActorTypeModalOpen.value = false;
}
function actorTypeCreated() {
  toaster.addSuccessMessage("Type d'acteur créé avec succès");
  closeCreateActorTypeModal();
  emits("reload");
}
</script>

<template>
  <p class="fr-text--sm fr-mb-1w" data-testid="app-perms-legend">
    Légende : <strong>-</strong> aucun droit · <strong>RO</strong> lecture seule (Read Only) · <strong>RW</strong> lecture et écriture
    (Read/Write).
  </p>
  <div class="fr-mb-2w fr-text-right">
    <DsfrButton secondary size="sm" class="fr-mr-1w" :disabled="isSaving" @click="reassigning = true"
      >Modifier le rôle d’un type d’acteur</DsfrButton
    >
    <DsfrButton
      secondary
      size="sm"
      data-testid="app-perms-create-actor-type-btn"
      title="Ajouter un type d'acteur"
      aria-label="Ajouter un type d'acteur"
      @click="openCreateActorTypeModal"
    >
      Ajouter un type d'acteur
    </DsfrButton>
  </div>
  <DsfrTable title="Tableau des permissions des applications" data-testid="app-perms-table">
    <template #header>
      <tr>
        <th scope="col">Type d'acteur</th>
        <th v-for="key in gridKeys" :key="key" scope="col" style="min-width: 6rem" :title="permissionSuffixes[key].title">
          {{ permissionSuffixes[key].label }}
        </th>
        <th
          scope="col"
          title="Voir et créer un signalement sont acquis à tout utilisateur authentifié : seule l’option « Gestion » a un effet"
        >
          Signalements
        </th>
        <th scope="col" style="min-width: 6rem" title="Modifications">Modifications</th>
      </tr>
    </template>
    <tr v-for="perms in sortedMatrix" :key="perms.actorTypeId" :data-testid="`app-perms-row-${perms.actorTypeId}`">
      <th scope="row">
        <button type="button" class="fr-link" @click="selectedActorType = perms.actorTypeId">
          {{ actorTypeStore.actorTypes.find((at) => at.id === perms.actorTypeId)?.label ?? perms.actorTypeId }}
        </button>
        <small v-if="inheritedTypes.has(perms.actorTypeId)">Droits hérités du rôle</small>
      </th>
      <td v-for="perm in gridKeys" :key="perm">
        <span v-if="inheritedTypes.has(perms.actorTypeId)" :data-testid="`inherited-${perm}`">{{
          perms[`${perm}Write`] ? "RW" : perms[`${perm}Read`] ? "RO" : "-"
        }}</span>
        <PermissionSelect
          v-else-if="perm === 'App'"
          :id="`${perms.actorTypeId}-${perm}`"
          class="permission-select"
          :read="perms[`${perm}Read`] || false"
          :write="perms[`${perm}Write`] || false"
          :perm-order="['Read', 'Write']"
          :data-testid="`app-perms-select-${perms.actorTypeId}-${perm}`"
          @update:model-value="(value: PermissionValue) => updateMatrix(perms.actorTypeId, perm as keyof typeof permissionSuffixes, value)"
        />
        <!-- Données : la lecture est acquise à tout utilisateur authentifié (socle Visiteur, #2510),
             comme pour « Infos » — proposer « Aucun » laissait croire à une restriction sans effet. -->
        <PermissionSelect
          v-else-if="perm === 'Data'"
          :id="`${perms.actorTypeId}-${perm}`"
          class="permission-select"
          :read="perms[`${perm}Read`] || false"
          :write="perms[`${perm}Write`] || false"
          :perm-order="['Read', 'Write']"
          :data-testid="`app-perms-select-${perms.actorTypeId}-${perm}`"
          @update:model-value="(value: PermissionValue) => updateMatrix(perms.actorTypeId, perm as keyof typeof permissionSuffixes, value)"
        />
        <PermissionSelect
          v-else-if="perm === 'Technology'"
          :id="`${perms.actorTypeId}-${perm}`"
          class="permission-select"
          :read="perms[`${perm}Read`] || false"
          :write="perms[`${perm}Write`] || false"
          :perm-order="['Read', 'Write', 'none']"
          :data-testid="`app-perms-select-${perms.actorTypeId}-${perm}`"
          @update:model-value="(value: PermissionValue) => updateMatrix(perms.actorTypeId, perm as keyof typeof permissionSuffixes, value)"
        />
        <PermissionSelect
          v-else
          :id="`${perms.actorTypeId}-${perm}`"
          class="permission-select"
          :read="perms[`${perm}Read`] || false"
          :write="perms[`${perm}Write`] || false"
          :data-testid="`app-perms-select-${perms.actorTypeId}-${perm}`"
          @update:model-value="(value: PermissionValue) => updateMatrix(perms.actorTypeId, perm as keyof typeof permissionSuffixes, value)"
        />
      </td>
      <td style="min-width: 15rem">
        <span v-if="inheritedTypes.has(perms.actorTypeId)">{{
          [perms.ReportRead && "Lecture", perms.ReportPost && "Publication", perms.ReportManage && "Gestion"].filter(Boolean).join(", ") ||
          "-"
        }}</span>
        <ReportPermissionSelect
          v-else
          :id="`${perms.actorTypeId}`"
          :read="perms.ReportRead"
          :post="perms.ReportPost"
          :manage="perms.ReportManage"
          :data-testid="`app-perms-report-${perms.actorTypeId}`"
          @update:model-value="(value: ReportPermissionValue[]) => updateReportMatrix(perms.actorTypeId, value)"
        />
      </td>
      <td>
        <span v-if="inheritedTypes.has(perms.actorTypeId)">{{ perms.MetadataRead ? "RO" : "-" }}</span>
        <PermissionSelect
          v-else
          :id="`${perms.actorTypeId}-Metadata`"
          class="permission-select"
          :read="perms.MetadataRead || false"
          :perm-order="['none', 'Read']"
          :data-testid="`app-perms-select-${perms.actorTypeId}-Metadata`"
          @update:model-value="(value: PermissionValue) => updateMatrix(perms.actorTypeId, 'Metadata', value)"
        />
      </td>
    </tr>
  </DsfrTable>
  <!-- Positionner à droite -->
  <div class="fr-mt-2w fr-text-right">
    <DsfrButton
      class="fr-mt-2w"
      data-testid="app-perms-save-btn"
      :aria-disabled="isSaving"
      :aria-busy="isSaving"
      title="Enregistrer la matrice des permissions"
      @click="saveAppPermsMatrix"
    >
      Enregistrer les modifications
    </DsfrButton>
    <DsfrButton
      class="fr-mt-2w fr-ml-2w"
      data-testid="app-perms-reload-btn"
      title="Recharger la matrice des permissions"
      :aria-disabled="isSaving"
      @click="reloadAppPermsMatrix"
    >
      Recharger les permissions
    </DsfrButton>
    <DsfrButton
      class="fr-mt-2w fr-ml-2w"
      secondary
      data-testid="app-perms-history-btn"
      title="Voir l'historique des modifications de la matrice des permissions"
      aria-label="Voir l'historique des modifications de la matrice des permissions"
      @click="isHistoryModalOpen = true"
    >
      Voir l'historique
    </DsfrButton>
  </div>

  <ReassignActorRole v-if="reassigning" :actor-types="actorTypeStore.actorTypes" @close="reassigning = false" @saved="roleChanged" />

  <DsfrModal
    :opened="isHistoryModalOpen"
    size="xl"
    title="Historique des modifications de la matrice des permissions"
    data-testid="app-perms-history-modal"
    @close="isHistoryModalOpen = false"
  >
    <AppPermsMatrixHistory v-if="isHistoryModalOpen" />
  </DsfrModal>

  <DsfrModal :opened="!!selectedActorType" title="Droits du type d’acteur" @close="selectedActorType = null">
    <ActorTypePermissions v-if="selectedActorType" :key="selectedActorType" :actor-type-id="selectedActorType" />
  </DsfrModal>

  <DsfrModal
    :opened="isCreateActorTypeModalOpen"
    title="Ajouter un type d'acteur"
    data-testid="create-actor-type-modal"
    @close="closeCreateActorTypeModal"
  >
    <CreateActorTypeForm v-if="isCreateActorTypeModalOpen" @created="actorTypeCreated" @cancel="closeCreateActorTypeModal" />
  </DsfrModal>
</template>

<style scoped>
.fr-table > table td {
  padding: 0.5rem !important;
}

/* En-tête sticky : porté par la règle GLOBALE de main.css (#2112), qui couvre toutes les
   tables DSFR legacy (`.fr-table > table`), celle-ci comprise. */

.alert-wrap {
  text-wrap: auto;
}
</style>
