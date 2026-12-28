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
async function render(fromMatrix = false, duplicateLabels = new Set<string>()) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/administration", component: { template: "<div />" } }],
  });
  await router.push("/administration");
  const wrapper = mount(ActorTypePermissions, {
    props: { actorTypeId: "type-1", fromMatrix, duplicateLabels },
    global: { plugins: [router] },
  });
  await flushPromises();
  return wrapper;
}
it("présente la source et une matrice sans contrôle d'édition, avec lien vers le rôle exact", async () => {
  const wrapper = await render();
  expect(read).toHaveBeenCalledWith({ path: { id: "type-1" } });
  expect(wrapper.text()).toContain("Sécurité (SSI)");
  expect(wrapper.get('[data-testid="role-perm-value-Compliance"]').text()).toBe("Lecture seule");
  expect(wrapper.find("select,input,textarea").exists()).toBe(false);
  expect(wrapper.get("a").attributes("href")).toBe("/administration?tab=tab-app-perms-matrix&roleTypeId=role-1");
});
it("permet toujours de consulter le rôle depuis la matrice", async () => {
  const wrapper = await render(true);
  expect(wrapper.get("a").attributes("href")).toBe("/administration?tab=tab-role-types&roleTypeId=role-1");
});
it("masque le code technique d’un rôle migré dans la fiche des droits", async () => {
  const role = { ...response.data.role, code: "LEGACY_a885e7e7aeff2b3a724e62b72ab303df" };
  read.mockResolvedValueOnce({ ...response, data: { ...response.data, role } });
  const wrapper = await render();
  expect(wrapper.get("strong").text()).toBe("Sécurité");
  expect(wrapper.get("a").attributes("href")).toContain("roleTypeId=role-1");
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

it("refuse une réponse réussie sans matrice de permissions", async () => {
  read.mockResolvedValueOnce({ response: { ok: true } });
  const wrapper = await render();
  expect(wrapper.get('[role="alert"]').text()).toContain("Impossible de charger");
  expect(wrapper.find("table").exists()).toBe(false);
});

it.each(["succès", "refus"])("ignore la réponse après fermeture du panneau (%s)", async (outcome) => {
  const pending = Promise.withResolvers<typeof response>();
  read.mockReturnValueOnce(pending.promise);
  const wrapper = await render();
  expect(wrapper.get("output").text()).toContain("Chargement");
  wrapper.unmount();
  if (outcome === "succès") pending.resolve(response);
  else pending.reject(new Error("lecture interrompue"));
  await flushPromises();
  expect(read).toHaveBeenCalledTimes(1);
  expect(wrapper.emitted("error")).toBeUndefined();
});

it("conserve le code du rôle migré homonyme sur la fiche et le lien vers la matrice", async () => {
  const role = { ...response.data.role, code: "LEGACY_a885e7e7aeff2b3a724e62b72ab303df" };
  read.mockResolvedValueOnce({ ...response, data: { ...response.data, role } });
  const wrapper = await render(false, new Set(["sécurité"]));
  expect(wrapper.get("strong").text()).toContain(role.code);
  expect(wrapper.get("a").text()).toContain(role.code);
});
