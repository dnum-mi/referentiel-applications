<script setup lang="ts">
import PermissionSwitch from "./PermissionSwitch.vue";

type ReportPermissionValue = "Read" | "Post" | "Manage";
const props = defineProps<{
  read: boolean;
  post: boolean;
  manage: boolean;
  id: string;
  context: string;
}>();

const emits = defineEmits<{
  (e: "update:model-value", value: ReportPermissionValue[]): void;
}>();

function toggle(permission: ReportPermissionValue, enabled: boolean) {
  const values = {
    Read: props.read,
    Post: props.post,
    Manage: props.manage,
    [permission]: enabled,
  };
  if (values.Manage) values.Read = values.Post = true;
  emits(
    "update:model-value",
    (Object.keys(values) as ReportPermissionValue[]).filter((key) => values[key]),
  );
}
</script>

<template>
  <div class="report-permission-select" data-testid="report-permission-select">
    <PermissionSwitch
      :id="`${id}-read`"
      :context="context"
      :model-value="read || manage"
      label="Lecture"
      :disabled="manage"
      data-testid="report-permission-read"
      @update:model-value="toggle('Read', $event)"
    />
    <PermissionSwitch
      :id="`${id}-post`"
      :context="context"
      :model-value="post || manage"
      label="Publication"
      :disabled="manage"
      data-testid="report-permission-post"
      @update:model-value="toggle('Post', $event)"
    />
    <PermissionSwitch
      :id="`${id}-manage`"
      :context="context"
      :model-value="manage"
      label="Gestion"
      data-testid="report-permission-manage"
      @update:model-value="toggle('Manage', $event)"
    />
  </div>
</template>

<style scoped>
.report-permission-select {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
</style>
