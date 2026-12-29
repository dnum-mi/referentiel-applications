import { enableAutoUnmount, mount } from "@vue/test-utils";
import AdminPermsMatrixTab from "./AdminPermsMatrixTab.vue";

const { replace, route } = vi.hoisted(() => ({ replace: vi.fn(), route: { query: {} as Record<string, string> } }));
vi.mock("vue-router", () => ({ useRoute: () => route, useRouter: () => ({ replace }) }));
vi.mock("./RolePermissionsMatrix.vue", () => ({
  default: { props: ["targetRoleId"], template: '<div><slot name="actions" /></div>' },
}));
enableAutoUnmount(afterEach);

it("charge l’historique uniquement à la demande depuis la matrice des rôles", async () => {
  route.query = { tab: "tab-app-perms-matrix", roleTypeId: "ssi", filter: "test" };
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
          DsfrModal: { props: ["opened"], template: '<div v-show="opened"><button @click="$emit(\'close\')">Fermer</button><slot/></div>' },
        },
      },
    },
  );
  expect(replace).toHaveBeenCalledExactlyOnceWith({ query: { tab: "tab-app-perms-matrix", filter: "test" } });
  route.query = {};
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
  expect(replace).toHaveBeenCalledOnce();
});
