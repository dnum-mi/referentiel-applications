import { enableAutoUnmount, mount } from "@vue/test-utils";
import ActorActions from "./ActorActions.vue";

enableAutoUnmount(afterEach);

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
