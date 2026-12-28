import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { allFalsePermissions as permissions } from "./role-permissions.fixture";
import AdminActorTypesTab from "./AdminActorTypesTab.vue";

const { preview, confirm, create, update, remove, listRoles, roleDetail, notify, fetchAll } = vi.hoisted(() => ({
  preview: vi.fn(),
  confirm: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  listRoles: vi.fn(),
  roleDetail: vi.fn(),
  notify: vi.fn(),
  fetchAll: vi.fn(),
}));
vi.mock("@/api", () => ({
  default: {
    actorTypeControllerPreviewTransfer: preview,
    actorTypeControllerConfirmTransfer: confirm,
    actorTypeControllerManagedTypes: fetchAll,
    actorTypeControllerCreate: create,
    actorTypeControllerUpdate: update,
    actorTypeControllerDelete: remove,
    roleTypeControllerFindAll: listRoles,
    roleTypeControllerFindOne: roleDetail,
  },
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage: notify }) }));
const actor = { actorCount: 0, id: "moa", label: "Maîtrise d’ouvrage", roleTypeId: "role-1" };
const ok = (data: unknown) => ({ response: { ok: true }, data });
enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.resetAllMocks();
  fetchAll.mockResolvedValue(ok([actor]));
  listRoles.mockResolvedValue(ok([{ id: "role-1", label: "Direction", code: "DIR" }]));
});

function render() {
  return mount(
    {
      components: { AdminActorTypesTab },
      data: () => ({ active: true }),
      template: '<KeepAlive><AdminActorTypesTab v-if="active" /></KeepAlive>',
    },
    {
      global: {
        stubs: {
          RefAppTable: {
            inheritAttrs: false,
            props: ["items"],
            template: `<div v-for="row in items" :key="row.id"><slot name="body-label" :data="row"/><slot name="body-role" :data="row"/><slot name="body-actions" :data="row"/></div>`,
          },
          DsfrModal: {
            name: "DsfrModal",
            props: { opened: Boolean },
            template: `<section v-show="opened" :role="opened ? 'dialog' : null"><slot/><slot name="footer"/></section>`,
          },
          ActorTypePermissions: true,
          ReassignActorRole: true,
        },
      },
    },
  );
}

it("crée un type rattaché à un rôle après refus et incident réseau sans perdre la saisie", async () => {
  const role = { id: "role-1", code: "DIR", label: "Direction", permissions };
  listRoles.mockResolvedValue({ response: { ok: true }, data: [role] });
  roleDetail.mockResolvedValueOnce({ response: { ok: true }, data: role });
  create
    .mockResolvedValueOnce({ response: { ok: false } })
    .mockRejectedValueOnce(new Error("réseau"))
    .mockResolvedValueOnce({ response: { ok: true } });
  const wrapper = render();
  await flushPromises();
  expect(fetchAll).toHaveBeenCalledOnce();
  const open = wrapper.get('[data-testid="app-perms-create-actor-type-btn"]');
  await open.trigger("click");
  wrapper.getComponent({ name: "DsfrModal" }).vm.$emit("close");
  await flushPromises();
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  await open.trigger("click");
  await wrapper.get('[data-testid="create-actor-type-cancel-btn"]').trigger("click");
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  await open.trigger("click");
  await flushPromises();
  const submit = wrapper.get('[data-testid="create-actor-type-submit-btn"]');
  await wrapper.get('[data-testid="create-actor-type-code-input"]').setValue(" MET ");
  await wrapper.get('[data-testid="create-actor-type-label-input"]').setValue(" Métier ");
  expect(submit.element).toBeDisabled();
  await wrapper.get("form select").setValue(role.id);
  await flushPromises();
  expect(wrapper.get('[aria-label="Permissions héritées"]').text()).toContain("Direction (DIR)");
  expect(submit.element).not.toBeDisabled();
  const form = wrapper.get("form");
  await form.trigger("submit");
  await flushPromises();
  expect(create).toHaveBeenLastCalledWith({ body: { code: "MET", label: "Métier", description: undefined, roleTypeId: role.id } });
  const alert = wrapper.get('[data-testid="create-actor-type-error"]');
  expect(alert.attributes("role")).toBe("alert");
  expect(alert.text()).toContain("saisie est conservée");
  await wrapper.get('[data-testid="create-actor-type-description-input"]').setValue(" Équipe ");
  await form.trigger("submit");
  await flushPromises();
  expect(alert.text()).toContain("saisie est conservée");
  expect(wrapper.get("form select").element).toHaveValue(role.id);
  expect(fetchAll).toHaveBeenCalledOnce();
  await form.trigger("submit");
  await flushPromises();
  expect(create).toHaveBeenLastCalledWith({ body: { code: "MET", label: "Métier", description: "Équipe", roleTypeId: role.id } });
  expect(notify).toHaveBeenCalledWith("Type d'acteur créé avec succès");
  expect(fetchAll).toHaveBeenCalledTimes(2);
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
});

it("masque les anciens rattachements après confirmation et réessaie sans nouvelle écriture", async () => {
  const wrapper = render();
  await flushPromises();
  expect(fetchAll).toHaveBeenCalledWith();
  expect(wrapper.text()).toContain("Direction (DIR)");
  const edit = '[data-testid="actor-type-reassign-moa"]';
  await wrapper.get(edit).trigger("click");
  const modal = wrapper.getComponent({ name: "ReassignActorRole" });
  expect(modal.props("actorType")).toEqual(actor);
  fetchAll.mockRejectedValueOnce(new Error("réseau"));
  modal.vm.$emit("saved");
  await flushPromises();
  expect(notify).toHaveBeenCalledWith("Le rôle du type d’acteur a été modifié.");
  expect(wrapper.text()).not.toContain("Direction");
  expect(wrapper.find(edit).exists()).toBe(false);
  fetchAll.mockResolvedValueOnce(ok([{ ...actor, roleTypeId: "archi" }]));
  listRoles.mockResolvedValueOnce(ok([{ id: "archi", code: "ARCHI", label: "Architecte" }]));
  await wrapper.get('[role="alert"] button').trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("Architecte (ARCHI)");
  expect(notify).toHaveBeenCalledOnce();
});

it("ignore une réponse tardive lors du retour dans l’onglet et distingue les profils historiques", async () => {
  const pending = Promise.withResolvers<unknown>();
  fetchAll.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(ok([{ ...actor, roleTypeId: null, isDefault: true }]));
  const wrapper = render();
  await wrapper.setData({ active: false });
  await wrapper.setData({ active: true });
  await flushPromises();
  pending.resolve(ok([actor]));
  await flushPromises();
  expect(wrapper.text()).toContain("Matrice historique");
  expect(wrapper.text()).toContain("Système");
  expect(wrapper.text()).toContain("Impossible de supprimer le type d’acteur par défaut");
  expect(wrapper.find('[data-testid="actor-type-delete-moa"]').exists()).toBe(false);
  expect(wrapper.text()).not.toContain("Direction");
});

it("ouvre et ferme la fiche du type choisi même si le rôle est absent de la liste", async () => {
  fetchAll.mockResolvedValueOnce(ok([actor, { ...actor, id: "aa", label: "Architecte", code: "AA", roleTypeId: "absent" }]));
  const wrapper = render();
  await flushPromises();
  expect(wrapper.text()).toContain("Architecte (AA)");
  expect(wrapper.text()).toContain("Rôle indisponible");
  await wrapper.get('[data-testid="actor-type-rights-aa"]').trigger("click");
  expect(wrapper.getComponent({ name: "ActorTypePermissions" }).props("actorTypeId")).toBe("aa");
  wrapper.findAllComponents({ name: "DsfrModal" })[1].vm.$emit("close");
  await flushPromises();
  expect(wrapper.findComponent({ name: "ActorTypePermissions" }).exists()).toBe(false);
  await wrapper.get('[data-testid="actor-type-reassign-aa"]').trigger("click");
  wrapper.getComponent({ name: "ReassignActorRole" }).vm.$emit("close");
  await flushPromises();
  expect(wrapper.findComponent({ name: "ReassignActorRole" }).exists()).toBe(false);
  expect(fetchAll).toHaveBeenCalledOnce();
});

it("refuse les listes incomplètes et ignore un échec après désactivation", async () => {
  fetchAll.mockResolvedValueOnce(ok({}));
  const wrapper = render();
  await flushPromises();
  expect(wrapper.get('[role="alert"]').text()).toContain("Impossible");
  listRoles.mockResolvedValueOnce({ response: { ok: false } });
  await wrapper.get('[role="alert"] button').trigger("click");
  await flushPromises();
  const pending = Promise.withResolvers<unknown>();
  fetchAll.mockReturnValueOnce(pending.promise);
  await wrapper.get('[role="alert"] button').trigger("click");
  await wrapper.setData({ active: false });
  await wrapper.setData({ active: true });
  await flushPromises();
  pending.reject(new Error("ancienne lecture"));
  await flushPromises();
  expect(wrapper.text()).toContain("Direction (DIR)");
});

it("modifie uniquement le libellé et la description, sans toucher au rôle ni au code", async () => {
  fetchAll.mockResolvedValueOnce(ok([{ ...actor, code: "MOA", description: "Ancienne" }]));
  const wrapper = render();
  await flushPromises();
  await wrapper.get('[data-testid="actor-type-edit-moa"]').trigger("click");
  const form = wrapper.get("form");
  expect(form.get("input").element).toHaveValue(actor.label);
  expect(form.get("textarea").element).toHaveValue("Ancienne");
  expect(form.find("select").exists()).toBe(false);
  await form.get("input").setValue("   ");
  await form.trigger("submit");
  expect(update).not.toHaveBeenCalled();
  await form.get("input").setValue(" Direction métier ");
  await form.get("textarea").setValue("");
  update.mockRejectedValueOnce(new Error("réseau")).mockResolvedValueOnce(ok({}));
  await form.trigger("submit");
  await flushPromises();
  expect(form.get('p[role="alert"]').text()).toContain("Impossible de modifier");
  expect(form.get("input").element).toHaveValue(" Direction métier ");
  fetchAll.mockResolvedValueOnce(ok([{ ...actor, label: "Direction métier" }]));
  await form.trigger("submit");
  await flushPromises();
  expect(update).toHaveBeenLastCalledWith({ path: { id: actor.id }, body: { label: "Direction métier", description: "" } });
  expect(wrapper.find("form").exists()).toBe(false);
  expect(wrapper.text()).toContain("Direction métier");
  expect(notify).toHaveBeenCalledWith("Le type d’acteur a été modifié.");
});

it.each([
  [1, "1 affectation"],
  [3, "3 affectations"],
] as const)("explique le blocage pour %i affectation(s) sans lancer la suppression", async (actorCount, expected) => {
  fetchAll.mockResolvedValueOnce(ok([{ ...actor, code: "MOA", actorCount }]));
  const wrapper = render();
  await flushPromises();
  await wrapper.get('[data-testid="actor-type-delete-moa"]').trigger("click");
  const alert = wrapper.get('[role="dialog"] [role="alert"]');
  expect(alert.get("h2").text()).toBe(`${expected} en cours`);
  expect(alert.text()).toContain("Maîtrise d’ouvrage (MOA)");
  expect(wrapper.find('button[type="submit"]').exists()).toBe(false);
  expect(remove).not.toHaveBeenCalled();
});

it("annule sans supprimer et explique le blocage d’un type utilisé", async () => {
  const wrapper = render();
  await flushPromises();
  const open = wrapper.get('[data-testid="actor-type-delete-moa"]');
  await open.trigger("click");
  expect(wrapper.get("form").text()).toContain("Direction (DIR)");
  await wrapper.get('form button[type="button"]').trigger("click");
  expect(wrapper.find("form").exists()).toBe(false);
  expect(remove).not.toHaveBeenCalled();
  await open.trigger("click");
  remove.mockResolvedValueOnce({ response: { ok: false, status: 409 }, error: { code: "ACTOR_TYPE_IN_USE" } });
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  expect(wrapper.get('[role="dialog"] [role="alert"] h2').text()).toBe("Ce type est encore utilisé");
  expect(wrapper.find("form").exists()).toBe(false);
  expect(remove).toHaveBeenCalledOnce();
  await wrapper.get('[role="dialog"] button').trigger("click");
  expect(wrapper.text()).toContain("Créez un autre type");
  await wrapper.get('form button[type="button"]').trigger("click");
  expect(wrapper.find("form").exists()).toBe(false);
  expect(fetchAll).toHaveBeenCalledOnce();
  expect(notify).not.toHaveBeenCalled();
});

it("attend la suppression confirmée avant de fermer et recharger une seule fois", async () => {
  const pending = Promise.withResolvers<unknown>();
  remove.mockReturnValueOnce(pending.promise);
  fetchAll.mockResolvedValueOnce(ok([{ ...actor, roleTypeId: null }])).mockResolvedValueOnce(ok([]));
  const wrapper = render();
  await flushPromises();
  await wrapper.get('[data-testid="actor-type-delete-moa"]').trigger("click");
  const form = wrapper.get("form");
  await form.trigger("submit");
  await form.trigger("submit");
  wrapper.getComponent({ name: "ActorTypeActionModal" }).getComponent({ name: "DsfrModal" }).vm.$emit("close");
  await flushPromises();
  expect(wrapper.find("form").exists()).toBe(true);
  expect(remove).toHaveBeenCalledExactlyOnceWith({ path: { id: actor.id } });
  pending.resolve(ok(undefined));
  await flushPromises();
  expect(wrapper.find("form").exists()).toBe(false);
  expect(wrapper.text()).not.toContain(actor.label);
  expect(notify).toHaveBeenCalledWith("Le type d’acteur a été supprimé.");
  expect(fetchAll).toHaveBeenCalledTimes(2);
});

const transferImpact = {
  source: "Maîtrise (MOA)",
  target: "Exploitation (EXP)",
  revision: "v1",
  groups: 1,
  individuals: 2,
  applications: [{ id: "app", label: "Alpha", assignments: 3 }],
  gains: ["Hébergement"],
  losses: ["Conformités"],
  withoutApplication: 0,
  conflicts: [],
};

async function openTransfer() {
  fetchAll.mockResolvedValueOnce(
    ok([
      { ...actor, actorCount: 3 },
      { ...actor, id: "target", code: "EXP", label: "Exploitation" },
      { ...actor, id: "other", label: "Autre" },
      { ...actor, id: "system", isDefault: true },
    ]),
  );
  const wrapper = render();
  await flushPromises();
  await wrapper.get('[aria-label="Réaffecter les acteurs de Maîtrise d’ouvrage"]').trigger("click");
  const select = wrapper.get("select");
  expect(select.findAll("option").map((o) => o.text())).toEqual(expect.arrayContaining(["Exploitation (EXP)", "Autre (other)"]));
  expect(select.text()).not.toContain("Maîtrise");
  await wrapper.get("form").trigger("submit");
  expect(preview).not.toHaveBeenCalled();
  await select.setValue("target");
  return wrapper;
}

it.each([true, false])("lie la confirmation à l’aperçu et au choix de suppression (%s)", async (deleteSource) => {
  const wrapper = await openTransfer();
  preview.mockResolvedValue(ok(transferImpact));
  const form = wrapper.get("form");
  if (deleteSource) await form.get("input").setValue(true);
  await form.trigger("submit");
  await flushPromises();
  const body = { targetTypeId: "target", deleteSource };
  expect(preview).toHaveBeenCalledWith({ path: { id: actor.id }, body });
  expect(form.text()).toContain("Hébergement");
  expect(form.text()).toContain("Conformités");
  expect(form.text()).toContain("Alpha");
  expect(form.text().includes("supprimé définitivement")).toBe(deleteSource);
  const pending = Promise.withResolvers<unknown>();
  confirm.mockReturnValueOnce(pending.promise);
  await form.trigger("submit");
  await form.trigger("submit");
  wrapper.getComponent({ name: "TransferActors" }).getComponent({ name: "DsfrModal" }).vm.$emit("close");
  await flushPromises();
  expect(wrapper.find("form").exists()).toBe(true);
  expect(confirm).toHaveBeenCalledExactlyOnceWith({ path: { id: actor.id }, body: { ...body, revision: "v1" } });
  pending.resolve(ok(undefined));
  await flushPromises();
  expect(fetchAll).toHaveBeenCalledTimes(2);
  expect(wrapper.find("form").exists()).toBe(false);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining(deleteSource ? "supprimé" : "conservé"));
});

it("bloque les doublons et exige un nouvel aperçu après changement ou conflit", async () => {
  const wrapper = await openTransfer();
  const form = wrapper.get("form");
  const submit = async () => {
    await form.trigger("submit");
    await flushPromises();
  };
  preview
    .mockResolvedValueOnce({ response: { ok: false } })
    .mockResolvedValueOnce(ok(null))
    .mockResolvedValueOnce(ok({ ...transferImpact, withoutApplication: 1, conflicts: ["Alpha"] }))
    .mockResolvedValue(ok(transferImpact));
  await submit();
  expect(form.text()).toContain("Impossible de charger");
  await submit();
  expect(form.text()).toContain("Impossible de charger");
  await submit();
  expect(form.text()).toContain("sans application");
  expect(form.text()).toContain("Corrigez les doublons");
  await submit();
  expect(confirm).not.toHaveBeenCalled();
  await form.get("select").setValue("other");
  expect(form.text()).not.toContain("Alpha");
  await submit();
  await form.get("input").setValue(true);
  expect(form.text()).not.toContain("Alpha");
  await submit();
  confirm.mockResolvedValueOnce({ response: { ok: false }, error: { code: "ACTOR_TRANSFER_STALE" } });
  await submit();
  expect(form.text()).toContain("Vérifiez à nouveau l’aperçu");
  expect(form.text()).not.toContain("Alpha");
  expect(notify).not.toHaveBeenCalled();
});

it("préserve l’erreur de suppression hors conflit d’affectation", async () => {
  const wrapper = render();
  await flushPromises();
  await wrapper.get('[data-testid="actor-type-delete-moa"]').trigger("click");
  remove.mockResolvedValueOnce({ response: { ok: false } });
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  expect(wrapper.text()).toContain("Impossible de supprimer ce type");
});
