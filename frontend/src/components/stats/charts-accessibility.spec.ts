import { cleanup, fireEvent, render, screen, within } from "@testing-library/vue";
import { flushPromises } from "@vue/test-utils";
import { createPinia } from "pinia";
import { ref } from "vue";
import { Roles, type CountByIqDto } from "@/client";
import ApplicationsChart from "./ApplicationsChart.vue";
import ApplicationsIqChart from "./ApplicationsIqChart.vue";
import IqChart from "./IqChart.vue";
import { iqDistribution } from "@/utils/iq-distribution";

const { countByMonth, countByIq, fetchIq } = vi.hoisted(() => ({
  countByMonth: vi.fn(),
  countByIq: vi.fn(),
  fetchIq: vi.fn(),
}));
const userStore = { user: null as { role: Roles; scopeOrganizationId: string } | null };
vi.mock("@/stores/userStore", () => ({ useUserStore: () => userStore }));
const plotWidth = ref(0);
vi.mock("@vueuse/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vueuse/core")>()),
  useElementSize: () => ({ width: plotWidth }),
}));
vi.mock("@gouvfr/dsfr-chart/BarChart", () => ({}));
vi.mock("@gouvfr/dsfr-chart/LineChart", () => ({}));

async function chartData(attribute: "x" | "y") {
  await vi.waitFor(() => expect(document.querySelector("bar-chart, line-chart")).not.toBeNull());
  return JSON.parse(document.querySelector("bar-chart, line-chart")!.getAttribute(attribute)!)[0];
}
vi.mock("@/api/index", () => ({
  default: {
    applicationControllerCountByMonth: countByMonth,
    applicationControllerCountByIq: countByIq,
    statsControllerGetIqAvgGrouped: fetchIq,
  },
}));

const global = {
  plugins: [createPinia()],
  stubs: {
    DsfrInput: {
      props: ["modelValue", "label", "type"],
      emits: ["update:modelValue"],
      template:
        '<label>{{ label }}<input :type="type" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /></label>',
    },
    DsfrSelect: {
      props: ["modelValue", "label", "options"],
      emits: ["update:modelValue"],
      template:
        '<label>{{ label }}<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="option in options" :value="option.value">{{ option.text }}</option></select></label>',
    },
  },
};

describe("Statistiques — données équivalentes et commandes de lecture", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userStore.user = null;
    plotWidth.value = 0;
    global.plugins = [createPinia()];
    countByMonth.mockResolvedValue({
      response: { ok: true },
      data: [
        { month: "2026-01", total: 12 },
        { month: "2026-02", total: 17 },
      ],
    });
    countByIq.mockResolvedValue({
      response: { ok: true },
      data: [
        { iq: 0, total: 1 },
        { iq: 4.49, total: 2 },
        { iq: 4.5, total: 3 },
        { iq: 5, total: 4 },
        { iq: 99.5, total: 5 },
        { iq: 100, total: 6 },
      ],
    });
    fetchIq.mockResolvedValue({
      response: { ok: true },
      data: [
        { label: "2026-01", moyenne: 72.5 },
        { label: "2026-02", moyenne: 81.3 },
      ],
    });
  });
  afterEach(cleanup);

  it.each([
    { moyenne: 0, expected: "0 %" },
    { moyenne: 81.5, expected: "81,5 %" },
    { moyenne: null, expected: "Aucune application du périmètre ne dispose d’un IQ." },
  ])("affiche uniquement l’IQ du jour dans le périmètre administratif ($moyenne)", async ({ moyenne, expected }) => {
    userStore.user = { role: Roles.ADMIN, scopeOrganizationId: "org" };
    fetchIq.mockResolvedValueOnce({ response: { ok: true }, data: moyenne == null ? [] : [{ label: "2026-03-01", moyenne }] });
    render(IqChart, { global });
    expect(await screen.findByText(expected)).toBeVisible();
    expect(screen.getByRole("heading", { name: "IQ moyen du jour" })).toBeVisible();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByLabelText("Du")).toBeNull();
    expect(fetchIq).toHaveBeenCalledExactlyOnceWith({ query: { from: undefined, to: undefined, groupBy: "day" } });
  });

  it("signale le chargement puis une erreur sur l’IQ du périmètre", async () => {
    userStore.user = { role: Roles.ADMIN, scopeOrganizationId: "org" };
    fetchIq.mockResolvedValueOnce({ response: { ok: false } });
    render(IqChart, { global });
    expect(screen.getByText("Chargement…")).toBeVisible();
    expect(await screen.findByRole("alert")).toHaveTextContent("Impossible de charger les statistiques IQ");
  });

  it("agrège les IQ arrondis aux frontières des tranches, conserve tous les effectifs et complète les tranches vides", () => {
    const counts: CountByIqDto[] = [
      { iq: 4.49, total: 2 },
      { iq: 4.5, total: 3 },
      { iq: 99.49, total: 5 },
      { iq: 99.5, total: 7 },
      { iq: 100, total: 11 },
    ];
    const rows = iqDistribution(counts);
    expect(rows).toHaveLength(21);
    expect(rows[0]).toEqual({ iq: "0–4 %", total: 2 });
    expect(rows[1]).toEqual({ iq: "5–9 %", total: 3 });
    expect(rows[19]).toEqual({ iq: "95–99 %", total: 5 });
    expect(rows[20]).toEqual({ iq: "100 %", total: 18 });
    expect(rows.reduce((sum, row) => sum + row.total, 0)).toBe(28);
  });

  it.each([
    {
      component: ApplicationsIqChart,
      name: "Répartition des applications par IQ",
      description: /^Répartition par tranches de 5 points/,
    },
    {
      component: ApplicationsChart,
      name: "Nombre d'applications référencées",
      description: /^Évolution mensuelle du nombre d’applications référencées/,
    },
    {
      component: IqChart,
      name: /^Évolution de l’IQ moyen du/,
      description: /^Évolution de l’IQ moyen du/,
    },
  ])("associe le graphique $name à sa description accessible", async ({ component, name, description }) => {
    render(component, { global });
    await flushPromises();
    const canvas = screen.getByRole("img", { name });
    const selector = screen.getByRole("group", { name: `Mode d’affichage – ${screen.getByRole("heading", { name }).textContent}` });
    const graph = within(selector).getByRole("radio", { name: "Graphique" });
    const data = within(selector).getByRole("radio", { name: "Tableau" });
    expect(graph).toBeChecked();
    expect(data).not.toBeChecked();
    const fallbackDescription = /Sélectionnez « Tableau » pour consulter les valeurs\.$/;
    expect(canvas).toBeVisible();
    expect(canvas).not.toHaveAccessibleDescription(/Sélectionnez « Tableau ».*Sélectionnez « Tableau »/);
    expect(canvas).toHaveAccessibleDescription(description);
    expect(canvas).toHaveAccessibleDescription(fallbackDescription);
    await fireEvent.click(data);
    const table = screen.getByRole("table");
    expect(table).toBeVisible();
    expect(canvas).toHaveAttribute("aria-details", table.closest("section")!.id);
    expect(canvas).not.toBeVisible();
    expect(data).toBeChecked();
    await fireEvent.click(graph);
    expect(table).not.toBeVisible();
    expect(canvas).toBeVisible();
    expect(graph).toBeChecked();
    expect(screen.getByRole("img", { name })).toHaveAccessibleDescription(fallbackDescription);
  });

  it("affiche exactement les mêmes 21 tranches et effectifs dans le graphique IQ et le tableau", async () => {
    const { container } = render(ApplicationsIqChart, { global });
    await flushPromises();
    const chartLabels = await chartData("x");
    const chartValues = await chartData("y");
    const canvas = screen.getByTestId("applications-iq-chart-canvas");
    expect(canvas).toHaveAccessibleName("Répartition des applications par IQ");
    await fireEvent.click(screen.getByRole("radio", { name: "Tableau" }));
    const table = screen.getByRole("table", { name: "Répartition des applications par tranche d’IQ arrondi" });
    const labels = Array.from(table.querySelectorAll('tbody th[scope="row"]')).map((cell) => cell.textContent);
    const values = Array.from(table.querySelectorAll("tbody td")).map((cell) => Number(cell.textContent));
    expect(labels).toEqual(chartLabels);
    expect(values).toEqual(chartValues);
    expect(values.reduce((a, b) => a + b, 0)).toBe(21);
    expect(container.querySelectorAll('thead th[scope="col"]')).toHaveLength(2);
    expect(screen.getByRole("radio", { name: "Tableau" })).toBeChecked();
    await fireEvent.click(screen.getByRole("radio", { name: "Graphique" }));
    await flushPromises();
    expect(canvas).toBeVisible();
  });

  it("présente les mois et effectifs dans un tableau nommé identique au graphique", async () => {
    render(ApplicationsChart, { global });
    await flushPromises();
    await fireEvent.click(screen.getByRole("radio", { name: "Tableau" }));
    const table = screen.getByRole("table", { name: "Nombre d’applications référencées par mois" });
    expect(table).toHaveTextContent("janvier 2026");
    expect(table).toHaveTextContent("février 2026");
    expect(Array.from(table.querySelectorAll("tbody td")).map((cell) => Number(cell.textContent))).toEqual([12, 17]);
    expect(await chartData("x")).toEqual(["janvier 2026", "février 2026"]);
    expect(await chartData("y")).toEqual([12, 17]);
  });

  it("décrit une année sélectionnée et permet de trier les valeurs du tableau avec l'état de tri annoncé", async () => {
    render(IqChart, { global });
    await flushPromises();
    await fireEvent.update(screen.getByLabelText("Du"), "2025-01-01");
    await fireEvent.update(screen.getByLabelText("Au"), "2025-12-31");
    await flushPromises();
    expect(screen.getByRole("heading", { name: "Évolution de l’IQ moyen du 01/01/2025 au 31/12/2025" })).toBeInTheDocument();
    expect(fetchIq).toHaveBeenLastCalledWith({ query: { from: "2025-01-01", to: "2025-12-31", groupBy: "month" } });
    await fireEvent.click(screen.getByRole("radio", { name: "Tableau" }));
    const table = screen.getByRole("table", { name: "IQ moyen du 01/01/2025 au 31/12/2025" });
    await fireEvent.click(within(table).getByRole("button", { name: "IQ moyen (%) : trier par ordre croissant" }));
    expect(table.querySelectorAll("tbody td")[0]).toHaveTextContent("72,5");
    expect(within(table).getByRole("columnheader", { name: /IQ moyen/ })).toHaveAttribute("aria-sort", "ascending");
    await fireEvent.click(within(table).getByRole("button", { name: "IQ moyen (%) : trier par ordre décroissant" }));
    expect(table.querySelectorAll("tbody td")[0]).toHaveTextContent("81,3");
    expect(within(table).getByRole("columnheader", { name: /IQ moyen/ })).toHaveAttribute("aria-sort", "descending");
  });

  it("termine le chargement IQ en erreur avec une alerte lisible et un tableau masqué", async () => {
    fetchIq.mockRejectedValueOnce(new Error("Échec réseau"));
    render(IqChart, { global });
    await flushPromises();
    expect(screen.getByRole("alert")).toHaveTextContent("Impossible de charger les statistiques IQ");
    expect(screen.queryByTestId("iq-chart-loading")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it.each(["Du", "Au"])("conserve une période et un graphique valides quand la date %s est effacée", async (label) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T11:00:00Z"));
    try {
      render(IqChart, { global });
      await flushPromises();
      await fireEvent.update(screen.getByLabelText(label), "");
      await flushPromises();
      expect(fetchIq).toHaveBeenLastCalledWith({ query: { from: "2026-07-01", to: "2026-12-03", groupBy: "month" } });
      expect(screen.getByRole("heading", { name: "Évolution de l’IQ moyen du 01/07/2026 au 03/12/2026" })).toBeVisible();
      expect(screen.getByTestId("iq-chart-canvas")).toBeVisible();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { component: ApplicationsChart, caption: "Nombre d’applications référencées par mois", canvas: "applications-chart-canvas" },
    {
      component: ApplicationsIqChart,
      caption: "Répartition des applications par tranche d’IQ arrondi",
      canvas: "applications-iq-chart-canvas",
    },
    { component: IqChart, caption: /^IQ moyen du/, canvas: "iq-chart-canvas" },
  ])("garde le tableau $caption accessible lorsque seul le graphique échoue", async ({ component, caption, canvas }) => {
    render(component, { global });
    await chartData("x");
    await fireEvent(document.querySelector("bar-chart, line-chart")!, new Event("chart-error"));
    expect(screen.getByRole("alert")).toHaveTextContent("Impossible d’afficher le graphique");
    const table = screen.getByRole("table", { name: caption });
    expect(table).toBeVisible();
    expect(table.querySelectorAll("tbody tr").length).toBeGreaterThan(0);
    expect(screen.getByTestId(canvas)).not.toBeVisible();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("associe le canvas IQ à une figure nommée avec le texte exact de sa légende", async () => {
    render(IqChart, { global });
    await flushPromises();
    const figure = screen.getByRole("figure");
    const caption = figure.querySelector("figcaption")?.textContent?.replaceAll(/\s+/g, " ").trim();
    expect(figure).toHaveAttribute("role", "figure");
    expect(figure).toHaveAttribute("aria-label", caption);
    expect(figure).toHaveAccessibleName(/Évolution de l’IQ moyen du.*IQ moyen en pourcentage/);
    expect(within(figure).getByRole("img")).toBe(screen.getByTestId("iq-chart-canvas"));
  });

  it("ignore la réponse IQ d'une ancienne période reçue après la période courante", async () => {
    type Response = { response: { ok: true }; data: { label: string; moyenne: number }[] };
    let finishOld!: (value: Response) => void;
    let finishCurrent!: (value: Response) => void;
    render(IqChart, { global });
    await flushPromises();
    fetchIq.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finishOld = resolve;
      }),
    );
    await fireEvent.update(screen.getByLabelText("Du"), "2025-01-01");
    await flushPromises();
    fetchIq.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finishCurrent = resolve;
      }),
    );
    await fireEvent.update(screen.getByLabelText("Au"), "2025-12-31");
    await flushPromises();
    finishCurrent({ response: { ok: true }, data: [{ label: "2025-12", moyenne: 95 }] });
    await flushPromises();
    finishOld({ response: { ok: true }, data: [{ label: "2025-01", moyenne: 7 }] });
    await flushPromises();
    expect(await chartData("y")).toEqual([95]);
    await fireEvent.click(screen.getByRole("radio", { name: "Tableau" }));
    expect(screen.getByRole("table")).toHaveTextContent("déc. 2025");
    expect(screen.getByRole("table").querySelector("tbody td")).toHaveTextContent("95");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("distingue les semaines d'un même mois sur l'axe et conserve leurs dates précises dans le tableau", async () => {
    render(IqChart, { global });
    await flushPromises();
    fetchIq.mockResolvedValueOnce({
      response: { ok: true },
      data: [
        { label: "2026-01-05", moyenne: 70 },
        { label: "2026-01-12", moyenne: 90 },
      ],
    });
    await fireEvent.update(screen.getByLabelText("Regrouper par"), "week");
    await flushPromises();
    const labels = await chartData("x");
    expect(labels).toEqual(["05/01/2026", "12/01/2026"]);
    await fireEvent.click(screen.getByRole("radio", { name: "Tableau" }));
    expect(screen.getByRole("columnheader", { name: /Semaine du/ })).toBeVisible();
    expect(Array.from(screen.getByRole("table").querySelectorAll("tbody th")).map((cell) => cell.textContent)).toEqual(labels);
  });

  it.each([
    { component: ApplicationsChart, api: countByMonth },
    { component: ApplicationsIqChart, api: countByIq },
  ])("n’affiche aucun graphique en cas de réponse API invalide", async ({ component, api }) => {
    api.mockResolvedValueOnce({ response: { ok: false } });
    render(component, { global });
    await flushPromises();
    expect(screen.getByRole("alert")).toHaveTextContent("Erreur lors du chargement des données");
    expect(document.querySelector("bar-chart, line-chart")).toBeNull();
    expect(screen.getByTestId(/-chart-canvas$/)).not.toBeVisible();
  });

  it("retire le graphique quand la période ne contient plus de données", async () => {
    render(IqChart, { global });
    await flushPromises();
    expect(await chartData("y")).toEqual([72.5, 81.3]);
    fetchIq.mockResolvedValueOnce({ response: { ok: true }, data: [] });
    await fireEvent.update(screen.getByLabelText("Du"), "2025-02-01");
    await flushPromises();
    expect(screen.getByTestId("iq-chart-no-data")).toHaveTextContent("Aucune donnée");
    expect(document.querySelector("line-chart")).toBeNull();
    expect(screen.getByRole("radio", { name: "Tableau" })).toBeDisabled();
    expect(screen.getByTestId("iq-chart-canvas")).not.toBeVisible();
  });

  it("trie les mois chronologiquement sans inverser la courbe au retour", async () => {
    render(IqChart, { global });
    await flushPromises();
    await fireEvent.click(screen.getByRole("radio", { name: "Tableau" }));
    const table = screen.getByRole("table");
    const sort = within(table).getAllByRole("button")[0];
    await fireEvent.click(sort);
    expect(sort.closest("th")).toHaveAttribute("aria-sort", "ascending");
    expect(within(table).getAllByRole("rowheader")[0]).toHaveTextContent("janv. 2026");
    await fireEvent.click(sort);
    expect(sort.closest("th")).toHaveAttribute("aria-sort", "descending");
    expect(within(table).getAllByRole("rowheader")[0]).toHaveTextContent("févr. 2026");
    await fireEvent.click(screen.getByRole("radio", { name: "Graphique" }));
    expect(screen.getByRole("img")).toBeVisible();
    expect(await chartData("y")).toEqual([72.5, 81.3]);
  });

  it("ignore une erreur reçue après démontage", async () => {
    const pending = Promise.withResolvers<never>();
    fetchIq.mockReturnValueOnce(pending.promise);
    const { unmount } = render(IqChart, { global });
    await flushPromises();
    expect(screen.getByTestId("iq-chart-loading")).toBeInTheDocument();
    unmount();
    pending.reject(new Error("annulée"));
    await flushPromises();
    expect(document.querySelector("bar-chart, line-chart")).toBeNull();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("conserve l’année exacte d’une date à plus de quatre chiffres", async () => {
    render(IqChart, { global });
    await flushPromises();
    await fireEvent.update(screen.getByLabelText("Au"), "10000-10-10");
    await flushPromises();
    expect(screen.getByRole("heading")).toHaveTextContent("10000-10-10");
  });

  it.each([
    { component: ApplicationsChart, ratio: 3, orientation: "verticales" },
    { component: ApplicationsIqChart, ratio: 900 / (28 * 21), orientation: "horizontales" },
  ])("redimensionne les barres $orientation lorsque la largeur devient connue", async ({ component, ratio }) => {
    render(component, { global });
    await chartData("x");
    const plot = document.querySelector("bar-chart");
    expect(plot).toHaveAttribute("aspect-ratio", "1");
    plotWidth.value = 900;
    await flushPromises();
    expect(plot).toHaveAttribute("aspect-ratio", String(ratio));
  });

  it("affiche le tableau quand le module de tracé est indisponible", async () => {
    vi.doMock("@gouvfr/dsfr-chart/BarChart", () => {
      throw new Error("Chargement impossible");
    });
    try {
      render(ApplicationsChart, { global });
      expect(await screen.findByRole("alert")).toHaveTextContent("Impossible d’afficher le graphique");
      expect(screen.getByRole("table")).toHaveTextContent("janvier 2026");
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
    } finally {
      vi.doMock("@gouvfr/dsfr-chart/BarChart", () => ({}));
    }
  });
});
