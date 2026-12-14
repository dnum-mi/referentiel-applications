import Aura from "@primevue/themes/aura";
import { cleanup, render, screen, waitFor } from "@testing-library/vue";
import PrimeVue from "primevue/config";
import { flushPromises, mount, enableAutoUnmount } from "@vue/test-utils";
import DataApplicationModal from "./DataApplicationModal.vue";
import DeleteConfirmationModal from "@/components/modal/DeleteConfirmationModal.vue";
import { createMemoryHistory, createRouter } from "vue-router";
import type { ApplicationWithPerms } from "@/models/Application";
import { routeNames } from "@/router/route-names";
import DataApplicationTab from "./DataApplicationTab.vue";

afterEach(() => cleanup());

// Le sélecteur "lignes par page" du paginateur PrimeVue écoute les changements
// d'orientation via `matchMedia(...).addEventListener` : le stub global de
// vitest-setup.ts ne fournit pas cette méthode.
window.matchMedia = (query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }) as unknown as MediaQueryList;

enableAutoUnmount(afterEach);
const findByApplicationMock = vi.fn();
const mocks = vi.hoisted(() => ({ remove: vi.fn(), addErrorMessage: vi.fn(), addSuccessMessage: vi.fn(), hasPermissions: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.hasPermissions.mockReturnValue(false);
});

vi.mock("@/api/index", () => ({
  default: {
    dataCatalogControllerDeleteApplicationData: mocks.remove,
    dataCatalogControllerFindByApplication: (...args: unknown[]) => findByApplicationMock(...args),
  },
}));

vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => mocks,
}));

vi.mock("@/stores/userStore", () => ({
  useUserStore: () => mocks,
}));

const StubPage = { template: "<div/>" };

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { name: routeNames.SEARCHAPP, path: "/recherche-application", component: StubPage },
      { name: routeNames.PROFILEAPP, path: "/applications/:id/:tab?", component: StubPage },
      { name: routeNames.DATA_APPLICATION_DETAIL, path: "/applications/:applicationId/data/:dataApplicationId", component: StubPage },
    ],
  });
}

const applicationFixture = {
  id: "app-1",
  label: "Mon application",
  logo: null,
  shortName: null,
  description: "",
  targetPopulations: [],
  purposes: [],
  quality: null,
  myPerms: new Set(),
} as unknown as ApplicationWithPerms;

describe("dataApplicationTab — tags métier cliquables", () => {
  beforeEach(() => {
    findByApplicationMock.mockReset();
  });

  it("renders the tags column as links to the application search page filtered by that tag", async () => {
    findByApplicationMock.mockResolvedValue({
      response: { ok: true },
      data: {
        total: 1,
        results: [
          {
            id: "data-app-1",
            applicationId: "app-1",
            dataDescriptionId: "desc-1",
            dataDescription: {
              id: "desc-1",
              name: "Adresse postale",
              tags: [{ id: "tag-1", name: "rgpd" }],
            },
          },
        ],
      },
    });

    render(DataApplicationTab, {
      props: { application: applicationFixture },
      global: { plugins: [makeRouter(), [PrimeVue, { theme: { preset: Aura } }]] },
    });

    await waitFor(() => screen.getByTestId("data-application-tag-link"));

    expect(screen.getByTestId("data-application-tag-link")).toHaveAttribute("href", "/recherche-application?tag=rgpd");
  });

  it("shows a placeholder when a data row has no business tags", async () => {
    findByApplicationMock.mockResolvedValue({
      response: { ok: true },
      data: {
        total: 1,
        results: [
          {
            id: "data-app-1",
            applicationId: "app-1",
            dataDescriptionId: "desc-1",
            dataDescription: { id: "desc-1", name: "Adresse postale", tags: [] },
          },
        ],
      },
    });

    render(DataApplicationTab, {
      props: { application: applicationFixture },
      global: { plugins: [makeRouter(), [PrimeVue, { theme: { preset: Aura } }]] },
    });

    await waitFor(() => screen.getByTestId("data-application-table"));

    expect(screen.queryByTestId("data-application-tag-link")).not.toBeInTheDocument();
  });
});

describe("catalogue de l’application", () => {
  const record = {
    id: "d1",
    dataDescription: {
      name: "Adresse",
      families: [{ id: "f", path: "Usagers/Adresse" }],
      applicationsSource: [{ id: "source", label: "Fichier source" }],
    },
    sensibility: { label: "Privé", color: "#123456" },
    openDataStatus: "EXPOSED",
    isReference: true,
  };
  const page = (results: unknown[]) => ({ response: { ok: true }, data: { results, total: results.length } });
  const result = page([record, { id: "d2", openDataStatus: "Ancien", sensibility: { label: "Public" } }]);
  beforeEach(() => {
    findByApplicationMock.mockReset().mockResolvedValue(result);
    mocks.hasPermissions.mockReturnValue(true);
  });
  function renderTable() {
    const router = makeRouter();
    const wrapper = mount(DataApplicationTab, {
      props: { application: applicationFixture },
      global: {
        plugins: [router],
        stubs: {
          RefAppTable: {
            name: "RefAppTable",
            props: ["items", "columns", "loading", "first"],
            template: `<div><div v-for="row in items" :key="row.id"><slot v-for="column in columns" :key="column.field" :name="'body-'+column.field" :data="row"/></div></div>`,
          },
          DataApplicationModal: true,
          DeleteConfirmationModal: true,
        },
      },
    });
    return { router, wrapper, table: wrapper.getComponent({ name: "RefAppTable" }) };
  }

  it("navigue vers la donnée puis vers l’application source et annonce un échec de navigation", async () => {
    const { wrapper, router } = renderTable();
    await flushPromises();
    expect(wrapper.text()).toContain("2 données");
    for (const value of ["Usagers/Adresse", "Privé", "Exposé", "Source de vérité", "Ancien", "Public"])
      expect(wrapper.text()).toContain(value);
    const buttons = wrapper.findAll("button");
    const detail = buttons.find((btn) => btn.text() === "Adresse")!;
    await detail.trigger("click");
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/applications/app-1/data/d1");
    await wrapper.get(".application-source-tag").trigger("click");
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/applications/source");
    vi.spyOn(router, "push").mockRejectedValueOnce(new Error("annulée"));
    await detail.trigger("click");
    await flushPromises();
    expect(mocks.addErrorMessage).toHaveBeenCalledWith("Impossible d'ouvrir la page demandée.");
  });

  it("réinitialise la page au tri, conserve la taille choisie et écarte les réponses obsolètes", async () => {
    const { wrapper, table } = renderTable();
    await flushPromises();
    let finish!: (value: unknown) => void;
    let reject!: (failure: Error) => void;
    findByApplicationMock
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((_, fail) => {
          reject = fail;
        }),
      )
      .mockResolvedValueOnce(page([{ id: "nouveau", dataDescription: { name: "Récente" } }]));
    table.vm.$emit("page", { page: 2, rows: 30 });
    await flushPromises();
    expect(table.props("first")).toBe(60);
    expect(findByApplicationMock).toHaveBeenLastCalledWith({
      path: { applicationId: "app-1" },
      query: { page: 2, pageSize: 30, sortBy: "name", order: "asc" },
    });
    table.vm.$emit("sort", { sortField: "sensibility", sortOrder: -1 });
    await flushPromises();
    expect(findByApplicationMock).toHaveBeenLastCalledWith({
      path: { applicationId: "app-1" },
      query: { page: 0, pageSize: 30, sortBy: "sensibility", order: "desc" },
    });
    expect(table.props("loading")).toBe(true);
    await wrapper.setProps({ application: { ...applicationFixture, id: "autre" } });
    await flushPromises();
    finish(result);
    reject(new Error("ancienne application"));
    await flushPromises();
    expect(wrapper.text()).toContain("Récente");
    expect(wrapper.text()).not.toContain("Adresse");
    expect(mocks.addErrorMessage).not.toHaveBeenCalled();
    expect(table.props("loading")).toBe(false);
  });

  it("invalide une requête en cours lorsque la fiche disparaît", async () => {
    let finish!: (value: unknown) => void;
    findByApplicationMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { wrapper, table } = renderTable();
    await wrapper.setProps({ application: { ...applicationFixture, id: "" } });
    finish(result);
    await flushPromises();
    expect(findByApplicationMock).toHaveBeenCalledTimes(1);
    expect(table.props("loading")).toBe(false);
    expect(wrapper.text()).toContain("0 donnée");
    expect(wrapper.text()).not.toContain("Adresse");
  });

  it("signale un chargement refusé et tolère les résultats vides", async () => {
    findByApplicationMock.mockResolvedValueOnce({ response: { ok: false } }).mockResolvedValueOnce({ response: { ok: true } });
    const { table, wrapper } = renderTable();
    await flushPromises();
    expect(mocks.addErrorMessage).toHaveBeenCalledWith("Erreur lors du chargement des données de l'application.");
    table.vm.$emit("page", { page: 1, rows: 10 });
    await flushPromises();
    expect(mocks.addErrorMessage).toHaveBeenCalledTimes(1);
    expect(wrapper.text()).toContain("0 donnée");
  });

  it.each(["création", "modification"])("recharge les données après %s et préserve la liste après annulation", async (mode) => {
    const { wrapper } = renderTable();
    await flushPromises();
    const isCreation = mode === "création";
    const command = wrapper.get(isCreation ? '[data-testid="data-application-add-btn"]' : '[data-testid="data-application-edit-btn-d1"]');
    await command.trigger("click");
    const modal = wrapper.getComponent(DataApplicationModal);
    expect(modal.props("initialItem")).toEqual(isCreation ? undefined : record);
    modal.vm.$emit("close");
    await flushPromises();
    expect(wrapper.findComponent(DataApplicationModal).exists()).toBe(false);
    expect(findByApplicationMock).toHaveBeenCalledTimes(1);
    await command.trigger("click");
    wrapper.getComponent(DataApplicationModal).vm.$emit(isCreation ? "data-created" : "data-updated");
    await flushPromises();
    expect(findByApplicationMock).toHaveBeenCalledTimes(2);
    expect(wrapper.findComponent(DataApplicationModal).exists()).toBe(false);
  });

  it("attend la confirmation, laisse réessayer après échec et recharge les données détachées", async () => {
    mocks.remove.mockResolvedValueOnce({ response: { ok: false } }).mockResolvedValueOnce({ response: { ok: true } });
    const { wrapper } = renderTable();
    await flushPromises();
    const command = wrapper.get('[data-testid="data-application-delete-btn-d1"]');
    await command.trigger("click");
    const first = wrapper.getComponent(DeleteConfirmationModal);
    first.vm.$emit("cancel");
    first.vm.$emit("confirm");
    await flushPromises();
    expect(mocks.remove).not.toHaveBeenCalled();
    await command.trigger("click");
    wrapper.getComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(mocks.addErrorMessage).toHaveBeenCalledWith("Erreur lors de la suppression de la donnée.");
    expect(findByApplicationMock).toHaveBeenCalledTimes(1);
    await command.trigger("click");
    findByApplicationMock.mockResolvedValueOnce(page([]));
    wrapper.getComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(mocks.remove).toHaveBeenLastCalledWith({ path: { applicationId: "app-1", dataApplicationId: "d1" } });
    expect(mocks.addSuccessMessage).toHaveBeenCalledWith("Donnée détachée avec succès");
    expect(wrapper.text()).toContain("0 donnée");
  });
});
