import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type { ActorDto, ActorTypeDto } from "@/client/types.gen";
import ActorForm from "@/components/actor/ActorForm.vue";
import AdminActorActions from "./AdminActorActions.vue";

const { updateActor, updateAll, findApplications, deleteActor, deleteAll, syncMaia } = vi.hoisted(() => ({
  updateActor: vi.fn(),
  updateAll: vi.fn(),
  findApplications: vi.fn(),
  deleteActor: vi.fn(),
  deleteAll: vi.fn(),
  syncMaia: vi.fn(),
}));
vi.mock("@/api", () => ({
  default: {
    actorControllerUpdateActor: updateActor,
    actorControllerUpdateAllByEmail: updateAll,
    actorControllerFindApplicationsByEmail: findApplications,
    actorControllerDeleteActor: deleteActor,
    actorControllerDeleteAllByEmail: deleteAll,
    userControllerSyncOrganizationFromMaiaByEmail: syncMaia,
  },
}));
const helpers = vi.hoisted(() => ({ getById: vi.fn(), addSuccessMessage: vi.fn(), addErrorMessage: vi.fn() }));
vi.mock("@/stores/organizationStore", () => ({
  useOrganizationStore: () => helpers,
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => helpers }));
enableAutoUnmount(afterEach);
afterEach(() => vi.restoreAllMocks());
const actor: ActorDto = {
  id: "actor-1",
  applicationId: "app-1",
  actorTypeId: "type-1",
  organizationId: "org-1",
  email: "camille@example.test",
  firstname: "Camille",
  lastname: "Initial",
  isGroup: false,
};
const actorTypes: ActorTypeDto[] = [{ id: "type-1", code: "MOA", label: "Maîtrise d’ouvrage", roleTypeId: null, isDefault: false }];

async function renderActions() {
  const wrapper = mount(AdminActorActions, {
    attachTo: document.body,
    props: { actor, actorTypes: [...actorTypes, { ...actorTypes[0], id: "type-2", code: "MOE", label: "Technique" }] },
    global: {
      stubs: {
        DsfrModal: {
          props: ["opened"],
          emits: ["close"],
          template: `<div v-if="opened" role="dialog"><button class="fr-btn--close" @click="$emit('close')">Fermer</button><slot /><slot name="footer" /></div>`,
        },
        OrganizationSearchSelect: {
          props: ["modelValue"],
          emits: ["update:modelValue"],
          template:
            '<label>Organisation<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option value="">Aucune</option><option value="org-1">MI/DNUM</option><option value="org-2">Autre</option></select></label>',
        },
        DsfrMultiselect: {
          props: ["modelValue", "options"],
          emits: ["update:modelValue"],
          template: `<select multiple :value="modelValue" @change="$emit('update:modelValue',Array.from($event.target.selectedOptions,option=>option.value))"><option v-for="option in options" :key="option.id" :value="option.id">{{option.label}}</option></select>`,
        },
      },
    },
  });
  await flushPromises();
  return wrapper;
}
beforeEach(() => {
  helpers.getById.mockReset().mockResolvedValue({ id: "org-1", path: "MI/DNUM" });
  helpers.addSuccessMessage.mockReset();
  helpers.addErrorMessage.mockReset();
  updateActor.mockReset().mockResolvedValue({ response: { ok: false } });
  updateAll.mockReset().mockResolvedValue({ response: { ok: false } });
  findApplications.mockReset().mockResolvedValue({ response: { ok: true }, data: [{ id: "app-1", label: "Application" }] });
  deleteActor.mockReset();
  deleteAll.mockReset();
  syncMaia.mockReset();
});

describe("AdminActorActions — confirmation personnelle", () => {
  it("annonce un échec de recherche et retire la sélection de la précédente ouverture", async () => {
    const wrapper = await renderActions();
    await wrapper.get('[data-testid="admin-actor-delete-all-btn"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-testid="admin-actor-delete-all-confirm-btn"]').element).not.toBeDisabled();
    const cancel = wrapper.findAll("button").find((button) => button.text() === "Annuler");
    expect(cancel).toBeDefined();
    await cancel?.trigger("click");
    findApplications.mockResolvedValueOnce({ response: { ok: false }, error: { message: "Refus" } });
    await wrapper.get('[data-testid="admin-actor-delete-all-btn"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-testid="admin-actor-delete-all-error"]').text()).toContain(
      "Impossible de charger les applications concernées",
    );
    expect(wrapper.get('[data-testid="admin-actor-delete-all-confirm-btn"]').element).toBeDisabled();
    expect(deleteAll).not.toHaveBeenCalled();
  });

  it("garde la saisie et le focus après refus MAIA et annonce le résultat du réessai dans la fenêtre", async () => {
    syncMaia.mockResolvedValueOnce({ response: { ok: false } }).mockResolvedValueOnce({
      response: { ok: true },
      data: { firstName: "Camille", lastName: "Synchronisé", organizationId: null },
    });
    const wrapper = await renderActions();
    await wrapper.get('[data-testid="admin-actor-edit-all-btn"]').trigger("click");
    await flushPromises();
    const field = wrapper.get('[data-testid="admin-actor-all-lastname-input"]');
    await field.setValue("Brouillon");
    const button = wrapper.get<HTMLButtonElement>('[data-testid="admin-actor-all-sync-maia-btn"]');
    button.element.focus();
    await button.trigger("click");
    await flushPromises();
    expect(field.element).toHaveValue("Brouillon");
    expect(wrapper.get('[data-testid="admin-actor-all-error"]').text()).toContain("Erreur lors de la synchronisation MAIA");
    expect(button.element).toHaveFocus();
    await button.trigger("click");
    await flushPromises();
    expect(field.element).toHaveValue("Synchronisé");
    expect(wrapper.get('[data-testid="admin-actor-all-status"]').text()).toBe("Synchronisation depuis MAIA effectuée");
    expect(wrapper.get('[data-testid="admin-actor-all-error"]').text()).toBe("");
  });
  it.each([false, true])("conserve le dialogue et le focus après refus de suppression, par email = %s", async (all) => {
    let rejectRequest!: (response: { response: { ok: boolean } }) => void;
    const request = new Promise<{ response: { ok: boolean } }>((resolve) => {
      rejectRequest = resolve;
    });
    const apiDelete = all ? deleteAll : deleteActor;
    apiDelete.mockReturnValueOnce(request);
    const wrapper = await renderActions();
    await wrapper.get(`[data-testid="${all ? "admin-actor-delete-all-btn" : "admin-actor-delete-btn"}"]`).trigger("click");
    await flushPromises();
    const button = wrapper.get<HTMLButtonElement>(
      `[data-testid="${all ? "admin-actor-delete-all-confirm-btn" : "admin-actor-delete-confirm-btn"}"]`,
    );
    button.element.focus();
    await button.trigger("click");
    expect(button.element).not.toBeDisabled();
    expect(button.attributes("aria-disabled")).toBe("true");
    await button.trigger("click");
    expect(apiDelete).toHaveBeenCalledOnce();
    rejectRequest({ response: { ok: false } });
    await flushPromises();
    expect(wrapper.get(`[data-testid="${all ? "admin-actor-delete-all-error" : "admin-actor-delete-error"}"]`).text()).toContain(
      "Erreur lors de la suppression",
    );
    expect(button.element).toHaveFocus();
    expect(button.attributes("aria-disabled")).toBe("false");
    apiDelete.mockResolvedValueOnce({ response: { ok: true }, data: { count: 1 } });
    await button.trigger("click");
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(wrapper.emitted("updated")).toHaveLength(1);
  });
  it("refuse puis confirme l’acteur individuel et conserve la saisie si l’API échoue", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const wrapper = await renderActions();
    await wrapper.get('[data-testid="admin-actor-edit-btn"]').trigger("click");
    await flushPromises();
    await wrapper.get('[data-testid="actor-lastname-input"]').setValue("Nom modifié");
    await wrapper.get('[data-testid="actor-submit-btn"]').trigger("click");
    expect(updateActor).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Camille Nom modifié"));
    await wrapper.get('[data-testid="actor-submit-btn"]').trigger("click");
    await flushPromises();
    expect(updateActor).toHaveBeenCalledOnce();
    expect(wrapper.get('[data-testid="actor-form-error"]').text()).toContain("Erreur lors de la mise à jour de l'acteur");
    expect(wrapper.get('[data-testid="actor-lastname-input"]').element).toHaveValue("Nom modifié");
  });

  it("ne modifie aucun acteur par email avant accord et garde la fenêtre et les valeurs après un refus API", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const wrapper = await renderActions();
    await wrapper.get('[data-testid="admin-actor-edit-all-btn"]').trigger("click");
    await flushPromises();
    await wrapper.get('[data-testid="admin-actor-all-lastname-input"]').setValue("Nom modifié");
    await wrapper.get('[data-testid="admin-actor-save-all-btn"]').trigger("click");
    expect(updateAll).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Camille Nom modifié"));
    await wrapper.get('[data-testid="admin-actor-all-lastname-input"]').setValue("Nom après refus");
    await wrapper.get('[data-testid="admin-actor-save-all-btn"]').trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining("Camille Nom après refus"));
    expect(updateAll).toHaveBeenCalledOnce();
    expect(updateAll).toHaveBeenCalledWith({ body: expect.objectContaining({ targetEmail: actor.email, lastname: "Nom après refus" }) });
    expect(wrapper.get('[data-testid="admin-actor-all-error"]').text()).toContain("Erreur lors de la mise à jour des acteurs");
    expect(wrapper.get('[data-testid="admin-actor-all-lastname-input"]').element).toHaveValue("Nom après refus");
    expect(wrapper.find('[data-testid="admin-edit-all-actor-modal"]').exists()).toBe(true);
  });
});

it("verrouille l'édition groupée et ignore MAIA après réouverture pour un autre acteur", async () => {
  let resolveOld!: (value: unknown) => void;
  syncMaia.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveOld = resolve;
    }),
  );
  const wrapper = await renderActions();
  await wrapper.get('[data-testid="admin-actor-edit-all-btn"]').trigger("click");
  await flushPromises();
  await wrapper.get('[data-testid="admin-actor-all-sync-maia-btn"]').trigger("click");
  expect(wrapper.get('[data-testid="admin-actor-all-email-input"]').element).toBeDisabled();
  expect(wrapper.get('[data-testid="admin-actor-all-lastname-input"]').element).toBeDisabled();
  expect(wrapper.get('[data-testid="admin-actor-save-all-btn"]').element).toBeDisabled();
  for (const checkbox of wrapper.findAll('fieldset input[type="checkbox"]')) expect(checkbox.element).toBeDisabled();
  const cancel = wrapper.findAll("button").find((button) => button.text() === "Annuler")!;
  expect(cancel.element).not.toBeDisabled();
  await cancel.trigger("click");
  await wrapper.setProps({ actor: { ...actor, id: "actor-2", firstname: "Autre" } });
  await wrapper.get('[data-testid="admin-actor-edit-all-btn"]').trigger("click");
  await flushPromises();
  syncMaia.mockResolvedValueOnce({ response: { ok: true }, data: { firstName: "Nouveau", lastName: "MAIA", organizationId: null } });
  await wrapper.get('[data-testid="admin-actor-all-sync-maia-btn"]').trigger("click");
  await flushPromises();
  resolveOld({ response: { ok: true }, data: { firstName: "Ancien", lastName: "Obsolète", organizationId: null } });
  await flushPromises();
  expect(wrapper.get('[data-testid="admin-actor-all-firstname-input"]').element).toHaveValue("Nouveau");
  expect(wrapper.get('[data-testid="admin-actor-all-email-input"]').element).not.toBeDisabled();
});

type Actions = Awaited<ReturnType<typeof renderActions>>;
function control(wrapper: Actions, action: string) {
  return wrapper.get('[data-testid="admin-actor-' + action + '"]');
}

async function click(wrapper: Actions, action: string) {
  await control(wrapper, action).trigger("click");
  await flushPromises();
}

const applications = [
  { id: "app-1", label: "Première" },
  { id: "app-2", label: "Seconde" },
];

describe("AdminActorActions — gestion d’un acteur", () => {
  it("transmet une seule modification même en cas de double validation du formulaire", async () => {
    updateActor.mockResolvedValueOnce({ response: { ok: true } });
    const wrapper = await renderActions();
    await click(wrapper, "edit-btn");
    const form = wrapper.getComponent(ActorForm);
    const data = { ...form.props("initialData"), firstname: "Lou" };
    form.vm.$emit("submit", data);
    form.vm.$emit("submit", data);
    await flushPromises();
    expect(updateActor).toHaveBeenCalledOnce();
    expect(updateActor).toHaveBeenCalledWith({ path: { id: actor.id }, body: data });
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(helpers.addSuccessMessage).toHaveBeenCalledWith("Acteur mis à jour avec succès");
    expect(wrapper.emitted("updated")).toHaveLength(1);
  });

  it("omet les actions par email si les coordonnées manquent et conserve l’identifiant pour la suppression", async () => {
    const wrapper = await renderActions();
    const anonymous = { ...actor, firstname: undefined, lastname: undefined, email: undefined };
    await wrapper.setProps({ actor: anonymous });
    expect(wrapper.find('[data-testid="admin-actor-edit-all-btn"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="admin-actor-delete-all-btn"]').exists()).toBe(false);
    await click(wrapper, "edit-btn");
    expect(wrapper.getComponent(ActorForm).props("initialData")).toMatchObject({ email: "", firstname: "", lastname: "" });
    await wrapper.get(".fr-btn--close").trigger("click");
    await click(wrapper, "delete-btn");
    expect(wrapper.get('[role="dialog"]').text()).toContain(anonymous.id);
    await wrapper.setProps({ actor: { ...anonymous, email: "equipe@example.fr" } });
    expect(wrapper.get('[role="dialog"]').text()).toContain("equipe@example.fr");
    await wrapper.get(".fr-btn--close").trigger("click");
    expect(deleteActor).not.toHaveBeenCalled();
  });
});

describe("AdminActorActions — sélection des applications", () => {
  it.each(["edit-all-btn", "delete-all-btn"])("attend une seule liste et abandonne la demande devenue obsolète pour %s", async (action) => {
    let finish!: (data: unknown) => void;
    findApplications.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const wrapper = await renderActions();
    await click(wrapper, action);
    expect(control(wrapper, action).attributes("aria-busy")).toBe("true");
    await click(wrapper, "edit-all-btn");
    await click(wrapper, "delete-all-btn");
    expect(findApplications).toHaveBeenCalledOnce();
    expect(findApplications).toHaveBeenCalledWith({ query: { email: actor.email } });
    await wrapper.setProps({ actor: { ...actor, email: "autre@example.fr" } });
    finish({ response: { ok: true }, data: applications });
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(control(wrapper, action).attributes("aria-busy")).toBe("false");
    await click(wrapper, action);
    expect(findApplications).toHaveBeenLastCalledWith({ query: { email: "autre@example.fr" } });
    expect(wrapper.get('[role="dialog"]').text()).toContain("autre@example.fr");
  });

  it("empêche une modification si le serveur ne retourne pas de liste", async () => {
    findApplications.mockResolvedValueOnce({ response: { ok: true } });
    const wrapper = await renderActions();
    await click(wrapper, "edit-all-btn");
    expect(control(wrapper, "all-error").text()).toContain("Impossible de charger les applications");
    expect(control(wrapper, "save-all-btn").element).toBeDisabled();
    expect(updateAll).not.toHaveBeenCalled();
  });

  it("limite le changement de type et le retrait d’organisation à l’application sélectionnée", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    findApplications.mockResolvedValueOnce({ response: { ok: true }, data: applications });
    updateAll.mockResolvedValueOnce({ response: { ok: true }, data: { count: 1 } });
    const wrapper = await renderActions();
    await click(wrapper, "edit-all-btn");
    const apps = control(wrapper, "edit-all-apps");
    await apps.setValue([]);
    expect(control(wrapper, "save-all-btn").element).toBeDisabled();
    await apps.setValue(["app-2"]);
    await wrapper.get('input[name="replaceActorType"]').setValue(true);
    const type = wrapper.get("select:not([multiple])");
    expect(
      type
        .findAll("option")
        .map((option) => option.text())
        .slice(-2),
    ).toEqual(["Technique", "Maîtrise d’ouvrage"]);
    await type.setValue("type-2");
    await wrapper.get('input[name="replaceOrganization"]').setValue(true);
    const organization = control(wrapper, "all-organization").get("select");
    await organization.setValue("org-2");
    await organization.setValue("");
    await wrapper.get('input[name="isGroupAll"]').setValue(true);
    expect(wrapper.find('[data-testid="admin-actor-all-firstname-input"]').exists()).toBe(false);
    await control(wrapper, "all-email-input").setValue("groupe@example.fr");
    await click(wrapper, "save-all-btn");
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Acteur rattaché à une entité"));
    expect(updateAll).toHaveBeenCalledWith({
      body: {
        targetEmail: actor.email,
        email: "groupe@example.fr",
        actorTypeId: "type-2",
        organizationId: null,
        isGroup: true,
        firstname: undefined,
        lastname: undefined,
        applicationIds: ["app-2"],
      },
    });
    expect(helpers.addSuccessMessage).toHaveBeenCalledWith("1 acteur(s) mis à jour avec succès");
    expect(wrapper.emitted("updated")).toHaveLength(1);
  });

  it("préserve les types et organisations de toutes les applications et n’envoie qu’une modification", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    updateAll.mockResolvedValueOnce({ response: { ok: true } });
    const wrapper = await renderActions();
    await click(wrapper, "edit-all-btn");
    await control(wrapper, "all-firstname-input").setValue("");
    await control(wrapper, "all-lastname-input").setValue("");
    await control(wrapper, "all-email-input").setValue("");
    expect(control(wrapper, "all-sync-maia-btn").element).toBeDisabled();
    const button = control(wrapper, "save-all-btn");
    await Promise.all([button.trigger("click"), button.trigger("click")]);
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Nom : Non renseigné\nNouvel email : Non renseigné"));
    expect(updateAll).toHaveBeenCalledOnce();
    expect(updateAll).toHaveBeenCalledWith({ body: { targetEmail: actor.email, email: "", firstname: "", lastname: "", isGroup: false } });
    expect(helpers.addSuccessMessage).toHaveBeenCalledWith("0 acteur(s) mis à jour avec succès");
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });

  it("limite la suppression aux applications choisies", async () => {
    findApplications.mockResolvedValueOnce({ response: { ok: true }, data: applications });
    deleteAll.mockResolvedValueOnce({ response: { ok: true } });
    const wrapper = await renderActions();
    await click(wrapper, "delete-all-btn");
    await control(wrapper, "delete-all-apps").setValue([]);
    expect(control(wrapper, "delete-all-confirm-btn").element).toBeDisabled();
    await control(wrapper, "delete-all-apps").setValue(["app-2"]);
    await click(wrapper, "delete-all-confirm-btn");
    expect(deleteAll).toHaveBeenCalledWith({ body: { email: actor.email, applicationIds: ["app-2"] } });
    expect(helpers.addSuccessMessage).toHaveBeenCalledWith("0 acteur(s) supprimé(s) avec succès");
    expect(wrapper.emitted("updated")).toHaveLength(1);
  });

  it.each([true, false])("signale dans une notification les refus de suppression après fermeture, par email = %s", async (all) => {
    const apiDelete = all ? deleteAll : deleteActor;
    let fail!: (e: Error) => void;
    apiDelete.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    const wrapper = await renderActions();
    await click(wrapper, all ? "delete-all-btn" : "delete-btn");
    await click(wrapper, all ? "delete-all-confirm-btn" : "delete-confirm-btn");
    await wrapper.get(".fr-btn--close").trigger("click");
    fail(new Error("Requête interrompue"));
    await flushPromises();
    expect(helpers.addErrorMessage).toHaveBeenCalledWith(
      all ? "Erreur lors de la suppression des acteurs" : "Erreur lors de la suppression de l'acteur",
    );
    expect(wrapper.emitted("updated")).toBeUndefined();
  });
});

describe("AdminActorActions — synchronisation de l’organisation MAIA", () => {
  const response = { response: { ok: true }, data: { firstName: "Marie", lastName: "Martin", organizationId: "org-2" } };

  it("ne lance pas de synchronisation pendant la fermeture de la fenêtre", async () => {
    const wrapper = await renderActions();
    await click(wrapper, "edit-all-btn");
    const button = control(wrapper, "all-sync-maia-btn");
    await Promise.all([wrapper.get(".fr-btn--close").trigger("click"), button.trigger("click")]);
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(syncMaia).not.toHaveBeenCalled();
  });

  it("refuse une adresse constituée d’espaces avant tout appel à MAIA", async () => {
    const wrapper = await renderActions();
    await wrapper.setProps({ actor: { ...actor, email: "  " } });
    await click(wrapper, "edit-all-btn");
    await click(wrapper, "all-sync-maia-btn");
    expect(control(wrapper, "all-error").text()).toContain("L'email est requis pour synchroniser depuis MAIA");
    expect(syncMaia).not.toHaveBeenCalled();
  });

  it.each([{ id: "org-2", path: "Autre" }, null])(
    "synchronise le rattachement demandé, avec une fiche d’organisation %j",
    async (organization) => {
      syncMaia.mockResolvedValueOnce(response);
      helpers.getById.mockResolvedValueOnce(organization);
      const wrapper = await renderActions();
      await click(wrapper, "edit-all-btn");
      await wrapper.get('input[name="replaceOrganization"]').setValue(true);
      const button = control(wrapper, "all-sync-maia-btn");
      await Promise.all([button.trigger("click"), button.trigger("click")]);
      await flushPromises();
      expect(syncMaia).toHaveBeenCalledOnce();
      expect(syncMaia).toHaveBeenCalledWith({ path: { email: actor.email } });
      expect(helpers.getById).toHaveBeenCalledWith("org-2");
      expect(control(wrapper, "all-organization").get("select").element).toHaveValue("org-2");
      expect(control(wrapper, "all-firstname-input").element).toHaveValue("Marie");
      expect(control(wrapper, "all-lastname-input").element).toHaveValue("Martin");
      expect(control(wrapper, "all-status").text()).toBe("Synchronisation depuis MAIA effectuée");
    },
  );

  it("conserve l’organisation choisie si MAIA ne propose pas de rattachement", async () => {
    syncMaia.mockResolvedValueOnce({ ...response, data: { ...response.data, organizationId: null } });
    const wrapper = await renderActions();
    await click(wrapper, "edit-all-btn");
    await wrapper.get('input[name="replaceOrganization"]').setValue(true);
    await click(wrapper, "all-sync-maia-btn");
    expect(helpers.getById).not.toHaveBeenCalled();
    expect(control(wrapper, "all-organization").get("select").element).toHaveValue(actor.organizationId);
    expect(control(wrapper, "all-firstname-input").element).toHaveValue("Marie");
  });

  it.each([true, false])("ignore les réponses tardives après fermeture, succès du chargement d’organisation = %s", async (success) => {
    let finish!: () => void;
    syncMaia.mockResolvedValueOnce(response);
    helpers.getById.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        finish = () => (success ? resolve({ id: "org-2", path: "Autre" }) : reject(new Error("Organisation indisponible")));
      }),
    );
    const wrapper = await renderActions();
    await click(wrapper, "edit-all-btn");
    await wrapper.get('input[name="replaceOrganization"]').setValue(true);
    await click(wrapper, "all-sync-maia-btn");
    expect(helpers.getById).toHaveBeenCalledWith("org-2");
    expect(control(wrapper, "save-all-btn").element).toBeDisabled();
    await wrapper.get(".fr-btn--close").trigger("click");
    await wrapper.setProps({ actor: { ...actor, id: "actor-2", firstname: "Lou" } });
    await click(wrapper, "edit-all-btn");
    finish();
    await flushPromises();
    expect(control(wrapper, "all-error").text()).toBe("");
    expect(control(wrapper, "all-status").text()).toBe("");
    expect(control(wrapper, "all-firstname-input").element).toHaveValue("Lou");
    expect(control(wrapper, "save-all-btn").element).not.toBeDisabled();
    expect(helpers.addErrorMessage).not.toHaveBeenCalled();
  });
});
