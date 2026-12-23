import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { allFalsePermissions as permissions } from "./role-permissions.fixture";
import AdminPermsMatrixTab from "./AdminPermsMatrixTab.vue";

const { create, listRoles, roleDetail, notify, notifyError, loadRoles, fetchAll } = vi.hoisted(() => ({
  create: vi.fn(),
  fetchAll: vi.fn(),
  listRoles: vi.fn(),
  roleDetail: vi.fn(),
  notify: vi.fn(),
  notifyError: vi.fn(),
  loadRoles: vi.fn(),
}));
vi.mock("./RolePermissionsMatrix.vue", () => ({
  default: { template: '<div><slot name="actions" /></div>', methods: { load: loadRoles } },
}));
vi.mock("@/api/index", () => ({
  default: {
    actorTypeControllerCreate: create,
    roleTypeControllerFindAll: listRoles,
    roleTypeControllerFindOne: roleDetail,
  },
}));
const actorTypes = [{ id: "moa", label: "Maîtrise d’ouvrage", roleTypeId: null }];
vi.mock("@/stores/actorTypeStore", () => ({
  useActorTypeStore: () => ({ actorTypes, fetchAll }),
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage: notify, addErrorMessage: notifyError }) }));

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.clearAllMocks();
  fetchAll.mockReset().mockResolvedValue(true);
});

it("charge l’historique uniquement à la demande depuis la matrice des rôles", async () => {
  const wrapper = mount(
    {
      components: { AdminPermsMatrixTab },
      data: () => ({ active: true }),
      template: '<KeepAlive><AdminPermsMatrixTab v-if="active" /></KeepAlive>',
    },
    {
      global: {
        stubs: {
          AppPermsMatrixHistory: true,
          DsfrModal: { props: ["opened"], template: '<div v-if="opened"><button @click="$emit(\'close\')">Fermer</button><slot/></div>' },
        },
      },
    },
  );
  const history = () => wrapper.findComponent({ name: "AppPermsMatrixHistory" });
  expect(history().exists()).toBe(false);
  await wrapper.get('[data-testid="app-perms-history-btn"]').trigger("click");
  expect(history().exists()).toBe(true);
  await wrapper.get('[data-testid="app-perms-history-modal"] button').trigger("click");
  expect(history().exists()).toBe(false);
  await wrapper.get('[data-testid="app-perms-history-btn"]').trigger("click");
  await wrapper.setData({ active: false });
  await wrapper.setData({ active: true });
  expect(history().exists()).toBe(false);
});

it("crée un type rattaché à un rôle après refus et incident réseau sans perdre la saisie", async () => {
  const role = { id: "role-1", code: "DIR", label: "Direction", permissions };
  listRoles.mockResolvedValue({ response: { ok: true }, data: [role] });
  roleDetail.mockResolvedValueOnce({ response: { ok: true }, data: role });
  create
    .mockResolvedValueOnce({ response: { ok: false } })
    .mockRejectedValueOnce(new Error("réseau"))
    .mockResolvedValueOnce({ response: { ok: true } });
  const wrapper = mount(AdminPermsMatrixTab, {
    global: {
      stubs: {
        DsfrModal: {
          name: "DsfrModal",
          props: ["opened"],
          template: `<section v-show="opened" :role="opened ? 'dialog' : null"><slot/></section>`,
        },
      },
    },
  });
  expect(listRoles).not.toHaveBeenCalled();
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
  expect(loadRoles).not.toHaveBeenCalled();
  await form.trigger("submit");
  await flushPromises();
  expect(create).toHaveBeenLastCalledWith({ body: { code: "MET", label: "Métier", description: "Équipe", roleTypeId: role.id } });
  expect(notify).toHaveBeenCalledWith("Type d'acteur créé avec succès");
  expect(loadRoles).toHaveBeenCalledOnce();
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
});

it("permet la réaffectation depuis le haut de la matrice", async () => {
  const wrapper = mount(AdminPermsMatrixTab, { global: { stubs: { ReassignActorRole: true } } });
  const button = wrapper.get('[data-testid="app-perms-reassign-actor-type-btn"]');
  fetchAll.mockResolvedValueOnce(false);
  await button.trigger("click");
  await flushPromises();
  expect(notifyError).toHaveBeenCalledOnce();
  expect(wrapper.findComponent({ name: "ReassignActorRole" }).exists()).toBe(false);
  await button.trigger("click");
  await flushPromises();
  expect(fetchAll).toHaveBeenLastCalledWith(true);
  const dialog = wrapper.getComponent({ name: "ReassignActorRole" });
  expect(dialog.props("actorTypes")).toEqual(actorTypes);
  dialog.vm.$emit("close");
  await flushPromises();
  expect(loadRoles).not.toHaveBeenCalled();
  await button.trigger("click");
  await flushPromises();
  wrapper.getComponent({ name: "ReassignActorRole" }).vm.$emit("saved");
  await flushPromises();
  expect(notify).toHaveBeenCalledWith("Le rôle du type d’acteur a été modifié.");
  expect(loadRoles).toHaveBeenCalledOnce();
  expect(wrapper.findComponent({ name: "ReassignActorRole" }).exists()).toBe(false);
});
