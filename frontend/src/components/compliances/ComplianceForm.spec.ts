import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { flushPromises } from "@vue/test-utils";
import type { ApplicationWithPerms } from "@/models/Application";
import type { ComplianceDto } from "@/client/types.gen";
import type { ComplianceType } from "@/constants/dictionary";
import ComplianceForm from "./ComplianceForm.vue";

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), toast: vi.fn(), hasPermissions: vi.fn() }));
vi.mock("@/api/index", () => ({
  default: { applicationCompliancesControllerCreate: mocks.create, applicationCompliancesControllerUpdate: mocks.update },
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage: mocks.toast }) }));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => mocks }));

const initial = { id: "fiche" };
const success = { response: { ok: true }, data: initial };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.create.mockResolvedValue(success);
  mocks.update.mockResolvedValue(success);
  mocks.hasPermissions.mockReturnValue(true);
});
afterEach(cleanup);

function open(type: ComplianceType, initialData: ComplianceDto | null = null) {
  return render(ComplianceForm, {
    props: {
      type,
      applicationId: "app",
      application: { myPerms: new Set(["ComplianceWrite"]) } as ApplicationWithPerms,
      mode: initialData ? "edit" : "create",
      initialData,
    },
    global: { stubs: { AppLoader: true } },
  });
}

function update(name: string, value: string) {
  const control = screen.getByTestId("compliance-" + name);
  return fireEvent.update(control.querySelector("select") ?? control, value);
}

async function submit() {
  await fireEvent.submit(screen.getByTestId("compliance-form"));
  await flushPromises();
}

it("envoie la durée et les informations du plan de reprise", async () => {
  const { emitted } = open("dima");
  await update("dima-duration", "4");
  for (const checkbox of screen.getAllByRole("checkbox")) await fireEvent.click(checkbox);
  await update("dima-business-impact", "Indisponibilité");
  await update("dima-recovery-solutions", "Bascule");
  await update("dima-recovery-manager", "Équipe");
  await update("dima-test-result", "OK");
  await submit();
  expect(mocks.create).toHaveBeenCalledWith({
    path: { applicationId: "app" },
    body: expect.objectContaining({
      dima_duration_hours: 4,
      dima_is_hno: true,
      dima_business_impact: "Indisponibilité",
      dima_recovery_plan: true,
      dima_recovery_solutions: "Bascule",
      dima_recovery_manager: "Équipe",
      dima_test_result: "OK",
    }),
  });
  expect(emitted().saved).toEqual([[initial]]);
});

it("préremplit les dates, conserve les autres domaines et transmet une PDMA nulle en heures", async () => {
  const { emitted } = open("pdma", { ...initial, dsfr_version: "1", pdma_last_test_date: "2026-03-03T00:00:00.000Z" });
  await flushPromises();
  expect(screen.getByTestId("compliance-pdma-last-test-date")).toHaveValue("2026-03-03");
  await update("pdma-duration", "0");
  await update("pdma-data-types", "Noms");
  await update("pdma-backup-frequency", "Jour");
  await update("pdma-backup-storage", "S3");
  await update("pdma-backup-method", "Copie");
  await update("pdma-test-result", "KO");
  await update("pdma-restoration-manager", "Équipe");
  await submit();
  expect(mocks.update).toHaveBeenCalledWith({
    path: { applicationId: "app" },
    body: expect.objectContaining({
      dsfr_version: "1",
      pdma_duration_hours: 0,
      pdma_data_types: "Noms",
      pdma_backup_frequency: "Jour",
      pdma_backup_storage: "S3",
      pdma_backup_method: "Copie",
      pdma_test_result: "KO",
      pdma_restoration_manager: "Équipe",
    }),
  });
  expect(mocks.toast).toHaveBeenCalledWith("Conformité mise à jour avec succès !");
  expect(emitted().saved).toEqual([[initial]]);
});

it.each([
  { type: "rgpd", name: "rgpd-dpo", value: "Mme Test", expected: { rgpd_has_aipd: true, rgpd_dpo_name: "Mme Test" } },
  { type: "dsfr", name: "dsfr-version", value: "1.3", expected: { dsfr_implemented: true, dsfr_version: "1.3" } },
] as const)("enregistre les informations $type lors de la création", async ({ type, name, value, expected }) => {
  open(type);
  await fireEvent.click(screen.getByRole("checkbox"));
  await update(name, value);
  await submit();
  expect(mocks.create).toHaveBeenCalledWith({ path: { applicationId: "app" }, body: expect.objectContaining(expected) });
});

it("annonce les conséquences d'un changement d'URL et conserve la saisie lors d'un refus", async () => {
  mocks.update.mockResolvedValueOnce({ response: { ok: false } });
  const { emitted } = open("eco_index", { ...initial, eco_index_target_url: "https://example.fr" });
  await flushPromises();
  expect(screen.queryByText(/réinitialisera/)).toBeNull();
  const field = screen.getByTestId("ecoindex-target-url-input");
  await fireEvent.update(field, "https://exemple.fr");
  expect(screen.getByText(/réinitialisera/)).toBeVisible();
  await submit();
  expect(screen.getByTestId("compliance-form-error")).toHaveTextContent("Erreur lors de la modification");
  expect(field).toHaveValue("https://exemple.fr");
  expect(emitted().saved).toBeUndefined();
  expect(mocks.toast).not.toHaveBeenCalled();
});

it("empêche un second envoi et détecte une création sans résultat", async () => {
  let finish!: () => void;
  mocks.create.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({ response: { ok: true } });
    }),
  );
  const { emitted } = open("dsfr");
  await fireEvent.submit(screen.getByTestId("compliance-form"));
  await fireEvent.submit(screen.getByTestId("compliance-form"));
  expect(mocks.create).toHaveBeenCalledTimes(1);
  finish();
  await flushPromises();
  expect(screen.getByTestId("compliance-form-error")).toHaveTextContent("Erreur lors de la création");
  expect(emitted().saved).toBeUndefined();
});
