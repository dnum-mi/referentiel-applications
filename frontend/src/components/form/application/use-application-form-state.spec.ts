import { mount } from "@vue/test-utils";
import { defineComponent, nextTick } from "vue";
import { useApplicationFormState } from "./use-application-form-state";

const mocks = vi.hoisted(() => ({ fetchAll: vi.fn(), actorTypes: [] as { id: string; code: string }[] }));
vi.mock("@/stores/actorTypeStore", () => ({ useActorTypeStore: () => mocks }));

function mountState(initial: Parameters<typeof useApplicationFormState>[0], mode: "create" | "edit") {
  let state!: ReturnType<typeof useApplicationFormState>;
  const wrapper = mount(
    defineComponent({
      setup() {
        state = useApplicationFormState(initial, () => mode);
        return () => null;
      },
    }),
  );
  return { wrapper, state };
}

beforeEach(() => {
  mocks.actorTypes.length = 0;
  mocks.fetchAll.mockReset();
});

it("ignore les types chargés tardivement sans effacer les saisies effectuées pendant le chargement", async () => {
  let loaded = () => {};
  mocks.fetchAll.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        loaded = resolve;
      }),
  );
  const { wrapper, state } = mountState({}, "create");
  expect(state.isFormDirty.value).toBe(false);
  state.form.value.label = "Saisie";
  mocks.actorTypes.push({ id: "moa", code: "MOA" }, { id: "moe", code: "MOE" });
  loaded();
  await nextTick();
  expect(state.moa.value.actorTypeId).toBe("moa");
  expect(state.isFormDirty.value).toBe(true);
  state.form.value.label = "";
  expect(state.isFormDirty.value).toBe(false);
  state.moa.value.isGroup = true;
  expect(state.isFormDirty.value).toBe(true);
  state.moa.value.isGroup = false;
  state.moe.value.email = "test@example.com";
  expect(state.isFormDirty.value).toBe(true);
  state.moe.value.email = "";
  expect(state.isFormDirty.value).toBe(false);
  state.form.value.tags = ["tag"];
  expect(state.isFormDirty.value).toBe(true);
  state.form.value.tags = [];
  expect(state.isFormDirty.value).toBe(false);
  wrapper.unmount();
});

it("copie le statut et les directions sans inventer des types de contact manquants", async () => {
  mocks.actorTypes.push({ id: "autre", code: "Autre" });
  const initial = { status: { status: "in_production" as const }, businessDivisions: [{ id: "dir", label: "Direction" }] };
  const { wrapper, state } = mountState(initial, "create");
  await nextTick();
  expect(state.form.value.businessDivisionIds).toEqual(["dir"]);
  expect(state.form.value.status).toEqual(initial.status);
  state.form.value.status.status = "to_validate";
  expect(initial.status.status).toBe("in_production");
  expect(state.moa.value.actorTypeId).toBe("");
  expect(state.moe.value.actorTypeId).toBe("");
  wrapper.unmount();
});

it("normalise un statut de fiche fourni sous forme de chaîne", () => {
  const { wrapper, state } = mountState({ status: "in_production" }, "edit");
  expect(state.form.value.status).toEqual({ status: "in_production" });
  expect(state.isFormDirty.value).toBe(false);
  wrapper.unmount();
});
