import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { flushPromises } from "@vue/test-utils";
import { nextTick } from "vue";
import type { LabelDto } from "@/client/types.gen";
import LabelList from "./LabelList.vue";
import LabelModal from "./LabelModal.vue";

const api = vi.hoisted(() => ({
  labelSourceControllerFindAll: vi.fn(),
  labelsControllerCreate: vi.fn(),
  labelsControllerUpdate: vi.fn(),
}));
const toaster = vi.hoisted(() => ({ addErrorMessage: vi.fn(), addSuccessMessage: vi.fn() }));
vi.mock("@/api/index", () => ({ default: api }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => toaster }));

const source = { id: "catalogue", source: "Catalogue" };
const label = { id: "nom", applicationId: "app", value: "Autre nom", labelSourceId: source.id };
const success = { response: { ok: true } };

function open(initialLabel?: LabelDto, errorMessage = "") {
  return render(LabelModal, {
    props: { applicationId: "app", initialLabel, errorMessage },
    global: {
      stubs: {
        DsfrModal: {
          emits: ["close"],
          template: `<section><button class="fr-btn--close" @click="$emit('close')">Fermer</button><slot/></section>`,
        },
      },
    },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  api.labelSourceControllerFindAll.mockResolvedValue({ data: { results: [source] } });
});
afterEach(cleanup);

it("prérenseigne la source et permet de corriger un échec en conservant la saisie", async () => {
  api.labelsControllerUpdate.mockResolvedValueOnce({ error: new Error("refus") }).mockResolvedValueOnce(success);
  const { emitted } = open(label, "Nom déjà utilisé");
  await nextTick();
  expect(screen.getByTestId("label-sources-loading")).toBeVisible();
  expect(screen.getByTestId("label-submit-btn")).toBeDisabled();
  await flushPromises();
  expect(screen.getByRole("button", { name: "Fermer" })).toHaveFocus();
  expect(screen.getByText("Nom déjà utilisé")).toBeVisible();
  const value = screen.getByTestId("label-value-input");
  const search = screen.getByTestId("label-source-search-input");
  expect(value).toHaveValue("Autre nom");
  expect(search).toHaveValue("Catalogue");
  await fireEvent.update(value, "Nom corrigé");
  await fireEvent.update(search, "Pas de source");
  const form = screen.getByTestId("label-form");
  await fireEvent.submit(form);
  await flushPromises();
  expect(screen.getByTestId("label-form-error")).toHaveTextContent("Votre saisie est conservée");
  expect(value).toHaveValue("Nom corrigé");
  expect(emitted().close).toBeUndefined();
  expect(api.labelsControllerUpdate).toHaveBeenCalledWith({
    path: { applicationId: "app", id: "nom" },
    body: { value: "Nom corrigé", labelSourceId: "" },
  });
  await fireEvent.update(search, "Catalogue");
  await fireEvent.submit(form);
  await flushPromises();
  expect(api.labelsControllerUpdate).toHaveBeenLastCalledWith({
    path: { applicationId: "app", id: "nom" },
    body: { value: "Nom corrigé", labelSourceId: "catalogue" },
  });
  expect(toaster.addSuccessMessage).toHaveBeenCalledWith("Nom alternatif mis à jour avec succès");
  expect(emitted().labelUpdated).toEqual([[]]);
  expect(emitted().close).toEqual([[]]);
});

it("attend le résultat de la création avant de fermer", async () => {
  let finish!: (response: typeof success) => void;
  api.labelsControllerCreate.mockReturnValue(
    new Promise<typeof success>((resolve) => {
      finish = resolve;
    }),
  );
  const { emitted } = open();
  await flushPromises();
  await fireEvent.update(screen.getByTestId("label-value-input"), "Nouveau");
  await fireEvent.update(screen.getByTestId("label-source-search-input"), "Catalogue");
  await fireEvent.submit(screen.getByTestId("label-form"));
  expect(screen.getByTestId("label-submit-loading")).toBeVisible();
  expect(screen.getByTestId("label-submit-btn")).toBeDisabled();
  expect(api.labelsControllerCreate).toHaveBeenCalledWith({
    path: { applicationId: "app" },
    body: { value: "Nouveau", labelSourceId: "catalogue" },
  });
  expect(emitted().close).toBeUndefined();
  finish(success);
  await flushPromises();
  expect(toaster.addSuccessMessage).toHaveBeenCalledWith("Nom alternatif créé avec succès");
  expect(emitted().labelCreated).toEqual([[]]);
  expect(emitted().close).toEqual([[]]);
});

it("tolère des sources vides et une annulation sans enregistrer", async () => {
  api.labelSourceControllerFindAll.mockResolvedValueOnce({});
  const { emitted } = open(label);
  await flushPromises();
  expect(screen.getByTestId("label-source-search-input")).toHaveValue("");
  await fireEvent.click(screen.getByTestId("label-cancel-btn"));
  expect(emitted().close).toEqual([[]]);
  expect(api.labelsControllerUpdate).not.toHaveBeenCalled();
});

it("signale une erreur de chargement des sources puis autorise la fermeture", async () => {
  api.labelSourceControllerFindAll.mockRejectedValueOnce(new Error("réseau"));
  const { emitted } = open();
  await flushPromises();
  expect(toaster.addErrorMessage).toHaveBeenCalledWith(expect.stringContaining("chargement des sources"));
  await fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
  expect(emitted().close).toEqual([[]]);
});

it("distingue les noms avec et sans source et transmet les actions sur le bon nom", async () => {
  const { rerender, emitted } = render(LabelList, { props: { labels: [], canEdit: false } });
  expect(screen.getByTestId("label-empty")).toBeVisible();
  const labels = [
    { ...label, labelSource: source },
    { ...label, id: "libre", value: "Libre" },
    { ...label, id: "vide", value: "" },
  ];
  await rerender({ labels });
  expect(screen.getByTestId("label-item-nom")).toHaveTextContent("Autre nom (Catalogue)");
  expect(screen.getByTestId("label-item-libre")).toHaveTextContent("Libre");
  expect(screen.getByTestId("label-item-vide")).not.toHaveTextContent("Catalogue");
  expect(screen.getAllByTestId("label-edit-btn")[0]).toBeDisabled();
  await rerender({ canEdit: true });
  await fireEvent.click(screen.getAllByTestId("label-edit-btn")[0]);
  await fireEvent.click(screen.getAllByTestId("label-delete-btn")[1]);
  expect(emitted().edit).toEqual([[labels[0]]]);
  expect(emitted().delete).toEqual([[labels[1]]]);
});
