import { mount, flushPromises } from "@vue/test-utils";
import Aura from "@primevue/themes/aura";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { createPinia } from "pinia";
import PrimeVue from "primevue/config";
import { createMemoryHistory, createRouter } from "vue-router";
import type { CorrelationSuggestionDto } from "@/client/types.gen";
import { routeNames } from "@/router/route-names";
import AdminCorrelationsTab from "./AdminCorrelationsTab.vue";

afterEach(() => cleanup());

// Le paginateur PrimeVue écoute les changements d'orientation via
// `matchMedia(...).addEventListener`, absent du stub global de vitest-setup.ts.
window.matchMedia = (query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }) as unknown as MediaQueryList;

const findAllMock = vi.fn();
const acceptMock = vi.fn();
const rejectMock = vi.fn();
const runMock = vi.fn();

vi.mock("@/api/index", () => ({
  default: {
    correlationSuggestionControllerFindAll: (...args: unknown[]) => findAllMock(...args),
    correlationSuggestionControllerAccept: (...args: unknown[]) => acceptMock(...args),
    correlationSuggestionControllerReject: (...args: unknown[]) => rejectMock(...args),
    correlationSuggestionControllerRun: (...args: unknown[]) => runMock(...args),
  },
}));

const { addSuccessMessageMock, addErrorMessageMock } = vi.hoisted(() => ({
  addSuccessMessageMock: vi.fn(),
  addErrorMessageMock: vi.fn(),
}));

vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => ({
    addSuccessMessage: addSuccessMessageMock,
    addErrorMessage: addErrorMessageMock,
  }),
}));

const StubPage = { template: "<div/>" };

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [{ name: routeNames.PROFILEAPP, path: "/applications/:id/:tab?", component: StubPage }],
  });
}

const suggestionFixture: CorrelationSuggestionDto = {
  id: "sug-1",
  applicationSourceId: "app-a",
  applicationTargetId: "app-b",
  sourceApplication: { id: "app-a", label: "Gestion des congés" },
  targetApplication: { id: "app-b", label: "Gestion des congés v2" },
  score: 0.75,
  signals: { nameSimilarity: 0.9, sharedDataCount: 2, sharedActorCount: 0 },
  status: "PENDING",
  createdAt: new Date("2026-08-20T00:00:00Z"),
  reviewedById: null,
  reviewedAt: null,
};

// DsfrModal restaure le focus sur l'élément déclencheur au démontage : après un
// test qui l'a ouverte, ce déclencheur n'existe plus et le montage suivant
// échoue ($el de null). Même stub que UserActions.spec.ts — le contenu testé
// (message de confirmation, boutons) vit dans le slot par défaut.
const modalStub = {
  DsfrModal: {
    props: { opened: Boolean },
    template: '<div v-if="opened"><slot /><slot name="footer" /></div>',
  },
};

function renderTab() {
  return render(AdminCorrelationsTab, {
    global: {
      plugins: [makeRouter(), createPinia(), [PrimeVue, { theme: { preset: Aura } }]],
      stubs: modalStub,
    },
  });
}

describe("adminCorrelationsTab (#2286, lecture seule)", () => {
  beforeEach(() => {
    findAllMock.mockReset();
    findAllMock.mockResolvedValue({
      response: { ok: true },
      data: { results: [suggestionFixture], total: 1 },
    });
  });

  it("charge les suggestions en attente par défaut, triées par score décroissant", async () => {
    renderTab();

    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(1));
    expect(findAllMock).toHaveBeenCalledWith({
      query: { status: "PENDING", page: 0, pageSize: 15, sortBy: "score", order: "desc" },
    });
  });

  it("affiche la paire en liens vers les fiches, le score et les badges de signaux", async () => {
    renderTab();

    await waitFor(() => screen.getByTestId("correlation-source-link-sug-1"));

    expect(screen.getByTestId("correlation-source-link-sug-1")).toHaveAttribute("href", "/applications/app-a");
    expect(screen.getByTestId("correlation-source-link-sug-1")).toHaveTextContent("Gestion des congés");
    expect(screen.getByTestId("correlation-target-link-sug-1")).toHaveAttribute("href", "/applications/app-b");

    expect(screen.getByText("75 %")).toBeInTheDocument();

    const signals = screen.getByTestId("correlation-signals-sug-1");
    expect(signals).toHaveTextContent("Nom similaire à 90 %");
    expect(signals).toHaveTextContent("2 données partagées");
    // Signal nul (acteurs) : pas de badge
    expect(signals).not.toHaveTextContent("acteur");
  });

  it("refiltre la liste au changement de statut (et repart page 0)", async () => {
    renderTab();
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(1));

    // DsfrSelect (inheritAttrs: false) applique data-testid sur le <select>
    // lui-même : getByTestId et getByLabelText marchent tous les deux. On passe
    // par le libellé, plus proche de l'usage réel.
    const select = screen.getByLabelText("Filtrer par statut");
    await fireEvent.update(select, "REJECTED");

    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(2));
    expect(findAllMock).toHaveBeenLastCalledWith({
      query: { status: "REJECTED", page: 0, pageSize: 15, sortBy: "score", order: "desc" },
    });
  });

  it("envoie status=undefined pour « Tous les statuts »", async () => {
    renderTab();
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(1));

    const select = screen.getByLabelText("Filtrer par statut");
    await fireEvent.update(select, "");

    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(2));
    expect(findAllMock).toHaveBeenLastCalledWith({
      query: { status: undefined, page: 0, pageSize: 15, sortBy: "score", order: "desc" },
    });
  });
});

describe("adminCorrelationsTab (#2286, actions)", () => {
  beforeEach(() => {
    findAllMock.mockReset();
    acceptMock.mockReset();
    rejectMock.mockReset();
    runMock.mockReset();
    addSuccessMessageMock.mockReset();
    addErrorMessageMock.mockReset();
    findAllMock.mockResolvedValue({
      response: { ok: true },
      data: { results: [suggestionFixture], total: 1 },
    });
  });

  it("accepte après confirmation : appel API, toast de succès et rafraîchissement de la liste", async () => {
    acceptMock.mockResolvedValue({
      response: { ok: true },
      data: { ...suggestionFixture, status: "ACCEPTED" },
    });
    renderTab();
    await waitFor(() => screen.getByTestId("accept-suggestion-sug-1"));

    await fireEvent.click(screen.getByTestId("accept-suggestion-sug-1"));
    // La modale de confirmation détaille l'effet de l'action
    expect(screen.getByTestId("correlation-confirm-modal")).toHaveTextContent("relation « Est corrélée à »");
    await fireEvent.click(screen.getByTestId("correlation-confirm-btn"));

    await waitFor(() => expect(acceptMock).toHaveBeenCalledWith({ path: { id: "sug-1" } }));
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(2));
    expect(addSuccessMessageMock).toHaveBeenCalledWith(expect.stringContaining("acceptée"));
  });

  it("n'appelle pas l'API quand la confirmation est annulée", async () => {
    renderTab();
    await waitFor(() => screen.getByTestId("reject-suggestion-sug-1"));

    await fireEvent.click(screen.getByTestId("reject-suggestion-sug-1"));
    await fireEvent.click(screen.getByTestId("correlation-cancel-btn"));

    expect(rejectMock).not.toHaveBeenCalled();
    expect(findAllMock).toHaveBeenCalledTimes(1);
  });

  it("rejette après confirmation sans créer de relation, et rafraîchit la liste", async () => {
    rejectMock.mockResolvedValue({
      response: { ok: true },
      data: { ...suggestionFixture, status: "REJECTED" },
    });
    renderTab();
    await waitFor(() => screen.getByTestId("reject-suggestion-sug-1"));

    await fireEvent.click(screen.getByTestId("reject-suggestion-sug-1"));
    await fireEvent.click(screen.getByTestId("correlation-confirm-btn"));

    await waitFor(() => expect(rejectMock).toHaveBeenCalledWith({ path: { id: "sug-1" } }));
    expect(acceptMock).not.toHaveBeenCalled();
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(2));
  });

  it("masque les actions pour une suggestion déjà revue", async () => {
    findAllMock.mockResolvedValue({
      response: { ok: true },
      data: { results: [{ ...suggestionFixture, status: "ACCEPTED" }], total: 1 },
    });
    renderTab();
    await waitFor(() => screen.getByTestId("correlation-source-link-sug-1"));

    expect(screen.queryByTestId("accept-suggestion-sug-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("reject-suggestion-sug-1")).not.toBeInTheDocument();
  });

  it("lance la détection puis rafraîchit la liste, avec le résumé en toast", async () => {
    runMock.mockResolvedValue({
      response: { ok: true, status: 200 },
      data: { candidateCount: 5, createdCount: 2, updatedCount: 1 },
    });
    renderTab();
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(1));

    await fireEvent.click(screen.getByTestId("run-detection-button"));

    await waitFor(() => expect(runMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(2));
    expect(addSuccessMessageMock).toHaveBeenCalledWith(expect.stringContaining("2 nouvelle(s)"));
  });

  it("signale une détection déjà en cours (409) sans rafraîchir la liste", async () => {
    runMock.mockResolvedValue({ response: { ok: false, status: 409 }, data: undefined });
    renderTab();
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(1));

    await fireEvent.click(screen.getByTestId("run-detection-button"));

    await waitFor(() => expect(runMock).toHaveBeenCalledTimes(1));
    expect(addErrorMessageMock).toHaveBeenCalledWith(expect.stringContaining("déjà en cours"));
    expect(findAllMock).toHaveBeenCalledTimes(1);
  });

  it("explique le conflit quand la suggestion vient d'être revue ailleurs, et rafraîchit", async () => {
    // Un autre administrateur a traité la suggestion entre l'affichage et le clic.
    acceptMock.mockResolvedValue({ response: { ok: false, status: 409 }, data: undefined });
    renderTab();
    await waitFor(() => screen.getByTestId("accept-suggestion-sug-1"));

    await fireEvent.click(screen.getByTestId("accept-suggestion-sug-1"));
    await fireEvent.click(screen.getByTestId("correlation-confirm-btn"));

    await waitFor(() => expect(addErrorMessageMock).toHaveBeenCalledWith(expect.stringContaining("revue par ailleurs")));
    // La liste repart de l'état réel plutôt que d'afficher une ligne fantôme
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId("accept-suggestion-sug-1")).toHaveFocus());
  });
  it("garde la commande de détection disponible au focus tout en bloquant le doublon", async () => {
    let finish = () => {};
    runMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ response: { ok: false, status: 500 } });
        }),
    );
    renderTab();
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(1));
    const run = screen.getByTestId("run-detection-button");
    run.focus();
    await fireEvent.click(run);
    expect(run).toHaveAttribute("aria-disabled", "true");
    expect(run).toHaveFocus();
    await fireEvent.click(run);
    expect(runMock).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(run).toHaveAttribute("aria-disabled", "false"));
    expect(run).toHaveFocus();
  });
  it.each(["success", "error"])("respecte le filtre rejoint pendant une revue lente (%s)", async (outcome) => {
    let finish = () => {};
    acceptMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve(
              outcome === "success"
                ? { response: { ok: true }, data: { ...suggestionFixture, status: "ACCEPTED" } }
                : { response: { ok: false, status: 500 } },
            );
        }),
    );
    renderTab();
    await fireEvent.click(await screen.findByTestId("accept-suggestion-sug-1"));
    const confirm = screen.getByTestId("correlation-confirm-btn");
    confirm.focus();
    await fireEvent.click(confirm);
    const filter = screen.getByLabelText("Filtrer par statut");
    filter.focus();
    finish();
    await waitFor(() => expect(findAllMock).toHaveBeenCalledTimes(2));
    await screen.findByTestId("accept-suggestion-sug-1");
    expect(filter).toHaveFocus();
  });
});

describe("Navigation dans les suggestions", () => {
  async function mountReview() {
    const wrapper = mount(AdminCorrelationsTab, {
      attachTo: document.body,
      global: {
        plugins: [makeRouter(), createPinia()],
        stubs: {
          DsfrModal: { props: ["opened"], template: '<div v-show="opened"><slot/><slot name="footer"/></div>' },
          RefAppTable: {
            name: "RefAppTable",
            props: ["items", "sortOrder", "first"],
            emits: ["sort", "page"],
            template: '<section><div v-for="row in items"><slot name="body-actions" :data="row"/></div></section>',
          },
        },
      },
    });
    await flushPromises();
    return wrapper;
  }
  beforeEach(() => {
    findAllMock.mockReset().mockResolvedValue({ response: { ok: true }, data: { results: [suggestionFixture], total: 42 } });
    acceptMock.mockReset().mockResolvedValue({ response: { ok: true }, data: suggestionFixture });
  });
  it("signale l’échec puis transmet la page et repart à zéro au tri", async () => {
    findAllMock.mockRejectedValueOnce(new Error("réseau"));
    const wrapper = await mountReview();
    try {
      expect(wrapper.get('[role="alert"]').text()).toContain("Erreur");
      const table = () => wrapper.getComponent({ name: "RefAppTable" });
      table().vm.$emit("page", { page: 1, rows: 25 });
      await flushPromises();
      expect(table().props("first")).toBe(25);
      expect(findAllMock).toHaveBeenLastCalledWith({ query: expect.objectContaining({ page: 1, pageSize: 25 }) });
      table().vm.$emit("sort", { sortField: "score", sortOrder: 1 });
      await flushPromises();
      expect(table().props("sortOrder")).toBe(1);
      expect(findAllMock).toHaveBeenLastCalledWith({ query: expect.objectContaining({ page: 0, order: "asc", sortBy: "score" }) });
      expect(wrapper.get('[role="alert"]').text()).toBe("");
    } finally {
      wrapper.unmount();
    }
  });

  it.each([true, false])("empêche une double validation quand la suggestion disparaît (démontage %s)", async (detach) => {
    const wrapper = await mountReview();
    const pending = Promise.withResolvers<{ response: { ok: true }; data: { results: never[]; total: number } }>();
    try {
      await wrapper.get('[data-testid="accept-suggestion-sug-1"]').trigger("click");
      findAllMock.mockReturnValueOnce(pending.promise);
      const confirm = wrapper.get<HTMLButtonElement>('[data-testid="correlation-confirm-btn"]');
      confirm.element.click();
      confirm.element.click();
      await flushPromises();
      expect(findAllMock).toHaveBeenCalledTimes(2);
      if (detach) wrapper.unmount();
      pending.resolve({ response: { ok: true }, data: { results: [], total: 0 } });
      await flushPromises();
      expect(acceptMock).toHaveBeenCalledOnce();
      if (detach) expect(document.body).toHaveFocus();
      else expect(wrapper.get("h2").element).toHaveFocus();
    } finally {
      if (!detach) wrapper.unmount();
    }
  });
});
