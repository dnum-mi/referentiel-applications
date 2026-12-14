import { mount } from "@vue/test-utils";
import type { RelationGraphDto } from "@/client";
import RelationGraphList from "./RelationGraphList.vue";

it("conserve le statut et le type bruts quand une valeur plus récente est inconnue du dictionnaire", () => {
  const graph = {
    rootId: "a",
    nodes: [{ id: "a", label: "Alpha", status: "futur" }],
    edges: [{ id: "x", sourceId: "a", targetId: "b", type: "relation_future" }],
  } as unknown as RelationGraphDto;
  const w = mount(RelationGraphList, {
    props: { graph, depth: 3, id: "liste" },
    global: { stubs: { RouterLink: { template: "<a><slot /></a>" } } },
  });
  expect(w.get("li").text()).toContain("futur");
  expect(w.get("tbody").text()).toContain("relation_future");
  w.unmount();
});
