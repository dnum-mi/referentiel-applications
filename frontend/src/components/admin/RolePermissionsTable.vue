<script setup lang="ts">
import { computed } from "vue";
import type { RolePermissionsDto } from "@/client/types.gen";

const props = defineProps<{
  permissions: RolePermissionsDto;
}>();

interface PermissionDomainRow {
  key: string;
  label: string;
  accessLabel: string;
  badgeClass: string;
}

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

const rows = computed<PermissionDomainRow[]>(() => {
  const p = props.permissions;
  return [
    {
      key: "App",
      label: "Informations générales",
      ...formatReadWrite(p.AppRead, p.AppWrite),
    },
    {
      key: "Hosting",
      label: "Hébergements",
      ...formatReadWrite(p.HostingRead, p.HostingWrite),
    },
    {
      key: "Link",
      label: "Liens externes",
      ...formatReadWrite(p.LinkRead, p.LinkWrite),
    },
    {
      key: "Compliance",
      label: "Conformités",
      ...formatReadWrite(p.ComplianceRead, p.ComplianceWrite),
    },
    {
      key: "Actor",
      label: "Acteurs",
      ...formatReadWrite(p.ActorRead, p.ActorWrite),
    },
    {
      key: "Technology",
      label: "Technologies",
      ...formatReadWrite(p.TechnologyRead, p.TechnologyWrite),
    },
    {
      key: "Relation",
      label: "Relations applicatives",
      ...formatReadWrite(p.RelationRead, p.RelationWrite),
    },
    {
      key: "Data",
      label: "Données",
      ...formatReadWrite(p.DataRead, p.DataWrite),
    },
    {
      key: "Report",
      label: "Signalements",
      ...formatReports(p.ReportRead, p.ReportPost, p.ReportManage),
    },
    {
      key: "Metadata",
      label: "Modifications (historique)",
      ...formatReadWrite(p.MetadataRead, false),
    },
  ];
});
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
            <span :class="row.badgeClass">{{ row.accessLabel }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
