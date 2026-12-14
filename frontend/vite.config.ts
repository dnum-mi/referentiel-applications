import { fileURLToPath, URL } from "node:url";

import { vueDsfrAutoimportPreset, vueDsfrComponentResolver } from "@gouvminint/vue-dsfr/meta";
import vue from "@vitejs/plugin-vue";
import vueJsx from "@vitejs/plugin-vue-jsx";
import AutoImport from "unplugin-auto-import/vite";
import Components from "unplugin-vue-components/vite";
import { defineConfig, type Plugin, type Rollup } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const parserRuntime = "\0mermaid-parser-runtime";

// @mermaid-js/parser livre Langium et les grammaires Mermaid dans un seul module
// préassemblé. Rollup ne sait découper qu’entre modules. On rétablit cette frontière
// à la première déclaration de grammaire, sans dépendre d’un hash ni des commentaires.
function splitMermaidParser(): Plugin {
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

function manualChunks(id: string) {
  if (id === parserRuntime) return "mermaid-parser-runtime";
  if (id.includes("/node_modules/@primevue/icons/")) return "table-icons";
  if (id.includes("/node_modules/@iconify/vue/") || (id.includes("/node_modules/@gouvminint/vue-dsfr/") && id.endsWith(".js")))
    return "dsfr";
  if (/\/node_modules\/(lodash-es|dagre-d3-es|roughjs|es-toolkit|d3-(shape|path)|khroma|stylis|dayjs|@iconify\/utils)\//.test(id)) {
    return "mermaid-layout";
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(process.env.VERSION || "development"),
  },
  build: {
    rollupOptions: {
      // Ne pas entraîner les dépendances partagées (Vue, Pinia…) dans les modules différés.
      output: { onlyExplicitManualChunks: true, manualChunks },
    },
  },
  plugins: [
    splitMermaidParser(),
    vue(),
    vueJsx(),
    VitePWA({
      // L'utilisateur choisit le moment du rechargement, après avoir enregistré.
      registerType: "prompt",
      includeAssets: ["favicon.svg", "safari-pinned-tab.svg"],
      workbox: {
        maximumFileSizeToCacheInBytes: 5000000, // Pour le CSS du DSFR :-/
        navigateFallbackDenylist: [/^\/api*/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/api"),
            handler: "NetworkOnly",
          },
        ],
      },
      manifest: {
        name: "Référentiel des applications",
        lang: "fr",
        short_name: "RefApp",
        theme_color: "#ffffff",
        background_color: "#ffffff",
        icons: [
          {
            src: "/android-chrome-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "/android-chrome-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
        ],
        display: "standalone",
      },
    }),
    AutoImport({
      include: [/\.[tj]sx?$/, /\.vue$/, /\.vue\?vue/],
      imports: ["vue", "vue-router", "pinia", "vitest", vueDsfrAutoimportPreset],
      vueTemplate: true,
      dts: "./src/auto-imports.d.ts",
    }),
    Components({
      extensions: ["vue"],
      dirs: ["src/components"], // Autoimport de vos composants qui sont dans le dossier `src/components`
      include: [/\.vue$/, /\.vue\?vue/],
      dts: "./src/components.d.ts",
      resolvers: [
        vueDsfrComponentResolver, // Autoimport des composants de VueDsfr dans les templates
      ],
    }),
  ],
  base: process.env.BASE_URL || "/",
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
    dedupe: ["vue"],
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.API_BASE_URL ?? "http://backend:3500",
        changeOrigin: true,
      },
    },
  },
});
