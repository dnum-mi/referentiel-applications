import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { h, KeepAlive, nextTick, reactive, ref } from "vue";
import type { AppPermsDto } from "@/client/types.gen";
import AppPermsMatrix from "./AppPermsMatrix.vue";

const { create, listRoles, roleDetail, actorPermissions, notify } = vi.hoisted(() => ({
  create: vi.fn(),
  listRoles: vi.fn(),
  roleDetail: vi.fn(),
  actorPermissions: vi.fn(),
  notify: vi.fn(),
}));
const actorTypes = reactive([{ id: "moa", label: "Maîtrise d’ouvrage", roleTypeId: null as string | null }]);
beforeEach(() => {
  vi.resetAllMocks();
  actorTypes[0].roleTypeId = null;
});
vi.mock("@/stores/actorTypeStore", () => ({
  useActorTypeStore: () => ({ actorTypes, fetchAll: vi.fn() }),
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage: notify, addErrorMessage: vi.fn() }) }));
vi.mock("@/api/index", () => ({
  default: {
    actorTypeControllerCreate: create,
    roleTypeControllerFindAll: listRoles,
    roleTypeControllerFindOne: roleDetail,
    actorTypeControllerInheritedPermissions: actorPermissions,
  },
}));

const permissions: AppPermsDto = {
  actorTypeId: "moa",
  AppRead: true,
  AppWrite: false,
  ActorRead: true,
  ActorWrite: false,
  ComplianceRead: true,
  ComplianceWrite: false,
  HostingRead: true,
  HostingWrite: false,
  MetadataRead: true,
  DataRead: true,
  DataWrite: false,
  TechnologyRead: true,
  TechnologyWrite: false,
  RelationRead: true,
  RelationWrite: false,
  LinkRead: true,
  LinkWrite: false,
  ReportRead: true,
  ReportPost: false,
  ReportManage: false,
};

enableAutoUnmount(afterEach);

function mountMatrix(isSaving = false) {
  return mount(AppPermsMatrix, {
    props: { appPermsMatrix: [{ ...permissions }], isSaving },
    global: { stubs: { AppPermsMatrixHistory: true } },
  });
}

it("identifie le type d’acteur comme en-tête de ligne et conserve les noms visibles des actions", () => {
  const wrapper = mount(AppPermsMatrix, { props: { appPermsMatrix: [permissions] }, global: { stubs: { AppPermsMatrixHistory: true } } });
  const row = wrapper.get('[data-testid="app-perms-row-moa"]');
  expect(row.get("th").attributes("scope")).toBe("row");
  expect(row.get("th").text()).toBe("Maîtrise d’ouvrage");
  const save = wrapper.get('[data-testid="app-perms-save-btn"]');
  expect(save.text()).toBe("Enregistrer les modifications");
  expect(save.attributes("aria-label")).toBeUndefined();
  expect(wrapper.find('button[aria-label="Recharger la matrice des permissions"]').exists()).toBe(false);
  expect(row.find('[id="moa-PriorityRestart"]').exists()).toBe(false);
  expect(wrapper.text()).not.toContain("Priorit. Redémarr.");
});

it("garde les actions focalisables mais refuse sauvegarde et rechargement pendant une requête", async () => {
  const wrapper = mountMatrix(true);
  const save = wrapper.get('[data-testid="app-perms-save-btn"]');
  const reload = wrapper.get('[data-testid="app-perms-reload-btn"]');
  expect(save.attributes("aria-disabled")).toBe("true");
  expect(save.attributes("aria-busy")).toBe("true");
  expect(save.attributes("disabled")).toBeUndefined();
  await save.trigger("click");
  await reload.trigger("click");
  expect(wrapper.emitted("update:appPermsMatrix")).toBeUndefined();
  expect(wrapper.emitted("reload")).toBeUndefined();

  await wrapper.setProps({ isSaving: false });
  await wrapper.get('[data-testid="app-perms-select-moa-Link"]').trigger("click");
  await save.trigger("click");
  expect(wrapper.emitted("update:appPermsMatrix")?.[0]).toEqual([[{ ...permissions, LinkWrite: true }]]);
  expect(permissions.LinkWrite).toBe(false);
});

it("intègre les valeurs canoniques et les nouvelles lignes après un enregistrement sans nouvelle saisie", async () => {
  const wrapper = mountMatrix();
  const link = wrapper.get('[data-testid="app-perms-select-moa-Link"]');
  await link.trigger("click");
  await wrapper.get('[data-testid="app-perms-save-btn"]').trigger("click");
  await wrapper.setProps({ isSaving: true });
  await wrapper.setProps({
    appPermsMatrix: [
      { ...permissions, DataWrite: true },
      { ...permissions, actorTypeId: "new-actor" },
    ],
    isSaving: false,
  });
  expect(link.attributes("data-state")).toBe("Read");
  expect(wrapper.get('[data-testid="app-perms-select-moa-Data"]').attributes("data-state")).toBe("Write");
  expect(wrapper.get('[data-testid="app-perms-row-new-actor"]').get("th").text()).toBe("new-actor");
});

it("conserve les changements effectués après la soumission en intégrant les autres valeurs serveur", async () => {
  const wrapper = mountMatrix();
  const link = wrapper.get('[data-testid="app-perms-select-moa-Link"]');
  await link.trigger("click");
  await wrapper.get('[data-testid="app-perms-save-btn"]').trigger("click");
  await wrapper.setProps({ isSaving: true });
  await link.trigger("click");
  expect(link.attributes("data-state")).toBe("none");
  const persisted = [{ ...permissions, LinkWrite: true, DataWrite: true }];
  await wrapper.setProps({ appPermsMatrix: persisted, isSaving: false });
  expect(link.attributes("data-state")).toBe("none");
  expect(wrapper.get('[data-testid="app-perms-select-moa-Data"]').attributes("data-state")).toBe("Write");
  expect(persisted[0].LinkRead).toBe(true);
  expect(persisted[0].LinkWrite).toBe(true);
  expect(wrapper.emitted("update:appPermsMatrix")?.[0]).toEqual([[{ ...permissions, LinkWrite: true }]]);
});

it("garde aussi le brouillon lors d’une relecture indépendante après refus d’enregistrement", async () => {
  const wrapper = mountMatrix();
  const link = wrapper.get('[data-testid="app-perms-select-moa-Link"]');
  await link.trigger("click");
  await wrapper.get('[data-testid="app-perms-save-btn"]').trigger("click");
  await wrapper.setProps({ isSaving: true });
  await wrapper.setProps({ isSaving: false });
  await wrapper.setProps({ appPermsMatrix: [{ ...permissions, DataWrite: true }] });
  expect(link.attributes("data-state")).toBe("Write");
  expect(wrapper.get('[data-testid="app-perms-select-moa-Data"]').attributes("data-state")).toBe("Write");
});

it("modifie la ligne triée sans altérer la prop et limite les métadonnées à la lecture", async () => {
  const wrapper = mountMatrix();
  const unknown = { ...permissions, actorTypeId: "autre", AppWrite: true };
  await wrapper.setProps({ appPermsMatrix: [unknown, permissions, { ...permissions, actorTypeId: "inconnu" }] });
  expect(wrapper.get('[data-testid="app-perms-row-autre"] th').text()).toBe("autre");
  const row = wrapper.get('[data-testid="app-perms-row-moa"]');
  await row.get('[data-testid="app-perms-select-moa-Metadata"]').trigger("click");
  for (const field of ["App", "Data", "Technology"]) await row.get('[data-testid="app-perms-select-moa-' + field + '"]').trigger("click");
  const report = row.getComponent({ name: "ReportPermissionSelect" });
  report.vm.$emit("update:model-value", ["Manage"]);
  await wrapper.get('[data-testid="app-perms-save-btn"]').trigger("click");
  expect(wrapper.emitted("update:appPermsMatrix")?.[0]).toEqual([
    [
      unknown,
      {
        ...permissions,
        AppWrite: true,
        DataWrite: true,
        TechnologyWrite: true,
        MetadataRead: false,
        ReportRead: true,
        ReportManage: true,
        ReportPost: true,
      },
      { ...permissions, actorTypeId: "inconnu" },
    ],
  ]);
  report.vm.$emit("update:model-value", ["Post"]);
  await wrapper.get('[data-testid="app-perms-save-btn"]').trigger("click");
  expect(wrapper.emitted("update:appPermsMatrix")?.[1]).toMatchObject([
    [unknown, { ReportRead: false, ReportManage: false, ReportPost: true }, { actorTypeId: "inconnu" }],
  ]);
  await wrapper.get('[data-testid="app-perms-reload-btn"]').trigger("click");
  expect(wrapper.emitted("reload")).toHaveLength(1);
});

function mountDialogs() {
  return mount(AppPermsMatrix, {
    props: { appPermsMatrix: [permissions] },
    global: {
      stubs: {
        AppPermsMatrixHistory: true,
        DsfrModal: {
          props: ["opened"],
          emits: ["close"],
          template: `<section v-show="opened" :role="opened ? 'dialog' : null"><button v-if="opened" class="close" @click="$emit('close')">Fermer</button><slot/><slot name="footer"/></section>`,
        },
      },
    },
  });
}

it("consulte l’historique puis les permissions du type sélectionné", async () => {
  actorPermissions.mockResolvedValueOnce({ response: { ok: true }, data: { role: null, source: "legacy", permissions } });
  const wrapper = mountDialogs();
  expect(wrapper.findComponent({ name: "AppPermsMatrixHistory" }).exists()).toBe(false);
  expect(listRoles).not.toHaveBeenCalled();
  expect(actorPermissions).not.toHaveBeenCalled();
  await wrapper.get('[data-testid="app-perms-history-btn"]').trigger("click");
  expect(wrapper.findComponent({ name: "AppPermsMatrixHistory" }).exists()).toBe(true);
  await wrapper.get(".close").trigger("click");
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  await wrapper.get('[data-testid="app-perms-row-moa"] th button').trigger("click");
  await flushPromises();
  expect(actorPermissions).toHaveBeenCalledExactlyOnceWith({ path: { id: "moa" } });
  expect(wrapper.get('[role="dialog"]').text()).toContain("matrice historique");
  await wrapper.get(".close").trigger("click");
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
});

it("ferme la fiche de droits en quittant la matrice pour consulter le rôle (#3481)", async () => {
  const active = ref(true);
  const wrapper = mount(
    {
      render: () => h(KeepAlive, null, [active.value ? h(AppPermsMatrix, { appPermsMatrix: [permissions] }) : null]),
    },
    {
      global: {
        stubs: { DsfrModal: { props: ["opened"], template: '<section v-if="opened"><slot/></section>' }, ActorTypePermissions: true },
      },
    },
  );
  await wrapper.get('[data-testid="app-perms-row-moa"] th button').trigger("click");
  expect(wrapper.findComponent({ name: "ActorTypePermissions" }).exists()).toBe(true);
  active.value = false;
  await nextTick();
  active.value = true;
  await nextTick();
  expect(wrapper.findComponent({ name: "ActorTypePermissions" }).exists()).toBe(false);
});

it("crée un type rattaché à un rôle après refus et incident réseau sans perdre la saisie", async () => {
  const role = { id: "role-1", code: "DIR", label: "Direction", permissions };
  listRoles.mockResolvedValue({ response: { ok: true }, data: [role] });
  roleDetail.mockResolvedValueOnce({ response: { ok: true }, data: role });
  create
    .mockResolvedValueOnce({ response: { ok: false } })
    .mockRejectedValueOnce(new Error("réseau"))
    .mockResolvedValueOnce({ response: { ok: true } });
  const wrapper = mountDialogs();
  const open = wrapper.get('[data-testid="app-perms-create-actor-type-btn"]');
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
  expect(wrapper.emitted("reload")).toBeUndefined();
  await form.trigger("submit");
  await flushPromises();
  expect(create).toHaveBeenLastCalledWith({ body: { code: "MET", label: "Métier", description: "Équipe", roleTypeId: role.id } });
  expect(notify).toHaveBeenCalledWith("Type d'acteur créé avec succès");
  expect(wrapper.emitted("reload")).toHaveLength(1);
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
});

it("présente les droits hérités en lecture seule et sauvegarde uniquement les lignes historiques", async () => {
  actorTypes[0].roleTypeId = "role";
  const wrapper = mountMatrix();
  const historical = { ...permissions, actorTypeId: "autre" };
  await wrapper.setProps({
    appPermsMatrix: [{ ...permissions, LinkWrite: true, ReportManage: true, ReportPost: true }, historical],
  });
  const inherited = wrapper.get('[data-testid="app-perms-row-moa"]');
  expect(inherited.get('[data-testid="inherited-Link"]').text()).toBe("RW");
  expect(inherited.get('[data-testid="inherited-Data"]').text()).toBe("RO");
  expect(inherited.text()).toContain("Lecture, Publication, Gestion");
  expect(inherited.findAll("td").at(-1)?.text()).toBe("RO");
  expect(inherited.find("td button, td input").exists()).toBe(false);
  await wrapper.get('[data-testid="app-perms-select-autre-Link"]').trigger("click");
  await wrapper.get('[data-testid="app-perms-save-btn"]').trigger("click");
  expect(wrapper.emitted("update:appPermsMatrix")?.[0]).toEqual([[{ ...historical, LinkWrite: true }]]);
  await wrapper.setProps({ appPermsMatrix: [{ ...permissions, MetadataRead: false, ReportRead: false }] });
  expect(
    inherited
      .findAll("td")
      .slice(-2)
      .map((cell) => cell.text()),
  ).toEqual(["-", "-"]);
});

it("ferme la réaffectation et recharge les droits confirmés même si la ligne historique avait un brouillon", async () => {
  const wrapper = mount(AppPermsMatrix, {
    props: { appPermsMatrix: [permissions] },
    global: { stubs: { ReassignActorRole: true } },
  });
  const button = wrapper.findAll("button").find((b) => b.text() === "Modifier le rôle d’un type d’acteur")!;
  await button.trigger("click");
  wrapper.getComponent({ name: "ReassignActorRole" }).vm.$emit("close");
  await wrapper.vm.$nextTick();
  expect(wrapper.emitted("reload")).toBeUndefined();
  await wrapper.get('[data-testid="app-perms-select-moa-Link"]').trigger("click");
  await button.trigger("click");
  wrapper.getComponent({ name: "ReassignActorRole" }).vm.$emit("saved");
  await wrapper.vm.$nextTick();
  expect(wrapper.emitted("reload")).toHaveLength(1);
  actorTypes[0].roleTypeId = "role";
  await wrapper.setProps({ appPermsMatrix: [{ ...permissions, LinkRead: false, LinkWrite: false }] });
  expect(wrapper.get('[data-testid="inherited-Link"]').text()).toBe("-");
});
