import { enableAutoUnmount, mount, flushPromises } from "@vue/test-utils";
import PermissionSwitch from "./PermissionSwitch.vue";
import ReportPermissionSelect from "./ReportPermissionSelect.vue";
import ActorActions from "./ActorActions.vue";

enableAutoUnmount(afterEach);
it("suit les droits du parent et active lecture et publication avec la gestion", async () => {
  const w = mount(ReportPermissionSelect, {
    props: { id: "report", context: "Signalements", manage: false, post: false, read: false },
    global: { stubs: { PermissionSwitch: true } },
  });
  const [read, post, manager] = w.findAllComponents(PermissionSwitch);
  const change = async (control: typeof read, value: boolean) => {
    control.vm.$emit("update:modelValue", value);
    await flushPromises();
    return w.emitted("update:model-value")?.at(-1)?.[0];
  };
  expect(read.props("disabled")).toBe(false);
  expect(post.props("disabled")).toBe(false);
  expect(await change(read, true)).toEqual(["Read"]);
  await w.setProps({ read: true });
  expect(await change(post, true)).toEqual(["Read", "Post"]);
  await w.setProps({ read: false, post: true });
  expect(await change(manager, true)).toEqual(["Read", "Post", "Manage"]);
  await w.setProps({ manage: true, post: false });
  for (const control of [read, post]) {
    expect(control.props("modelValue")).toBe(true);
    expect(control.props("disabled")).toBe(true);
  }
  expect(await change(manager, false)).toEqual([]);
  await w.setProps({ read: true, post: true });
  expect(await change(manager, false)).toEqual(["Read", "Post"]);
});

it("distingue modification et suppression de l’acteur", async () => {
  const w = mount(ActorActions, {
    props: { actor: { id: "actor" } },
    global: { stubs: { DsfrButton: { template: "<button><slot/></button>" } } },
  });
  for (const action of ["edit", "delete"]) {
    await w.get('[data-testid="actor-' + action + '-action"]').trigger("click");
    expect(w.emitted(action)).toHaveLength(1);
  }
});
