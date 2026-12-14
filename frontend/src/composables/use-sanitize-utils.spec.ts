import { sanitizeLabel, sanitizeNodeId } from "./use-sanitize-utils";

it("prépare l'identifiant et le libellé multiligne d'un nœud du diagramme", () => {
  expect(sanitizeNodeId("API-tiers.1")).toBe("node_API_tiers_1");
  expect(sanitizeLabel('Portail "données"\nexternes')).toBe("Portail &quot;données&quot; externes");
  expect(sanitizeLabel(null)).toBe("");
});
