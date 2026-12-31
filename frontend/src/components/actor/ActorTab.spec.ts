import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type { ActorDto } from "@/client/types.gen";
import type { APP_PERMISSIONS, ApplicationWithPerms } from "@/models/Application";
import ActorForm from "./ActorForm.vue";
import ActorTab from "./ActorTab.vue";
import DeleteConfirmationModal from "@/components/modal/DeleteConfirmationModal.vue";

const { findActors, updateActor, createActor, deleteActor, toastError, toastSuccess, fetchOrganization } = vi.hoisted(() => ({
  findActors: vi.fn(),
  updateActor: vi.fn(),
  createActor: vi.fn(),
  deleteActor: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  fetchOrganization: vi.fn(),
}));
vi.mock("@/api/index", () => ({
  default: {
    applicationActorsControllerFindAll: findActors,
    applicationActorsControllerUpdated: updateActor,
    applicationActorsControllerCreate: createActor,
    applicationActorsControllerDelete: deleteActor,
  },
}));
vi.mock("@/stores/actorTypeStore", () => ({ useActorTypeStore: () => ({ actorTypes: [{ id: "moa", label: "MOA" }], fetchAll: vi.fn() }) }));
vi.mock("@/stores/organizationStore", () => ({
  useOrganizationStore: () => ({ organizations: { known: { path: "MI/Direction" } }, fetchById: fetchOrganization }),
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: toastError, addSuccessMessage: toastSuccess }) }));
vi.mock("@/stores/userStore", () => ({
  useUserStore: () => ({
    hasPermissions: (needed: string[], granted: string[]) => needed.some((permission) => granted.includes(permission)),
  }),
}));
enableAutoUnmount(afterEach);

const actors: ActorDto[] = [
  { id: "actor-1", actorTypeId: "moa", firstname: "Camille", lastname: "Martin", email: "camille@example.fr" },
  { id: "actor-2", actorTypeId: "moa", email: "equipe@example.fr", isGroup: true },
];
const application: ApplicationWithPerms = {
  id: "app-1",
  label: "Application",
  logo: null,
  shortName: null,
  description: "Description",
  targetPopulations: [],
  purposes: [],
  quality: null,
  myPerms: new Set<APP_PERMISSIONS>(["ActorWrite"]),
};

async function renderTab() {
  const wrapper = mount(ActorTab, {
    attachTo: document.body,
    props: { application },
    global: {
      stubs: {
        RefAppTable: {
          name: "RefAppTable",
          inheritAttrs: false,
          props: ["items", "columns", "first", "rows"],
          emits: ["page"],
          template:
            '<table><thead><tr><th v-for="column in columns" :key="column.field" :data-field="column.field">{{ column.header }}<slot v-if="column.field === \'Groupe\'" name="header-Groupe" /></th></tr></thead><tbody><tr v-for="item in items" :key="item.id"><td><slot name="body-Sélection" :data="item" /></td><td><slot name="body-Organisation" :data="item" /><slot name="body-Type" :data="item" /><slot name="body-Email" :data="item" /><slot name="body-Actions" :data="item" /></td></tr></tbody></table>',
        },
        OrgaLink: { props: ["organizationId"], template: '<span class="organization">{{organizationId}}</span>' },
        ActorForm: {
          props: ["errorMessage", "initialData"],
          emits: ["submit", "cancel"],
          template: '<div>Formulaire<p role="alert">{{ errorMessage }}</p></div>',
        },
        DsfrModal: { props: ["opened"], template: '<div v-if="opened"><slot /></div>' },
        DeleteConfirmationModal: true,
      },
    },
  });
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  findActors.mockReset().mockResolvedValue({ data: { results: actors } });
  updateActor.mockReset().mockResolvedValue({ response: { ok: true } });
  createActor.mockReset();
  deleteActor.mockReset();
  toastError.mockReset();
  toastSuccess.mockReset();
  fetchOrganization.mockReset();
});

describe("ActorTab — sélection et focus", () => {
  it("conserve le titre Rattaché(e) et ouvre l’aide depuis une commande explicite, fermable avec Échap", async () => {
    const wrapper = await renderTab();
    const button = wrapper.get('button[aria-label="Afficher l’aide sur le rattachement des acteurs"]');
    expect(wrapper.get('[data-field="Groupe"]').text()).toContain("Rattaché(e)");
    expect(button.element).toHaveAccessibleName("Afficher l’aide sur le rattachement des acteurs");
    const tooltipId = button.attributes("aria-describedby");
    const tooltip = wrapper.get(`[id="${tooltipId}"]`);
    expect(tooltip.classes()).not.toContain("fr-tooltip--shown");
    await button.trigger("click");
    expect(tooltip.classes()).toContain("fr-tooltip--shown");
    expect(tooltip.text()).toContain("Établir le lien entre une personne physique et une boîte e-mail fonctionnelle");
    (button.element as HTMLButtonElement).focus();
    document.documentElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(tooltip.classes()).not.toContain("fr-tooltip--shown");
    expect(document.activeElement).toBe(button.element);
  });

  it("nomme individuellement la sélection et la modification de chaque acteur", async () => {
    const wrapper = await renderTab();
    const selection = wrapper.get('[data-testid="actor-row-select-actor-1"]');
    expect(selection.element).toHaveAccessibleName("Sélectionner Camille Martin (camille@example.fr) — MOA");
    expect(wrapper.get('[data-testid="actor-row-select-actor-2"]').element).toHaveAccessibleName("Sélectionner equipe@example.fr — MOA");
    expect(wrapper.findAll('[data-testid="actor-edit-btn"]')[0].element).toHaveAccessibleName(
      "Modifier Camille Martin (camille@example.fr)",
    );
  });

  it("affiche la suppression de la première sélection à la dernière désélection sans déplacer le focus", async () => {
    const wrapper = await renderTab();
    const first = wrapper.get<HTMLInputElement>('[data-testid="actor-row-select-actor-1"]');
    const second = wrapper.get<HTMLInputElement>('[data-testid="actor-row-select-actor-2"]');
    const remove = () => wrapper.find('[data-testid="actor-bulk-delete-btn"]');
    expect(remove().exists()).toBe(false);
    first.element.focus();
    await first.setValue(true);
    expect(first.element).toHaveFocus();
    expect(remove().element).toHaveAccessibleName("Supprimer la sélection");
    await second.setValue(true);
    expect(remove().element).toBeEnabled();
    await first.setValue(false);
    expect(remove().element).toBeEnabled();
    second.element.focus();
    await second.setValue(false);
    expect(second.element).toHaveFocus();
    expect(remove().exists()).toBe(false);
  });

  it("masque la suppression en lecture seule même si un acteur est sélectionné", async () => {
    const wrapper = await renderTab();
    await wrapper.setProps({ application: { ...application, myPerms: new Set<APP_PERMISSIONS>() } });
    await wrapper.get('[data-testid="actor-row-select-actor-1"]').setValue(true);
    expect(wrapper.find('[data-testid="actor-bulk-delete-btn"]').exists()).toBe(false);
  });

  it("rend le focus au bouton recréé après la sauvegarde d'un acteur", async () => {
    const wrapper = await renderTab();
    const original = wrapper.findAll('[data-testid="actor-edit-btn"]')[0];
    await original.trigger("click");
    wrapper.findComponent(ActorForm).vm.$emit("submit", actors[0]);
    await flushPromises();
    expect(wrapper.emitted("update:application")).toHaveLength(1);
    expect(updateActor).toHaveBeenCalledOnce();
    expect(wrapper.findAll('[data-testid="actor-edit-btn"]')[0].element).toHaveFocus();
  });

  it("conserve le formulaire ouvert si l'API refuse la création", async () => {
    createActor.mockResolvedValue({ response: { ok: false } });
    const wrapper = await renderTab();
    await wrapper.get('[data-testid="actor-add-btn"]').trigger("click");
    wrapper.findComponent(ActorForm).vm.$emit("submit", { actorTypeId: "moa", email: "contact@example.fr" });
    await flushPromises();
    expect(wrapper.findComponent(ActorForm).exists()).toBe(true);
    expect(wrapper.findComponent(ActorForm).props("errorMessage")).toBe(
      "Erreur lors de la sauvegarde de l’acteur. Votre saisie est conservée.",
    );
    expect(wrapper.get('[role="alert"]').text()).toBe("Erreur lors de la sauvegarde de l’acteur. Votre saisie est conservée.");
  });

  it("retrouve le bouton de l'acteur après une sauvegarde refusée puis l'annulation", async () => {
    updateActor.mockResolvedValue({ response: { ok: false } });
    const wrapper = await renderTab();
    const original = wrapper.findAll('[data-testid="actor-edit-btn"]')[1];
    (original.element as HTMLButtonElement).focus();
    await original.trigger("click");
    wrapper.findComponent(ActorForm).vm.$emit("submit", actors[1]);
    await flushPromises();
    expect(original.element.isConnected).toBe(false);
    expect(wrapper.findComponent(ActorForm).props("errorMessage")).toContain("Votre saisie est conservée");
    wrapper.findComponent(ActorForm).vm.$emit("cancel");
    await flushPromises();
    expect(wrapper.findComponent(ActorForm).exists()).toBe(false);
    expect(wrapper.findAll('[data-testid="actor-edit-btn"]')[1].element).toHaveFocus();
  });

  it("ne confirme pas une suppression refusée par le SDK et conserve la sélection pour réessayer", async () => {
    deleteActor.mockResolvedValue({ response: { ok: false }, error: { message: "Refus simulé" } });
    const wrapper = await renderTab();
    await wrapper.get('[data-testid="actor-row-select-actor-1"]').setValue(true);
    await wrapper.get('[data-testid="actor-bulk-delete-btn"]').trigger("click");
    wrapper.findComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(wrapper.emitted("update:application")).toBeUndefined();
    expect(deleteActor).toHaveBeenCalledOnce();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(wrapper.findComponent(DeleteConfirmationModal).props("opened")).toBe(true);
    expect(wrapper.findComponent(DeleteConfirmationModal).props("errorMessage")).toContain("Erreur lors de la suppression");
    expect(wrapper.get('[data-testid="actor-row-select-actor-1"]').element).toBeChecked();
  });

  it.each([true, false])("relit les droits après suppression, autre source ActorWrite = %s", async (stillAllowed) => {
    deleteActor.mockResolvedValue({ response: { ok: true } });
    const wrapper = await renderTab();
    await wrapper.get('[data-testid="actor-row-select-actor-1"]').setValue(true);
    await wrapper.get('[data-testid="actor-bulk-delete-btn"]').trigger("click");
    wrapper.findComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(wrapper.emitted("update:application")).toHaveLength(1);
    const myPerms = new Set<APP_PERMISSIONS>(stillAllowed ? ["ActorRead", "ActorWrite"] : ["ActorRead"]);
    await wrapper.setProps({ application: { ...application, myPerms } });
    expect((wrapper.get('[data-testid="actor-add-btn"]').element as HTMLButtonElement).disabled).toBe(!stillAllowed);
  });

  it("conserve uniquement les acteurs refusés après une suppression partielle, puis permet le réessai", async () => {
    deleteActor.mockResolvedValueOnce({ response: { ok: true } }).mockResolvedValueOnce({ response: { ok: false } });
    const wrapper = await renderTab();
    await wrapper.get('[data-testid="actor-row-select-actor-1"]').setValue(true);
    await wrapper.get('[data-testid="actor-row-select-actor-2"]').setValue(true);
    findActors.mockResolvedValue({ data: { results: [actors[1]] } });
    await wrapper.get('[data-testid="actor-bulk-delete-btn"]').trigger("click");
    wrapper.findComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(wrapper.emitted("update:application")).toHaveLength(1);
    expect(wrapper.find('[data-testid="actor-row-select-actor-1"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="actor-row-select-actor-2"]').element).toBeChecked();
    expect(toastSuccess).not.toHaveBeenCalled();
    deleteActor.mockResolvedValue({ response: { ok: true } });
    findActors.mockResolvedValue({ data: { results: [] } });
    wrapper.findComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(wrapper.findComponent(DeleteConfirmationModal).props("opened")).toBe(false);
    expect(toastSuccess).toHaveBeenCalledOnce();
    expect(wrapper.get('[data-testid="actor-status"]').text()).toBe("Acteurs supprimés avec succès !");
    expect(wrapper.get('[data-testid="actor-add-btn"]').element).toHaveFocus();
  });
});

it("annonce la nouvelle fenêtre des liens email (#3027)", async () => {
  const wrapper = await renderTab();
  for (const link of wrapper.findAll('[data-testid="actor-email-link"]')) {
    expect(link.element).toHaveAccessibleName(/nouvelle fenêtre/);
    expect(link.attributes("title")).toContain("nouvelle fenêtre");
    expect(link.attributes("rel")).toBe("noopener noreferrer");
  }
  expect(wrapper.findAll('[data-testid="actor-email-link"]')).toHaveLength(2);
});

const contacts: ActorDto[] = [
  { ...actors[0], organizationId: "org-1" },
  { id: "anonymous", actorTypeId: "unknown" },
  { ...actors[1], organizationId: "org-1" },
  { id: "known", actorTypeId: "moa", organizationId: "known", lastname: "Contact" },
];

it("complète uniquement les organisations absentes et conserve les acteurs sans identité au changement de page", async () => {
  findActors.mockResolvedValueOnce({ data: { results: contacts } });
  const wrapper = await renderTab();
  expect(fetchOrganization).toHaveBeenCalledExactlyOnceWith("org-1");
  expect(wrapper.get('[data-testid="actor-row-select-anonymous"]').element).toHaveAccessibleName(
    "Sélectionner Acteur anonymous — Type inconnu",
  );
  expect(wrapper.text()).toContain("Aucune organisation");
  expect(wrapper.findAll(".organization").map((org) => org.text())).toEqual(["org-1", "org-1", "known"]);
  const table = wrapper.getComponent({ name: "RefAppTable" });
  table.vm.$emit("page", { page: 1, rows: 2 });
  await flushPromises();
  expect(table.props("rows")).toBe(2);
  expect(table.props("first")).toBe(2);
});

it.each(["Enter", " "])("empêche la touche %s de l’aide d'activer le tri", async (key) => {
  const wrapper = await renderTab();
  const header = wrapper.get('[data-field="Groupe"]');
  const onSort = vi.fn();
  header.element.addEventListener("keydown", onSort);
  await header.get("button").trigger("keydown", { key });
  expect(onSort).not.toHaveBeenCalled();
});

it("ouvre le formulaire même sans liste initiale et ramène le focus après création", async () => {
  findActors.mockResolvedValueOnce({ data: undefined });
  createActor.mockResolvedValueOnce({ response: { ok: true } });
  const wrapper = await renderTab();
  expect(wrapper.get('[data-testid="actor-empty-state"]').text()).toContain("Aucun acteur");
  const add = wrapper.get('[data-testid="actor-add-btn"]');
  await add.trigger("click");
  const newActor = { actorTypeId: "moa", email: "contact@example.test" };
  wrapper.getComponent(ActorForm).vm.$emit("submit", newActor);
  await flushPromises();
  expect(wrapper.emitted("update:application")).toHaveLength(1);
  expect(createActor).toHaveBeenCalledExactlyOnceWith({ path: { applicationId: "app-1" }, body: newActor });
  expect(wrapper.findAll('[data-testid="actor-edit-btn"]')).toHaveLength(2);
  expect(add.element).toHaveFocus();
});

it("évite la suppression quand la sélection disparaît avant le clic ou la confirmation", async () => {
  const wrapper = await renderTab();
  const input = wrapper.get<HTMLInputElement>('[data-testid="actor-row-select-actor-1"]');
  const deleteSelector = '[data-testid="actor-bulk-delete-btn"]';
  expect(wrapper.find(deleteSelector).exists()).toBe(false);
  await input.setValue(true);
  const remove = wrapper.get<HTMLButtonElement>(deleteSelector);
  input.element.click();
  remove.element.click();
  await flushPromises();
  expect(toastError).toHaveBeenCalledExactlyOnceWith("Aucune sélection.");
  expect(wrapper.find(deleteSelector).exists()).toBe(false);
  await input.setValue(true);
  await wrapper.get(deleteSelector).trigger("click");
  await input.setValue(false);
  const modal = wrapper.getComponent(DeleteConfirmationModal);
  modal.vm.$emit("confirm");
  await flushPromises();
  expect(modal.props("opened")).toBe(false);
  expect(deleteActor).not.toHaveBeenCalled();
});

it("n’envoie qu’une suppression et signale son échec même après fermeture", async () => {
  const wrapper = await renderTab();
  const pending = Promise.withResolvers<never>();
  deleteActor.mockReturnValueOnce(pending.promise);
  await wrapper.get('[data-testid="actor-row-select-actor-1"]').setValue(true);
  await wrapper.get('[data-testid="actor-bulk-delete-btn"]').trigger("click");
  const modal = wrapper.getComponent(DeleteConfirmationModal);
  modal.vm.$emit("confirm");
  modal.vm.$emit("confirm");
  modal.vm.$emit("cancel");
  pending.reject(new Error("réseau"));
  await flushPromises();
  expect(deleteActor).toHaveBeenCalledExactlyOnceWith({ path: { applicationId: "app-1", id: "actor-1" } });
  expect(modal.props("opened")).toBe(false);
  expect(toastError).toHaveBeenCalledWith(expect.stringContaining("La sélection restante est conservée"));
});

it("affiche les coordonnées disponibles et cible uniquement la carte choisie sur mobile", async () => {
  findActors.mockResolvedValueOnce({ data: { results: contacts } });
  const wrapper = await renderTab();
  await wrapper.setProps({ isMobile: true });
  const first = wrapper.get('[data-testid="actor-card-actor-1"]');
  const anonymous = wrapper.get('[data-testid="actor-card-anonymous"]');
  expect(first.text()).toContain("Camille Martin");
  expect(first.get(".organization").text()).toBe("org-1");
  expect(first.get("a").attributes("href")).toBe("mailto:camille@example.fr");
  expect(anonymous.text()).toContain("—");
  expect(anonymous.text()).toContain("Aucune organisation");
  expect(anonymous.find('[data-testid="actor-email-link"]').exists()).toBe(false);
  const onCardClick = vi.fn();
  first.element.addEventListener("click", onCardClick);
  const [edit, remove] = first.findAll("button");
  await edit.trigger("click");
  expect(wrapper.getComponent(ActorForm).props("initialData")).toMatchObject({ id: "actor-1" });
  wrapper.getComponent(ActorForm).vm.$emit("cancel");
  await flushPromises();
  expect(edit.element).toHaveFocus();
  await remove.trigger("click");
  expect(onCardClick).not.toHaveBeenCalled();
  deleteActor.mockResolvedValueOnce({ response: { ok: true } });
  wrapper.getComponent(DeleteConfirmationModal).vm.$emit("confirm");
  await flushPromises();
  expect(deleteActor).toHaveBeenCalledExactlyOnceWith({ path: { applicationId: "app-1", id: "actor-1" } });
});

it("utilise le bouton d’ajout comme repli lorsque la commande mobile est appelée sans événement DOM", async () => {
  const wrapper = await renderTab();
  await wrapper.setProps({ isMobile: true });
  const [edit] = wrapper.findAllComponents({ name: "DsfrCard" })[1].props("buttons");
  edit.onClick();
  await flushPromises();
  expect(wrapper.getComponent(ActorForm).props("initialData")).toMatchObject({ id: "actor-2" });
  wrapper.getComponent(ActorForm).vm.$emit("cancel");
  await flushPromises();
  expect(wrapper.get('[data-testid="actor-add-btn"]').element).toHaveFocus();
});
