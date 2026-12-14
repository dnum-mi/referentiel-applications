import mermaid from "mermaid";

mermaid.initialize({
  startOnLoad: false,
  theme: "default",
  securityLevel: "loose",
  // Les libellés restent du texte SVG ; aucun foreignObject n'est autorisé au nettoyage.
  htmlLabels: false,
  secure: [...(mermaid.mermaidAPI.getConfig().secure ?? []), "htmlLabels"],
  flowchart: {
    useMaxWidth: false,
    htmlLabels: false,
    nodeSpacing: 100,
    rankSpacing: 100,
  },
});

export default mermaid;
