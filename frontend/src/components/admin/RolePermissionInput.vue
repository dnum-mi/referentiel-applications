<script setup lang="ts">
import type { RolePermissionsDto } from "@/client/types.gen";
import { reportLevels, type Domain } from "./role-permissions";

const props = defineProps<{
  id: string;
  context: string;
  domain: Domain;
  original?: RolePermissionsDto;
  permissions: RolePermissionsDto;
}>();
const emit = defineEmits<{ change: [patch: Partial<RolePermissionsDto>] }>();

const read = computed(() => props.permissions[`${props.domain}Read`]);
const write = computed(() => props.domain !== "Metadata" && props.domain !== "Report" && props.permissions[`${props.domain}Write`]);
const readRequired = computed(() => {
  const { domain } = props;
  if (domain !== "App" && domain !== "Data") return false;
  const initial = props.original ?? props.permissions;
  return initial[`${domain}Read`] || initial[`${domain}Write`];
});

const level = computed(() => {
  if (props.domain === "Report") {
    const { ReportRead, ReportPost, ReportManage } = props.permissions;
    return (
      reportLevels.find(
        ({ rights }) => rights.ReportRead === ReportRead && rights.ReportPost === ReportPost && rights.ReportManage === ReportManage,
      )?.value ?? ""
    );
  }
  if (write.value) return read.value ? "Write" : "";
  return read.value ? "Read" : "none";
});

function update(domain: Domain, value: string) {
  if (domain === "Report") {
    const choice = reportLevels.find((option) => option.value === value);
    if (choice) emit("change", choice.rights);
    return;
  }
  const change: Partial<RolePermissionsDto> = { [`${domain}Read`]: value !== "none" };
  if (domain !== "Metadata") change[`${domain}Write`] = value === "Write";
  emit("change", change);
}
</script>

<template>
  <template v-if="original">
    <!-- Le composant Vue ajoute toujours un choix vide désactivé. La matrice a déjà une valeur. -->
    <div class="fr-select-group" :class="{ 'report-level': domain === 'Report' }">
      <label class="fr-label fr-sr-only" :for="id">{{ context }}</label>
      <select
        :id="id"
        class="fr-select"
        :value="level"
        :aria-describedby="!level ? `${id}-legacy` : undefined"
        @change="update(domain, ($event.target as HTMLSelectElement).value)"
      >
        <option v-if="!level" value="" hidden disabled>{{ domain === "Report" ? "Gestion historique" : "W" }}</option>
        <template v-if="domain === 'Report'">
          <option v-for="choice in reportLevels" :key="choice.value" :value="choice.value">{{ choice.text }}</option>
        </template>
        <template v-else>
          <option v-if="!readRequired" value="none">Rien</option>
          <option value="Read">Lecture</option>
          <option v-if="domain !== 'Metadata'" value="Write">Écriture</option>
        </template>
      </select>
    </div>
    <span v-if="!level" :id="`${id}-legacy`" class="fr-text--xs fr-mb-0">
      <template v-if="domain === 'Report'">{{
        permissions.ReportRead ? "Gestion et lecture" : permissions.ReportPost ? "Gestion et publication" : "Gestion seule"
      }}</template>
      <template v-else>Écriture seule<span class="fr-sr-only"> (historique)</span></template>
    </span>
  </template>
  <ReportPermissionSelect
    v-else-if="domain === 'Report'"
    :id="id"
    :context="context"
    role="group"
    :aria-label="context"
    :read="permissions.ReportRead"
    :post="permissions.ReportPost"
    :manage="permissions.ReportManage"
    @update:model-value="
      (values) =>
        emit('change', {
          ReportRead: values.includes('Read'),
          ReportPost: values.includes('Post'),
          ReportManage: values.includes('Manage'),
        })
    "
  />
  <PermissionSelect
    v-else
    :id="id"
    :context="context"
    :read="read"
    :write="write"
    :perm-order="domain === 'Metadata' ? ['none', 'Read'] : readRequired ? ['Read', 'Write'] : undefined"
    @update:model-value="update(domain, $event)"
  />
</template>
