import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import type { ApplicationWithPerms } from "@/models/Application";
import { markApiErrorHandled } from "@/utils/api-error";
import LinksTab from "./LinksTab.vue";

enableAutoUnmount(afterEach);
const { list, create, update, remove, success, allowed } = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  success: vi.fn(),
  allowed: vi.fn(),
}));
vi.mock("@/api/index.js", () => ({
  default: {
    applicationLinksControllerFindAll: list,
    applicationLinksControllerCreate: create,
    applicationLinksControllerUpdate: update,
    applicationLinksControllerDelete: remove,
  },
}));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => ({ hasPermissions: allowed }) }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage: success }) }));
const link = { id: "doc", link: "https://example.org", description: "Manuel", type: "documentation" };
const ok = (data?: unknown) => ({ response: { ok: true }, data });
const page = (rows = [link], total = rows.length) => ok({ results: rows, total });
const refused = { response: { ok: false }, error: {} };
const table = defineComponent({
  name: "RefAppTable",
  props: { items: Array, first: Number, rows: Number, loading: Boolean },
  emits: ["page"],
  template:
    '<div><div v-for="data in items" :key="data.id"><slot name="body-lien" :data="data"/><slot name="body-typeDeLien" :data="data"/><slot name="body-actions" :data="data"/></div></div>',
});
function render(isMobile = false) {
  return mount(LinksTab, {
    props: { application: { id: "app", myPerms: new Set() } as ApplicationWithPerms, isMobile },
    global: {
      stubs: {
        DsfrButton: { template: "<button><slot/></button>" },
        DsfrModal: { name: "DsfrModal", props: ["opened"], emits: ["close"], template: "<div><slot/></div>" },
        RefAppTable: table,
        DsfrTag: { props: ["label"], template: "<span>{{ label }}</span>" },
        AppLoader: true,
        DsfrCard: {
          name: "DsfrCard",
          props: ["buttons", "title"],
          template:
            '<div><button v-for="button in buttons" :disabled="button.disabled" @click="button.onClick($event)">{{button.label}}</button><slot name="end-details"/></div>',
        },
        LinkForm: { name: "LinkForm", props: ["initialData", "isSubmitting"], emits: ["submit", "cancel"], template: "<form/>" },
        DeleteConfirmationModal: {
          name: "DeleteConfirmationModal",
          props: ["opened", "errorMessage", "isSubmitting"],
          emits: ["confirm", "cancel"],
          template: "<div/>",
        },
      },
    },
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  allowed.mockReturnValue(true);
  list.mockResolvedValue(page());
  create.mockResolvedValue(ok(link));
  update.mockResolvedValue(ok(link));
  remove.mockResolvedValue(ok());
});

it("affiche le chargement, l’échec récupérable et une liste vide", async () => {
  list.mockRejectedValueOnce(new Error("réseau")).mockResolvedValueOnce(page([]));
  const wrapper = render();
  await wrapper.vm.$nextTick();
  expect(wrapper.find('[data-testid="links-loader"]').exists()).toBe(true);
  await flushPromises();
  expect(wrapper.get('[data-testid="link-load-error"]').text()).toContain("récupération");
  await wrapper.get('[data-testid="link-load-error"] button').trigger("click");
  await flushPromises();
  expect(wrapper.get('[data-testid="links-empty"]').text()).toContain("Aucun lien");
});
it("restaure la bonne page après échec et ignore une réponse obsolète", async () => {
  list.mockResolvedValue(page([link], 60));
  const w = render();
  await flushPromises();
  const t = w.getComponent(table);
  const go = (n: number) => t.vm.$emit("page", { page: n, rows: 15 });
  list.mockResolvedValueOnce(refused);
  go(1);
  await flushPromises();
  expect(t.props("first")).toBe(0);
  expect(t.props("loading")).toBe(false);
  expect(w.get("a").attributes("href")).toBe(link.link);
  const slow = Promise.withResolvers<ReturnType<typeof page>>();
  list.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(page([{ ...link, link: "https://page3.example.org" }], 60));
  go(1);
  go(2);
  await flushPromises();
  slow.resolve(page([link], 60));
  await flushPromises();
  expect(t.props("first")).toBe(30);
  expect(w.get("a").attributes("href")).toBe("https://page3.example.org");
  expect(w.find('[data-testid="link-load-error"]').exists()).toBe(false);
});
it.each([403, 409, 500, 0])("conserve le lien après échec %i et accepte la reprise", async (status) => {
  if (!status) remove.mockRejectedValueOnce(new Error("hors ligne"));
  else remove.mockResolvedValueOnce({ response: { ok: false, status }, error: status === 403 ? markApiErrorHandled({}) : {} });
  const w = render();
  await flushPromises();
  await w.get('[data-testid="link-delete-btn"]').trigger("click");
  const modal = w.getComponent({ name: "DeleteConfirmationModal" });
  const confirm = () => modal.vm.$emit("confirm");
  confirm();
  await flushPromises();
  expect(modal.props("opened")).toBe(true);
  expect(modal.props("errorMessage")).toBe(status === 403 ? "" : "Erreur lors de la suppression du lien.");
  expect(success).not.toHaveBeenCalled();
  expect(list).toHaveBeenCalledTimes(1);
  list.mockResolvedValueOnce(page([]));
  confirm();
  confirm();
  await flushPromises();
  expect(remove).toHaveBeenCalledTimes(2);
  expect(remove).toHaveBeenLastCalledWith({ path: { applicationId: "app", id: "doc" } });
  expect(success).toHaveBeenCalledExactlyOnceWith("Lien supprimé avec succès !");
  expect(modal.props("opened")).toBe(false);
  expect(w.find('[data-testid="links-empty"]').exists()).toBe(true);
});
it("distingue la suppression réussie de la relecture en échec", async () => {
  const w = render();
  await flushPromises();
  const modal = w.getComponent({ name: "DeleteConfirmationModal" });
  modal.vm.$emit("confirm");
  expect(remove).not.toHaveBeenCalled();
  await w.get('[data-testid="link-delete-btn"]').trigger("click");
  list.mockResolvedValueOnce(refused);
  modal.vm.$emit("confirm");
  modal.vm.$emit("cancel");
  await flushPromises();
  expect(success).toHaveBeenCalledTimes(1);
  expect(modal.props("opened")).toBe(false);
  expect(w.get('[data-testid="link-load-error"]').text()).toContain("récupération");
});
it.each([false, true])("conserve la saisie lors du refus, puis ferme sur succès (édition %s)", async (editing) => {
  const w = render();
  await flushPromises();
  const form = w.getComponent({ name: "LinkForm" });
  const modal = w.getComponent({ name: "DsfrModal" });
  await w.get(editing ? '[data-testid="link-edit-btn"]' : '[data-testid="link-add-btn"]').trigger("click");
  const method = editing ? update : create;
  expect(modal.props("opened")).toBe(true);
  expect(form.props("initialData")).toEqual(editing ? link : undefined);
  const body = { link: "https://nouveau.example.org", type: "service", description: "Lien" };
  method.mockResolvedValueOnce(refused);
  form.vm.$emit("submit", body);
  await flushPromises();
  expect(w.get('[data-testid="link-form-error"]').text()).toContain("conservée");
  expect(modal.props("opened")).toBe(true);
  form.vm.$emit("submit", body);
  await flushPromises();
  expect(method).toHaveBeenCalledWith({ path: editing ? { applicationId: "app", id: "doc" } : { applicationId: "app" }, body });
  expect(modal.props("opened")).toBe(false);
  expect(success).toHaveBeenCalledTimes(1);
  expect(list).toHaveBeenCalledTimes(2);
});
it("affiche les valeurs de repli et refuse une modification sans identifiant", async () => {
  list.mockResolvedValueOnce(page([{ id: "", link: "", description: "", type: "inconnu" }]));
  const w = render();
  await flushPromises();
  expect(w.text()).toContain("Lien vide");
  expect(w.text()).toContain("Type inconnu");
  await w.get('[data-testid="link-edit-btn"]').trigger("click");
  w.getComponent({ name: "LinkForm" }).vm.$emit("submit", link);
  await flushPromises();
  expect(update).not.toHaveBeenCalled();
  expect(w.get('[data-testid="link-form-error"]').text()).toContain("modification");
});
it.each([false, true])("affiche les commandes sur carte selon le droit d’édition (%s)", async (canEdit) => {
  allowed.mockReturnValue(canEdit);
  list.mockResolvedValueOnce(
    page([
      { ...link, description: "" },
      { ...link, id: "autre" },
    ]),
  );
  const w = render(true);
  await flushPromises();
  const card = w.getComponent({ name: "DsfrCard" });
  expect(card.props("title")).toBe("Description vide");
  const [edit, del] = card.findAll("button");
  expect(edit.element.disabled).toBe(!canEdit);
  expect(del.element.disabled).toBe(!canEdit);
  if (!canEdit) return;
  await edit.trigger("click");
  const form = w.getComponent({ name: "LinkForm" });
  expect(form.props("initialData")).toMatchObject({ id: link.id });
  form.vm.$emit("cancel");
  await del.trigger("click");
  const modal = w.getComponent({ name: "DeleteConfirmationModal" });
  expect(modal.props("opened")).toBe(true);
  modal.vm.$emit("cancel");
  await flushPromises();
  expect(modal.props("opened")).toBe(false);
  expect(remove).not.toHaveBeenCalled();
});
