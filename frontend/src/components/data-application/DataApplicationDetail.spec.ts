import PrimeVue from "primevue/config";
import { flushPromises, mount, enableAutoUnmount } from "@vue/test-utils";
import DataApplicationModal from "./DataApplicationModal.vue";
import DataExposureModal from "./DataExposureModal.vue";
import DeleteConfirmationModal from "@/components/modal/DeleteConfirmationModal.vue";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { createMemoryHistory, createRouter } from "vue-router";
import type { DataApplicationDto } from "@/client/types.gen";
import { routeNames } from "@/router/route-names";
import DataApplicationDetail from "./DataApplicationDetail.vue";

afterEach(() => cleanup());

enableAutoUnmount(afterEach);
const mocks = vi.hoisted(() => ({
  getMyPerms: vi.fn(),
  detach: vi.fn(),
  removeExposure: vi.fn(),
  addErrorMessage: vi.fn(),
  addSuccessMessage: vi.fn(),
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getMyPerms.mockResolvedValue(new Set());
});
const findOneMock = vi.fn();
const hasPermissionsMock = vi.fn().mockReturnValue(false);

vi.mock("@/api/index", () => ({
  default: {
    dataCatalogControllerDeleteExposure: mocks.removeExposure,
    dataCatalogControllerDeleteApplicationData: mocks.detach,
    dataCatalogControllerFindOneApplicationData: (...args: unknown[]) => findOneMock(...args),
  },
}));

vi.mock("@/stores/applicationStore", () => ({
  useApplicationStore: () => ({
    getMyPerms: mocks.getMyPerms,
  }),
}));

vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => mocks,
}));

vi.mock("@/stores/userStore", () => ({
  useUserStore: () => ({
    hasPermissions: (...args: unknown[]) => hasPermissionsMock(...args),
  }),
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

function dataApplicationFixture(overrides: Partial<DataApplicationDto> = {}): DataApplicationDto {
  return {
    id: "data-app-1",
    applicationId: "app-1",
    dataDescriptionId: "desc-1",
    dataDescription: {
      id: "desc-1",
      name: "Adresse postale",
      tags: [
        { id: "tag-1", name: "rgpd", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "tag-2", name: "sante", createdAt: "2026-01-01T00:00:00.000Z" },
      ],
    },
    ...overrides,
  };
}

describe("dataApplicationDetail — tags métier cliquables", () => {
  beforeEach(() => {
    findOneMock.mockReset();
    hasPermissionsMock.mockReset().mockReturnValue(false);
  });

  it("nomme les aides des données dans les états où leurs champs sont affichés", async () => {
    findOneMock.mockResolvedValue({
      response: { ok: true },
      data: dataApplicationFixture({
        volumetry: 100,
        monthlyVolumetry: 5,
        isReference: true,
        example: "Exemple d'adresse",
        conservation: "Cinq ans",
        businessUsage: "Acheminement du courrier",
        dataDescription: { id: "desc-1", name: "Adresse", description: "Adresse postale", officialUrl: "https://example.fr" },
      }),
    });
    render(DataApplicationDetail, {
      props: { applicationId: "app-1", dataApplicationId: "data-app-1" },
      global: { plugins: [makeRouter()] },
    });
    await waitFor(() => screen.getByTestId("data-application-detail-name"));
    const helps = screen.getAllByRole("button", { name: /^Aide :/ });
    expect(helps).toHaveLength(8);
    for (const help of helps) expect(help).toHaveAccessibleName();
  });

  it("conserve les commandes et le contenu pendant l'actualisation après une édition", async () => {
    hasPermissionsMock.mockReturnValue(true);
    let resolve!: (result: { response: { ok: boolean }; data: DataApplicationDto }) => void;
    findOneMock.mockResolvedValueOnce({ response: { ok: true }, data: dataApplicationFixture() }).mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolve = res;
        }),
    );
    render(DataApplicationDetail, {
      props: { applicationId: "app-1", dataApplicationId: "data-app-1" },
      global: {
        plugins: [makeRouter()],
        stubs: {
          DataApplicationModal: {
            emits: ["dataUpdated"],
            template: '<button data-testid="save-data-fixture" @click="$emit(\'dataUpdated\')">Modifier</button>',
          },
        },
      },
    });
    await waitFor(() => screen.getByTestId("data-application-detail-edit-btn"));
    const title = screen.getByTestId("data-application-detail-name");
    const edit = screen.getByTestId("data-application-detail-edit-btn");
    await fireEvent.click(edit);
    await fireEvent.click(screen.getByTestId("save-data-fixture"));
    expect(screen.getByTestId("data-application-detail-name")).toBe(title);
    expect(edit).toBeInTheDocument();
    expect(screen.getByTestId("data-application-detail")).toHaveAttribute("aria-busy", "true");
    resolve({ response: { ok: true }, data: dataApplicationFixture() });
    await waitFor(() => expect(screen.getByTestId("data-application-detail")).toHaveAttribute("aria-busy", "false"));
    expect(screen.getByTestId("data-application-detail-name")).toBe(title);
  });

  it("renders each business tag as a link to the application search page filtered by that tag", async () => {
    findOneMock.mockResolvedValue({ response: { ok: true }, data: dataApplicationFixture() });

    render(DataApplicationDetail, {
      props: { applicationId: "app-1", dataApplicationId: "data-app-1" },
      global: { plugins: [makeRouter()] },
    });

    await waitFor(() => screen.getByTestId("data-application-detail-name"));

    const tagLinks = screen.getAllByTestId("data-application-detail-tag-link");
    expect(tagLinks).toHaveLength(2);
    expect(tagLinks[0]).toHaveAttribute("href", "/recherche-application?tag=rgpd");
    expect(tagLinks[1]).toHaveAttribute("href", "/recherche-application?tag=sante");
  });

  it("does not render the tags section when the data has no business tags", async () => {
    findOneMock.mockResolvedValue({
      response: { ok: true },
      data: dataApplicationFixture({ dataDescription: { id: "desc-1", name: "Adresse postale", tags: [] } }),
    });

    render(DataApplicationDetail, {
      props: { applicationId: "app-1", dataApplicationId: "data-app-1" },
      global: { plugins: [makeRouter()] },
    });

    await waitFor(() => screen.getByTestId("data-application-detail-name"));

    expect(screen.queryByTestId("data-application-detail-tag-link")).not.toBeInTheDocument();
  });
});

it("annonce la nouvelle fenêtre des quatre liens de données (#3027)", async () => {
  findOneMock.mockResolvedValue({
    response: { ok: true },
    data: dataApplicationFixture({
      dataDescription: { id: "desc-1", name: "Adresse", officialUrl: "https://example.test/officiel" },
      documentationUrl: ["https://example.test/doc"],
      exposures: [{ id: "exposure-1", url: "https://example.test/api", swaggerUrl: "https://example.test/swagger" }],
    }),
  });
  render(DataApplicationDetail, {
    props: { applicationId: "app-1", dataApplicationId: "data-app-1" },
    global: { plugins: [makeRouter(), PrimeVue] },
  });
  const links = await screen.findAllByRole("link", { name: /nouvelle fenêtre/ });
  expect(links).toHaveLength(4);
  for (const link of links) {
    expect(link).toHaveAttribute("title", expect.stringContaining("nouvelle fenêtre"));
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }
});

describe("Détail d’une donnée", () => {
  const good = { response: { ok: true } };
  const failed = { response: { ok: false } };
  const path = { applicationId: "app-1", dataApplicationId: "data-app-1" };
  const exposure = { id: "exp", type: "API", format: "JSON", endpoint: "/usagers", authenticationType: "Interne" };
  const details = {
    ...dataApplicationFixture(),
    volumetry: 0,
    updateFrequency: "DAILY",
    isReference: false,
    openDataStatus: "EXPOSED",
    sensibility: { label: "Privé", color: "#123456" },
    exposures: [exposure, { id: "vide" }, { id: "url", url: "https://example.fr" }, { id: "doc", swaggerUrl: "https://example.fr/doc" }],
    dataDescription: {
      id: "desc",
      name: "Donnée",
      families: [{ id: "f", path: "Usagers/Noms" }],
      applicationsSource: [{ id: "source", label: "Source" }],
      dataApplications: [
        { applicationId: "app-1", application: { id: "app-1", label: "Mon application" } },
        { applicationId: "app-2", application: { id: "app-2", label: "Autre application" } },
        { applicationId: "app-3" },
      ],
    },
  };
  beforeEach(() => {
    hasPermissionsMock.mockReturnValue(true);
    findOneMock.mockReset().mockResolvedValue({ ...good, data: details });
  });
  async function open() {
    const router = makeRouter();
    const wrapper = mount(DataApplicationDetail, {
      attachTo: document.body,
      props: path,
      global: {
        plugins: [router],
        stubs: {
          RefAppTable: {
            props: ["items", "columns"],
            template: `<div><div v-for="(row,i) in items" :key="i"><slot v-for="column in columns" :key="column.field" :name="'body-'+column.field" :data="row"/></div></div>`,
          },
          DataApplicationModal: true,
          DataExposureModal: true,
          DeleteConfirmationModal: true,
        },
      },
    });
    await flushPromises();
    const click = (id: string) => wrapper.get(`[data-testid="${id}"]`).trigger("click");
    return { wrapper, router, click };
  }

  it("navigue vers les fiches utilisatrices, sources et la liste des données", async () => {
    const { wrapper, router, click } = await open();
    for (const text of ["Usagers/Noms", "Privé", "Non", "Exposé", "Quotidienne", "JSON", "/usagers", "Interne", "app-3"])
      expect(wrapper.text()).toContain(text);
    await click("data-application-detail-usage-application");
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/applications/app-1");
    await wrapper.get('[data-testid="data-application-detail-source-applications"] button').trigger("click");
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/applications/source");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Autre application")!
      .trigger("click");
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/applications/app-2/tab-data");
    await click("data-application-detail-back");
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/applications/app-1/tab-data");
  });

  it("garde lisibles les valeurs héritées et les fiches incomplètes", async () => {
    findOneMock.mockResolvedValueOnce({
      ...good,
      data: { volumetry: 1, openDataStatus: "Ancien", updateFrequency: "Occasionnelle", sensibility: { label: "Public" } },
    });
    const { wrapper } = await open();
    expect(wrapper.get("h1").text()).toBe("—");
    expect(wrapper.text()).toContain("Ancien");
    expect(wrapper.text()).toContain("Occasionnelle");
    expect(wrapper.text()).toContain("Public");
  });

  it.each(["réseau", "réponse", "vide"])("annonce les erreurs au chargement initial (%s)", async (mode) => {
    if (mode === "réseau") findOneMock.mockRejectedValueOnce(new Error("réseau"));
    else findOneMock.mockResolvedValueOnce(mode === "réponse" ? failed : good);
    const { wrapper } = await open();
    expect(wrapper.get('[role="alert"]').text()).toBe(
      mode === "réseau" ? "Erreur lors du chargement de la donnée." : "Donnée introuvable.",
    );
    expect(wrapper.find("h1").exists()).toBe(false);
  });

  it("préserve les détails si les droits n’ont pas pu être chargés", async () => {
    mocks.getMyPerms.mockRejectedValueOnce(new Error("réseau"));
    hasPermissionsMock.mockReturnValue(false);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { wrapper } = await open();
      expect(wrapper.get("h1").text()).toBe("Donnée");
      expect(wrapper.find('[data-testid="data-application-detail-edit-btn"]').exists()).toBe(false);
    } finally {
      log.mockRestore();
    }
  });

  it.each(["réseau", "réponse"])("garde la dernière donnée quand l’actualisation échoue (%s)", async (mode) => {
    const { wrapper, click } = await open();
    const edit = "data-application-detail-edit-btn";
    await click(edit);
    wrapper.getComponent(DataApplicationModal).vm.$emit("close");
    await flushPromises();
    expect(findOneMock).toHaveBeenCalledTimes(1);
    if (mode === "réseau") findOneMock.mockRejectedValueOnce(new Error("réseau"));
    else findOneMock.mockResolvedValueOnce(failed);
    await click(edit);
    wrapper.getComponent(DataApplicationModal).vm.$emit("data-updated");
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toBe("Impossible d'actualiser la donnée.");
    expect(wrapper.get("h1").text()).toBe("Donnée");
  });

  it.each(["création", "modification"])("recharge uniquement après validation d’une exposition (%s)", async (mode) => {
    const { wrapper, click } = await open();
    const creation = mode === "création";
    const command = creation ? "data-exposure-add-btn" : "data-exposure-edit-btn-exp";
    await click(command);
    const modal = wrapper.getComponent(DataExposureModal);
    expect(modal.props("initialExposure")).toEqual(creation ? undefined : exposure);
    modal.vm.$emit("close");
    await flushPromises();
    expect(wrapper.findComponent(DataExposureModal).exists()).toBe(false);
    expect(findOneMock).toHaveBeenCalledTimes(1);
    await click(command);
    wrapper.getComponent(DataExposureModal).vm.$emit(creation ? "exposure-created" : "exposure-updated");
    await flushPromises();
    expect(findOneMock).toHaveBeenCalledTimes(2);
    expect(wrapper.findComponent(DataExposureModal).exists()).toBe(false);
  });

  it("détache la donnée seulement après confirmation et revient à la liste en cas de succès", async () => {
    const { wrapper, router, click } = await open();
    const detach = "data-application-detail-delete-btn";
    mocks.detach.mockResolvedValueOnce(failed).mockResolvedValueOnce(good);
    await click(detach);
    wrapper.getComponent(DeleteConfirmationModal).vm.$emit("cancel");
    await flushPromises();
    expect(mocks.detach).not.toHaveBeenCalled();
    await click(detach);
    wrapper.getComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(mocks.addErrorMessage).toHaveBeenCalledWith("Erreur lors de la suppression de la donnée.");
    expect(router.currentRoute.value.fullPath).toBe("/");
    await click(detach);
    wrapper.getComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(mocks.detach).toHaveBeenCalledWith({ path });
    expect(mocks.addSuccessMessage).toHaveBeenCalledWith("Donnée détachée avec succès");
    expect(router.currentRoute.value.fullPath).toBe("/applications/app-1/tab-data");
  });

  it("restaure le focus sur le titre après suppression d’une exposition", async () => {
    const { wrapper, click } = await open();
    const remove = "data-exposure-delete-btn-exp";
    mocks.removeExposure.mockResolvedValueOnce(failed).mockResolvedValueOnce(good);
    await click(remove);
    const confirmation = wrapper.getComponent(DeleteConfirmationModal);
    confirmation.vm.$emit("cancel");
    confirmation.vm.$emit("confirm");
    await flushPromises();
    expect(mocks.removeExposure).not.toHaveBeenCalled();
    await click(remove);
    wrapper.getComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(mocks.addErrorMessage).toHaveBeenCalledWith("Erreur lors de la suppression de l'exposition.");
    expect(findOneMock).toHaveBeenCalledTimes(1);
    await click(remove);
    findOneMock.mockResolvedValueOnce({ ...good, data: { ...details, exposures: [] } });
    wrapper.getComponent(DeleteConfirmationModal).vm.$emit("confirm");
    await flushPromises();
    expect(mocks.removeExposure).toHaveBeenCalledWith({ path: { ...path, exposureId: "exp" } });
    expect(wrapper.find('[data-testid="data-exposure-delete-btn-exp"]').exists()).toBe(false);
    expect(wrapper.get("h1").element).toHaveFocus();
  });
});
