import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { Permission } from "@/client/types.gen";
import ReportsTab from "./ReportsTab.vue";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const { findAll, hasPermissions } = vi.hoisted(() => ({
  findAll: vi.fn(),
  hasPermissions: vi.fn(),
}));

vi.mock("@/api", () => ({ default: { reportsControllerFindAll: findAll } }));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => ({ hasPermissions }) }));

const canManageReports = ref(false);

const report = {
  id: "report-1",
  description: "Adresse à corriger",
  notes: "",
  status: "in_pending",
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
  applicationId: null,
  application: null,
  notifierId: "notifier-1",
  notifier: { id: "notifier-1", email: "contact@example.test" },
};

const renderTab = (isActive = true, allReport = true) =>
  render(ReportsTab, {
    props: { isActive, allReport },
    global: {
      stubs: {
        DsfrButton: {
          props: ["label"],
          emits: ["click"],
          template: "<button @click=\"$emit('click')\">{{ label }}</button>",
        },
        DsfrSearchBar: {
          props: ["modelValue"],
          emits: ["update:modelValue"],
          template: `<input :value="modelValue" @input="$emit('update:modelValue',$event.target.value)">`,
        },
        RouterLink: { props: ["to"], template: '<a :href="to.params.id" :data-tab="to.params.tab"><slot /></a>' },
        RefAppTable: {
          props: ["items"],
          emits: ["page", "sort"],
          template: `<div>
          <button @click="$emit('page',{page:2,rows:10})">Page 3</button>
          <button @click="$emit('sort',{sortField:'description',sortOrder:1})">Trier</button>
          <template v-for="item in items" :key="item.id">
          <span>{{item.notifier}}</span>
          <slot name="body-application" :data="item" />
          <slot name="body-description" :data="item" />
          <slot name="body-notes" :data="item" />
          <slot name="body-status" :data="item" />
          </template></div>`,
        },
        Notes: {
          props: ["isEditing"],
          emits: ["refresh"],
          template: '<button @click="$emit(\'refresh\')" :data-testid="`notes-editing-${isEditing}`" />',
        },
        ReportStatusTag: {
          props: ["isEditing"],
          emits: ["refresh"],
          template: '<button @click="$emit(\'refresh\')" :data-testid="`status-editing-${isEditing}`" />',
        },
      },
    },
  });

describe("ReportsTab — traitement des signalements", () => {
  beforeEach(() => {
    canManageReports.value = false;
    findAll.mockReset().mockResolvedValue({ data: { results: [report], total: 1 }, response: { ok: true } });
    hasPermissions.mockImplementation(
      (permissions: Permission[]) => canManageReports.value && permissions.includes(Permission.REPORT_MANAGE),
    );
  });

  it("permet à un contributeur doté de ReportManage de modifier les notes et le statut", async () => {
    canManageReports.value = true;
    renderTab();

    const edit = await screen.findByRole("button", { name: "Modifier" });
    expect(hasPermissions).toHaveBeenCalledWith([Permission.REPORT_MANAGE]);
    await fireEvent.click(edit);

    expect(screen.getByRole("button", { name: "Arrêter de modifier" })).toBeInTheDocument();
    expect(screen.getByTestId("notes-editing-true")).toBeInTheDocument();
    expect(screen.getByTestId("status-editing-true")).toBeInTheDocument();
    await fireEvent.click(screen.getByTestId("notes-editing-true"));
    await fireEvent.click(screen.getByTestId("status-editing-true"));
    expect(findAll).toHaveBeenCalledTimes(3);
    await fireEvent.click(screen.getByRole("button", { name: "Arrêter de modifier" }));
    expect(screen.getByTestId("status-editing-false")).toBeInTheDocument();
  });

  it("ne propose pas l’édition à un lecteur sans ReportManage", async () => {
    renderTab();

    await waitFor(() => expect(screen.getByTestId("issues-table")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Modifier" })).not.toBeInTheDocument();
    expect(screen.getByTestId("notes-editing-false")).toBeInTheDocument();
    expect(screen.getByTestId("status-editing-false")).toBeInTheDocument();
  });
  it.each([true, false])("ouvre les signalements de la fiche depuis les deux listes (tous = %s)", async (allReport) => {
    const linked = { ...report, applicationId: "fiche", application: { id: "fiche", label: "Portail" } };
    findAll.mockResolvedValueOnce({ response: { ok: true }, data: { results: [linked], total: 1 } });
    renderTab(true, allReport);
    await flushPromises();
    expect(screen.getByTestId("issues-row-report-1-application")).toHaveAttribute("data-tab", "tab-reports");
    expect(screen.getByTestId("notes-editing-false")).toBeInTheDocument();
    expect(findAll).toHaveBeenCalledOnce();
  });

  it("charge à l’activation et distingue les fiches liées des signalements sans fiche", async () => {
    const impersonator = { email: "agent@example.fr" };
    const results = [
      report,
      { ...report, id: "sans-nom", application: { id: "fiche" }, notifier: null, impersonator },
      { ...report, id: "nom", application: { id: "fiche", label: "App" }, impersonator },
      { ...report, id: "archive", application: { label: "Archive" }, notifier: null },
    ];
    findAll.mockResolvedValueOnce({ response: { ok: true }, data: { results, total: results.length } });
    const { rerender } = renderTab(false);
    expect(findAll).not.toHaveBeenCalled();
    await rerender({ isActive: true });
    await flushPromises();
    expect(screen.getByTestId("issues-row-report-1-application")).toHaveTextContent("Signalement global");
    expect(screen.getByTestId("issues-row-sans-nom-application")).toHaveTextContent("Voir l'application");
    expect(screen.getByTestId("issues-row-nom-application")).toHaveAttribute("href", "fiche");
    expect(screen.getByTestId("issues-row-archive-application")).toHaveTextContent("Archive");
    expect(screen.getByText("Inconnu")).toBeVisible();
    expect(screen.getByText("Inconnu (via agent@example.fr)")).toBeVisible();
    expect(screen.getByText("contact@example.test (via agent@example.fr)")).toBeVisible();
    expect(screen.getByText("4 signalements trouvés.")).toBeInTheDocument();
  });

  it("filtre en revenant à la première page avec une seule requête, puis conserve le tri", async () => {
    vi.useFakeTimers();
    renderTab();
    await flushPromises();
    await fireEvent.click(screen.getByText("Page 3"));
    await flushPromises();
    expect(findAll).toHaveBeenLastCalledWith({ query: expect.objectContaining({ page: 2, limit: 10 }) });
    await fireEvent.click(screen.getByText("Trier"));
    await flushPromises();
    expect(findAll).toHaveBeenLastCalledWith({ query: expect.objectContaining({ sortBy: "description", order: "asc" }) });
    findAll.mockClear();
    const input = screen.getByTestId("issues-search-bar");
    await fireEvent.update(input, "adresse");
    await vi.advanceTimersByTimeAsync(300);
    expect(findAll).toHaveBeenCalledTimes(1);
    expect(findAll).toHaveBeenCalledWith({
      query: { all: true, order: "asc", sortBy: "description", page: 0, limit: 10, searchReport: "adresse" },
    });
    await fireEvent.update(input, "courriel");
    await vi.advanceTimersByTimeAsync(300);
    expect(findAll).toHaveBeenCalledTimes(2);
  });

  it.each([{ response: { ok: false } }, { response: { ok: true } }])(
    "propose de réessayer après une réponse inexploitable",
    async (response) => {
      findAll.mockResolvedValueOnce(response).mockResolvedValueOnce({ response: { ok: true }, data: { total: 0 } });
      renderTab();
      await flushPromises();
      expect(screen.getByRole("alert")).toHaveTextContent("n’ont pas pu être chargés");
      await fireEvent.click(screen.getByText("Réessayer"));
      await flushPromises();
      expect(screen.getByText("Aucun signalement recensé.")).toBeVisible();
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("ignore les succès et les rejets périmés sans écraser les signalements les plus récents", async () => {
    renderTab();
    await flushPromises();
    let succeed!: (value: unknown) => void;
    let fail!: (error: Error) => void;
    findAll
      .mockReturnValueOnce(
        new Promise((resolve) => {
          succeed = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          fail = reject;
        }),
      );
    await fireEvent.click(screen.getByText("Page 3"));
    await fireEvent.click(screen.getByText("Trier"));
    expect(screen.getByText("Chargement des signalements…")).toBeInTheDocument();
    await fireEvent.click(screen.getByTestId("status-editing-false"));
    await flushPromises();
    fail(new Error("périmé"));
    succeed({ response: { ok: true }, data: { total: 0, results: [] } });
    await flushPromises();
    expect(screen.getByText(report.description)).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
