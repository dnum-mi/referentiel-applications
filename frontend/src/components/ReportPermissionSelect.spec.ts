import { enableAutoUnmount, mount, flushPromises } from "@vue/test-utils";
import { DsfrToggleSwitch } from "@gouvminint/vue-dsfr";
import ReportPermissionSelect from "./ReportPermissionSelect.vue";
import ActorActions from "./ActorActions.vue";

enableAutoUnmount(afterEach);
it.each([true, false])("garde lecture et publication disponibles si la gestion les implique (%s)", async (manage) => {
  const w = mount(ReportPermissionSelect, {
    props: { id: "report", manage, post: false, read: false },
    global: { stubs: { DsfrToggleSwitch: true } },
  });
  const [read, post, manager] = w.findAllComponents(DsfrToggleSwitch);
  expect(read.props("disabled")).toBe(manage);
  expect(post.props("disabled")).toBe(manage);
  const change = async (index: number, value: boolean) => {
    [read, post, manager][index].vm.$emit("update:modelValue", value);
    await flushPromises();
    return w.emitted("update:model-value")?.at(-1)?.[0];
  };
  if (!manage) {
    expect(await change(2, true)).toEqual(["Read", "Post", "Manage"]);
    expect(await change(2, false)).toEqual([]);
  }
  expect(await change(2, false)).toEqual(manage ? ["Read", "Post"] : []);
  expect(await change(0, true)).toEqual(manage ? ["Read", "Post"] : ["Read"]);
  expect(await change(1, true)).toEqual(["Read", "Post"]);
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
