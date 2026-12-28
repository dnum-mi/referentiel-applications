import { createPinia, setActivePinia } from "pinia";
import { useReportStore } from "./reportStore";

const { updateGlobal, updateApplication, createGlobal, createApplication } = vi.hoisted(() => ({
  updateGlobal: vi.fn(),
  updateApplication: vi.fn(),
  createGlobal: vi.fn(),
  createApplication: vi.fn(),
}));
vi.mock("@/api/index", () => ({
  default: {
    reportsControllerCreate: createGlobal,
    applicationReportsControllerCreate: createApplication,
    reportsControllerUpdate: updateGlobal,
    applicationReportsControllerUpdate: updateApplication,
  },
}));

beforeEach(() => {
  setActivePinia(createPinia());
  updateGlobal.mockReset();
  updateApplication.mockReset();
});

describe("ReportStore — résultat HTTP du SDK", () => {
  it("rejette une mise à jour de note dont le SDK résout une réponse 500", async () => {
    updateGlobal.mockResolvedValue({ response: { ok: false, status: 500 }, error: { message: "Service indisponible" } });
    await expect(useReportStore().updateNotes("report-1", "Note conservée")).rejects.toThrow("Erreur lors de l'enregistrement de la note");
    expect(updateGlobal).toHaveBeenCalledTimes(1);
  });

  it.each(["", "application-1"])("rejette le statut refusé, branche application=%s", async (applicationId) => {
    updateGlobal.mockResolvedValue({ response: { ok: false, status: 500 }, error: { message: "Service indisponible" } });
    updateApplication.mockResolvedValue({ response: { ok: false, status: 500 }, error: { message: "Service indisponible" } });
    await expect(useReportStore().updateReport("report-1", applicationId, "done", true)).rejects.toThrow("mise à jour du statut");
    expect(applicationId ? updateApplication : updateGlobal).toHaveBeenCalledTimes(1);
    expect(applicationId ? updateGlobal : updateApplication).not.toHaveBeenCalled();
  });

  it("modifie une note sur sa fiche sans repli sur la route globale en cas de refus", async () => {
    updateApplication.mockResolvedValueOnce({ response: { ok: true } }).mockResolvedValueOnce({ response: { ok: false, status: 403 } });
    const store = useReportStore();
    await expect(store.updateNotes("report-1", "Note", false, "app-A")).resolves.toBe(true);
    expect(updateApplication).toHaveBeenCalledWith({
      path: { id: "report-1", applicationId: "app-A" },
      body: { notes: "Note" },
      query: { notify: false },
    });
    await expect(store.updateNotes("report-2", "Note", false, "app-B")).rejects.toThrow("enregistrement");
    expect(updateGlobal).not.toHaveBeenCalled();
  });

  it("efface une note globale sans notification par défaut", async () => {
    updateGlobal.mockResolvedValueOnce({ response: { ok: true } });
    await expect(useReportStore().updateNotes("report-1")).resolves.toBe(true);
    expect(updateGlobal).toHaveBeenCalledWith({ path: { id: "report-1" }, body: { notes: "" }, query: { notify: false } });
  });

  it("met à jour le statut global sans notifier par défaut", async () => {
    updateGlobal.mockResolvedValueOnce({ response: { ok: true, status: 204 } });
    await expect(useReportStore().updateReport("report-1", "", "done")).resolves.toBe(true);
    expect(updateGlobal).toHaveBeenCalledWith({ path: { id: "report-1" }, body: { status: "done" }, query: { notify: false } });
    expect(updateApplication).not.toHaveBeenCalled();
  });

  it("accepte les vrais succès sans modifier les valeurs ni la notification demandée", async () => {
    updateGlobal.mockResolvedValue({ response: { ok: true, status: 200 }, data: { id: "report-1" } });
    updateApplication.mockResolvedValue({ response: { ok: true, status: 200 }, data: { id: "report-2" } });
    const store = useReportStore();
    await expect(store.updateNotes("report-1", "Note exacte", true)).resolves.toBe(true);
    expect(updateGlobal).toHaveBeenCalledWith({ path: { id: "report-1" }, body: { notes: "Note exacte" }, query: { notify: true } });
    await expect(store.updateReport("report-2", "application-1", "in_progress", false)).resolves.toBe(true);
    expect(updateApplication).toHaveBeenCalledWith({
      path: { applicationId: "application-1", id: "report-2" },
      body: { status: "in_progress" },
      query: { notify: false },
    });
  });
});

const description = "Lien indisponible";
const applicationId = "app-1";
describe.each([
  {
    name: "global",
    create: createGlobal,
    submit: () => useReportStore().proposeGlobalReport(description),
    payload: { body: { description } },
  },
  {
    name: "sur la fiche",
    create: createApplication,
    submit: () => useReportStore().proposeReport(applicationId, description),
    payload: { path: { applicationId }, body: { applicationId, description } },
  },
])("Nouveau signalement $name", ({ create, submit, payload }) => {
  afterEach(() => vi.restoreAllMocks());
  it("transmet la description au bon destinataire et signale les réponses vides", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    create.mockResolvedValueOnce({ response: { ok: true }, data: { id: "signalement" } }).mockResolvedValueOnce({ response: { ok: true } });
    await submit();
    expect(create).toHaveBeenLastCalledWith(payload);
    expect(warn).not.toHaveBeenCalled();
    await submit();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Aucune donnée"));
  });
  it("propage un échec HTTP au formulaire", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    create.mockResolvedValueOnce({ response: { ok: false, status: 500 } });
    await expect(submit()).rejects.toThrow("création du signalement");
  });
});
