import type { Plugin, Rollup } from "vite";

const parserRuntime = "\0mermaid-parser-runtime";

// @mermaid-js/parser livre Langium et les grammaires Mermaid dans un seul module
// préassemblé. Rollup ne sait découper qu’entre modules. On rétablit cette frontière
// à la première déclaration de grammaire, sans dépendre d’un hash ni des commentaires.
export function splitMermaidParser(): Plugin {
  let runtime: { source: string; code: string } | undefined;
  return {
    name: "mermaid-parser-runtime",
    apply: "build",
    resolveId(id) {
      if (id === parserRuntime) return id;
    },
    load(id) {
      if (id === parserRuntime) return runtime?.code;
    },
    transform(code, id) {
      if (!id.includes("/node_modules/@mermaid-js/parser/") || !code.includes("MermaidGeneratedSharedModule")) return;
      const { body } = this.parse(code);
      const boundary = body.findIndex(
        (node) =>
          node.type === "VariableDeclaration" &&
          node.declarations.some(({ id, init }) => !init && id.type === "Identifier" && id.name.endsWith("Grammar")),
      );
      if (boundary < 0) return;
      if (runtime && runtime.source !== id) {
        this.error("Plusieurs modules Mermaid définissent le moteur de grammaire. Vérifier la version du parseur et son découpage.");
      }
      const offset = (body[boundary] as Rollup.AstNode).start;
      const grammar = code.slice(offset);
      const names = body.slice(0, boundary).flatMap((node) => {
        if (node.type === "VariableDeclaration") return node.declarations.flatMap(({ id }) => (id.type === "Identifier" ? [id.name] : []));
        if ((node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") && node.id) return [node.id.name];
        return [];
      });
      // Les imports inutilisés sont ensuite éliminés par Rollup.
      const bindings = [...new Set(names)].join(", ");
      runtime = { source: id, code: code.slice(0, offset) + "\nexport { " + bindings + " };" };
      return { code: "import { " + bindings + " } from " + JSON.stringify(parserRuntime) + ";\n" + grammar, map: null };
    },
  };
}

export function manualChunks(id: string) {
  if (id === parserRuntime) return "mermaid-parser-runtime";
  if (id.includes("/node_modules/@primevue/icons/")) return "table-icons";
  if (id.includes("/node_modules/@iconify/vue/") || (id.includes("/node_modules/@gouvminint/vue-dsfr/") && id.endsWith(".js")))
    return "dsfr";
  if (/\/node_modules\/(lodash-es|dagre-d3-es|roughjs|es-toolkit|d3-(shape|path)|khroma|stylis|dayjs|@iconify\/utils)\//.test(id)) {
    return "mermaid-layout";
  }
}
