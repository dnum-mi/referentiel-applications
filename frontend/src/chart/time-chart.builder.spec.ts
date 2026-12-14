import * as d3 from "d3";
import type { TechnicalDebtPoint } from "@/composables/use-application-search";
import { TimeChartBuilder } from "./time-chart.builder";

const point: TechnicalDebtPoint = {
  id: "fiche/1",
  label: "Portefeuille",
  shortName: "Portefeuille",
  technicalDebtInfo: { businessMaturity: 5, technicalMaturity: 1, costContainment: 5 },
};
const second: TechnicalDebtPoint = {
  ...point,
  id: "2",
  label: "Aide",
  shortName: null,
  technicalDebtInfo: { businessMaturity: 1, technicalMaturity: 5, costContainment: Number.NaN },
};

function renderChart(data: TechnicalDebtPoint[]) {
  const root = document.createElement("div");
  document.body.append(root);
  const svg = d3.select(root).append("svg");
  const group = svg.append("g");
  const scale = d3.scaleLinear().domain([1, 5]);
  const chart = new TimeChartBuilder(
    group,
    svg,
    root,
    {
      x: scale.copy().range([0, 300]),
      y: scale.copy().range([200, 0]),
      radius: scale.copy().range([4, 12]),
      color: d3.scaleSequential(d3.interpolateYlOrRd).domain([1, 5]),
    },
    { plotWidth: 300, plotHeight: 200, margin: { left: 0, right: 0, top: 0, bottom: 0 } },
    data,
  );
  chart.drawBubbles().drawColorLegend();
  const links = Array.from(root.querySelectorAll<SVGAElement>("a"));
  const tooltip = root.querySelector<HTMLElement>('[role="tooltip"]')!;
  return { links, tooltip, root, chart };
}

afterEach(() => vi.useRealTimers());

it("place les maturités métier et technique sur leurs axes et écarte les données incomplètes", () => {
  const { links, tooltip, root, chart } = renderChart([
    point,
    second,
    { ...point, id: "absente", technicalDebtInfo: null },
    { ...point, id: "partielle", technicalDebtInfo: { technicalMaturity: 3 } },
    { ...point, id: "invalide", technicalDebtInfo: { technicalMaturity: Number.NaN, businessMaturity: 4 } },
    { ...point, id: "infini", technicalDebtInfo: { technicalMaturity: 3, businessMaturity: Infinity } },
  ]);
  try {
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "/applications/fiche%2F1");
    const first = links[0].querySelector("circle")!;
    expect(first).toHaveAttribute("cx", "300");
    expect(first).toHaveAttribute("cy", "200");
    expect(first).toHaveAttribute("r", "12");
    const fallback = links[1].querySelector("circle")!;
    expect(fallback).toHaveAttribute("cx", "0");
    expect(fallback).toHaveAttribute("cy", "0");
    expect(fallback).toHaveAttribute("stroke-dasharray", "3 2");
    expect(links[1]).toHaveAttribute("aria-label", expect.stringContaining("MCO : non renseignée"));
    expect(root.querySelector("linearGradient")).toHaveAttribute("id", "time-chart-cost-gradient");
    expect(root.querySelector("rect")).toHaveAttribute("fill", "url(#time-chart-cost-gradient)");
    links[0].focus();
    expect(tooltip).toBeVisible();
    expect(links[0]).toHaveAttribute("aria-describedby", "time-chart-tooltip");
    expect(tooltip.textContent?.match(/Portefeuille/g)).toHaveLength(1);
    expect(tooltip).toHaveTextContent("Maturité technique : 1. Maturité métier : 5.");
  } finally {
    chart.destroy();
    root.remove();
  }
});

it("ignore un ancien événement de perte de focus et réserve Échap à l’infobulle ouverte", () => {
  vi.useFakeTimers();
  const { links, tooltip, root, chart } = renderChart([point, second]);
  try {
    const key = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
    expect(key("Escape")).toBe(true);
    links[0].focus();
    links[1].focus();
    links[0].dispatchEvent(new FocusEvent("blur"));
    vi.advanceTimersByTime(250);
    expect(tooltip).toHaveTextContent("Aide");
    expect(key("ArrowDown")).toBe(true);
    expect(links[1]).toHaveAttribute("aria-describedby", tooltip.id);
    expect(key("Escape")).toBe(false);
    expect(tooltip).not.toBeVisible();
    expect(key("Escape")).toBe(true);
    links[1].blur();
    vi.advanceTimersByTime(250);
    expect(tooltip).not.toBeVisible();
  } finally {
    chart.destroy();
    root.remove();
  }
});

it("annule une fermeture différée au retour du pointeur et nettoie les interactions au démontage", () => {
  vi.useFakeTimers();
  const { links, tooltip, root, chart } = renderChart([point, second]);
  try {
    links[0].dispatchEvent(new MouseEvent("mouseenter"));
    links[0].dispatchEvent(new MouseEvent("mouseleave"));
    vi.advanceTimersByTime(150);
    links[1].dispatchEvent(new MouseEvent("mouseenter"));
    vi.advanceTimersByTime(150);
    expect(tooltip).toHaveTextContent("Aide");
    expect(tooltip).toBeVisible();
    links[1].dispatchEvent(new MouseEvent("mouseleave"));
    chart.destroy();
    vi.advanceTimersByTime(250);
    expect(root.querySelector('[role="tooltip"]')).toBeNull();
    expect(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }))).toBe(true);
  } finally {
    chart.destroy();
    root.remove();
  }
});
