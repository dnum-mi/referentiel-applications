import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { flushPromises } from "@vue/test-utils";
import type { OrganizationDto } from "@/client/types.gen";
import OrganizationActions from "./OrganizationActions.vue";

const { findScopedAdminsMock, deleteMock, addSuccessMessage, addErrorMessage } = vi.hoisted(() => ({
  findScopedAdminsMock: vi.fn(),
  deleteMock: vi.fn(),
  addSuccessMessage: vi.fn(),
  addErrorMessage: vi.fn(),
}));

const editApi = vi.hoisted(() => ({
  businessDivisionControllerFindAll: vi.fn(),
  organizationMaiaReferencesControllerFindAll: vi.fn(),
  organizationMaiaReferencesControllerCreate: vi.fn(),
  organizationMaiaReferencesControllerRemove: vi.fn(),
  organizationsControllerCreate: vi.fn(),
  organizationsControllerUpdate: vi.fn(),
}));
const ok = { response: { ok: true } };
const refused = { response: { ok: false } };
const reference = { id: "ref-1", maiaRef: "MI/DNUM/SD", organizationId: "org-1" };
const complete = { ...organizationFixture(), businessDivisionId: "division", sigle: "DNUM", url: "https://example.fr" };
function organizationFixture(): OrganizationDto {
  return { id: "org-1", path: "MI/DNUM", businessDivisionId: null, parentId: null, url: null, sigle: null };
}
beforeEach(() => {
  for (const mock of Object.values(editApi)) mock.mockReset().mockResolvedValue(ok);
  editApi.businessDivisionControllerFindAll.mockResolvedValue({ ...ok, data: { results: [{ id: "division", label: "Direction" }] } });
  editApi.organizationMaiaReferencesControllerFindAll.mockResolvedValue({ ...ok, data: { results: [] } });
  findScopedAdminsMock.mockReset().mockResolvedValue({ ...ok, data: [] });
  deleteMock.mockReset().mockResolvedValue(ok);
});
vi.mock("@/api", () => ({
  default: {
    ...editApi,
    organizationsControllerFindScopedAdmins: findScopedAdminsMock,
    organizationsControllerDelete: deleteMock,
  },
}));
vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => ({ addSuccessMessage, addErrorMessage }),
}));

const organization = organizationFixture();

function renderActions(current: OrganizationDto | null = organization) {
  return render(OrganizationActions, {
    props: { organization: current ?? undefined },
    global: {
      stubs: {
        DsfrModal: {
          props: { opened: Boolean },
          emits: ["close"],
          template: `<div v-if="opened" role="dialog"><button @click="$emit('close')">Fermer</button><slot /><slot name="footer" /></div>`,
        },
      },
    },
  });
}

const openDeleteModal = () => fireEvent.click(screen.getByTestId("admin-organization-delete-btn"));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("organizationActions — suppression", () => {
  it("exige la réaffectation des périmètres avant la suppression", async () => {
    findScopedAdminsMock.mockResolvedValue({
      response: { ok: true, status: 200 },
      data: [
        { id: "u-1", email: "alice@interieur.gouv.fr" },
        { id: "u-2", email: "bob@interieur.gouv.fr" },
      ],
    });
    renderActions();

    await openDeleteModal();

    await waitFor(() => expect(screen.getByTestId("organization-delete-scoped-admins-alert")).toBeInTheDocument());
    expect(findScopedAdminsMock).toHaveBeenCalledExactlyOnceWith({ path: { id: "org-1" } });
    expect(screen.getByText(/Réaffectez leur périmètre à une autre organisation/)).toBeInTheDocument();
    expect(screen.getByTestId("admin-delete-confirm-btn")).toBeDisabled();
    expect(deleteMock).not.toHaveBeenCalled();
    expect(screen.getAllByTestId("organization-delete-scoped-admin-item").map((item) => item.textContent?.trim())).toEqual([
      "alice@interieur.gouv.fr",
      "bob@interieur.gouv.fr",
    ]);
  });

  it("n'affiche pas d'avertissement quand aucun admin n'a l'organisation pour périmètre", async () => {
    findScopedAdminsMock.mockResolvedValue({ response: { ok: true, status: 200 }, data: [] });
    renderActions();

    await openDeleteModal();

    await waitFor(() => expect(screen.getByTestId("organization-delete-alert")).toBeInTheDocument());
    expect(screen.getByTestId("admin-delete-confirm-btn")).toHaveAccessibleName("Supprimer l’organisation");
    expect(screen.queryByTestId("organization-delete-scoped-admins-alert")).not.toBeInTheDocument();
  });

  it.each([
    { failure: "HTTP 403", response: { ok: false, status: 403 }, error: undefined },
    { failure: "réseau sans réponse", response: undefined, error: new TypeError("Failed to fetch") },
    { failure: "décodage après HTTP 200", response: { ok: true, status: 200 }, error: new SyntaxError("Invalid JSON") },
  ])("n'ouvre pas la modale après un échec $failure", async ({ response, error }) => {
    findScopedAdminsMock.mockResolvedValue({ response, error });
    renderActions();

    await openDeleteModal();

    await waitFor(() =>
      expect(addErrorMessage).toHaveBeenCalledWith("Erreur lors de la récupération des administrateurs de l'organisation"),
    );
    expect(screen.queryByTestId("organization-delete-alert")).not.toBeInTheDocument();
  });

  it("affiche un message dédié quand la suppression est refusée (403)", async () => {
    findScopedAdminsMock.mockResolvedValue({ response: { ok: true, status: 200 }, data: [] });
    deleteMock.mockResolvedValue({ response: { ok: false, status: 403 } });
    renderActions();

    await openDeleteModal();
    await fireEvent.click(await screen.findByTestId("admin-delete-confirm-btn"));

    await waitFor(() => expect(addErrorMessage).toHaveBeenCalledWith("Seul un administrateur global peut supprimer une organisation"));
  });

  it("relaie le refus 409 quand un périmètre est utilisé sans administrateur listé", async () => {
    const message = "Cette organisation définit le périmètre d'utilisateurs : réaffectez leur périmètre avant de la supprimer.";
    findScopedAdminsMock.mockResolvedValue({ response: { ok: true, status: 200 }, data: [] });
    deleteMock.mockResolvedValue({
      response: { ok: false, status: 409 },
      error: { code: "ORGANIZATION_SCOPE_IN_USE", message: "Reassign the users scoped to this organization before deleting it." },
    });
    renderActions();

    await openDeleteModal();
    await fireEvent.click(await screen.findByTestId("admin-delete-confirm-btn"));

    await waitFor(() => expect(addErrorMessage).toHaveBeenCalledWith(message));
    expect(addSuccessMessage).not.toHaveBeenCalled();
    expect(screen.getByTestId("organization-delete-alert")).toBeInTheDocument();
  });

  it("conserve la modale et signale une suppression sans réponse HTTP", async () => {
    findScopedAdminsMock.mockResolvedValue({ response: { ok: true, status: 200 }, data: [] });
    deleteMock.mockResolvedValue({ error: new TypeError("Failed to fetch") });
    renderActions();

    await openDeleteModal();
    await fireEvent.click(await screen.findByTestId("admin-delete-confirm-btn"));

    await waitFor(() => expect(addErrorMessage).toHaveBeenCalledWith("Erreur lors de la suppression de l'organisation"));
    expect(addSuccessMessage).not.toHaveBeenCalled();
    expect(screen.getByTestId("organization-delete-alert")).toBeInTheDocument();
  });
});

async function openForm(current: OrganizationDto | null = organization) {
  const result = renderActions(current);
  await fireEvent.click(screen.getByTestId(current ? "admin-organization-edit-btn" : "admin-create-organization-btn"));
  await flushPromises();
  return result;
}
const submitForm = () => fireEvent.click(screen.getByTestId("admin-save-organization-btn"));
const addReference = () => fireEvent.click(screen.getByTestId("organization-maia-reference-add-btn"));

it("crée une organisation et la rattache à la direction choisie", async () => {
  const { emitted } = await openForm(null);
  expect(screen.getByTestId("admin-create-organization-modal")).toBeVisible();
  expect(screen.queryByTestId("organization-maia-reference-input")).toBeNull();
  expect(editApi.organizationMaiaReferencesControllerFindAll).not.toHaveBeenCalled();
  await fireEvent.update(screen.getByTestId("organization-path"), complete.path);
  await fireEvent.update(screen.getByTestId("organization-sigle"), complete.sigle);
  await fireEvent.update(screen.getByTestId("organization-url"), complete.url);
  await fireEvent.update(screen.getByRole("combobox"), "division");
  await submitForm();
  await flushPromises();
  expect(editApi.organizationsControllerCreate).toHaveBeenCalledWith({
    body: { path: complete.path, sigle: complete.sigle, url: complete.url, businessDivisionId: "division" },
  });
  expect(addSuccessMessage).toHaveBeenCalledWith("Organisation créée avec succès");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(emitted().fetchOrganizations).toEqual([[]]);
});

it("conserve le brouillon en cas de refus puis permet de détacher la direction", async () => {
  editApi.organizationsControllerUpdate.mockResolvedValueOnce(refused);
  const { emitted } = await openForm(complete);
  expect(screen.getByTestId("organization-path")).toHaveValue(complete.path);
  expect(screen.getByRole("combobox")).toHaveValue("division");
  await fireEvent.update(screen.getByRole("combobox"), "");
  await fireEvent.update(screen.getByTestId("organization-sigle"), "");
  await fireEvent.update(screen.getByTestId("organization-url"), "");
  await submitForm();
  await flushPromises();
  expect(screen.getByText("Erreur lors de la sauvegarde de l'organisation")).toBeVisible();
  expect(screen.getByRole("combobox")).toHaveValue("");
  expect(emitted().fetchOrganizations).toBeUndefined();
  await submitForm();
  await flushPromises();
  expect(editApi.organizationsControllerUpdate).toHaveBeenLastCalledWith({
    path: { id: "org-1" },
    body: { path: complete.path, sigle: undefined, url: undefined, businessDivisionId: null },
  });
  expect(addSuccessMessage).toHaveBeenCalledWith("Organisation mise à jour avec succès");
  expect(emitted().fetchOrganizations).toEqual([[]]);
});

it("réinitialise les champs à chaque ouverture et accepte la fermeture sans sauvegarde", async () => {
  await openForm();
  const path = screen.getByTestId("organization-path");
  await fireEvent.update(path, "Autre");
  await fireEvent.update(screen.getByTestId("organization-maia-reference-input"), "Brouillon");
  await fireEvent.click(screen.getByTestId("admin-cancel-btn"));
  expect(screen.queryByRole("dialog")).toBeNull();
  await fireEvent.click(screen.getByTestId("admin-organization-edit-btn"));
  await flushPromises();
  expect(screen.getByTestId("organization-path")).toHaveValue(organization.path);
  expect(screen.getByTestId("organization-maia-reference-input")).toHaveValue("");
  await fireEvent.click(screen.getByText("Fermer"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(editApi.organizationsControllerUpdate).not.toHaveBeenCalled();
});

it("signale un doublon MAIA et un refus puis actualise les références après ajout", async () => {
  const { emitted } = await openForm();
  const field = screen.getByTestId("organization-maia-reference-input");
  const add = screen.getByTestId("organization-maia-reference-add-btn");
  expect(screen.getByText("Aucune référence MAIA.")).toBeVisible();
  await fireEvent.update(field, "   ");
  expect(add).toBeDisabled();
  editApi.organizationMaiaReferencesControllerCreate
    .mockResolvedValueOnce({ response: { ok: false, status: 409 } })
    .mockResolvedValueOnce(refused);
  await fireEvent.update(field, " MI/DNUM/SD ");
  await addReference();
  await flushPromises();
  expect(screen.getByText("Cette référence MAIA existe déjà")).toBeVisible();
  await addReference();
  await flushPromises();
  expect(screen.getByText("Erreur lors de l'ajout de la référence MAIA")).toBeVisible();
  expect(emitted().fetchOrganizations).toBeUndefined();
  editApi.organizationMaiaReferencesControllerFindAll.mockResolvedValueOnce({ ...ok, data: { results: [reference] } });
  await addReference();
  await flushPromises();
  expect(editApi.organizationMaiaReferencesControllerCreate).toHaveBeenLastCalledWith({
    body: { organizationId: "org-1", maiaRef: "MI/DNUM/SD" },
  });
  expect(field).toHaveValue("");
  expect(screen.getByText(reference.maiaRef)).toBeVisible();
  expect(addSuccessMessage).toHaveBeenCalledWith("Référence MAIA ajoutée avec succès");
  expect(emitted().fetchOrganizations).toEqual([[]]);
});

it("n’efface la référence MAIA qu’après succès et recharge la liste", async () => {
  editApi.organizationMaiaReferencesControllerFindAll.mockResolvedValueOnce({ ...ok, data: { results: [reference] } });
  editApi.organizationMaiaReferencesControllerRemove.mockResolvedValueOnce(refused);
  const { emitted } = await openForm();
  const remove = screen.getByTestId("organization-maia-reference-delete-btn");
  await fireEvent.click(remove);
  await flushPromises();
  expect(addErrorMessage).toHaveBeenCalledWith("Erreur lors de la suppression de la référence MAIA");
  expect(screen.getByText(reference.maiaRef)).toBeVisible();
  await fireEvent.click(remove);
  await flushPromises();
  expect(editApi.organizationMaiaReferencesControllerRemove).toHaveBeenLastCalledWith({ path: { id: reference.id } });
  expect(screen.getByText("Aucune référence MAIA.")).toBeVisible();
  expect(addSuccessMessage).toHaveBeenCalledWith("Référence MAIA supprimée avec succès");
  expect(emitted().fetchOrganizations).toEqual([[]]);
});

it("annule une suppression puis exige une confirmation avant d’actualiser la liste", async () => {
  const { emitted } = renderActions();
  await openDeleteModal();
  await fireEvent.click(await screen.findByTestId("admin-delete-cancel-btn"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(deleteMock).not.toHaveBeenCalled();
  await openDeleteModal();
  await fireEvent.click(await screen.findByTestId("admin-delete-confirm-btn"));
  await flushPromises();
  expect(deleteMock).toHaveBeenCalledWith({ path: { id: organization.id } });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(addSuccessMessage).toHaveBeenCalledWith("Organisation supprimée avec succès");
  expect(emitted().fetchOrganizations).toEqual([[]]);
});

it("garde la confirmation si des organisations filles empêchent la suppression", async () => {
  deleteMock.mockResolvedValueOnce({ response: { ok: false, status: 409 } });
  renderActions();
  await openDeleteModal();
  await fireEvent.click(await screen.findByTestId("admin-delete-confirm-btn"));
  await flushPromises();
  expect(addErrorMessage).toHaveBeenCalledWith(expect.stringContaining("organisations filles"));
  await fireEvent.click(screen.getByText("Fermer"));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each([ok, refused])(
  "ne reprend pas les références et directions d’une précédente ouverture après une réponse invalide",
  async (response) => {
    editApi.organizationMaiaReferencesControllerFindAll
      .mockResolvedValueOnce({ ...ok, data: { results: [reference] } })
      .mockResolvedValueOnce(response);
    editApi.businessDivisionControllerFindAll
      .mockResolvedValueOnce({ ...ok, data: { results: [{ id: "division", label: "Direction" }] } })
      .mockResolvedValueOnce(response);
    await openForm();
    expect(screen.getByText(reference.maiaRef)).toBeVisible();
    expect(screen.getByRole("option", { name: "Direction" })).toBeInTheDocument();
    await fireEvent.click(screen.getByText("Fermer"));
    await fireEvent.click(screen.getByTestId("admin-organization-edit-btn"));
    await flushPromises();
    expect(screen.queryByText(reference.maiaRef)).toBeNull();
    expect(screen.queryByRole("option", { name: "Direction" })).toBeNull();
    expect(addErrorMessage).toHaveBeenCalledWith("Erreur lors du chargement des directions métier");
    expect(addErrorMessage).toHaveBeenCalledWith("Erreur lors du chargement des références MAIA");
  },
);

it("évite le double ajout d’une référence MAIA avant le prochain rendu", async () => {
  await openForm();
  await fireEvent.update(screen.getByTestId("organization-maia-reference-input"), reference.maiaRef);
  await Promise.all([addReference(), addReference()]);
  await flushPromises();
  expect(editApi.organizationMaiaReferencesControllerCreate).toHaveBeenCalledOnce();
});

it("abandonne une confirmation si l'organisation n'est plus sélectionnée", async () => {
  const { rerender } = renderActions();
  await openDeleteModal();
  const confirm = await screen.findByTestId("admin-delete-confirm-btn");
  await rerender({ organization: undefined });
  await fireEvent.click(confirm);
  expect(deleteMock).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
});
