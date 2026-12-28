import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type { RoleTypeDetailDto } from "@/client/types.gen";
import CreateActorTypeForm from "./CreateActorTypeForm.vue";

const { list, detail, create } = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), create: vi.fn() }));
vi.mock("@/api", () => ({
  default: { roleTypeControllerFindAll: list, roleTypeControllerFindOne: detail, actorTypeControllerCreate: create },
}));
const role: RoleTypeDetailDto = {
  id: "role-ssi",
  code: "SSI",
  label: "Sécurité",
  description: null,
  isSystem: false,
  actorTypesCount: 0,
  actorTypes: [],
  permissions: {
    AppRead: false,
    AppWrite: false,
    ActorRead: false,
    ActorWrite: false,
    ComplianceRead: true,
    ComplianceWrite: true,
    HostingRead: false,
    HostingWrite: false,
    MetadataRead: false,
    DataRead: false,
    DataWrite: false,
    TechnologyRead: false,
    TechnologyWrite: false,
    RelationRead: false,
    RelationWrite: false,
    LinkRead: false,
    LinkWrite: false,
    ReportRead: false,
    ReportPost: false,
    ReportManage: false,
  },
};
const success = <T>(data: T) => ({ response: { ok: true }, data });
enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.resetAllMocks();
  list.mockResolvedValue(success([role, { ...role, id: "role-other", code: "MOA", label: "Ouvrage" }]));
  detail.mockResolvedValue(success(role));
  create.mockResolvedValue(success({ id: "actor-type", roleTypeId: role.id }));
});
async function render() {
  const wrapper = mount(CreateActorTypeForm);
  await flushPromises();
  await wrapper.findAll("input")[0].setValue("RSSI");
  await wrapper.findAll("input")[1].setValue("Responsable SSI");
  return wrapper;
}

it("exige un rôle, affiche ses permissions en lecture seule et transmet un seul rattachement", async () => {
  const wrapper = await render();
  expect(wrapper.get('[data-testid="create-actor-type-submit-btn"]').attributes("disabled")).toBeDefined();
  await wrapper.get("form").trigger("submit");
  expect(create).not.toHaveBeenCalled();
  await wrapper.get("select").setValue(role.id);
  await flushPromises();
  expect(wrapper.get('[aria-label="Permissions héritées"]').text()).toContain("Sécurité (SSI)");
  expect(wrapper.get('[data-testid="role-perm-value-Compliance"]').text()).toBe("Lecture et écriture");
  expect(wrapper.get('[aria-label="Permissions héritées"]').find("input").exists()).toBe(false);
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  expect(create).toHaveBeenCalledWith({ body: { code: "RSSI", label: "Responsable SSI", description: undefined, roleTypeId: role.id } });
  expect(wrapper.emitted("created")).toHaveLength(1);
});

it("ignore une réponse tardive lors d'un changement de rôle", async () => {
  const wrapper = await render();
  let resolveFirst!: (value: unknown) => void;
  detail.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
  );
  await wrapper.get("select").setValue(role.id);
  const other = { ...role, id: "role-other", code: "MOA", label: "Ouvrage" };
  detail.mockResolvedValueOnce(success(other));
  await wrapper.get("select").setValue(other.id);
  await flushPromises();
  resolveFirst(success(role));
  await flushPromises();
  expect(wrapper.get('[aria-label="Permissions héritées"]').text()).toContain("Ouvrage (MOA)");
  await wrapper.get("form").trigger("submit");
  expect(create.mock.calls[0][0].body.roleTypeId).toBe(other.id);
});

it("bloque la création si les permissions sont indisponibles, puis permet de réessayer", async () => {
  detail.mockRejectedValueOnce(new Error("unavailable"));
  const wrapper = await render();
  await wrapper.get("select").setValue(role.id);
  await flushPromises();
  await wrapper.get("form").trigger("submit");
  expect(create).not.toHaveBeenCalled();
  const retry = wrapper.findAll("button").find((button) => button.text() === "Réessayer le chargement des permissions")!;
  await retry.trigger("click");
  await flushPromises();
  expect(wrapper.find('[aria-label="Permissions héritées"]').exists()).toBe(true);
});

it("conserve la saisie après un refus API et annule sans créer", async () => {
  const wrapper = await render();
  await wrapper.get("select").setValue(role.id);
  await flushPromises();
  create.mockResolvedValueOnce({ response: { ok: false, status: 400 } });
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  expect(wrapper.get('[data-testid="create-actor-type-error"]').text()).toContain("Votre saisie est conservée");
  expect(wrapper.findAll("input")[0].element.value).toBe("RSSI");
  await wrapper.get('[data-testid="create-actor-type-cancel-btn"]').trigger("click");
  expect(wrapper.emitted("cancel")).toHaveLength(1);
  expect(create).toHaveBeenCalledTimes(1);
});

it("signale une liste indisponible et permet de recharger les rôles", async () => {
  list.mockRejectedValueOnce(new Error("unavailable"));
  const wrapper = await render();
  expect(wrapper.get('[data-testid="create-actor-type-load-error"]').text()).toContain("Impossible de charger");
  await wrapper
    .findAll("button")
    .find((button) => button.text() === "Réessayer le chargement des rôles")!
    .trigger("click");
  await flushPromises();
  expect(wrapper.findAll("option").map((option) => option.attributes("value"))).toEqual(expect.arrayContaining(["role-ssi", "role-other"]));
});

it("distingue la liste vide d'une liste absente", async () => {
  list.mockResolvedValueOnce(success([]));
  const empty = await render();
  expect(empty.text()).toContain("Aucun type de rôle disponible");
  list.mockResolvedValueOnce(success(undefined));
  const missing = await render();
  expect(missing.get('[data-testid="create-actor-type-load-error"]').text()).toContain("Impossible de charger");
});

it("retire les droits en désélectionnant le rôle et refuse une réponse sans détails", async () => {
  const wrapper = await render();
  const select = wrapper.get("select");
  await select.setValue(role.id);
  await flushPromises();
  expect(wrapper.find('[aria-label="Permissions héritées"]').exists()).toBe(true);
  await select.setValue("");
  await flushPromises();
  expect(wrapper.find('[aria-label="Permissions héritées"]').exists()).toBe(false);
  expect(wrapper.get("output").text()).toBe("");
  detail.mockResolvedValueOnce(success(null));
  await select.setValue(role.id);
  await flushPromises();
  expect(wrapper.text()).toContain("Impossible de charger les permissions");
  await wrapper.get("form").trigger("submit");
  expect(create).not.toHaveBeenCalled();
});

it("préserve la sélection si la lecture du rôle précédent échoue en retard", async () => {
  const pending = Promise.withResolvers<never>();
  detail.mockReturnValueOnce(pending.promise);
  const wrapper = await render();
  await wrapper.get("select").setValue("role-other");
  await wrapper.get("select").setValue(role.id);
  await flushPromises();
  pending.reject(new Error("rôle indisponible"));
  await flushPromises();
  expect(wrapper.text()).not.toContain("Impossible de charger les permissions");
  expect(wrapper.get('[aria-label="Permissions héritées"]').text()).toContain("Sécurité");
});

it.each(["succès", "refus"])("ignore une liste de rôles reçue après fermeture (%s)", async (outcome) => {
  const pending = Promise.withResolvers<unknown>();
  list.mockReturnValueOnce(pending.promise);
  const wrapper = await render();
  expect(wrapper.get("output").text()).toContain("Chargement des rôles");
  wrapper.unmount();
  if (outcome === "succès") pending.resolve(success([role]));
  else pending.reject(new Error("échec de la liste"));
  await flushPromises();
  expect(detail).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

it.each(["succès", "refus"])("évite le double envoi et ignore une création après fermeture (%s)", async (outcome) => {
  const pending = Promise.withResolvers<unknown>();
  create.mockReturnValueOnce(pending.promise);
  const wrapper = await render();
  await wrapper.get("textarea").setValue("  Équipe SSI  ");
  await wrapper.get("select").setValue(role.id);
  await flushPromises();
  const form = wrapper.get("form");
  await form.trigger("submit");
  await form.trigger("submit");
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0][0].body.description).toBe("Équipe SSI");
  expect(wrapper.get('[data-testid="create-actor-type-submit-btn"]').attributes("disabled")).toBeDefined();
  wrapper.unmount();
  if (outcome === "succès") pending.resolve(success({ id: "actor-type" }));
  else pending.reject(new Error("création interrompue"));
  await flushPromises();
  expect(wrapper.emitted("created")).toBeUndefined();
});

it("identifie le rôle migré choisi parmi deux homonymes jusque dans les droits hérités", async () => {
  const migrated = ["a", "b"].map((id) => ({ ...role, id, code: "LEGACY_" + id.repeat(32) }));
  list.mockResolvedValueOnce(success(migrated));
  detail.mockResolvedValueOnce(success(migrated[1]));
  const wrapper = await render();
  for (const { id, code } of migrated) expect(wrapper.get(`option[value="${id}"]`).text()).toContain(code);
  await wrapper.get("select").setValue("b");
  await flushPromises();
  expect(wrapper.get('[aria-label="Permissions héritées"]').text()).toContain(migrated[1].code);
});
