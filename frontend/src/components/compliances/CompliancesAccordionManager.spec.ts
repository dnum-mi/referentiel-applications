import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/vue";
import { computed, ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import type { ApplicationWithPerms } from "@/models/Application";
import CompliancesAccordionManager from "./CompliancesAccordionManager.vue";

const mocks = vi.hoisted(() => ({ find: vi.fn(), scan: vi.fn(), error: vi.fn(), success: vi.fn(), mobile: false, allowed: true }));
vi.mock("@/api/index.js", () => ({ default: { applicationCompliancesControllerFindOne: mocks.find } }));
vi.mock("@/client/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/client/sdk.gen")>()),
  applicationCompliancesControllerScanEcoIndex: mocks.scan,
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: mocks.error, addSuccessMessage: mocks.success }) }));
vi.mock("@/composables/use-app-permission", () => ({
  useAppPermission: (getPermissions: () => Set<string>) => computed(() => mocks.allowed && getPermissions().has("ComplianceWrite")),
}));
vi.mock("@vueuse/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vueuse/core")>()),
  useMediaQuery: () => ref(mocks.mobile),
}));

const application = {
  id: "app-at",
  label: "Application AT",
  description: "Description AT",
  myPerms: new Set(["ComplianceWrite"]),
} as ApplicationWithPerms;
const compliance = { eco_index_score: 65, eco_index_target_url: "https://example.invalid" };
function renderManager() {
  return render(CompliancesAccordionManager, {
    props: { application },
    global: {
      stubs: {
        RgaaComplianceSection: true,
        DsfrModal: {
          props: ["opened", "title"],
          emits: ["close"],
          template: `<div v-if="opened" role="dialog"><h4>{{title}}</h4><button type="button" @click="$emit('close')">Quitter</button><slot/><slot name="footer"/></div>`,
        },
        ComplianceForm: {
          props: ["type", "initialData", "mode"],
          emits: ["saved"],
          template: `<button :data-mode="mode" @click="$emit('saved',{...initialData,dsfr_version:'3',dsfr_implemented:true})">Enregistrer {{type}}</button>`,
        },
        RefAppTable: {
          props: ["items"],
          template: `<div><div v-for="item in items" :key="item.type" :data-testid="'ligne-'+item.type"><slot name="body-Type" :data="item" /><slot name="body-Statut" :data="item"/><slot name="body-Résumé" :data="item"/><slot name="body-Actions" :data="item" /></div></div>`,
        },
      },
    },
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.mobile = false;
  mocks.allowed = true;
  mocks.find.mockResolvedValue({ response: { ok: true }, data: compliance });
  mocks.scan.mockReset();
});
afterEach(cleanup);

it.each([false, true])("garde la commande EcoIndex focalisée en attente et après un refus (mobile=%s)", async (mobile) => {
  mocks.mobile = mobile;
  let complete = () => {};
  mocks.scan.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = () => resolve({ response: { ok: false }, error: { message: "Scan refusé AT" } });
      }),
  );
  renderManager();
  await flushPromises();
  const button = await screen.findByTestId("compliance-scan-ecoindex-btn");
  button.focus();
  await fireEvent.click(button);
  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(button).not.toBeDisabled();
  expect(button).toHaveFocus();
  await fireEvent.click(button);
  expect(mocks.scan).toHaveBeenCalledTimes(1);
  complete();
  await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "false"));
  expect(button).toHaveFocus();
  expect(mocks.error).toHaveBeenCalledWith("Erreur lors du scan EcoIndex.");
  expect(mocks.success).not.toHaveBeenCalled();
});

it("ne reprend pas le focus déplacé pendant un calcul réussi", async () => {
  let complete = () => {};
  mocks.scan.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = () => resolve({ response: { ok: true }, data: { ...compliance, eco_index_score: 82 } });
      }),
  );
  renderManager();
  await flushPromises();
  const button = await screen.findByTestId("compliance-scan-ecoindex-btn");
  button.focus();
  await fireEvent.click(button);
  const outside = document.createElement("button");
  document.body.append(outside);
  outside.focus();
  complete();
  await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Scan EcoIndex effectué avec succès."));
  expect(outside).toHaveFocus();
  outside.remove();
});

it.each([false, true])("recharge la cible après un conflit sans relancer le scan (mobile=%s)", async (mobile) => {
  mocks.mobile = mobile;
  const message =
    "La cible EcoIndex a été modifiée ou supprimée pendant le calcul. Résultat ignoré. Vérifiez l’URL actuelle puis relancez le calcul.";
  mocks.scan.mockResolvedValue({
    response: { ok: false, status: 409 },
    error: { code: "ECOINDEX_TARGET_CHANGED", message: "The target changed during the scan. Check the URL and retry." },
  });
  renderManager();
  await flushPromises();
  mocks.find.mockResolvedValue({
    response: { ok: true },
    data: { ...compliance, eco_index_target_url: "https://current.example.test", eco_index_score: null },
  });
  const button = await screen.findByTestId("compliance-scan-ecoindex-btn");
  await fireEvent.click(button);
  await waitFor(() => expect(mocks.find).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByTestId("compliance-scan-ecoindex-btn")).toHaveAttribute("aria-disabled", "false"));
  expect(screen.getAllByText("Non calculé").length).toBeGreaterThan(0);
  expect(screen.queryByText(/65\/100/)).not.toBeInTheDocument();
  expect(mocks.error).toHaveBeenCalledWith(message);
  expect(mocks.scan).toHaveBeenCalledTimes(1);
  expect(mocks.success).not.toHaveBeenCalled();
});

const fullCompliance = {
  id: "fiche",
  dima_duration_hours: 0,
  dima_is_hno: true,
  dima_business_impact: "Arrêt",
  dima_recovery_plan: false,
  dima_test_result: "KO",
  dima_last_test_date: "2026-03-16",
  pdma_duration_hours: 2,
  pdma_backup_storage: "LOCAL",
  pdma_test_result: "OK",
  homologation_status: "homologuee",
  homologation_date_end: "2026-09-11",
  rgpd_has_aipd: true,
  rgpd_dpo_name: "Direction",
  dsfr_implemented: false,
  dsfr_version: "2",
  ...compliance,
  eco_index_last_calculated_at: "2026-03-05T12:00:00Z",
};

it("résume et détaille chaque conformité sans masquer les valeurs zéro ou négatives", async () => {
  mocks.find.mockResolvedValueOnce({ data: fullCompliance });
  renderManager();
  await flushPromises();
  for (const [type, preview, expected] of [
    ["dima", "0H • Heure non ouvrée", ["Oui", "Non", "Arrêt", "KO", "16/03/2026"]],
    ["pdma", "2H", ["Local", "OK"]],
    ["homologation", "Homologuée - 11/09/2026", ["Homologuée", "11/09/2026"]],
    ["rgpd", "AIPD: Oui • DPO: Direction", ["Oui", "Direction"]],
    ["dsfr", "Non implémenté • Version 2", ["Non", "2"]],
    ["eco_index", "Le 05/03/2026", ["65/100", "05/03/2026", "https://example.invalid"]],
  ] as const) {
    const row = screen.getByTestId("ligne-" + type);
    expect(row).toHaveTextContent(preview);
    await fireEvent.click(within(row).getByTestId("compliance-view-btn"));
    const content = screen.getByTestId("compliance-details-content");
    for (const value of expected) expect(content).toHaveTextContent(value);
    await fireEvent.click(screen.getByText("Fermer"));
    expect(screen.queryByRole("dialog")).toBeNull();
  }
});

it("affiche les données partielles et les statuts historiques inconnus", async () => {
  mocks.find.mockResolvedValueOnce({
    data: {
      homologation_status: "antérieure",
      dsfr_version: "2",
      dima_recovery_plan: true,
      pdma_data_types: "Identifiants",
      rgpd_has_aipd: false,
    },
  });
  renderManager();
  await flushPromises();
  expect(screen.getByTestId("ligne-dima")).toHaveTextContent("Heure ouvrée");
  expect(screen.getByTestId("ligne-pdma")).toHaveTextContent("Pas d'information disponible");
  expect(screen.getByTestId("ligne-dsfr")).toHaveTextContent("Version 2");
  expect(screen.getByTestId("ligne-rgpd")).toHaveTextContent("AIPD: Non");
  expect(screen.getByTestId("ligne-homologation")).toHaveTextContent("antérieure");
  await fireEvent.click(within(screen.getByTestId("ligne-homologation")).getByTestId("compliance-view-btn"));
  expect(screen.getByTestId("compliance-details-content")).toHaveTextContent("antérieure");
  await fireEvent.click(screen.getByText("Quitter"));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("permet de consulter une rubrique vide, de la créer, puis de l’éditer", async () => {
  renderManager();
  await flushPromises();
  const row = screen.getByTestId("ligne-dsfr");
  await fireEvent.click(within(row).getByTestId("compliance-view-btn"));
  expect(screen.getByText("Aucune donnée à afficher.")).toBeVisible();
  await fireEvent.click(screen.getByText("Fermer"));
  const edit = within(row).getByTestId("compliance-edit-btn");
  await fireEvent.click(edit);
  expect(screen.getByRole("dialog")).toHaveTextContent("Créer Système");
  expect(screen.getByText("Enregistrer dsfr")).toHaveAttribute("data-mode", "edit");
  await fireEvent.click(screen.getByText("Enregistrer dsfr"));
  expect(row).toHaveTextContent("Implémenté • Version 3");
  expect(screen.queryByRole("dialog")).toBeNull();
  await fireEvent.click(edit);
  expect(screen.getByRole("dialog")).toHaveTextContent("Modifier Système");
  await fireEvent.click(screen.getByTestId("compliance-cancel-btn"));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("donne accès aux types manquants sur mobile puis aux actions de la nouvelle carte", async () => {
  mocks.mobile = true;
  mocks.find.mockResolvedValueOnce({ data: null });
  renderManager();
  await flushPromises();
  expect(screen.getByTestId("compliance-empty")).toBeVisible();
  await fireEvent.click(screen.getByTestId("compliance-add-btn"));
  await fireEvent.update(screen.getByRole("combobox"), "dsfr");
  const save = screen.getByText("Enregistrer dsfr");
  expect(save).toHaveAttribute("data-mode", "create");
  await fireEvent.click(save);
  const card = screen.getByTestId("compliance-card-dsfr");
  await fireEvent.click(within(card).getByText("Voir"));
  expect(screen.getByTestId("compliance-details-content")).toHaveTextContent("Oui");
  await fireEvent.click(screen.getByText("Quitter"));
  await fireEvent.click(within(card).getByText("Modifier"));
  expect(screen.getByText("Enregistrer dsfr")).toHaveAttribute("data-mode", "edit");
  await fireEvent.click(screen.getByText("Quitter"));
  await fireEvent.click(screen.getByTestId("compliance-add-btn"));
  expect(screen.getByRole("option", { name: /DSFR/ })).toBeDisabled();
});

it("conserve les seules actions de lecture sur mobile", async () => {
  mocks.mobile = true;
  mocks.allowed = false;
  renderManager();
  await flushPromises();
  expect(screen.getByRole("button", { name: "Modifier Écoconception" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Voir Écoconception" })).toBeEnabled();
  expect(screen.queryByTestId("compliance-add-btn")).toBeNull();
});

it("tolère un échec de chargement, puis un échec du calcul EcoIndex", async () => {
  mocks.find.mockRejectedValueOnce(new Error("réseau"));
  mocks.scan.mockRejectedValueOnce(new Error("erreur"));
  renderManager();
  await flushPromises();
  expect(mocks.error).toHaveBeenCalledWith("Erreur lors de la récupération des conformités.");
  await fireEvent.click(screen.getByTestId("compliance-scan-ecoindex-btn"));
  await flushPromises();
  expect(mocks.error).toHaveBeenLastCalledWith("Erreur lors du scan EcoIndex.");
  expect(mocks.success).not.toHaveBeenCalled();
});

it("conserve le score lorsqu'un calcul réussi ne renvoie pas de nouvelles valeurs", async () => {
  mocks.find.mockResolvedValueOnce({
    data: { ...compliance, homologation_date_end: "2026-09-11", rgpd_dpo_name: "Direction", dsfr_implemented: true },
  });
  mocks.scan.mockResolvedValueOnce({ response: { ok: true } });
  renderManager();
  await flushPromises();
  expect(screen.getByTestId("ligne-rgpd")).toHaveTextContent("DPO: Direction");
  expect(screen.getByTestId("ligne-homologation")).toHaveTextContent("11/09/2026");
  await fireEvent.click(screen.getByTestId("compliance-scan-ecoindex-btn"));
  await flushPromises();
  expect(screen.getByTestId("ligne-eco_index")).toHaveTextContent("65/100");
});
