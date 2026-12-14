import { cleanup, fireEvent, render, screen, within } from "@testing-library/vue";
import { flushPromises } from "@vue/test-utils";
import { createPinia } from "pinia";
import type { CountByIqDto } from "@/client";
import ApplicationsChart from "./ApplicationsChart.vue";
import ApplicationsIqChart from "./ApplicationsIqChart.vue";
import IqChart from "./IqChart.vue";
import { iqDistribution } from "@/utils/iq-distribution";

const { renderChart, countByMonth, countByIq, fetchIq, destroy, resize } = vi.hoisted(() => ({
  renderChart: vi.fn(),
  countByMonth: vi.fn(),
  countByIq: vi.fn(),
  fetchIq: vi.fn(),
  destroy: vi.fn(),
  resize: vi.fn(),
}));
vi.mock("@/utils/chart", () => ({ renderChart }));
vi.mock("@/api/index", () => ({
  default: {
    applicationControllerCountByMonth: countByMonth,
    applicationControllerCountByIq: countByIq,
    statsControllerGetIqAvgGrouped: fetchIq,
  },
}));

const buttons = { props: ["label", "disabled"], template: '<button :disabled="disabled">{{ label }}<slot /></button>' };
const global = {
  plugins: [createPinia()],
  stubs: {
    DsfrButton: buttons,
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
    renderChart.mockReturnValue({ destroy, resize });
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
      id: "applications-iq-chart",
      name: "Répartition des applications par IQ",
      description: /^Répartition par tranches de 5 points/,
      fallback: "Les effectifs par tranche d’IQ sont disponibles en activant le bouton « Voir le tableau ».",
    },
    {
      component: ApplicationsChart,
      id: "applications-chart",
      name: "Nombre d'applications référencées",
      description: /^Évolution mensuelle du nombre d’applications référencées/,
      fallback: "Les valeurs mensuelles sont disponibles en activant le bouton « Voir le tableau ».",
    },
    {
      component: IqChart,
      id: "iq-chart",
      name: /^Évolution de l’IQ moyen du/,
      description: /^Évolution de l’IQ moyen du/,
      fallback: "Les valeurs sont disponibles en activant le bouton « Voir le tableau ».",
    },
  ])("relie le graphique $name à son titre, sa description et son tableau", async ({ component, id, name, description, fallback }) => {
    render(component, { global });
    await flushPromises();
    const canvas = screen.getByTestId(`${id}-canvas`);
    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
    expect(canvas).toBe(renderChart.mock.calls.at(-1)![0].value);
    expect(canvas).toBeVisible();
    expect(canvas).toHaveAccessibleName(name);
    expect(canvas).toHaveAttribute("aria-details", `${id}-data`);
    const fallbackDescription = new RegExp(`${fallback.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
    expect(screen.getByText(fallback)).toBeVisible();
    expect(canvas).toHaveAccessibleDescription(description);
    expect(canvas).toHaveAccessibleDescription(fallbackDescription);
    expect(canvas).not.toHaveAccessibleDescription(/Voir le tableau.*Voir le tableau/);
    await fireEvent.click(screen.getByRole("button", { name: "Voir le tableau" }));
    expect(canvas).not.toBeVisible();
    const table = screen.getByRole("table");
    expect(table).toBeVisible();
    expect(table.closest("section")).toHaveAttribute("id", canvas.getAttribute("aria-details"));
    await fireEvent.click(screen.getByRole("button", { name: "Voir le graphique" }));
    expect(canvas).toBeVisible();
    expect(canvas).toHaveAccessibleName(name);
    expect(canvas).toHaveAccessibleDescription(fallbackDescription);
  });

  it("affiche exactement les mêmes 21 tranches et effectifs dans le graphique IQ et le tableau", async () => {
    const { container } = render(ApplicationsIqChart, { global });
    await flushPromises();
    const chartCall = renderChart.mock.calls.at(-1)!;
    const canvas = screen.getByTestId("applications-iq-chart-canvas");
    expect(canvas).toHaveAccessibleName("Répartition des applications par IQ");
    await fireEvent.click(screen.getByRole("button", { name: "Voir le tableau" }));
    const table = screen.getByRole("table", { name: "Répartition des applications par tranche d’IQ arrondi" });
    const labels = Array.from(table.querySelectorAll('tbody th[scope="row"]')).map((cell) => cell.textContent);
    const values = Array.from(table.querySelectorAll("tbody td")).map((cell) => Number(cell.textContent));
    expect(labels).toEqual(chartCall[2]);
    expect(values).toEqual(chartCall[3]);
    expect(values.reduce((a, b) => a + b, 0)).toBe(21);
    expect(container.querySelectorAll('thead th[scope="col"]')).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Voir le graphique" })).toHaveAttribute("aria-pressed", "true");
    await fireEvent.click(screen.getByRole("button", { name: "Voir le graphique" }));
    await flushPromises();
    expect(resize).toHaveBeenCalledOnce();
  });

  it("présente les mois et effectifs dans un tableau nommé et détruit le graphique au démontage", async () => {
    const { unmount } = render(ApplicationsChart, { global });
    await flushPromises();
    await fireEvent.click(screen.getByRole("button", { name: "Voir le tableau" }));
    const table = screen.getByRole("table", { name: "Nombre d’applications référencées par mois" });
    expect(table).toHaveTextContent("janvier 2026");
    expect(table).toHaveTextContent("février 2026");
    expect(Array.from(table.querySelectorAll("tbody td")).map((cell) => Number(cell.textContent))).toEqual([12, 17]);
    unmount();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("décrit une année sélectionnée et permet de trier les valeurs du tableau avec l'état de tri annoncé", async () => {
    render(IqChart, { global });
    await flushPromises();
    await fireEvent.update(screen.getByLabelText("Du"), "2025-01-01");
    await fireEvent.update(screen.getByLabelText("Au"), "2025-12-31");
    await flushPromises();
    expect(screen.getByRole("heading", { name: "Évolution de l’IQ moyen du 01/01/2025 au 31/12/2025" })).toBeInTheDocument();
    expect(fetchIq).toHaveBeenLastCalledWith({ query: { from: "2025-01-01", to: "2025-12-31", groupBy: "month" } });
    await fireEvent.click(screen.getByRole("button", { name: "Voir le tableau" }));
    const table = screen.getByRole("table", { name: "IQ moyen du 01/01/2025 au 31/12/2025" });
    await fireEvent.click(within(table).getByRole("button", { name: "IQ moyen : trier par ordre croissant" }));
    expect(table.querySelectorAll("tbody td")[0]).toHaveTextContent("72.5");
    expect(within(table).getByRole("columnheader", { name: /IQ moyen/ })).toHaveAttribute("aria-sort", "ascending");
    await fireEvent.click(within(table).getByRole("button", { name: "IQ moyen : trier par ordre décroissant" }));
    expect(table.querySelectorAll("tbody td")[0]).toHaveTextContent("81.3");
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
    renderChart.mockImplementationOnce(() => {
      throw new Error("Échec graphique");
    });
    render(component, { global });
    await flushPromises();
    expect(screen.getByRole("alert")).toHaveTextContent("Impossible d’afficher le graphique");
    const table = screen.getByRole("table", { name: caption });
    expect(table).toBeVisible();
    expect(table.querySelectorAll("tbody tr").length).toBeGreaterThan(0);
    expect(screen.getByTestId(canvas)).not.toBeVisible();
    expect(screen.queryByRole("button", { name: /Voir le (tableau|graphique)/ })).not.toBeInTheDocument();
  });

  it("associe le canvas IQ à une figure nommée avec le texte exact de sa légende", async () => {
    render(IqChart, { global });
    await flushPromises();
    const figure = screen.getByRole("figure");
    const caption = figure.querySelector("figcaption")?.textContent?.replaceAll(/\s+/g, " ").trim();
    expect(figure).toHaveAttribute("role", "figure");
    expect(figure).toHaveAttribute("aria-label", caption);
    expect(figure).toHaveAccessibleName(/Évolution de l’IQ moyen du.*IQ moyen en pourcentage/);
    expect(within(figure).getByTestId("iq-chart-canvas")).toBeInstanceOf(HTMLCanvasElement);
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
    expect(renderChart.mock.calls.at(-1)![3]).toEqual([95]);
    await fireEvent.click(screen.getByRole("button", { name: "Voir le tableau" }));
    expect(screen.getByRole("table")).toHaveTextContent("2025-12");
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
    const labels = renderChart.mock.calls.at(-1)![2] as string[];
    expect(labels[0]).toMatch(/^Semaine du 05/);
    expect(labels[1]).toMatch(/^Semaine du 12/);
    await fireEvent.click(screen.getByRole("button", { name: "Voir le tableau" }));
    expect(Array.from(screen.getByRole("table").querySelectorAll("tbody th")).map((cell) => cell.textContent)).toEqual([
      "2026-01-05",
      "2026-01-12",
    ]);
  });

  it.each([
    { component: ApplicationsChart, api: countByMonth },
    { component: ApplicationsIqChart, api: countByIq },
  ])("n’affiche aucun graphique en cas de réponse API invalide", async ({ component, api }) => {
    api.mockResolvedValueOnce({ response: { ok: false } });
    render(component, { global });
    await flushPromises();
    expect(screen.getByRole("alert")).toHaveTextContent("Erreur lors du chargement des données");
    expect(renderChart).not.toHaveBeenCalled();
    expect(screen.getByTestId(/-chart-canvas$/)).not.toBeVisible();
  });

  it("détruit le graphique quand la période ne contient plus de données", async () => {
    render(IqChart, { global });
    await flushPromises();
    fetchIq.mockResolvedValueOnce({ response: { ok: true }, data: [] });
    await fireEvent.update(screen.getByLabelText("Du"), "2025-02-01");
    await flushPromises();
    expect(screen.getByTestId("iq-chart-no-data")).toHaveTextContent("Aucune donnée");
    expect(destroy).toHaveBeenCalledOnce();
    expect(screen.getByTestId("iq-chart-canvas")).not.toBeVisible();
  });

  it("trie les libellés de mois du tableau et réajuste le graphique au retour", async () => {
    render(IqChart, { global });
    await flushPromises();
    await fireEvent.click(screen.getByRole("button", { name: "Voir le tableau" }));
    const table = screen.getByRole("table");
    const sort = within(table).getAllByRole("button")[0];
    await fireEvent.click(sort);
    expect(sort.closest("th")).toHaveAttribute("aria-sort", "ascending");
    await fireEvent.click(screen.getByRole("button", { name: /Voir le graphique/ }));
    await flushPromises();
    expect(resize).toHaveBeenCalledOnce();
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
    expect(renderChart).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("conserve l’année exacte d’une date à plus de quatre chiffres", async () => {
    render(IqChart, { global });
    await flushPromises();
    await fireEvent.update(screen.getByLabelText("Au"), "10000-10-10");
    await flushPromises();
    expect(screen.getByRole("heading")).toHaveTextContent("10000-10-10");
  });
});
