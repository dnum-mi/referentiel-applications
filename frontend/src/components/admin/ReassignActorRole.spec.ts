import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import ReassignActorRole from "./ReassignActorRole.vue";

const { list, read, save } = vi.hoisted(() => ({ list: vi.fn(), read: vi.fn(), save: vi.fn() }));
vi.mock("@/api", () => ({
  default: { roleTypeControllerFindAll: list, actorTypeControllerPreviewRole: read, actorTypeControllerConfirmRole: save },
}));
const ok = (data?: unknown) => ({ response: { ok: true }, data });
const roles = [
  { id: "c", code: "C", label: "Conformité" },
  { id: "t", code: "T", label: "Technologie" },
];
const impact = {
  revision: "v1",
  currentRole: "Conformité (C)",
  nextRole: "Technologie (T)",
  gains: ["Écriture technologie"],
  losses: ["Écriture conformité"],
  applications: [
    { id: "A", label: "Alpha", assignments: 1 },
    { id: "B", label: "Bêta", assignments: 2 },
  ],
};
enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.resetAllMocks();
  list.mockResolvedValue(ok(roles));
  read.mockResolvedValue(ok(impact));
  save.mockResolvedValue(ok());
});
async function render() {
  const wrapper = mount(ReassignActorRole, {
    props: {
      actorTypes: [
        { id: "actor", label: "Architecte", code: "A", isDefault: false, roleTypeId: "c" },
        { id: "system", label: "Par défaut", code: "SYS", isDefault: true, roleTypeId: null },
      ],
    },
    global: { stubs: { DsfrModal: { name: "DsfrModal", template: "<section><slot /></section>" } } },
  });
  await flushPromises();
  return wrapper;
}

it("valide la sélection, détaille les gains, les pertes et les affectations et annule sans écriture", async () => {
  const wrapper = await render();
  const [type, role] = wrapper.findAll("select");
  await wrapper.get("form").trigger("submit");
  await type.setValue("actor");
  await wrapper.get("form").trigger("submit");
  expect(read).not.toHaveBeenCalled();
  expect(role.text()).not.toContain("Conformité (C)");
  await role.setValue("t");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  for (const label of ["Écriture technologie", "Écriture conformité", "Alpha — 1 affectation", "Bêta — 2 affectations"])
    expect(wrapper.text()).toContain(label);
  await wrapper.get('button[type="button"]').trigger("click");
  expect(wrapper.emitted("close")).toHaveLength(1);
  expect(save).not.toHaveBeenCalled();
});

it("invalide l’aperçu au changement de sélection et affiche aussi un périmètre vide ou système", async () => {
  const wrapper = await render();
  const [type, role] = wrapper.findAll("select");
  await type.setValue("actor");
  await role.setValue("t");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  await type.setValue("system");
  expect(wrapper.text()).not.toContain("Confirmer le changement de rôle");
  expect(role.element.value).toBe("");
  read.mockResolvedValueOnce(ok({ ...impact, applications: [], gains: [], losses: [] }));
  await role.setValue("c");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  for (const label of ["Aucun droit gagné", "Aucun droit perdu", "Aucune affectation", "sans affectation"])
    expect(wrapper.text()).toContain(label);
});

it("permet de retenter les lectures et exige une nouvelle confirmation après un conflit", async () => {
  list.mockResolvedValueOnce({ response: { ok: false } }).mockResolvedValueOnce(ok());
  const wrapper = await render();
  for (let attempt = 0; attempt < 2; attempt++) {
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "Réessayer")!
      .trigger("click");
    await flushPromises();
  }
  const [type, role] = wrapper.findAll("select");
  await type.setValue("actor");
  await role.setValue("t");
  const submit = () => wrapper.get("form").trigger("submit");
  for (const response of [{ response: { ok: false } }, ok()]) {
    read.mockResolvedValueOnce(response);
    await submit();
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain("Impossible de charger l’aperçu");
  }
  await submit();
  await flushPromises();
  save.mockResolvedValueOnce({ response: { ok: false, status: 409 } });
  await submit();
  await flushPromises();
  expect(wrapper.text()).toContain("Rechargez l’aperçu");
  expect(wrapper.emitted("saved")).toBeUndefined();
  read.mockResolvedValueOnce(ok({ ...impact, revision: "v2" }));
  await submit();
  await flushPromises();
  await submit();
  await flushPromises();
  expect(save).toHaveBeenLastCalledWith({ path: { id: "actor" }, body: { roleTypeId: "t", revision: "v2" } });
  expect(wrapper.emitted("saved")).toHaveLength(1);
});

it("empêche les doubles soumissions et la fermeture pendant l’enregistrement", async () => {
  const wrapper = await render();
  const [type, role] = wrapper.findAll("select");
  await type.setValue("actor");
  await role.setValue("t");
  let finish!: (value: unknown) => void;
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const form = wrapper.get("form");
  await form.trigger("submit");
  await form.trigger("submit");
  expect(read).toHaveBeenCalledTimes(1);
  finish(ok(impact));
  await flushPromises();
  save.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await form.trigger("submit");
  await form.trigger("submit");
  wrapper.findComponent({ name: "DsfrModal" }).vm.$emit("close");
  expect(save).toHaveBeenCalledTimes(1);
  expect(wrapper.emitted("close")).toBeUndefined();
  finish(ok());
  await flushPromises();
  expect(wrapper.emitted("saved")).toHaveLength(1);
});

it("explique l’absence d’autre rôle disponible", async () => {
  list.mockResolvedValueOnce(ok([roles[0]]));
  const wrapper = await render();
  await wrapper.get("select").setValue("actor");
  expect(wrapper.text()).toContain("Aucun autre rôle disponible");
});
