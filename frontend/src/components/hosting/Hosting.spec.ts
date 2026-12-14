import { nextTick } from "vue";
import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { flushPromises } from "@vue/test-utils";
import type { HostingOptionDto, HostingDto } from "@/client/types.gen";
import HostingList from "./HostingList.vue";
import HostingModal from "./HostingModal.vue";

const mocks = vi.hoisted(() => ({
  getAllHostingOptions: vi.fn(),
  createHosting: vi.fn(),
  updateHosting: vi.fn(),
  addErrorMessage: vi.fn(),
}));
vi.mock("@/stores/hostingStore", () => ({ useHostingStore: () => mocks }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => mocks }));

const option: HostingOptionDto = { id: "option", provider: "Opérateur", platform: "Plateforme", site: "Site" };
const fullOption: HostingOptionDto = { ...option, id: "complet", building: "Bâtiment", room: "Salle" };
const hosting: HostingDto = {
  id: "h1",
  applicationId: "app",
  hostingOptionId: "option",
  hostingOption: option,
  label: "Principal",
  isActive: true,
};
const modal = {
  props: ["title"],
  emits: ["close"],
  template: '<section><h2>{{title}}</h2><button class="fr-btn--close" @click="$emit(\'close\')">Fermer</button><slot/></section>',
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getAllHostingOptions.mockResolvedValue([option, fullOption]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function open(initialHosting?: HostingDto, errorMessage = "") {
  return render(HostingModal, {
    props: { applicationId: "app", initialHosting, errorMessage },
    global: { stubs: { DsfrModal: modal } },
  });
}

it("attend le chargement, exige un choix exact et crée un hébergement avec son statut", async () => {
  const { emitted } = open();
  await nextTick();
  expect(screen.getByTestId("hosting-options-loading")).toBeVisible();
  expect(screen.getByTestId("hosting-submit-btn")).toBeDisabled();
  await flushPromises();
  expect(screen.getByRole("button", { name: "Fermer" })).toHaveFocus();
  expect(screen.getByTestId("hosting-option-complet")).toHaveTextContent("Opérateur - Plateforme - Site - Bâtiment - Salle");
  const field = screen.getByTestId("hosting-option-search-input");
  await fireEvent.update(field, "Inconnu");
  await fireEvent.submit(screen.getByTestId("hosting-form"));
  expect(screen.getByText(/Veuillez compléter le champ/)).toBeVisible();
  expect(mocks.createHosting).not.toHaveBeenCalled();
  await fireEvent.update(field, "Opérateur - Plateforme - Site - Bâtiment - Salle");
  await fireEvent.update(screen.getByLabelText("Label"), "Annexe");
  const status = screen.getByRole("combobox", { name: /Statut de l'hébergement/ });
  await fireEvent.update(status, "true");
  await fireEvent.update(status, "null");
  let finish!: () => void;
  mocks.createHosting.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await fireEvent.submit(screen.getByTestId("hosting-form"));
  expect(screen.getByTestId("hosting-submit-loading")).toBeVisible();
  expect(mocks.createHosting).toHaveBeenCalledWith("app", {
    applicationId: "app",
    hostingOptionId: "complet",
    label: "Annexe",
    isActive: null,
  });
  finish();
  await flushPromises();
  expect(emitted().hostingCreated).toEqual([[]]);
  expect(emitted().close).toEqual([[]]);
});

it("réaffiche la saisie après un échec et valide le statut passif au second envoi", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.updateHosting.mockRejectedValueOnce(new Error("refus"));
  const { emitted } = open(hosting, "Conflit de modification");
  await flushPromises();
  expect(screen.getByText("Conflit de modification")).toBeVisible();
  expect(screen.getByTestId("hosting-option-search-input")).toHaveValue("Opérateur - Plateforme - Site");
  await fireEvent.update(screen.getByRole("combobox", { name: /Statut de l'hébergement/ }), "false");
  await fireEvent.submit(screen.getByTestId("hosting-form"));
  await flushPromises();
  expect(screen.getByTestId("hosting-form-error")).toHaveTextContent("Votre saisie est conservée");
  expect(emitted().close).toBeUndefined();
  await fireEvent.submit(screen.getByTestId("hosting-form"));
  await flushPromises();
  expect(mocks.updateHosting).toHaveBeenLastCalledWith("app", "h1", {
    applicationId: "app",
    hostingOptionId: "option",
    label: "Principal",
    isActive: false,
  });
  expect(emitted().hostingUpdated).toEqual([[]]);
  expect(emitted().close).toEqual([[]]);
});

it.each([undefined, "absente"])(
  "ne sélectionne pas une option introuvable (%s) et accepte une fermeture sans effet",
  async (hostingOptionId) => {
    const { emitted } = open({ ...hosting, label: undefined, hostingOptionId });
    await flushPromises();
    expect(screen.getByTestId("hosting-option-search-input")).toHaveValue("");
    await fireEvent.click(screen.getByTestId("hosting-cancel-btn"));
    expect(emitted().close).toEqual([[]]);
    expect(mocks.updateHosting).not.toHaveBeenCalled();
  },
);

it("annonce les options indisponibles et permet de quitter la modale", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.getAllHostingOptions.mockRejectedValueOnce(new Error("indisponible"));
  const { emitted } = open();
  await flushPromises();
  expect(mocks.addErrorMessage).toHaveBeenCalledWith(expect.stringContaining("chargement des options"));
  expect(screen.queryByTestId("hosting-options-loading")).toBeNull();
  await fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
  expect(emitted().close).toEqual([[]]);
});

it("affiche les descriptions et les actions autorisées pour chaque type d'hébergement", async () => {
  const inactive = {
    ...hosting,
    id: "h2",
    label: "",
    isActive: false,
    hostingOption: { ...option, provider: "", site: "", room: "Local" },
  };
  const unknown = { ...hosting, id: "h3", isActive: null, hostingOption: { ...option, platform: "", site: "" } };
  const empty = { ...hosting, id: "h4", hostingOption: { ...option, platform: "", provider: "", site: "" } };
  const { emitted, rerender } = render(HostingList, { props: { hostings: [], canEdit: false } });
  expect(screen.getByTestId("hosting-empty")).toBeVisible();
  await rerender({ hostings: [hosting, inactive, unknown, empty] });
  expect(screen.getByTestId("hosting-item-h1")).toHaveTextContent(/Actif.*Site.*Plateforme.*Opérateur/);
  expect(screen.getByTestId("hosting-item-h2")).toHaveTextContent(/Hébergement.*Passif.*Local.*Plateforme/);
  expect(screen.getByTestId("hosting-item-h3")).not.toHaveTextContent(/Actif|Passif/);
  expect(screen.getByTestId("hosting-item-h4")).not.toHaveTextContent(/Géolocalisation|Technologie/);
  expect(screen.getAllByTestId("hosting-edit-btn")[0]).toBeDisabled();
  await rerender({ canEdit: true });
  await fireEvent.click(screen.getAllByTestId("hosting-edit-btn")[0]);
  await fireEvent.click(screen.getAllByTestId("hosting-delete-btn")[1]);
  expect(emitted().edit).toEqual([[hosting]]);
  expect(emitted().delete).toEqual([[inactive]]);
});
