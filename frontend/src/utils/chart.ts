import type { Ref } from "vue";
import { Chart, registerables, type Plugin, type ChartOptions } from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import { cssVar } from "./cssVars";

// Register necessary Chart.js components and plugins
Chart.register(...registerables, ChartDataLabels);

type ChartType = "bar" | "line";

function labelColors() {
  return {
    color: cssVar("--text-default-grey") || "#161616",
    backgroundColor: cssVar("--background-default-grey") || "#fff",
  };
}

export function applyChartTheme(options: ChartOptions) {
  const colors = labelColors();
  const border = cssVar("--border-default-grey") || "#ddd";
  options.color = colors.color;
  // Chart.js expose ici des options résolues par Proxy : conserver leurs descripteurs.
  for (const scale of Object.values(options.scales ?? {})) {
    if (scale?.ticks) scale.ticks.color = colors.color;
    if (scale?.grid) scale.grid.color = border;
  }
  if (options.plugins?.datalabels) Object.assign(options.plugins.datalabels, colors);
}

/**
 * Crée ou met à jour un graphique Chart.js.
 *
 * @param canvasRef      Référence au canvas HTML
 * @param existingChart  Instance Chart.js existante (sera détruite si fournie)
 * @param labels         Tableau des labels pour l'axe des abscisses
 * @param data           Valeurs numériques à afficher
 * @param type           Type de graphique ('bar' ou 'line')
 * @returns L'instance Chart.js créée
 */
export function renderChart(
  canvasRef: Ref<HTMLCanvasElement | null>,
  existingChart: Chart | null,
  labels: string[],
  data: number[],
  type: ChartType = "bar",
): Chart | null {
  const canvas = canvasRef.value;
  if (!canvas) return null;

  // Detruire l'ancien graphique si nécessaire
  if (existingChart) {
    existingChart.destroy();
  }

  let observer: MutationObserver | undefined;
  // Les callbacks empêchent Chart.js de réutiliser une couleur d'élément du thème précédent.
  const accent = () => cssVar("--background-action-high-blue-france") || "#000091";
  const themePlugin: Plugin = {
    id: "refapp-chart-theme",
    beforeUpdate(chart) {
      applyChartTheme(chart.options);
    },
    afterDestroy() {
      observer?.disconnect();
    },
  };
  try {
    const chart = new Chart(canvas, {
      type,
      plugins: [themePlugin],
      data: {
        labels,
        datasets: [
          {
            type,
            label: type === "line" ? "IQ moyen" : "Répartition",
            data,
            backgroundColor: accent,
            borderColor: accent,
            pointBackgroundColor: accent,
            pointBorderColor: accent,
            fill: type !== "line",
            tension: type === "line" ? 0.3 : 0,
            pointRadius: type === "line" ? 4 : 0,
          },
        ],
      },
      options: {
        responsive: true,
        animation: false,
        // Chaque graphique ne contient qu’une série : conserver le survol et la légende sans pouvoir masquer toutes les données.
        events: ["mousemove", "mouseout", "touchstart", "touchmove"],
        plugins: {
          // Les mêmes valeurs sont visibles sur le graphique et disponibles dans le tableau.
          tooltip: { enabled: false },
          datalabels: {
            ...labelColors(),
            borderRadius: 2,
            padding: 2,
            align: "top",
            anchor: "end",
            clamp: true,
            formatter: (value: number) => (type === "line" ? `${value} %` : value),
          },
        },
        scales: { x: { ticks: {} }, y: { beginAtZero: true, ticks: {}, ...(type === "line" ? { max: 100 } : {}) } },
        layout: { padding: { top: 24 } },
      },
    });
    observer = new MutationObserver(() => chart.update("none"));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-fr-theme", "data-fr-scheme", "class", "style"],
    });
    return chart;
  } catch (error) {
    Chart.getChart(canvas)?.destroy();
    throw error;
  }
}
