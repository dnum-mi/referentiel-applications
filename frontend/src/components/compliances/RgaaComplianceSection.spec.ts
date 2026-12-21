import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { computed } from "vue";
import { flushPromises } from "@vue/test-utils";
import type { RgaaComplianceDto } from "@/client/types.gen";
import type { APP_PERMISSIONS } from "@/models/Application";
import RgaaComplianceSection from "./RgaaComplianceSection.vue";

const { find, create, update, remove, errorToast, successToast } = vi.hoisted(() => ({
  find: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  errorToast: vi.fn(),
  successToast: vi.fn(),
}));
vi.mock("@/client/sdk.gen", () => ({
  rgaaControllerFindAll: find,
  rgaaControllerCreate: create,
  rgaaControllerUpdate: update,
  rgaaControllerDelete: remove,
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: errorToast, addSuccessMessage: successToast }) }));
const permissions = vi.hoisted(() => ({ write: true }));
vi.mock("@/composables/use-app-permission", () => ({
  useAppPermission: (getPermissions: () => Set<APP_PERMISSIONS>) =>
    computed(() => permissions.write && getPermissions().has("ComplianceWrite")),
}));

const item = {
  id: "rgaa-1",
  applicationId: "app-1",
  service_url: "https://example.test/service",
  score_percentage: 0,
} satisfies RgaaComplianceDto;
const ok = <T>(data: T) => ({ data, response: { ok: true } });
const failed = () => ({ error: { message: "Indisponible" }, response: { ok: false } });
function renderSection() {
  return render(RgaaComplianceSection, {
    props: { applicationId: "app-1", appPerms: new Set<APP_PERMISSIONS>(["ComplianceWrite"]) },
    global: {
      stubs: {
        DsfrModal: {
          props: ["opened"],
          emits: ["close"],
          template: `<div v-if="opened" role="dialog" class="fr-modal"><button class="fr-btn--close" @click="$emit('close')">Fermer</button><slot /></div>`,
        },
        RefAppTable: {
          props: ["items"],
          template:
            '<table><tbody><tr v-for="item in items" :key="item.id"><td><slot name="body-service_url" :data="item" /><slot name="body-audit_date" :data="item" /></td><td><slot name="body-accessibility_url" :data="item" /><slot name="body-score" :data="item" /></td><td><slot name="body-actions" :data="item" /></td></tr></tbody></table>',
        },
        AppLoader: true,
      },
    },
  });
}

beforeEach(() => {
  permissions.write = true;
  find.mockReset().mockResolvedValue(ok([]));
  create.mockReset();
  update.mockReset();
  remove.mockReset();
  errorToast.mockReset();
  successToast.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RgaaComplianceSection — réponses d'API et saisie", () => {
  it("distingue un chargement refusé d'une liste vide et expose son erreur dans une alerte", async () => {
    find.mockResolvedValue(failed());
    renderSection();
    const alert = screen.getByTestId("rgaa-load-error");
    expect(alert).toHaveAttribute("role", "alert");
    await waitFor(() => expect(alert).toHaveTextContent("Erreur lors du chargement"));
    expect(screen.queryByTestId("rgaa-empty")).not.toBeInTheDocument();
  });

  it("conserve le formulaire et son score après un échec de création, sans annoncer un succès", async () => {
    create.mockResolvedValue(failed());
    renderSection();
    await waitFor(() => expect(screen.getByTestId("rgaa-add-btn")).not.toBeDisabled());
    await fireEvent.click(screen.getByTestId("rgaa-add-btn"));
    await fireEvent.update(screen.getByTestId("rgaa-form-service-url"), "https://example.test/audit");
    await fireEvent.update(screen.getByTestId("rgaa-form-score"), "73");
    await fireEvent.click(screen.getByTestId("rgaa-form-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("rgaa-form-error")).toHaveTextContent("Erreur lors de la création de la conformité RGAA."),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("rgaa-form-score")).toHaveValue(73);
    expect(screen.getByTestId("rgaa-form-service-url")).toHaveValue("https://example.test/audit");
    expect(successToast).not.toHaveBeenCalled();
  });

  it("préremplit le score zéro et conserve la modification refusée avec la ligne originale", async () => {
    find.mockResolvedValue(ok([item]));
    update.mockResolvedValue(failed());
    renderSection();
    await fireEvent.click(await screen.findByTestId("rgaa-edit-btn"));
    expect(screen.getByTestId("rgaa-form-score")).toHaveValue(0);
    await fireEvent.update(screen.getByTestId("rgaa-form-score"), "73");
    await fireEvent.click(screen.getByTestId("rgaa-form-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("rgaa-form-error")).toHaveTextContent("Erreur lors de la modification de la conformité RGAA."),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("rgaa-form-score")).toHaveValue(73);
    expect(screen.getByTestId("rgaa-table")).toHaveTextContent("0% - Non conforme");
    expect(successToast).not.toHaveBeenCalled();
  });

  it.each(["create", "update"])("ferme le formulaire seulement après une réponse %s réussie", async (mode) => {
    if (mode === "update") find.mockResolvedValue(ok([item]));
    create.mockResolvedValue(ok({ ...item, score_percentage: 73 }));
    update.mockResolvedValue(ok({ ...item, score_percentage: 73 }));
    renderSection();
    if (mode === "update") await fireEvent.click(await screen.findByTestId("rgaa-edit-btn"));
    else {
      await waitFor(() => expect(screen.getByTestId("rgaa-add-btn")).not.toBeDisabled());
      await fireEvent.click(screen.getByTestId("rgaa-add-btn"));
    }
    await fireEvent.update(screen.getByTestId("rgaa-form-score"), "73");
    await fireEvent.click(screen.getByTestId("rgaa-form-submit"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByTestId("rgaa-table")).toHaveTextContent("73% - Partiellement conforme");
    expect(successToast).toHaveBeenCalledTimes(1);
    expect(errorToast).not.toHaveBeenCalled();
  });

  it("conserve la ligne après un échec de suppression malgré la confirmation", async () => {
    find.mockResolvedValue(ok([item]));
    remove.mockResolvedValue(failed());
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderSection();
    await fireEvent.click(await screen.findByTestId("rgaa-delete-btn"));
    await waitFor(() => expect(errorToast).toHaveBeenCalledWith("Erreur lors de la suppression de la conformité RGAA."));
    expect(screen.getByTestId("rgaa-table")).toHaveTextContent(item.service_url);
    expect(successToast).not.toHaveBeenCalled();
  });
});

it("annonce la nouvelle fenêtre des liens RGAA (#3027)", async () => {
  find.mockResolvedValue(ok([{ ...item, accessibility_url: "https://example.test/accessibilite" }]));
  renderSection();
  const links = await screen.findAllByRole("link", { name: /nouvelle fenêtre/ });
  expect(links).toHaveLength(2);
  for (const link of links) {
    expect(link).toHaveAttribute("title", expect.stringContaining("nouvelle fenêtre"));
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }
});

it("rend les dates et scores aux lecteurs sans commandes de modification", async () => {
  permissions.write = false;
  find.mockResolvedValue(
    ok([
      { ...item, score_percentage: 100, audit_date: "2026-03-16" },
      { id: "vide", applicationId: "app-1" },
    ]),
  );
  renderSection();
  const table = await screen.findByTestId("rgaa-table");
  expect(table).toHaveTextContent("100% - Conforme");
  expect(table).toHaveTextContent("16/03/2026");
  expect(table).toHaveTextContent("Site non renseigné");
  expect(table).toHaveTextContent("Non renseigné");
  expect(screen.queryByTestId("rgaa-add-btn")).toBeNull();
  expect(screen.queryByTestId("rgaa-edit-btn")).toBeNull();
});

it("rétablit le focus après suppression et utilise un nom de repli pour une ligne sans site", async () => {
  find.mockResolvedValue(ok([{ ...item, service_url: null }]));
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  remove.mockResolvedValue(ok(undefined));
  renderSection();
  const button = await screen.findByTestId("rgaa-delete-btn");
  await fireEvent.click(button);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("ce site"));
  expect(remove).not.toHaveBeenCalled();
  await fireEvent.click(button);
  await flushPromises();
  expect(screen.getByTestId("rgaa-empty")).toBeVisible();
  expect(screen.getByTestId("rgaa-status")).toHaveTextContent("Conformité RGAA supprimée.");
  expect(screen.getByTestId("rgaa-add-btn")).toHaveFocus();
  expect(successToast).toHaveBeenCalledOnce();
});

it("complète puis efface la déclaration, la date et le score sans les convertir en zéro", async () => {
  const initial = {
    ...item,
    service_url: null,
    accessibility_url: "https://example.fr/a",
    audit_date: "2026-05-01",
    score_percentage: null,
  };
  find.mockResolvedValue(ok([initial]));
  update
    .mockResolvedValueOnce(ok({ ...initial, accessibility_url: "https://example.fr/b", audit_date: "2026-06-02", score_percentage: 50 }))
    .mockResolvedValueOnce(ok(item));
  renderSection();
  await fireEvent.click(await screen.findByTestId("rgaa-edit-btn"));
  await flushPromises();
  expect(screen.getByText("Fermer")).toHaveFocus();
  const declaration = screen.getByTestId("rgaa-form-accessibility-url");
  const date = screen.getByTestId("rgaa-form-audit-date");
  expect(date).toHaveValue("2026-05-01");
  expect(declaration).toHaveValue("https://example.fr/a");
  await fireEvent.update(declaration, "https://example.fr/b");
  await fireEvent.update(date, "2026-06-02");
  await fireEvent.update(screen.getByTestId("rgaa-form-score"), "50");
  await fireEvent.click(screen.getByTestId("rgaa-form-submit"));
  await flushPromises();
  expect(update).toHaveBeenCalledWith({
    path: { applicationId: "app-1", id: "rgaa-1" },
    body: {
      service_url: null,
      accessibility_url: "https://example.fr/b",
      audit_date: new Date(2026, 5, 2).toISOString(),
      score_percentage: 50,
    },
  });
  expect(screen.getByTestId("rgaa-table")).toHaveTextContent("50% - Partiellement conforme");
  expect(screen.getByTestId("rgaa-add-btn")).toHaveFocus();
  await fireEvent.click(screen.getByTestId("rgaa-edit-btn"));
  for (const field of ["score", "audit-date", "accessibility-url"]) await fireEvent.update(screen.getByTestId("rgaa-form-" + field), "");
  await fireEvent.click(screen.getByTestId("rgaa-form-submit"));
  await flushPromises();
  expect(update).toHaveBeenLastCalledWith({
    path: { applicationId: "app-1", id: "rgaa-1" },
    body: { service_url: null, accessibility_url: null, audit_date: null, score_percentage: null },
  });
});

it("ne double pas la requête et signale l'échec survenu après fermeture", async () => {
  let finish!: () => void;
  create.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve(failed());
    }),
  );
  renderSection();
  await screen.findByTestId("rgaa-empty");
  await fireEvent.click(screen.getByTestId("rgaa-add-btn"));
  const form = screen.getByTestId("rgaa-form-submit").closest("form")!;
  await fireEvent.submit(form);
  await fireEvent.submit(form);
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({
    path: { applicationId: "app-1" },
    body: { service_url: null, accessibility_url: null, audit_date: null, score_percentage: null },
  });
  await fireEvent.click(screen.getByText("Fermer"));
  finish();
  await flushPromises();
  expect(errorToast).toHaveBeenCalledWith("Erreur lors de la création de la conformité RGAA.");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("ne réinsère pas après modification une conformité supprimée pendant l'enregistrement", async () => {
  find.mockResolvedValue(ok([item]));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  remove.mockResolvedValue(ok(undefined));
  let finish!: () => void;
  update.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve(ok(item));
    }),
  );
  renderSection();
  await fireEvent.click(await screen.findByTestId("rgaa-edit-btn"));
  await fireEvent.click(screen.getByTestId("rgaa-form-submit"));
  await fireEvent.click(screen.getByText("Fermer"));
  await fireEvent.click(screen.getByTestId("rgaa-delete-btn"));
  await flushPromises();
  finish();
  await flushPromises();
  expect(screen.getByTestId("rgaa-empty")).toBeVisible();
  expect(screen.queryByTestId("rgaa-table")).toBeNull();
});
