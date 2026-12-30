import { mount, flushPromises } from "@vue/test-utils";
import Aura from "@primevue/themes/aura";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import PrimeVue from "primevue/config";
import { reactive, ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import type { EndOfLifeApplicationDto } from "@/client/types.gen";
import { routeNames } from "@/router/route-names";
import EndOfLifePage from "./EndOfLifePage.vue";

/**
 * Deux contraintes se combinent ici :
 * - `storeToRefs` ne retient QUE les propriétés déjà réactives : un mock exposant
 *   des valeurs nues laisserait `isLoading` et consorts à `undefined` ;
 * - `vi.hoisted` s'exécute AVANT les imports, donc `ref` n'y est pas encore
 *   disponible.
 * D'où des refs déclarées au niveau du module : la fabrique du mock n'est
 * invoquée qu'au `setup()` du composant, c'est-à-dire au `render`, quand elles
 * sont initialisées.
 */
const storeMock = {
  applications: ref<EndOfLifeApplicationDto[]>([]),
  total: ref(0),
  isLoading: ref(false),
  isExporting: ref(false),
  canExport: ref(true),
  fetchApplications: vi.fn(),
  downloadExcel: vi.fn(),
  get accessContext() {
    return JSON.stringify([userStoreMock.user?.id, userStoreMock.canListTechnologies]);
  },
};

const userStoreMock = reactive<{ canListTechnologies: boolean; user?: { id: string } }>({
  canListTechnologies: true,
  user: { id: "user-1" },
});
const { addErrorMessage } = vi.hoisted(() => ({ addErrorMessage: vi.fn() }));

vi.mock("@/stores/userStore", () => ({ useUserStore: () => userStoreMock }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage }) }));

beforeEach(() => {
  userStoreMock.canListTechnologies = true;
  userStoreMock.user = { id: "user-1" };
  storeMock.isExporting.value = false;
  storeMock.canExport.value = true;
  storeMock.downloadExcel.mockReset().mockResolvedValue(undefined);
  addErrorMessage.mockReset();
});

vi.mock("@/stores/endOfLifeStore", () => ({
  useEndOfLifeStore: () => storeMock,
}));

const StubPage = { template: "<div/>" };

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { name: routeNames.ACCUEIL, path: "/", component: StubPage },
      { name: routeNames.PROFILEAPP, path: "/applications/:id/:tab?", component: StubPage },
      { name: routeNames.ENDOFLIFE, path: "/technologies", component: StubPage },
    ],
  });
}

const day = 24 * 60 * 60 * 1000;

function applicationFixture(overrides: Partial<EndOfLifeApplicationDto> = {}): EndOfLifeApplicationDto {
  return {
    id: "app-1",
    label: "Portail Agent",
    shortName: "PA",
    organizationPaths: ["MI/DNUM"],
    worstStatus: "eol",
    technologies: [
      {
        id: "tech-1",
        technology: "Base de données",
        product: "PostgreSQL",
        version: "13",
        eolDate: new Date(Date.now() - 10 * day) as unknown as Date,
        eoasDate: null,
        latestVersion: "15.5",
        eolSource: "endoflife",
        status: "eol",
      },
    ],
    ...overrides,
  };
}

// `RefAppTable` s'appuie sur la DataTable de PrimeVue : sans le plugin, les
// lignes ne sont pas rendues et les slots de cellule restent vides.
const render_ = () => {
  const router = makeRouter();
  return {
    ...render(EndOfLifePage, {
      global: { plugins: [router, [PrimeVue, { theme: { preset: Aura } }]] },
    }),
    router,
  };
};

describe("EndOfLifePage", () => {
  beforeEach(() => {
    storeMock.applications.value = [];
    storeMock.total.value = 0;
    storeMock.isLoading.value = false;
    storeMock.fetchApplications.mockReset().mockResolvedValue(undefined);
  });

  afterEach(cleanup);

  it("adapte le tri et la pagination puis ignore une recherche différée après changement de profil", async () => {
    vi.useFakeTimers();
    storeMock.applications.value = [applicationFixture()];
    storeMock.total.value = 45;
    const router = makeRouter();
    const wrapper = mount(EndOfLifePage, {
      global: {
        plugins: [router],
        stubs: {
          RefAppTable: { name: "RefAppTable", emits: ["sort"], template: "<table/>" },
          PaginationFooter: { name: "PaginationFooter", emits: ["update:page", "update:limit"], template: "<div/>" },
          DsfrSelect: { name: "DsfrSelect", props: ["options"], emits: ["update:modelValue"], template: "<select/>" },
        },
      },
    });
    try {
      const footer = wrapper.getComponent({ name: "PaginationFooter" });
      footer.vm.$emit("update:page", 3);
      expect(storeMock.fetchApplications).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3 }));
      footer.vm.$emit("update:limit", 25);
      expect(storeMock.fetchApplications).toHaveBeenLastCalledWith(expect.objectContaining({ page: 0, pageSize: 25 }));
      const table = wrapper.getComponent({ name: "RefAppTable" });
      table.vm.$emit("sort", { sortField: "inconnue", sortOrder: 1 });
      expect(storeMock.fetchApplications).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "label", order: "asc" }));
      table.vm.$emit("sort", { sortField: null, sortOrder: -1 });
      expect(storeMock.fetchApplications).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "label", order: "desc" }));
      const select = wrapper.getComponent({ name: "DsfrSelect" });
      select.vm.$emit("update:modelValue", "");
      await flushPromises();
      await vi.advanceTimersByTimeAsync(310);
      expect(storeMock.fetchApplications.mock.calls.at(-1)?.[0]).not.toHaveProperty("status");
      storeMock.fetchApplications.mockClear();
      select.vm.$emit("update:modelValue", "eol");
      await flushPromises();
      userStoreMock.canListTechnologies = false;
      await flushPromises();
      await vi.advanceTimersByTimeAsync(310);
      expect(storeMock.fetchApplications).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
      vi.useRealTimers();
    }
  });

  it("affiche les échéances connues sans inventer de version, d'organisation ou de date", async () => {
    const tech = applicationFixture().technologies[0];
    const healthy = null as unknown as typeof tech.status;
    const date = new Date("2031-02-20T00:00:00Z");
    storeMock.applications.value = [
      applicationFixture({
        organizationPaths: [],
        shortName: null,
        technologies: [
          { ...tech, version: "", eolDate: null },
          { ...tech, id: "planifiee", status: healthy, eolDate: date },
          { ...tech, id: "support", status: healthy, eolDate: null, eoasDate: date },
        ],
      }),
    ];
    storeMock.total.value = 1;
    render_();
    const table = await screen.findByTestId("end-of-life-table");
    expect(table).not.toHaveTextContent("(PA)");
    expect(table).toHaveTextContent("fin de vie le —");
    expect(table).toHaveTextContent("fin de vie prévue le 20/02/2031");
    expect(table).toHaveTextContent("support actif jusqu'au 20/02/2031");
  });

  it("ne charge aucune donnée lorsque l'accès est refusé", async () => {
    userStoreMock.canListTechnologies = false;
    const { router } = render_();
    await waitFor(() => expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL));
    expect(storeMock.fetchApplications).not.toHaveBeenCalled();
    expect(screen.queryByTestId("end-of-life-page")).not.toBeInTheDocument();
  });

  it("masque les données et quitte la page dès le retrait de la capacité", async () => {
    storeMock.applications.value = [applicationFixture()];
    storeMock.total.value = 1;
    const { router } = render_();
    await screen.findByTestId("end-of-life-table");

    userStoreMock.canListTechnologies = false;

    await waitFor(() => expect(screen.queryByTestId("end-of-life-page")).not.toBeInTheDocument());
    await waitFor(() => expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL));
    expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1);
    expect(addErrorMessage).toHaveBeenCalledExactlyOnceWith(
      "Accès interdit : vous ne disposez pas des droits nécessaires pour consulter les technologies de ce périmètre.",
    );
  });

  it("quitte la page sans afficher de refus d’accès lors de la déconnexion", async () => {
    const { router } = render_();
    await screen.findByTestId("end-of-life-page");

    userStoreMock.user = undefined;
    userStoreMock.canListTechnologies = false;

    await waitFor(() => expect(router.currentRoute.value.name).toBe(routeNames.ACCUEIL));
    expect(screen.queryByTestId("end-of-life-page")).not.toBeInTheDocument();
    expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1);
    expect(addErrorMessage).not.toHaveBeenCalled();
  });

  it("recharge la vue quand l'identité change sans quitter la page", async () => {
    render_();
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1));
    userStoreMock.user = { id: "user-2" };
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(2));
  });

  it("charge toutes les technologies au montage, page 0 et triées par libellé", async () => {
    render_();
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1));
    expect(storeMock.fetchApplications).toHaveBeenCalledWith({
      page: 0,
      pageSize: 15,
      sortBy: "label",
      order: "asc",
      status: "all",
    });
    expect(screen.getByTestId("end-of-life-filter-status")).toHaveValue("all");
  });

  // #2413 : le titre de la page reprend l'entrée de menu « Technologies ».
  it("s'intitule « Technologies », comme l'entrée de menu", () => {
    render_();
    expect(screen.getByTestId("end-of-life-page-title")).toHaveTextContent("Technologies");
  });

  it("affiche l'application, ses organisations et sa technologie concernée", async () => {
    storeMock.applications.value = [applicationFixture()];
    storeMock.total.value = 1;

    render_();

    // On interroge le contenu de la table plutôt que des nœuds isolés : PrimeVue
    // répartit le rendu des slots de cellule, et cibler un texte exact rendrait
    // le test sensible à ce découpage.
    const table = await screen.findByTestId("end-of-life-table");
    expect(table).toHaveTextContent("Portail Agent");
    expect(table).toHaveTextContent("MI/DNUM");
    expect(table).toHaveTextContent("PostgreSQL 13");
    expect(screen.getByTestId("end-of-life-badge-tech-1")).toHaveTextContent("Fin de vie");
  });

  // #2454 : une date saisie à la main est classée comme une date calculée ; la vue signale
  // seulement son origine, complément sr-only compris (le title n'est pas restitué au clavier).
  it("signale « saisie manuelle » à côté d'une date renseignée à la main", async () => {
    storeMock.applications.value = [
      applicationFixture({
        worstStatus: "eol-soon",
        technologies: [
          {
            id: "tech-manual",
            technology: "Logiciel interne",
            product: "Outil maison",
            version: "2",
            eolDate: new Date(Date.now() + 30 * day) as unknown as Date,
            eoasDate: null,
            latestVersion: null,
            eolSource: "manual",
            status: "eol-soon",
          },
        ],
      }),
    ];
    storeMock.total.value = 1;

    render_();

    expect(await screen.findByTestId("end-of-life-badge-tech-manual")).toHaveTextContent("Fin de vie proche");
    const mention = screen.getByTestId("end-of-life-manual-tech-manual");
    expect(mention).toHaveTextContent("saisie manuelle");
    expect(mention).toHaveTextContent("renseignée à la main");
    expect(screen.queryByTestId("end-of-life-manual-tech-1")).not.toBeInTheDocument();
  });

  it("renvoie vers l'onglet Technologies de la fiche", async () => {
    storeMock.applications.value = [applicationFixture()];
    storeMock.total.value = 1;

    render_();

    const link = await screen.findByTestId("end-of-life-row-app-1-link");
    expect(link).toHaveAttribute("href", "/applications/app-1/tab-technologies");
  });

  /**
   * Un filtre vide doit être OMIS, pas envoyé en chaîne vide : côté serveur
   * `status: ""` échouerait la validation d'énumération.
   */
  it("n'envoie que les filtres renseignés", async () => {
    render_();
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1));

    await fireEvent.update(screen.getByTestId("end-of-life-filter-status"), "eol");

    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(2));
    const query = storeMock.fetchApplications.mock.calls[1][0];
    expect(query.status).toBe("eol");
    expect(query).not.toHaveProperty("organization");
    expect(query).not.toHaveProperty("search");
  });

  it("envoie le filtre « all » pour afficher aussi les technologies saines", async () => {
    render_();
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1));

    await fireEvent.update(screen.getByTestId("end-of-life-filter-status"), "eol");
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(2));
    await fireEvent.update(screen.getByTestId("end-of-life-filter-status"), "all");

    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(3));
    expect(storeMock.fetchApplications.mock.calls[2][0].status).toBe("all");
  });

  // Rester page 3 d'un résultat qui n'en compte plus qu'une afficherait une
  // liste vide sans explication.
  it("revient en page 0 au changement de filtre", async () => {
    storeMock.applications.value = [applicationFixture()];
    storeMock.total.value = 100;

    render_();
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1));

    await fireEvent.update(screen.getByTestId("end-of-life-filter-status"), "eol-soon");

    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(2));
    expect(storeMock.fetchApplications.mock.calls[1][0].page).toBe(0);
  });

  it("annonce le nombre de résultats aux technologies d'assistance", async () => {
    storeMock.applications.value = [applicationFixture()];
    storeMock.total.value = 42;

    render_();

    expect(await screen.findByTestId("end-of-life-status")).toHaveTextContent("Résultat 1 à 1 sur 42");
  });

  it("annonce explicitement l'absence de résultat", async () => {
    render_();

    expect(await screen.findByTestId("end-of-life-status")).toHaveTextContent("Aucune application concernée");
    expect(screen.getByTestId("end-of-life-empty")).toBeInTheDocument();
  });

  it("efface tous les filtres d'un coup", async () => {
    render_();
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1));

    await fireEvent.update(screen.getByTestId("end-of-life-filter-status"), "eol");
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(2));

    await fireEvent.click(screen.getByTestId("end-of-life-clear-filters"));

    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(3));
    const query = storeMock.fetchApplications.mock.calls[2][0];
    expect(query.status).toBe("all");
  });

  it("reste atteignable pendant le chargement sans réinitialiser les filtres avant sa fin", async () => {
    render_();
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1));
    const status = screen.getByTestId("end-of-life-filter-status");
    await fireEvent.update(status, "eol");
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(2));
    storeMock.isLoading.value = true;
    const clear = screen.getByRole("button", { name: "Effacer les filtres" });
    await waitFor(() => expect(clear).toHaveAttribute("aria-disabled", "true"));
    expect(clear).not.toBeDisabled();
    clear.focus();
    await fireEvent.click(clear);
    expect(clear).toHaveFocus();
    expect(status).toHaveValue("eol");
    expect(storeMock.fetchApplications).toHaveBeenCalledTimes(2);
    storeMock.isLoading.value = false;
    await waitFor(() => expect(clear).toHaveAttribute("aria-disabled", "false"));
    await fireEvent.click(clear);
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(3));
    expect(status).toHaveValue("all");
    expect(storeMock.fetchApplications).toHaveBeenLastCalledWith(expect.objectContaining({ status: "all", page: 0 }));
  });

  it("conserve le focus de réinitialisation pendant le rechargement puis un déplacement volontaire", async () => {
    render_();
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(1));
    await fireEvent.update(screen.getByTestId("end-of-life-filter-status"), "eol");
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(2));
    const clear = screen.getByRole("button", { name: "Effacer les filtres" });
    clear.focus();
    await fireEvent.click(clear);
    await waitFor(() => expect(storeMock.fetchApplications).toHaveBeenCalledTimes(3));
    storeMock.isLoading.value = true;
    await waitFor(() => expect(clear).toHaveAttribute("aria-disabled", "true"));
    expect(clear).toHaveFocus();
    const search = screen.getByRole("textbox", { name: "Recherche" });
    search.focus();
    storeMock.isLoading.value = false;
    await waitFor(() => expect(clear).toHaveAttribute("aria-disabled", "false"));
    expect(search).toHaveFocus();
  });

  it("masque l'export sans la permission DataExport", () => {
    storeMock.canExport.value = false;
    render_();
    expect(screen.queryByTestId("end-of-life-export-excel")).not.toBeInTheDocument();
  });

  it("exporte avec les filtres saisis et le tri affiché", async () => {
    storeMock.applications.value = [applicationFixture()];
    storeMock.total.value = 100;
    render_();
    await screen.findByTestId("end-of-life-table");
    await fireEvent.update(screen.getByTestId("end-of-life-filter-status"), "eol-soon");
    await fireEvent.update(screen.getByTestId("end-of-life-filter-organization"), " MI/DNUM ");
    await fireEvent.update(screen.getByTestId("end-of-life-filter-search"), " PostgreSQL ");
    await fireEvent.click(screen.getByRole("button", { name: "Application" }));
    await fireEvent.click(screen.getByRole("button", { name: "Exporter" }));
    expect(storeMock.downloadExcel).toHaveBeenCalledExactlyOnceWith({
      status: "eol-soon",
      organization: "MI/DNUM",
      search: "PostgreSQL",
      sortBy: "label",
      order: "desc",
      page: 0,
      pageSize: 15,
    });
  });

  it("garde l'export focalisable et bloque une nouvelle activation pendant sa préparation", async () => {
    render_();
    storeMock.isExporting.value = true;
    await waitFor(() => expect(screen.getByTestId("end-of-life-export-excel")).toHaveAttribute("aria-disabled", "true"));
    const button = screen.getByTestId("end-of-life-export-excel");
    expect(button).not.toBeDisabled();
    button.focus();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent("Préparation de l’export…");
    await fireEvent.click(button);
    expect(storeMock.downloadExcel).not.toHaveBeenCalled();
  });

  it("affiche l'erreur d'export avec la notification habituelle", async () => {
    storeMock.downloadExcel.mockRejectedValueOnce(new Error("Échec serveur"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    render_();
    await fireEvent.click(screen.getByTestId("end-of-life-export-excel"));
    await waitFor(() =>
      expect(addErrorMessage).toHaveBeenCalledExactlyOnceWith("Une erreur est survenue lors de l'exportation Excel. Veuillez réessayer."),
    );
    consoleError.mockRestore();
  });

  it("affiche la date de fin de support actif pour une technologie sortie du support", async () => {
    storeMock.applications.value = [
      applicationFixture({
        worstStatus: "eoas-passed",
        technologies: [
          {
            id: "tech-2",
            technology: "Runtime",
            product: "Node.js",
            version: "20",
            eolDate: new Date(Date.now() + 400 * day) as unknown as Date,
            eoasDate: new Date(Date.now() - day) as unknown as Date,
            latestVersion: "20.19.5",
            eolSource: "endoflife",
            status: "eoas-passed",
          },
        ],
      }),
    ];
    storeMock.total.value = 1;

    render_();

    const table = await screen.findByTestId("end-of-life-table");
    expect(table).toHaveTextContent("support actif clos le");
    expect(screen.getByTestId("end-of-life-badge-tech-2")).toHaveTextContent("Fin de support actif");
  });
});

describe("EndOfLifePage — badges des technologies et tri (#3020, #2522)", () => {
  beforeEach(() => {
    storeMock.applications.value = [];
    storeMock.total.value = 0;
    storeMock.isLoading.value = false;
    storeMock.fetchApplications.mockReset().mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  // Le filtre initial `all` inclut les technologies saines : une technologie/application saine
  // n'a pas de statut de fin de vie, donc pas de pastille de gravité.
  it("n'affiche aucune pastille pour une application et une technologie sans fin de vie connue", async () => {
    // Le client généré ne restitue pas le `| null` d'un statut marqué `nullable:
    // true` dans l'OpenAPI (limitation préexistante, cf. EndOfLifePage.vue) :
    // caster ici reflète ce qu'envoie réellement le backend avec le filtre `all`.
    storeMock.applications.value = [
      applicationFixture({
        worstStatus: null as unknown as EndOfLifeApplicationDto["worstStatus"],
        technologies: [
          {
            id: "tech-healthy",
            technology: "Runtime",
            product: "Node.js",
            version: "22",
            eolDate: null,
            eoasDate: null,
            latestVersion: "22.10.0",
            eolSource: "endoflife",
            status: null as unknown as EndOfLifeApplicationDto["technologies"][number]["status"],
          },
        ],
      }),
    ];
    storeMock.total.value = 1;
    render_();

    const table = await screen.findByTestId("end-of-life-table");
    expect(table).toHaveTextContent("Node.js 22");
    expect(screen.queryByTestId("end-of-life-worst-app-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("end-of-life-badge-tech-healthy")).not.toBeInTheDocument();
  });

  it("réserve les badges de fin de vie aux technologies même si l’application a un statut agrégé", async () => {
    storeMock.applications.value = [applicationFixture({ worstStatus: "eol-soon" })];
    storeMock.total.value = 1;
    render_();
    const link = await screen.findByTestId("end-of-life-row-app-1-link");
    expect(link).toHaveTextContent("Portail Agent");
    expect(screen.queryByText("Fin de vie proche")).not.toBeInTheDocument();
    expect(screen.queryByTestId("end-of-life-worst-app-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("end-of-life-badge-tech-1")).toHaveTextContent("Fin de vie");
  });

  it("le premier clic sur « Application » inverse le tri initial par libellé", async () => {
    storeMock.applications.value = [applicationFixture()];
    storeMock.total.value = 1;
    render_();
    await screen.findByTestId("end-of-life-table");
    // L'en-tête reflète le tri initial (par libellé, croissant) avant tout clic.
    const sortButton = screen.getByRole("button", { name: "Application" });
    expect(sortButton).toHaveAttribute("title", "Application - Tri ascendant");
    await fireEvent.click(sortButton);
    await waitFor(() =>
      expect(storeMock.fetchApplications).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "label", order: "desc" })),
    );
  });
});
