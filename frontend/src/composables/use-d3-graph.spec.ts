import * as d3 from "d3";
import { RelationType, Status, type GraphNodeDto, type GraphEdgeDto } from "@/client";
import { useD3Graph, type D3Node } from "./use-d3-graph";

const longLabel = "Service interministériel de traitement des demandes de subventions des associations";
const nodes: GraphNodeDto[] = [
  { id: "racine", label: longLabel, status: Status.IN_PRODUCTION },
  { id: "cible", label: "UnNomBeaucoupTropLongPourUneLigne", status: "nouveau statut" as Status },
  { id: "tiers", label: "" },
];
const links: GraphEdgeDto[] = [
  { id: "r1", sourceId: "racine", targetId: "cible", sourceLabel: longLabel, targetLabel: "Cible", type: RelationType.IS_PART_OF },
  { id: "r2", sourceId: "cible", targetId: "tiers", sourceLabel: "Cible", targetLabel: "Tiers", type: RelationType.IS_CORRELATED_WITH },
];
const open = vi.fn();

function render(custom = false, graphNodes = nodes) {
  const container = document.createElement("div");
  document.body.append(container);
  if (custom) {
    container.id = "relations:1";
    Object.defineProperties(container, { clientHeight: { value: 450 }, clientWidth: { value: 1024 } });
  }
  const accessible = { title: "Relations", descriptionId: "aide", detailsId: "transcription", nodeHref: (id: string) => "/fiche/" + id };
  const graph = useD3Graph().createInteractiveGraph(
    container,
    graphNodes,
    links,
    "racine",
    open,
    undefined,
    custom ? accessible : undefined,
  );
  const svg = container.querySelector("svg")!;
  const [root, target, third] = Array.from(svg.querySelectorAll<SVGAElement>("a"));
  return { container, graph, svg, root, target, third };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  open.mockReset();
  document.body.replaceChildren();
});

it("conserve le nom complet et la direction des relations malgré la troncature du libellé visible", () => {
  const { root, target, third, svg } = render();
  expect(svg.getAttribute("aria-labelledby")).toBe("relations-graph-title");
  expect(svg.querySelector("title")?.textContent).toContain("Graphe des relations");
  expect(svg.querySelector("desc")?.textContent).toContain("relation réciproque");
  expect(root.getAttribute("aria-label")).toBe(`${longLabel} — En production — application racine`);
  expect(svg.querySelector("desc")?.textContent).toContain(`${longLabel}, En production (application racine)`);
  expect(svg.querySelector("desc")?.textContent).toContain("nouveau statut");
  expect(root.getAttribute("href")).toBe("/applications/racine");
  expect(root.querySelectorAll("tspan")).toHaveLength(3);
  expect(root.querySelectorAll("tspan")[2].textContent).toMatch(/…$/);
  expect(target.querySelector("tspan")?.textContent).toHaveLength(21);
  expect(target.getAttribute("aria-label")).toContain("nouveau statut");
  expect(third.querySelector("tspan")?.textContent).toBe("tiers");
  const [directed, symmetric] = Array.from(svg.querySelectorAll("line"));
  expect(directed.getAttribute("marker-end")).toContain("arrow-is_part_of");
  expect(symmetric.hasAttribute("marker-end")).toBe(false);
});

it("sépare les lignes SVG et le statut, même après troncature, sans annoncer de statut absent", () => {
  const { root, target, third, svg, graph } = render();
  const visibleText = (node: SVGAElement) =>
    Array.from(node.querySelectorAll("text"), (text) => text.textContent)
      .join("")
      .trim();
  expect(visibleText(root)).toBe("Service interministériel de traitement des… En production");
  expect(visibleText(target)).toMatch(/… nouveau statut$/);
  expect(visibleText(third)).toBe("tiers");
  expect(third).toHaveAccessibleName("tiers");
  expect(svg.querySelector("desc")?.textContent).not.toContain("undefined");
  graph.cleanup();
});

it("préserve les clics modifiés du navigateur et indique la position du focus", () => {
  const { root, target } = render();
  root.focus();
  root.dispatchEvent(new MouseEvent("mouseleave"));
  expect(root.querySelector("rect")?.getAttribute("stroke-width")).toBe("4");
  target.focus();
  expect(root.querySelector("rect")?.getAttribute("stroke-width")).toBe("2");
  target.blur();
  expect(target.querySelector("rect")?.getAttribute("stroke-width")).toBe("2");
  for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"]) {
    const event = new MouseEvent("click", { [key]: true, cancelable: true });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(open).not.toHaveBeenCalled();
  const click = new MouseEvent("click", { cancelable: true });
  target.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  expect(open).toHaveBeenCalledExactlyOnceWith("cible");
});

it("déplace un nœud au clavier et à la souris en gardant la relation attachée", () => {
  const { graph, svg, root } = render();
  const edge = svg.querySelector("line")!;
  const x = Number(edge.getAttribute("x1"));
  const y = Number(edge.getAttribute("y1"));
  graph.moveNode("absent", 1, 1);
  root.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
  root.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true }));
  expect(Number(edge.getAttribute("x1"))).toBe(x);
  const key = new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, cancelable: true });
  root.dispatchEvent(key);
  expect(key.defaultPrevented).toBe(true);
  expect(Number(edge.getAttribute("x1"))).toBeCloseTo(x + 20);
  const mouse = (name: string, clientX: number, clientY: number) => {
    // jsdom ne reconnaît pas le proxy window de Vitest comme une Window native dans MouseEventInit.
    const event = new MouseEvent(name, { clientX, clientY, bubbles: true, cancelable: true });
    Object.defineProperty(event, "view", { value: window });
    return event;
  };
  root.dispatchEvent(mouse("mousedown", 100, 80));
  window.dispatchEvent(mouse("mousemove", 105, 90));
  window.dispatchEvent(mouse("mouseup", 105, 90));
  expect(Number(edge.getAttribute("x1"))).toBeCloseTo(x + 25);
  expect(Number(edge.getAttribute("y1"))).toBeCloseTo(y + 10);
});

it("repositionne les sommets et les étiquettes même si D3 n'a pas encore fourni de coordonnées", () => {
  const { graph, svg, root, target } = render();
  for (const anchor of [root, target]) {
    const datum = d3.select<SVGAElement, D3Node>(anchor).datum();
    delete datum.x;
    delete datum.y;
  }
  graph.moveNode("tiers", 1, 1);
  expect(root.getAttribute("transform")).toBe("translate(0,0)");
  expect(target.getAttribute("transform")).toBe("translate(0,0)");
  const edge = svg.querySelector("line")!;
  expect(["x1", "x2", "y1", "y2"].map((k) => edge.getAttribute(k))).toEqual(["0", "0", "0", "0"]);
  expect(svg.querySelector("text")?.getAttribute("y")).toBe("-6");
  graph.moveNode("racine", 20, 10);
  expect(root.getAttribute("transform")).toBe("translate(20,10)");
  expect(svg.querySelector("text")?.getAttribute("x")).toBe("10");
});

it("applique les commandes de zoom et de déplacement puis libère le conteneur", () => {
  const { container, graph, svg } = render(true);
  expect(svg.getAttribute("viewBox")).toBe("0 0 1024 450");
  const transform = () => svg.querySelector("g")?.getAttribute("transform");
  graph.zoomIn();
  expect(transform()).toContain("scale(1.25)");
  graph.zoomOut();
  expect(transform()).toContain("scale(1)");
  graph.pan(10, 20);
  expect(transform()).toContain("translate(10,20)");
  graph.resetZoom();
  expect(transform()).toBe("translate(0,0) scale(1)");
  graph.cleanup();
  expect(container.querySelector("svg")).toBeNull();
});

it("exporte un SVG autonome avec liens absolus, fond du thème et description locale", async () => {
  const create = vi.fn(() => "blob:graph");
  const revoke = vi.fn();
  let filename = "";
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    filename = this.download;
  });
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  const { graph, container, svg } = render(true);
  container.style.backgroundColor = "rgb(250, 250, 250)";
  graph.exportSVG();
  expect(filename).toMatch(/^graph-relations-\d{4}-\d{2}-\d{2}\.svg$/);
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:graph");
  const blob: Blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
  expect(blob.type).toContain("image/svg+xml");
  const reader = new FileReader();
  const content = new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
  });
  reader.readAsText(blob);
  const doc = new DOMParser().parseFromString(await content, "image/svg+xml");
  const clone = doc.documentElement;
  expect(clone.tagName).toBe("svg");
  expect(clone.namespaceURI).toBe("http://www.w3.org/2000/svg");
  expect(clone.getAttribute("aria-describedby")).toBe("relations_1-description");
  expect(clone.hasAttribute("aria-details")).toBe(false);
  expect(clone.querySelector("rect")?.getAttribute("fill")).toBe("rgb(250, 250, 250)");
  expect(clone.querySelector("a")?.getAttribute("href")).toBe(new URL("/fiche/racine", globalThis.location.href).href);
  expect(svg.getAttribute("aria-details")).toBe("transcription");
  expect(svg.getAttribute("aria-describedby")).toContain("aide");
  graph.cleanup();
  graph.exportSVG();
  expect(click).toHaveBeenCalledOnce();
});

it.each([3, 4])("ne signale une troncature que si le libellé dépasse trois lignes (%i lignes)", (count) => {
  const words = ["Administration", "Communication", "Exploitation", "Administration"];
  const label = words.slice(0, count).join(" ");
  const { root, graph } = render(false, [{ ...nodes[0], label }, ...nodes.slice(1)]);
  const lines = [...root.querySelectorAll("tspan")].map((span) => span.textContent?.trim());
  expect(lines).toEqual([words[0], words[1], count === 4 ? "Exploitation…" : "Exploitation"]);
  expect(root.getAttribute("aria-label")).toContain(label);
  graph.cleanup();
});
