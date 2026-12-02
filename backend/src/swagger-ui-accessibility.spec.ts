import type { INestApplication } from "@nestjs/common";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { JSDOM } from "jsdom";
import {
  parseJsonConfigFileContent,
  readConfigFile,
  sys,
  transpileModule,
} from "typescript";
import { setupSwagger } from "./swagger-config";
import {
  swaggerAccessibilityPlugin,
  swaggerDownloadUrlPlugin,
} from "./swagger-ui-accessibility";

type Props = Record<string, unknown>;
interface RenderedElement {
  component: unknown;
  props: Props;
  children: unknown[];
}

function createReactFixture() {
  return {
    Component: class {
      constructor(public props: Props) {}
    },
    createElement(component: unknown, props: Props, ...children: unknown[]) {
      return { component, props, children };
    },
    createRef<T>() {
      return { current: null as T | null };
    },
  };
}

function browserTestContext(context: Record<string, unknown> = {}) {
  // Istanbul inserts calls to a file-local counter into serialized functions.
  // Share only those counters with the sandbox so these behavior tests still
  // contribute coverage. The production compilation is tested separately below
  // without any instrumentation runtime or other server globals.
  const source = swaggerAccessibilityPlugin.toString();
  const coverage = (
    globalThis as typeof globalThis & {
      __coverage__?: Record<string, unknown>;
    }
  ).__coverage__;
  const counters: Record<string, () => unknown> = {};
  for (const [, name] of source.matchAll(/\b(cov_\w+)\(\)/g)) {
    const fileCoverage =
      coverage?.[require.resolve("./swagger-ui-accessibility")];
    if (!fileCoverage)
      throw new Error("Missing Istanbul counter for Swagger plugin");
    counters[name] = () => fileCoverage;
  }
  return { ...context, ...counters };
}

describe("Swagger accessibility plugin", () => {
  it("marks authored French and English text without forcing a language on Swagger's interface", () => {
    const specification = {
      toJS: jest.fn().mockReturnValue({
        info: { description: "Texte français" },
        paths: { "/test": { get: { summary: "Read the application" } } },
        "x-refapp-documentation-language": {
          default: "fr",
          englishTexts: ["Read the application"],
        },
      }),
    };
    const plugin = swaggerAccessibilityPlugin({
      React: createReactFixture(),
      specSelectors: { specJson: () => specification },
    });
    const Original = () => null;
    const Markdown = plugin.wrapComponents.Markdown(Original);
    expect(
      (Markdown({ source: "Texte\n français" }) as RenderedElement).props.lang,
    ).toBe("fr");
    expect(
      (Markdown({ source: "Read the application" }) as RenderedElement).props
        .lang,
    ).toBe("en");
    expect(
      (Markdown({ source: "Swagger interface help" }) as RenderedElement)
        .component,
    ).toBe(Original);
    expect(specification.toJS).toHaveBeenCalledTimes(1);
  });

  it("leaves a third-party specification without RefApp language metadata unchanged", () => {
    const plugin = swaggerAccessibilityPlugin({
      React: createReactFixture(),
      specSelectors: {
        specJson: () => ({
          toJS: () => ({ info: { description: "English documentation" } }),
        }),
      },
    });
    const Original = () => null;
    const Markdown = plugin.wrapComponents.Markdown(Original);
    expect(
      (Markdown({ source: "English documentation" }) as RenderedElement)
        .component,
    ).toBe(Original);
  });

  it("makes API groups and the global schema section sibling level-two headings", () => {
    const plugin = swaggerAccessibilityPlugin({ React: createReactFixture() });
    const Layout = plugin.wrapComponents.BaseLayout(() => null);
    const layout = new Layout({});
    const apiGroup = { textContent: "Applications", setAttribute: jest.fn() };
    const schemas = { textContent: "Schemas", setAttribute: jest.fn() };
    layout.container.current = {
      querySelectorAll: (selector: string) =>
        selector.includes("opblock-tag") ? [apiGroup, schemas] : [],
    } as unknown as HTMLElement;
    layout.componentDidUpdate();
    for (const heading of [apiGroup, schemas]) {
      expect(heading.setAttribute).toHaveBeenCalledWith("role", "heading");
      expect(heading.setAttribute).toHaveBeenCalledWith("aria-level", "2");
    }
    expect(apiGroup.textContent).toBe("Applications");
    expect(schemas.textContent).toBe("Schemas");
  });

  it("names dynamically mounted request fields from visible labels and preserves authored names", () => {
    const plugin = swaggerAccessibilityPlugin({ React: createReactFixture() });
    const Layout = plugin.wrapComponents.BaseLayout(() => null);
    const layout = new Layout({});
    const makeField = (
      visibleName: string,
      parameter: boolean,
      required = false,
      authoredName = "",
    ) => {
      const attributes = new Map<string, string>([
        ["aria-label", authoredName],
      ]);
      const label = {
        id: "",
        textContent: visibleName,
        classList: { contains: () => required },
      };
      const control = {
        labels: [],
        getAttribute: (name: string) => attributes.get(name),
        setAttribute: (name: string, value: string) =>
          attributes.set(name, value),
        closest: (selector: string) =>
          selector.includes("tr[") === parameter
            ? { querySelector: () => label }
            : null,
      };
      return { control, label, attributes };
    };
    const detail = makeField("detail", true);
    const body = makeField("Request body", false, true);
    const named = makeField(
      "Existing heading",
      false,
      false,
      "Request content type",
    );
    let controls = [detail, body, named];
    layout.container.current = {
      querySelectorAll: (selector: string) =>
        selector.includes(".parameters-container")
          ? controls.map((field) => field.control)
          : [],
    } as unknown as HTMLElement;
    layout.componentDidUpdate();
    expect(detail.attributes.get("aria-labelledby")).toBe(detail.label.id);
    expect(body.attributes.get("aria-labelledby")).toBe(body.label.id);
    expect(detail.label.id).not.toBe(body.label.id);
    expect(body.attributes.get("aria-required")).toBe("true");
    expect(named.attributes.has("aria-labelledby")).toBe(false);
    expect(named.attributes.get("aria-label")).toBe("Request content type");
    const previousId = detail.label.id;
    const newlyMounted = makeField("active", true);
    controls = [detail, newlyMounted];
    layout.componentDidUpdate();
    expect(detail.label.id).toBe(previousId);
    expect(newlyMounted.attributes.get("aria-labelledby")).toBe(
      newlyMounted.label.id,
    );
    expect(newlyMounted.label.id).not.toBe(previousId);
  });

  it.each([true, false])(
    "uses the document's complete sprite only when already provided: %s",
    (provided) => {
      const pluginFactory = runInNewContext(
        `(${swaggerAccessibilityPlugin.toString()})`,
        browserTestContext({
          document: {
            getElementById: () =>
              provided ? { tagName: "symbol", closest: () => null } : null,
          },
        }),
      ) as typeof swaggerAccessibilityPlugin;
      const plugin = pluginFactory({ React: createReactFixture() });
      const Original = () => null;
      const Assets = plugin.wrapComponents.SvgAssets(Original);
      const rendered = Assets({});
      if (provided) expect(rendered).toBeNull();
      else expect((rendered as RenderedElement).component).toBe(Original);
    },
  );

  it("reassociates parameter headings and new headers after an expansion update", () => {
    const plugin = swaggerAccessibilityPlugin({ React: createReactFixture() });
    const Parameters = plugin.wrapComponents.parameters(() => null);
    const parameters = new Parameters({});
    const heading = { id: "" };
    const headers = [{ scope: "" }, { scope: "" }];
    const table = {
      closest: () => ({ querySelector: () => heading }),
      setAttribute: jest.fn(),
      querySelectorAll: () => headers,
    };
    parameters.container.current = {
      querySelectorAll: () => [table],
    } as unknown as HTMLElement;
    parameters.componentDidMount();
    const headingId = heading.id;
    expect(headingId).toBeTruthy();
    expect(table.setAttribute).toHaveBeenCalledWith(
      "aria-labelledby",
      headingId,
    );
    expect(headers.map((header) => header.scope)).toEqual(["col", "col"]);
    headers.splice(0, headers.length, { scope: "" }, { scope: "" });
    parameters.componentDidUpdate();
    expect(heading.id).toBe(headingId);
    expect(table.setAttribute).toHaveBeenLastCalledWith(
      "aria-labelledby",
      headingId,
    );
    expect(headers.map((header) => header.scope)).toEqual(["col", "col"]);
  });
  it.each(["Apply credentials", "Apply given OAuth2 credentials"])(
    "keeps the visible Authorize text in the name %s without changing the action",
    (name) => {
      const plugin = swaggerAccessibilityPlugin({
        React: createReactFixture(),
      });
      const action = jest.fn();
      const Original = () => null;
      const Button = plugin.wrapComponents.Button(Original);
      const rendered = Button({
        children: "Authorize",
        "aria-label": name,
        onClick: action,
        type: "submit",
      }) as RenderedElement;

      expect(rendered.component).toBe(Original);
      expect(rendered.props["aria-label"]).toBe(`Authorize: ${name}`);
      expect(rendered.props.children).toBe("Authorize");
      expect(rendered.props.onClick).toBe(action);
      expect(rendered.props.type).toBe("submit");
    },
  );

  it("preserves existing names that already contain the visible text", () => {
    const plugin = swaggerAccessibilityPlugin({ React: createReactFixture() });
    const Button = plugin.wrapComponents.Button(() => null);
    const rendered = Button({
      children: "Close",
      "aria-label": "Close authorizations",
    }) as RenderedElement;
    expect(rendered.props["aria-label"]).toBe("Close authorizations");
  });

  it("renders the operation path as static text inside the expansion button", () => {
    const plugin = swaggerAccessibilityPlugin({ React: createReactFixture() });
    const getComponent = jest.fn().mockReturnValue(() => null);
    const Path = plugin.wrapComponents.OperationSummaryPath(() => null);
    const rendered = Path({ getComponent }) as RenderedElement;
    const lookup = rendered.props.getComponent as (
      name: string,
    ) => (props: Props) => RenderedElement;
    const path = lookup("DeepLink")({
      text: ["/applications", "/{id}"],
      path: "App/getApplication",
    });
    expect(path.component).toBe("span");
    expect(path.props).not.toHaveProperty("href");
    expect(path.children).toEqual([["/applications", "/{id}"]]);
    lookup("ArrowDownIcon");
    expect(getComponent).toHaveBeenCalledWith("ArrowDownIcon");
  });

  it("places the direct link next to the original copy command while preserving expansion", () => {
    const plugin = swaggerAccessibilityPlugin({ React: createReactFixture() });
    const Copy = () => null;
    const getComponent = jest.fn().mockReturnValue(Copy);
    const toggleShown = jest.fn();
    const Summary = plugin.wrapComponents.OperationSummary(() => null);
    const rendered = Summary({
      getComponent,
      toggleShown,
      operationProps: {
        toObject: () => ({
          tag: "Campaigns admin",
          operationId: "startCampaign",
          method: "post",
          path: "/campaigns",
          isDeepLinkingEnabled: true,
        }),
      },
    }) as RenderedElement;
    const content = rendered.props.content as RenderedElement;
    const lookup = content.props.getComponent as (
      name: string,
    ) => (props: Props) => RenderedElement;
    const actions = lookup("CopyToClipboardBtn")({ textToCopy: "/campaigns" });
    const link = actions.children[0] as RenderedElement;
    const copy = actions.children[1] as RenderedElement;
    expect(link.component).toBe("a");
    expect(link.props.href).toBe("#/Campaigns%20admin/startCampaign");
    expect(link.props["aria-label"]).toBe("Lien direct vers POST /campaigns");
    expect(link.children).toEqual(["Lien direct"]);
    const follow = link.props.onClick as (event: MouseEvent) => void;
    follow({ button: 0 } as MouseEvent);
    expect(toggleShown).toHaveBeenCalledTimes(1);
    follow({ button: 0, ctrlKey: true } as MouseEvent);
    expect(toggleShown).toHaveBeenCalledTimes(1);
    expect(copy).toEqual({
      component: Copy,
      props: { textToCopy: "/campaigns" },
      children: [],
    });
    expect(content.props.toggleShown).toBe(toggleShown);
  });

  it("names the dialog and wraps the original authorizations with their original props", () => {
    const plugin = runInNewContext(
      `(${swaggerAccessibilityPlugin.toString()})`,
      browserTestContext({
        document: { activeElement: null },
      }),
    )({ React: createReactFixture() }) as ReturnType<
      typeof swaggerAccessibilityPlugin
    >;
    const Original = () => null;
    const Popup = plugin.wrapComponents.authorizationPopup(Original);
    const props = { authActions: { showDefinitions: jest.fn() } };
    const popup = new Popup(props);
    const rendered = popup.render() as RenderedElement;

    expect(rendered.props).toMatchObject({
      role: "dialog",
      "aria-label": "Available authorizations",
      "aria-modal": "true",
      tabIndex: -1,
    });
    expect(rendered.children).toEqual([
      { component: Original, props, children: [] },
    ]);
  });

  it("remembers the clicked trigger even when Safari leaves focus on another element", () => {
    class ElementFixture {
      constructor(private button?: ElementFixture) {}
      closest() {
        return this.button ?? this;
      }
    }
    const button = new ElementFixture();
    const icon = new ElementFixture(button);
    const plugin = runInNewContext(
      `(${swaggerAccessibilityPlugin.toString()})`,
      browserTestContext({
        document: { activeElement: { id: "previous-link" } },
        Element: ElementFixture,
      }),
    )({ React: createReactFixture() }) as ReturnType<
      typeof swaggerAccessibilityPlugin
    >;
    const Authorize = plugin.wrapComponents.authorizeBtn(() => null);
    const rendered = Authorize({}) as RenderedElement;
    const capture = rendered.props.onClickCapture as (event: {
      target: unknown;
    }) => void;
    capture({ target: icon });
    const Popup = plugin.wrapComponents.authorizationPopup(() => null);
    expect(new Popup({}).returnFocus).toBe(button);
  });

  it("navigates every dialog command and wraps Tab and Shift+Tab at the boundaries", () => {
    const first = { focus: jest.fn() } as unknown as HTMLElement;
    const middle = { focus: jest.fn() } as unknown as HTMLElement;
    const last = { focus: jest.fn() } as unknown as HTMLElement;
    const document = { activeElement: last };
    const plugin = runInNewContext(
      `(${swaggerAccessibilityPlugin.toString()})`,
      browserTestContext({
        document,
      }),
    )({ React: createReactFixture() }) as ReturnType<
      typeof swaggerAccessibilityPlugin
    >;
    const Popup = plugin.wrapComponents.authorizationPopup(() => null);
    const popup = new Popup({});
    popup.focusableElements = () => [first, middle, last];
    const preventDefault = jest.fn();
    const event = (key: string, shiftKey = false) =>
      ({ key, shiftKey, preventDefault }) as unknown as KeyboardEvent;

    popup.onKeyDown(event("Tab"));
    expect(first.focus).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);

    document.activeElement = first;
    popup.onKeyDown(event("Tab", true));
    expect(last.focus).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(2);

    document.activeElement = middle;
    popup.onKeyDown(event("Tab"));
    popup.onKeyDown(event("Tab", true));
    popup.onKeyDown(event("Escape"));
    expect(last.focus).toHaveBeenCalledTimes(2);
    expect(first.focus).toHaveBeenCalledTimes(2);
    expect(preventDefault).toHaveBeenCalledTimes(4);
    expect(middle.focus).not.toHaveBeenCalled();
  });

  it("restores the original background attributes and returns focus after unmount", async () => {
    class ElementFixture {
      isConnected = true;
      focus = jest.fn();
      closest = jest.fn().mockReturnValue(null);
      attributes = new Map<string, string>();
      setAttribute(name: string, value: string) {
        this.attributes.set(name, value);
      }
      removeAttribute(name: string) {
        this.attributes.delete(name);
      }
    }

    const trigger = new ElementFixture();
    const background = new ElementFixture();
    background.setAttribute("inert", "");
    background.setAttribute("aria-hidden", "true");
    const document = {
      activeElement: trigger,
      removeEventListener: jest.fn(),
      querySelector: jest.fn().mockReturnValue(null),
    };
    const plugin = runInNewContext(
      `(${swaggerAccessibilityPlugin.toString()})`,
      browserTestContext({
        document,
        HTMLElement: ElementFixture,
        queueMicrotask,
      }),
    )({ React: createReactFixture() }) as ReturnType<
      typeof swaggerAccessibilityPlugin
    >;
    const Popup = plugin.wrapComponents.authorizationPopup(() => null);
    const popup = new Popup({});
    popup.background.set(background as unknown as Element, {
      inert: null,
      hidden: "false",
    });
    popup.componentWillUnmount();
    await Promise.resolve();

    expect(background.attributes.has("inert")).toBe(false);
    expect(background.attributes.get("aria-hidden")).toBe("false");
    expect(popup.background.size).toBe(0);
    expect(trigger.focus).toHaveBeenCalledTimes(1);
    expect(document.removeEventListener).toHaveBeenCalledWith(
      "focusin",
      popup.onFocusIn,
    );
  });

  it("serializes the production TypeScript output without any server closure or coverage runtime", () => {
    const configPath = resolve(__dirname, "../tsconfig.json");
    const config = readConfigFile(configPath, sys.readFile);
    expect(config.error).toBeUndefined();
    const parsed = parseJsonConfigFileContent(
      config.config,
      sys,
      resolve(__dirname, ".."),
    );
    const compiled = transpileModule(
      readFileSync(resolve(__dirname, "swagger-ui-accessibility.ts"), "utf8"),
      { compilerOptions: parsed.options },
    );
    const exports: Record<string, unknown> = {};
    runInNewContext(compiled.outputText, { exports });
    const serialized =
      exports.swaggerAccessibilityPlugin as typeof swaggerAccessibilityPlugin;
    const createStandalonePlugin = runInNewContext(
      `(${serialized.toString()})`,
      {
        document: { activeElement: null },
      },
    ) as typeof swaggerAccessibilityPlugin;
    const plugin = createStandalonePlugin({ React: createReactFixture() });
    const Popup = plugin.wrapComponents.authorizationPopup(() => null);
    const dialog = new Popup({}).render() as RenderedElement;
    expect(dialog.props.role).toBe("dialog");
    expect(dialog.props["aria-label"]).toBe("Available authorizations");
    const Button = plugin.wrapComponents.Button(() => null);
    const button = Button({
      children: "Authorize",
      "aria-label": "Apply credentials",
    }) as RenderedElement;
    expect(button.props["aria-label"]).toBe("Authorize: Apply credentials");

    const download =
      exports.swaggerDownloadUrlPlugin as typeof swaggerDownloadUrlPlugin;
    const DownloadUrl = jest.fn().mockReturnValue({ statePlugins: {} });
    const standaloneDownload = runInNewContext(`(${download.toString()})`, {
      SwaggerUIBundle: { plugins: { DownloadUrl } },
    }) as typeof swaggerDownloadUrlPlugin;
    const system = { React: createReactFixture() };
    expect(standaloneDownload(system)).toEqual({ statePlugins: {} });
    expect(DownloadUrl).toHaveBeenCalledWith(system);
  });
});

describe("Swagger accessibility metadata boundaries", () => {
  it.each([null, { "x-refapp-documentation-language": "invalid" }])(
    "leaves missing or invalid document metadata unchanged: %p",
    (value) => {
      const Original = () => null;
      const plugin = swaggerAccessibilityPlugin({
        React: createReactFixture(),
        specSelectors: { specJson: () => ({ toJS: () => value }) },
      });
      const Markdown = plugin.wrapComponents.Markdown(Original);
      expect((Markdown({ source: "Text" }) as RenderedElement).component).toBe(
        Original,
      );
    },
  );

  it("leaves a not-yet-loaded specification and non-text markdown unchanged", () => {
    const Original = () => null;
    const plugin = swaggerAccessibilityPlugin({
      React: createReactFixture(),
      specSelectors: { specJson: jest.fn().mockReturnValue(undefined) },
    });
    const Markdown = plugin.wrapComponents.Markdown(Original);
    expect((Markdown({ source: "Text" }) as RenderedElement).component).toBe(
      Original,
    );
    expect((Markdown({ source: null }) as RenderedElement).component).toBe(
      Original,
    );
    expect(
      (
        plugin.wrapComponents.Button(Original)({
          children: { icon: true },
          "aria-label": "Close",
        }) as RenderedElement
      ).props["aria-label"],
    ).toBe("Close");
  });

  it("keeps an open operation open and forwards non-copy components", () => {
    const Original = () => null;
    const Copy = () => null;
    const getComponent = jest.fn().mockReturnValue(Copy);
    const toggleShown = jest.fn();
    const Summary = swaggerAccessibilityPlugin({
      React: createReactFixture(),
    }).wrapComponents.OperationSummary(Original);
    const result = Summary({
      getComponent,
      toggleShown,
      isShown: true,
      operationProps: {
        toObject: () => ({
          tag: "A",
          operationId: "read",
          method: "get",
          path: "/a",
          isDeepLinkingEnabled: true,
        }),
      },
    }) as RenderedElement;
    const content = result.props.content as RenderedElement;
    const lookup = content.props.getComponent as (
      name: string,
    ) => (props: Props) => RenderedElement;
    expect(lookup("Other")).toBe(Copy);
    const actions = lookup("CopyToClipboardBtn")({});
    const link = actions.children[0] as RenderedElement;
    (link.props.onClick as (event: MouseEvent) => void)({
      button: 0,
    } as MouseEvent);
    expect(toggleShown).not.toHaveBeenCalled();
  });
});

describe("Swagger accessibility integration", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({}).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix("api/v2");
    setupSwagger(
      app,
      {
        host: "localhost",
        port: 3500,
        writeYaml: false,
        onlyWriteSwagger: false,
      },
      {
        configUrl:
          "https://identity.example.test/.well-known/openid-configuration",
        clientId: "api-docs",
      },
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it("serves the API-specific title and the visible label and dialog styles", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v2/swagger/")
      .expect(200);
    expect(response.text).toContain(
      "<title>Documentation API — Référentiel Applications</title>",
    );
    expect(response.text).toContain(".refapp-swagger-url-label");
    expect(response.text).toContain(".refapp-swagger-auth-dialog");
  });

  it("serves executable standalone plugins and preserves DownloadUrl and OAuth2 settings", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v2/swagger/swagger-ui-init.js")
      .expect(200);
    const initOAuth = jest.fn();
    const downloadPlugin = jest.fn().mockReturnValue({ statePlugins: {} });
    const createUi = Object.assign(jest.fn().mockReturnValue({ initOAuth }), {
      plugins: { DownloadUrl: downloadPlugin },
      presets: { apis: {} },
    });
    const window = {
      location: { search: "", origin: "http://localhost:3500" },
      onload: null as (() => void) | null,
    };
    runInNewContext(
      response.text,
      browserTestContext({
        window,
        SwaggerUIBundle: createUi,
        SwaggerUIStandalonePreset: {},
      }),
    );
    window.onload();
    const options = createUi.mock.calls[0][0] as {
      plugins: Array<
        (system: Parameters<typeof swaggerAccessibilityPlugin>[0]) => unknown
      >;
      usePkceWithAuthorizationCodeGrant: boolean;
      oauth2RedirectUrl: string;
    };
    const system = { React: createReactFixture() };
    options.plugins[0](system);
    const accessibility = options.plugins[1](system) as ReturnType<
      typeof swaggerAccessibilityPlugin
    >;

    expect(downloadPlugin).toHaveBeenCalledWith(system);
    expect(Object.keys(accessibility.wrapComponents)).toEqual([
      "Topbar",
      "authorizeBtn",
      "authorizeOperationBtn",
      "authorizationPopup",
      "responses",
      "parameters",
      "SvgAssets",
      "BaseLayout",
      "Markdown",
      "OperationSummaryPath",
      "OperationSummary",
      "Button",
    ]);
    expect(options.usePkceWithAuthorizationCodeGrant).toBe(true);
    expect(options.oauth2RedirectUrl).toBe(
      "http://localhost:3500/api/v2/swagger/oauth2-redirect.html",
    );
    expect(initOAuth).toHaveBeenCalledWith({
      scopes: ["openid", "profile"],
      clientId: "api-docs",
    });
  });
});

describe("Swagger accessibility in the document", () => {
  const Original = () => null;
  let dom: JSDOM;
  let document: Document;
  let wrappers: ReturnType<typeof swaggerAccessibilityPlugin>["wrapComponents"];
  let language: string;

  beforeEach(() => {
    dom = new JSDOM("<!DOCTYPE html><html lang='en'><body></body></html>");
    document = dom.window.document;
    language = "fr";
    const factory = runInNewContext(
      `(${swaggerAccessibilityPlugin.toString()})`,
      browserTestContext({
        document,
        Node: dom.window.Node,
        HTMLElement: dom.window.HTMLElement,
        Element: dom.window.Element,
        MutationObserver: dom.window.MutationObserver,
        getComputedStyle: dom.window.getComputedStyle,
        queueMicrotask,
      }),
    ) as typeof swaggerAccessibilityPlugin;
    wrappers = factory({
      React: createReactFixture(),
      specSelectors: {
        specJson: () => ({
          toJS: () => ({
            info: { title: "Titre" },
            "x-refapp-documentation-language": { default: language },
          }),
        }),
      },
    }).wrapComponents;
  });
  afterEach(() => dom.window.close());

  it("updates languages and keeps the existing label of a media selector", async () => {
    document.body.innerHTML = `
      <div class="info"><h1 class="title">Titre<small>v2</small></h1></div>
      <div class="opblock-summary-description" lang="fr">Swagger text</div>
      <div class="parameters-container"><label id="select">Format <select id="select"></select></label></div>`;
    const layout = new (wrappers.BaseLayout(Original))({});
    layout.container.current = document.body;
    expect((layout.render() as RenderedElement).props.ref).toBe(
      layout.container,
    );
    layout.componentDidMount();
    const title = document.querySelector("h1");
    expect(title.lang).toBe("fr");
    expect(
      document
        .querySelector(".opblock-summary-description")
        .hasAttribute("lang"),
    ).toBe(false);
    expect(document.querySelector("label").hasAttribute("id")).toBe(false);
    expect(document.querySelector("select").id).toBe("select");
    language = "invalid";
    title.append(" (archivé)");
    await Promise.resolve();
    expect(title.hasAttribute("lang")).toBe(false);
    layout.componentWillUnmount();
    language = "en";
    title.textContent = "Titre";
    await Promise.resolve();
    expect(title.hasAttribute("lang")).toBe(false);
  });

  it("keeps the visible URL label in sync when Swagger mounts and removes its input", async () => {
    const topbar = new (wrappers.Topbar(Original))({});
    topbar.container.current = document.body;
    expect((topbar.render() as RenderedElement).props.ref).toBe(
      topbar.container,
    );
    topbar.componentDidMount();
    const input = document.createElement("input");
    input.id = "download-url-input";
    document.body.append(input);
    await Promise.resolve();
    expect(input.labels).toHaveLength(1);
    expect(input.labels[0].textContent).toBe("URL de la spécification OpenAPI");
    expect(input.labels[0].lang).toBe("fr");
    input.remove();
    await Promise.resolve();
    expect(document.querySelector("label")).toBeNull();
    topbar.componentWillUnmount();
    document.body.append(input);
    await Promise.resolve();
    expect(input.labels).toHaveLength(0);
  });

  it("keeps focus in the authorization dialog and hides background controls until it closes", async () => {
    document.body.innerHTML = `
      <button id="trigger">Authorize</button>
      <main><section tabindex="-1"><button class="close-modal"></button><input /><button disabled>Save</button></section>
      <aside>Documentation</aside><style></style></main>`;
    const trigger = document.querySelector<HTMLButtonElement>("#trigger");
    trigger.focus();
    const popup = new (wrappers.authorizationPopup(Original))({});
    expect(popup.focusableElements()).toEqual([]);
    const container = document.querySelector("section");
    popup.container.current = container;
    const close = container.querySelector("button");
    const input = container.querySelector("input");
    // jsdom does not lay out elements. Supply the one geometry API used by the filter.
    for (const element of [input, close]) {
      jest
        .spyOn(element, "getClientRects")
        .mockReturnValue([{}] as unknown as DOMRectList);
    }
    popup.componentDidMount();
    expect(document.activeElement).toBe(input);
    expect(close.getAttribute("aria-label")).toBe("Close");
    expect(popup.focusableElements()).toEqual([close, input]);
    expect(document.querySelector("aside").hasAttribute("inert")).toBe(true);
    expect(trigger.getAttribute("aria-hidden")).toBe("true");
    expect(document.querySelector("style").hasAttribute("inert")).toBe(false);
    trigger.focus();
    expect(document.activeElement).toBe(input);
    input.remove();
    close.remove();
    const event = new dom.window.KeyboardEvent("keydown", {
      key: "Tab",
      cancelable: true,
    });
    container.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(container);
    popup.componentWillUnmount();
    await Promise.resolve();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.hasAttribute("aria-hidden")).toBe(false);
  });

  it("gives response cells header semantics and restores React's nodes before updates", () => {
    document.body.innerHTML = `
      <div class="responses-wrapper"><div class="opblock-section-header"><h4>Responses</h4></div>
      <table class="responses-table" id="responses" role="presentation"><thead><tr><td class="code">Code</td></tr></thead>
      <tbody><tr><td class="response-col_status">200</td></tr></tbody></table></div>`;
    const view = new (wrappers.responses(Original))({});
    const parameters = new (wrappers.parameters(Original))({});
    expect((parameters.render() as RenderedElement).props.ref).toBe(
      parameters.container,
    );
    expect((view.render() as RenderedElement).props.ref).toBe(view.container);
    view.container.current = document.body;
    const table = document.querySelector("table");
    const original = table.querySelector("td");
    view.componentDidMount();
    expect(table.hasAttribute("role")).toBe(false);
    expect(
      document.getElementById(table.getAttribute("aria-labelledby"))
        .textContent,
    ).toBe("Responses");
    expect(table.querySelector("thead th").getAttribute("scope")).toBe("col");
    expect(table.querySelector("tbody th").textContent).toBe("200");
    expect(table.querySelector("tbody th").getAttribute("scope")).toBe("row");
    view.getSnapshotBeforeUpdate();
    expect(table.querySelector("td")).toBe(original);
    original.textContent = "Status";
    view.componentDidUpdate();
    expect(table.querySelector("th.code").textContent).toBe("Status");
    view.componentWillUnmount();
    expect(table.querySelector("td")).toBe(original);
  });

  it("keeps operation headings valid and restores the original content on unmount", () => {
    document.body.innerHTML =
      '<button class="opblock-summary-control"><div class="path">/users</div></button>';
    const Summary = wrappers.OperationSummary(Original);
    const rendered = Summary({
      operationProps: { toObject: () => ({ isDeepLinkingEnabled: false }) },
    }) as RenderedElement;
    type SummaryView = {
      container: { current: HTMLElement };
      render(): RenderedElement;
      componentDidMount(): void;
      getSnapshotBeforeUpdate(): null;
      componentDidUpdate(): void;
      componentWillUnmount(): void;
    };
    const View = rendered.component as new (props: Props) => SummaryView;
    const view = new View(rendered.props);
    expect(view.render().props).toMatchObject({
      role: "heading",
      "aria-level": "3",
    });
    view.container.current = document.body;
    const original = document.querySelector("div.path");
    view.componentDidMount();
    expect(document.querySelector("span.path").textContent).toBe("/users");
    expect(document.querySelector<HTMLElement>("span.path").style.display).toBe(
      "block",
    );
    view.getSnapshotBeforeUpdate();
    expect(document.querySelector("div.path")).toBe(original);
    original.textContent = "/tags";
    view.componentDidUpdate();
    expect(document.querySelector("span.path").textContent).toBe("/tags");
    view.componentWillUnmount();
    expect(document.querySelector("div.path")).toBe(original);
  });

  it("tolerates lifecycle callbacks before a container is mounted", () => {
    const layout = new (wrappers.BaseLayout(Original))({});
    layout.componentDidMount();
    expect(layout.observer).toBeNull();
    const topbar = new (wrappers.Topbar(Original))({});
    topbar.componentDidMount();
    expect(topbar.observer).toBeNull();
    const responses = new (wrappers.responses(Original))({});
    responses.componentDidMount();
    expect(responses.headers.size).toBe(0);
    const parameters = new (wrappers.parameters(Original))({});
    parameters.componentDidMount();
    const popup = new (wrappers.authorizationPopup(Original))({});
    popup.componentDidMount();
    popup.focusInside();
    expect(popup.background.size).toBe(0);
    const summary = wrappers.OperationSummary(Original)({
      operationProps: { toObject: () => ({ isDeepLinkingEnabled: false }) },
    }) as RenderedElement;
    const View = summary.component as new (props: Props) => {
      componentDidMount(): void;
    };
    new View(summary.props).componentDidMount();
  });

  it("leaves controls without a visible name unnamed and captures only element triggers", () => {
    document.body.innerHTML =
      '<div class="parameters-container"><input /><label> <select></select></label></div>';
    const layout = new (wrappers.BaseLayout(Original))({});
    layout.container.current = document.body;
    layout.componentDidUpdate();
    expect(
      document.querySelector("input").hasAttribute("aria-labelledby"),
    ).toBe(false);
    expect(
      document.querySelector("select").hasAttribute("aria-labelledby"),
    ).toBe(false);
    const button = wrappers.authorizeBtn(Original)({}) as RenderedElement;
    (button.props.onClickCapture as (event: { target: EventTarget }) => void)({
      target: document,
    });
    expect(document.activeElement).toBe(document.body);
  });

  it("focuses the first command when there is no field and otherwise its empty container", () => {
    document.body.innerHTML =
      '<section tabindex="-1"><button>Close</button></section>';
    const popup = new (wrappers.authorizationPopup(Original))({});
    popup.container.current = document.querySelector("section");
    const close = document.querySelector("button");
    jest
      .spyOn(close, "getClientRects")
      .mockReturnValue([{}] as unknown as DOMRectList);
    popup.focusInside();
    expect(document.activeElement).toBe(close);
    close.remove();
    popup.focusInside();
    expect(document.activeElement).toBe(popup.container.current);
  });

  it("does not duplicate topbar labels or invent table headings where none exist", () => {
    document.body.innerHTML =
      '<div><input id="download-url-input" /></div><div class="responses-wrapper"><table class="responses-table"><tbody><tr><td class="response-col_status">200</td></tr></tbody></table></div><div class="responses-wrapper"><div class="opblock-section-header"><h4>Response</h4></div><table class="responses-table"></table></div><table><thead><tr><th>Parameter</th></tr></thead></table>';
    const topbar = new (wrappers.Topbar(Original))({});
    topbar.container.current = document.body;
    topbar.updateLabel();
    topbar.updateLabel();
    expect(document.querySelectorAll("label")).toHaveLength(1);
    const responses = new (wrappers.responses(Original))({});
    responses.container.current = document.body;
    responses.componentDidMount();
    const tables = document.querySelectorAll(".responses-table");
    expect(tables[0].hasAttribute("aria-labelledby")).toBe(false);
    expect(
      document.getElementById(tables[1].getAttribute("aria-labelledby"))
        .textContent,
    ).toBe("Response");
    responses.componentWillUnmount();
    const parameters = new (wrappers.parameters(Original))({});
    parameters.container.current = document.body;
    parameters.componentDidMount();
    expect(
      document
        .querySelector("table:not(.responses-table)")
        .hasAttribute("aria-labelledby"),
    ).toBe(false);
  });

  it("does not restore focus to a removed authorization trigger", async () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const popup = new (wrappers.authorizationPopup(Original))({});
    trigger.remove();
    popup.componentWillUnmount();
    await Promise.resolve();
    expect(document.activeElement).toBe(document.body);
  });
});
