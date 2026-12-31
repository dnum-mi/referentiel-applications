import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type { ActorTypeDto, CreateActorDto } from "@/client/types.gen";
import ActorForm from "./ActorForm.vue";

const { syncMaia, getOrganization, addErrorMessage, addSuccessMessage } = vi.hoisted(() => ({
  syncMaia: vi.fn(),
  getOrganization: vi.fn(),
  addErrorMessage: vi.fn(),
  addSuccessMessage: vi.fn(),
}));
vi.mock("@/api/index.js", () => ({
  default: { userControllerSyncOrganizationFromMaiaByEmail: syncMaia },
}));
vi.mock("@/stores/organizationStore", () => ({
  useOrganizationStore: () => ({ getById: getOrganization }),
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage, addSuccessMessage }) }));
enableAutoUnmount(afterEach);
beforeEach(() => {
  syncMaia.mockReset();
  getOrganization.mockReset().mockResolvedValue({ id: "org-1", path: "MI/DNUM" });
  addErrorMessage.mockReset();
  addSuccessMessage.mockReset();
});
afterEach(() => vi.restoreAllMocks());

const actorTypes: ActorTypeDto[] = [{ id: "type-1", code: "MOA", label: "Maîtrise d’ouvrage", roleTypeId: null, isDefault: false }];
const initialData: CreateActorDto = {
  actorTypeId: "type-1",
  organizationId: "org-1",
  email: "camille@example.test",
  firstname: "Camille",
  lastname: "Initial",
};

async function renderForm(editing = true) {
  const wrapper = mount(ActorForm, {
    attachTo: document.body,
    props: {
      application: {
        id: "app-1",
        label: "Application",
        logo: null,
        shortName: null,
        description: "Description",
        targetPopulations: [],
        purposes: [],
        quality: null,
      },
      actorTypes,
      ...(editing ? { initialData } : {}),
    },
    global: {
      stubs: {
        OrganizationSearchSelect: {
          name: "OrganizationSearchSelect",
          props: ["modelValue", "initialOrganization"],
          emits: ["update:modelValue"],
          template:
            '<label>Organisation<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option value="">Sélectionner</option><option value="org-1">MI/DNUM</option></select></label>',
        },
      },
    },
  });
  await flushPromises();
  return wrapper;
}

describe("ActorForm — confirmation des modifications personnelles", () => {
  it("annule l’envoi si la confirmation est refusée, conserve la saisie puis confirme les valeurs courantes", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const wrapper = await renderForm();
    await wrapper.get('[data-testid="actor-lastname-input"]').setValue("Après modification");
    await wrapper.get('[data-testid="actor-submit-btn"]').trigger("click");
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Camille Après modification"));
    expect(wrapper.emitted("submit")).toBeUndefined();
    expect(wrapper.get('[data-testid="actor-lastname-input"]').element).toHaveValue("Après modification");

    await wrapper.get('[data-testid="actor-lastname-input"]').setValue("Après refus");
    await wrapper.get('[data-testid="actor-submit-btn"]').trigger("click");
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining("Camille Après refus"));
    expect(wrapper.emitted("submit")).toEqual([[expect.objectContaining({ lastname: "Après refus", email: initialData.email })]]);
  });

  it("conserve l’annulation du formulaire sans confirmer ni envoyer", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const wrapper = await renderForm();
    await wrapper.get('[data-testid="actor-cancel-btn"]').trigger("click");
    expect(wrapper.emitted("cancel")).toHaveLength(1);
    expect(wrapper.emitted("submit")).toBeUndefined();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("envoie une création ordinaire sans ajouter de confirmation de modification", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const wrapper = await renderForm(false);
    await wrapper.get('[data-testid="actor-type-select"]').setValue("type-1");
    await wrapper.get("select:not([data-testid])").setValue("org-1");
    await wrapper.get('[data-testid="actor-email-input"]').setValue("nouvel-acteur@example.test");
    await wrapper.get('[data-testid="actor-submit-btn"]').trigger("click");
    expect(wrapper.emitted("submit")).toHaveLength(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("complète depuis MAIA puis soumet un acteur avec une adresse externe", async () => {
    const email = "camille@finances.example.test";
    syncMaia.mockResolvedValueOnce({
      response: { ok: true },
      data: { firstName: "Camille", lastName: "Martin", organizationId: "org-1" },
    });
    const wrapper = await renderForm(false);
    await wrapper.get('[data-testid="actor-type-select"]').setValue("type-1");
    await wrapper.get('[data-testid="actor-email-input"]').setValue(email);
    expect(wrapper.get('[data-testid="actor-submit-btn"]').element).toBeDisabled();

    await wrapper.get('[data-testid="admin-user-sync-maia-btn"]').trigger("click");
    await flushPromises();

    expect(syncMaia).toHaveBeenCalledExactlyOnceWith({ path: { email } });
    expect(wrapper.get('[data-testid="actor-email-input"]').element).toHaveValue(email);
    expect(wrapper.get('[data-testid="actor-firstname-input"]').element).toHaveValue("Camille");
    expect(wrapper.get('[data-testid="actor-lastname-input"]').element).toHaveValue("Martin");
    expect(wrapper.get("select:not([data-testid])").element).toHaveValue("org-1");
    expect(wrapper.get('[data-testid="actor-submit-btn"]').element).not.toBeDisabled();

    await wrapper.get('[data-testid="actor-submit-btn"]').trigger("click");
    expect(wrapper.emitted("submit")).toEqual([
      [
        {
          actorTypeId: "type-1",
          applicationId: "app-1",
          isGroup: false,
          email,
          firstname: "Camille",
          lastname: "Martin",
          organizationId: "org-1",
        },
      ],
    ]);
  });
});

function pendingResponse<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it("verrouille tous les contrôles jusqu'au chargement de l'organisation, sans bloquer Annuler", async () => {
  const wrapper = await renderForm();
  const maia = pendingResponse<unknown>();
  const org = pendingResponse<unknown>();
  syncMaia.mockReturnValueOnce(maia.promise);
  getOrganization.mockReturnValueOnce(org.promise);
  await wrapper.get('[data-testid="admin-user-sync-maia-btn"]').trigger("click");
  for (const control of wrapper.findAll("fieldset input, fieldset select, fieldset button")) expect(control.element).toBeDisabled();
  expect(wrapper.get('[data-testid="actor-submit-btn"]').element).toBeDisabled();
  expect(wrapper.get('[data-testid="actor-cancel-btn"]').element).not.toBeDisabled();
  await wrapper.get("form").trigger("submit");
  expect(wrapper.emitted("submit")).toBeUndefined();
  maia.resolve({ response: { ok: true }, data: { firstName: "MAIA", lastName: "MAIA", organizationId: "org-2" } });
  await flushPromises();
  expect(wrapper.get('[data-testid="actor-email-input"]').element).toBeDisabled();
  org.resolve({ id: "org-2", path: "MAIA" });
  await flushPromises();
  expect(wrapper.get('[data-testid="actor-firstname-input"]').element).toHaveValue("MAIA");
  expect(wrapper.get('[data-testid="actor-email-input"]').element).not.toBeDisabled();
});

it("ignore les réponses inversées après fermeture et réouverture pour un autre acteur au même email", async () => {
  const wrapper = await renderForm();
  const old = pendingResponse<unknown>();
  const current = pendingResponse<unknown>();
  syncMaia.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  await wrapper.get('[data-testid="admin-user-sync-maia-btn"]').trigger("click");
  await wrapper.setProps({ opened: false });
  await wrapper.setProps({ initialData: { ...initialData, firstname: "Autre" }, opened: true });
  await wrapper.get('[data-testid="admin-user-sync-maia-btn"]').trigger("click");
  current.resolve({ response: { ok: true }, data: { firstName: "Nouveau", lastName: "MAIA", organizationId: null } });
  await flushPromises();
  old.resolve({ response: { ok: true }, data: { firstName: "Ancien", lastName: "Obsolète", organizationId: "old-org" } });
  await flushPromises();
  expect(wrapper.get('[data-testid="actor-firstname-input"]').element).toHaveValue("Nouveau");
  expect(getOrganization).not.toHaveBeenCalledWith("old-org");
  expect(wrapper.get('[data-testid="actor-email-input"]').element).not.toBeDisabled();
});

it("ignore le chargement initial d'organisation d'un ancien acteur", async () => {
  const wrapper = await renderForm();
  const old = pendingResponse<unknown>();
  getOrganization.mockReturnValueOnce(old.promise);
  await wrapper.setProps({ initialData: { ...initialData, organizationId: "old-org" } });
  await wrapper.setProps({ initialData: { ...initialData, organizationId: "org-1" } });
  await flushPromises();
  old.resolve({ id: "old-org", path: "Ancienne" });
  await flushPromises();
  expect(wrapper.findComponent({ name: "OrganizationSearchSelect" }).props("initialOrganization")).toEqual({
    id: "org-1",
    path: "MI/DNUM",
  });
});

it("affiche le message d'indisponibilité MAIA sur une erreur 503 et préserve le nom saisi en cas d'absence MAIA (#3488)", async () => {
  const wrapper = await renderForm();
  syncMaia.mockResolvedValueOnce({
    response: { ok: false, status: 503 },
    error: { code: "MAIA_HTTP_ERROR", statusCode: 503 },
  });
  await wrapper.get('[data-testid="admin-user-sync-maia-btn"]').trigger("click");
  await flushPromises();

  expect(addErrorMessage).toHaveBeenCalledWith("Le service MAIA a renvoyé une erreur HTTP.");
  expect(wrapper.get('[data-testid="actor-firstname-input"]').element).toHaveValue("Camille");
  expect(wrapper.get('[data-testid="actor-lastname-input"]').element).toHaveValue("Initial");

  syncMaia.mockResolvedValueOnce({
    response: { ok: true, status: 200 },
    data: { organizationId: null, organizationPath: null, firstName: "", lastName: "", fullName: "" },
  });
  await wrapper.get('[data-testid="admin-user-sync-maia-btn"]').trigger("click");
  await flushPromises();

  expect(addErrorMessage).toHaveBeenLastCalledWith("Aucune personne trouvée dans MAIA pour cet email.");
  expect(wrapper.get('[data-testid="actor-firstname-input"]').element).toHaveValue("Camille");
  expect(wrapper.get('[data-testid="actor-lastname-input"]').element).toHaveValue("Initial");
});

it("trie les types actualisés et permet de remplacer un contact par un groupe sans coordonnées nominatives", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const wrapper = await renderForm();
  await wrapper.setProps({
    actorTypes: [...actorTypes, { id: "type-2", code: "ADM", label: "Administration", isDefault: false, roleTypeId: null }],
  });
  const options = wrapper.findAll('[data-testid="actor-type-select"] option').map((option) => option.text());
  expect(options.slice(-2)).toEqual(["Administration", "Maîtrise d’ouvrage"]);
  await wrapper.get('[data-testid="actor-firstname-input"]').setValue("Autre");
  await wrapper.get('[data-testid="actor-email-input"]').setValue("");
  await wrapper.get('input[type="checkbox"]').setValue(true);
  expect(wrapper.find('[data-testid="actor-firstname-input"]').exists()).toBe(false);
  const organization = wrapper.get("select:not([data-testid])");
  await organization.setValue("");
  expect(wrapper.get('[data-testid="actor-submit-btn"]').element).toBeDisabled();
  await organization.setValue("org-1");
  await wrapper.get("form").trigger("submit");
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Nom : Non renseigné\nEmail : Non renseigné"));
  expect(wrapper.emitted("submit")).toEqual([
    [expect.objectContaining({ firstname: null, lastname: null, email: "", isGroup: true, organizationId: "org-1" })],
  ]);
});

it("ignore les clics d’une fenêtre fermée et contrôle l’adresse avant la requête MAIA", async () => {
  const wrapper = await renderForm();
  const button = wrapper.get<HTMLButtonElement>('[data-testid="admin-user-sync-maia-btn"]');
  await wrapper.setProps({ opened: false });
  button.element.click();
  expect(addErrorMessage).not.toHaveBeenCalled();
  await wrapper.setProps({ opened: true });
  const input = wrapper.get<HTMLInputElement>('[data-testid="actor-email-input"]');
  input.element.value = "";
  input.element.dispatchEvent(new Event("input", { bubbles: true }));
  button.element.click();
  await flushPromises();
  expect(syncMaia).not.toHaveBeenCalled();
  expect(addErrorMessage).toHaveBeenCalledWith("L'email est requis pour synchroniser depuis MAIA");
});

it("déduplique la synchronisation et conserve l’identifiant même si l’organisation n’est pas encore chargée", async () => {
  const wrapper = await renderForm();
  syncMaia.mockResolvedValueOnce({ response: { ok: true }, data: { organizationId: "org-2" } });
  getOrganization.mockResolvedValueOnce(undefined);
  const button = wrapper.get<HTMLButtonElement>('[data-testid="admin-user-sync-maia-btn"]');
  button.element.click();
  button.element.click();
  await flushPromises();
  expect(syncMaia).toHaveBeenCalledOnce();
  const selection = wrapper.getComponent({ name: "OrganizationSearchSelect" });
  expect(selection.props("initialOrganization")).toBeNull();
  expect(selection.props("modelValue")).toBe("org-2");
  expect(addSuccessMessage).toHaveBeenCalledOnce();
});

it.each(["résolution", "rejet"])("ignore la %s d’une organisation MAIA d’un précédent acteur", async (type) => {
  const wrapper = await renderForm();
  syncMaia.mockResolvedValueOnce({ response: { ok: true }, data: { organizationId: "org-2", firstName: "Ancien" } });
  const pending = Promise.withResolvers<unknown>();
  getOrganization.mockReturnValueOnce(pending.promise);
  await wrapper.get('[data-testid="admin-user-sync-maia-btn"]').trigger("click");
  await flushPromises();
  expect(getOrganization).toHaveBeenCalledWith("org-2");
  await wrapper.setProps({ initialData: { ...initialData, firstname: "Nouveau" } });
  if (type === "rejet") pending.reject(new Error("réseau"));
  else pending.resolve({ id: "org-2" });
  await flushPromises();
  expect(wrapper.get('[data-testid="actor-firstname-input"]').element).toHaveValue("Nouveau");
  expect(wrapper.getComponent({ name: "OrganizationSearchSelect" }).props("modelValue")).toBe("org-1");
  expect(addErrorMessage).not.toHaveBeenCalled();
  expect(addSuccessMessage).not.toHaveBeenCalled();
});

it("tolère un échec du chargement initial et distingue une adresse inconnue d’une erreur réseau", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = new Error("réseau");
  getOrganization.mockRejectedValueOnce(error);
  const wrapper = await renderForm();
  expect(logged).toHaveBeenCalledWith("Error loading initial organization:", error);
  expect(wrapper.getComponent({ name: "OrganizationSearchSelect" }).props("initialOrganization")).toBeNull();
  syncMaia.mockResolvedValueOnce({ response: { ok: false, status: 404 } }).mockRejectedValueOnce(error);
  const button = wrapper.get('[data-testid="admin-user-sync-maia-btn"]');
  await button.trigger("click");
  await flushPromises();
  expect(addErrorMessage).toHaveBeenLastCalledWith("Erreur lors de la synchronisation MAIA (email non trouvé)");
  await button.trigger("click");
  await flushPromises();
  expect(addErrorMessage).toHaveBeenLastCalledWith("Erreur lors de la synchronisation MAIA");
  expect(button.element).toBeEnabled();
});

it("rend l’erreur, puis annonce l’enregistrement en cours sans émettre une seconde soumission", async () => {
  const wrapper = await renderForm();
  await wrapper.setProps({ errorMessage: "Enregistrement refusé" });
  expect(wrapper.get('[role="alert"]').text()).toBe("Enregistrement refusé");
  await wrapper.setProps({ errorMessage: "", isSubmitting: true });
  expect(wrapper.get('[role="alert"]').text()).toBe("");
  const button = wrapper.get('[data-testid="actor-submit-btn"]');
  expect(button.element).toBeDisabled();
  expect(button.attributes("aria-busy")).toBe("true");
  expect(button.find('[data-testid="actor-submit-loading"]').exists()).toBe(true);
  await wrapper.get("form").trigger("submit");
  expect(wrapper.emitted("submit")).toBeUndefined();
});
