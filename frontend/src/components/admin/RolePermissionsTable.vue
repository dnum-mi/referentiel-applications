<script setup lang="ts">
import { computed } from "vue";
import RolePermissionInput from "./RolePermissionInput.vue";
import { domains, domainKeys, type Domain } from "./role-permissions";
import type { RolePermissionsDto } from "@/client/types.gen";

const props = defineProps<{
  permissions: RolePermissionsDto;
  editing?: boolean;
  previous?: RolePermissionsDto;
}>();
const emit = defineEmits<{ change: [patch: Partial<RolePermissionsDto>] }>();
function formatReadWrite(
  read: boolean,
  write: boolean,
): {
  accessLabel: string;
  badgeClass: string;
} {
  if (read && write) {
    return {
      accessLabel: "Lecture et écriture",
      badgeClass: "fr-badge fr-badge--sm fr-badge--success fr-badge--no-icon",
    };
  }
  if (!read && write) {
    return {
      accessLabel: "Écriture seule",
      badgeClass: "fr-badge fr-badge--sm fr-badge--warning fr-badge--no-icon",
    };
  }
  if (read) {
    return {
      accessLabel: "Lecture seule",
      badgeClass: "fr-badge fr-badge--sm fr-badge--info fr-badge--no-icon",
    };
  }
  return {
    accessLabel: "Aucun droit",
    badgeClass: "fr-badge fr-badge--sm fr-badge--no-icon",
  };
}

function formatReports(
  read: boolean,
  post: boolean,
  manage: boolean,
): {
  accessLabel: string;
  badgeClass: string;
} {
  if (read && post && manage) {
    return {
      accessLabel: "Gestion complète",
      badgeClass: "fr-badge fr-badge--sm fr-badge--success fr-badge--no-icon",
    };
  }
  const parts: string[] = [];
  if (read) parts.push("Lecture");
  if (post) parts.push("Publication");
  if (manage) parts.push("Gestion");
  if (parts.length > 0) {
    return {
      accessLabel: parts.join(", "),
      badgeClass: "fr-badge fr-badge--sm fr-badge--info fr-badge--no-icon",
    };
  }
  return {
    accessLabel: "Aucun droit",
    badgeClass: "fr-badge fr-badge--sm fr-badge--no-icon",
  };
}

function format(domain: Domain, p: RolePermissionsDto) {
  if (domain === "Report") return formatReports(p.ReportRead, p.ReportPost, p.ReportManage);
  return formatReadWrite(p[`${domain}Read`], domain !== "Metadata" && p[`${domain}Write`]);
}

const rows = computed(() =>
  domainKeys
    .map((key) => ({
      key,
      label: domains[key],
      ...format(key, props.permissions),
      previous: props.previous && format(key, props.previous).accessLabel,
    }))
    .filter((row) => row.previous !== row.accessLabel),
);
</script>

<template>
  <div class="fr-table fr-table--bordered fr-mb-0" data-testid="role-permissions-table">
    <table>
      <caption class="fr-sr-only">
        Permissions applicatives du type de rôle par domaine fonctionnel
      </caption>
      <thead>
        <tr>
          <th scope="col">Domaine fonctionnel</th>
          <th scope="col">Niveau d'habilitation</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key" :data-testid="`role-perm-row-${row.key}`">
          <th scope="row">{{ row.label }}</th>
          <td :data-testid="`role-perm-value-${row.key}`">
            <RolePermissionInput
              v-if="editing"
              :domain="row.key"
              :permissions="permissions"
              :id="`role-${row.key}`"
              :context="row.label"
              @change="emit('change', $event)"
            />
            <template v-else
              ><span v-if="row.previous">{{ row.previous }} → </span><span :class="row.badgeClass">{{ row.accessLabel }}</span></template
            >
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
