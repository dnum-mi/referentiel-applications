import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import ActorTypePermissions from "./ActorTypePermissions.vue";

const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/api", () => ({ default: { actorTypeControllerInheritedPermissions: read } }));
const permissions = Object.fromEntries(
  [
    "AppRead",
    "AppWrite",
    "ActorRead",
    "ActorWrite",
    "ComplianceRead",
    "ComplianceWrite",
    "HostingRead",
    "HostingWrite",
    "MetadataRead",
    "DataRead",
    "DataWrite",
    "TechnologyRead",
    "TechnologyWrite",
    "RelationRead",
    "RelationWrite",
    "LinkRead",
    "LinkWrite",
    "ReportRead",
    "ReportPost",
    "ReportManage",
  ].map((key) => [key, key === "ComplianceRead"]),
);
const response = { response: { ok: true }, data: { source: "role", role: { id: "role-1", code: "SSI", label: "Sécurité" }, permissions } };
enableAutoUnmount(afterEach);
beforeEach(() => {
  read.mockReset();
  read.mockResolvedValue(response);
});
async function render() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/administration", component: { template: "<div />" } }],
  });
  await router.push("/administration");
  const wrapper = mount(ActorTypePermissions, { props: { actorTypeId: "type-1" }, global: { plugins: [router] } });
  await flushPromises();
  return wrapper;
}
it("présente la source et une matrice sans contrôle d'édition, avec lien vers le rôle exact", async () => {
  const wrapper = await render();
  expect(read).toHaveBeenCalledWith({ path: { id: "type-1" } });
  expect(wrapper.text()).toContain("Sécurité (SSI)");
  expect(wrapper.get('[data-testid="role-perm-value-Compliance"]').text()).toBe("Lecture seule");
  expect(wrapper.find("select,input,textarea").exists()).toBe(false);
  expect(wrapper.get("a").attributes("href")).toBe("/administration?tab=tab-role-types&roleTypeId=role-1");
});
it("permet de reprendre une lecture refusée sans afficher de permissions inventées", async () => {
  read.mockResolvedValueOnce({ response: { ok: false, status: 403 } });
  const wrapper = await render();
  expect(wrapper.text()).toContain("Impossible de charger");
  expect(wrapper.find("table").exists()).toBe(false);
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("Sécurité (SSI)");
});
it("indique explicitement une matrice historique sans lien vers un rôle absent", async () => {
  read.mockResolvedValueOnce({ ...response, data: { ...response.data, source: "legacy", role: null } });
  const wrapper = await render();
  expect(wrapper.text()).toContain("matrice historique");
  expect(wrapper.find("a").exists()).toBe(false);
});
