import { flushPromises, shallowMount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";
import AdminActorsTab from "./AdminActorsTab.vue";
import AdminBusinessDivisionsTab from "./AdminBusinessDivisionsTab.vue";
import AdminHostingOptionsTab from "./AdminHostingOptionsTab.vue";
import AdminLabelSourcesTab from "./AdminLabelSourcesTab.vue";
import AdminOrganizationsTab from "./AdminOrganizationsTab.vue";
import AdminTagsTab from "./AdminTagsTab.vue";
import AdminUsersTab from "./AdminUsersTab.vue";

const { apiMock, fetchActorTypes } = vi.hoisted(() => ({
  apiMock: {
    actorControllerFindAll: vi.fn(),
    businessDivisionControllerFindAll: vi.fn(),
    hostingOptionControllerFindAll: vi.fn(),
    labelSourceControllerFindAll: vi.fn(),
    organizationsControllerFindAll: vi.fn(),
    tagsControllerFindAll: vi.fn(),
    userControllerFindAll: vi.fn(),
  },
  fetchActorTypes: vi.fn(),
}));

vi.mock("@/api", () => ({ default: apiMock }));
vi.mock("@/stores/actorTypeStore", () => ({
  useActorTypeStore: () => ({ actorTypes: [{ id: "type", label: "Produit" }], fetchAll: fetchActorTypes }),
}));
vi.mock("@/stores/userStore", () => ({
  useUserStore: () => ({ hasPermissions: () => false }),
}));

const cases = [
  { component: AdminUsersTab, name: "users", method: "userControllerFindAll", filter: "search", sort: "email" },
  { component: AdminTagsTab, name: "tags", method: "tagsControllerFindAll", filter: "name", sort: undefined },
  { component: AdminLabelSourcesTab, name: "label-sources", method: "labelSourceControllerFindAll", filter: "source", sort: undefined },
  {
    component: AdminBusinessDivisionsTab,
    name: "business-divisions",
    method: "businessDivisionControllerFindAll",
    filter: "label",
    sort: undefined,
  },
  { component: AdminOrganizationsTab, name: "organizations", method: "organizationsControllerFindAll", filter: "search", sort: "path" },
  { component: AdminActorsTab, name: "actors", method: "actorControllerFindAll", filter: "search", sort: "email" },
  {
    component: AdminHostingOptionsTab,
    name: "hosting-options",
    method: "hostingOptionControllerFindAll",
    filter: "search",
    sort: undefined,
  },
] as const;

const wrappers: VueWrapper[] = [];

function mountTab(component: (typeof cases)[number]["component"]) {
  const wrapper = shallowMount(component, {
    global: {
      stubs: {
        RouterLink: { props: ["to"], template: '<a :href="to"><slot/></a>' },
        DsfrModal: {
          props: ["opened", "title"],
          emits: ["close"],
          template: '<section v-show="opened" role="dialog">{{title}}<slot/><button @click="$emit(\'close\')">Fermer</button></section>',
        },
        DsfrButton: { props: ["label"], template: "<button>{{label}}</button>" },
        DsfrTag: { props: ["label"], template: "<span>{{label}}</span>" },
        DsfrTooltip: { template: "<button>Aide</button>" },
        RefAppTable: {
          name: "RefAppTable",
          props: ["items", "columns", "dataKey", "loading", "rows", "first", "totalRecords", "sortField", "sortOrder"],
          emits: ["sort", "page"],
          template: '<div><div v-for="row in items"><slot v-for="(_, name) in $slots" :name="name" :data="row"/></div></div>',
        },
        DsfrSearchBar: { name: "DsfrSearchBar", props: ["modelValue"], emits: ["update:modelValue"], template: "<input />" },
      },
    },
  });
  wrappers.push(wrapper);
  return wrapper;
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const method of Object.values(apiMock)) {
    method.mockReset().mockResolvedValue({ response: { ok: true }, data: { results: [], total: 0 } });
  }
  fetchActorTypes.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  vi.useRealTimers();
});

describe.each(cases)("tableau admin $name", ({ component, name, method, filter, sort }) => {
  it("préserve les paramètres initiaux et annonce les résultats dans une région live", async () => {
    const wrapper = mountTab(component);
    await flushPromises();

    expect(apiMock[method]).toHaveBeenCalledExactlyOnceWith({
      query: { page: 0, pageSize: 15, sortBy: sort, order: "asc", [filter]: undefined },
    });
    const status = wrapper.get(`[data-testid="admin-${name}-status"]`);
    expect(status.attributes("aria-live")).toBe("polite");
    expect(status.attributes("aria-atomic")).toBe("true");
    expect(status.text()).toBe("Aucune donnée ne correspond à votre recherche : Résultat 0 à 0");
  });

  it("conserve l’identité des lignes et de leurs actions quand un filtre déplace un résultat", async () => {
    const first = { id: "a", additionalPermissions: [] };
    const second = { id: "b", additionalPermissions: [] };
    apiMock[method]
      .mockResolvedValueOnce({ response: { ok: true }, data: { results: [first, second], total: 2 } })
      .mockResolvedValueOnce({ response: { ok: true }, data: { results: [second], total: 1 } });
    const wrapper = mountTab(component);
    await flushPromises();
    const table = wrapper.getComponent({ name: "RefAppTable" });
    expect(table.props("dataKey")).toBe("id");
    expect(table.props("items")).toMatchObject([
      { id: "a", actions: first },
      { id: "b", actions: second },
    ]);

    wrapper.getComponent({ name: "DsfrSearchBar" }).vm.$emit("update:modelValue", "filtre");
    await nextTick();
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();
    expect(table.props("items")).toMatchObject([{ id: "b", actions: second }]);
  });

  it("transmet la pagination et ne recharge qu'une fois lors du changement de tri", async () => {
    const wrapper = mountTab(component);
    await flushPromises();
    wrapper.findComponent({ name: "RefAppTable" }).vm.$emit("page", { page: 2, rows: 20 });
    await flushPromises();
    expect(apiMock[method]).toHaveBeenLastCalledWith({
      query: { page: 2, pageSize: 20, sortBy: sort, order: "asc", [filter]: undefined },
    });
    expect(wrapper.findComponent({ name: "RefAppTable" }).props("first")).toBe(40);
    apiMock[method].mockClear();

    wrapper.findComponent({ name: "RefAppTable" }).vm.$emit("sort", { sortField: sort ?? filter, sortOrder: -1 });
    await flushPromises();

    expect(apiMock[method]).toHaveBeenCalledExactlyOnceWith({
      query: { page: 0, pageSize: 20, sortBy: sort ?? filter, order: "desc", [filter]: undefined },
    });
  });

  it("garde la même table montée pendant le chargement d'une autre page (#2864)", async () => {
    const wrapper = mountTab(component);
    await flushPromises();
    const table = wrapper.findComponent({ name: "RefAppTable" }).vm;
    let resolveRequest!: (value: unknown) => void;
    apiMock[method].mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve;
        }),
    );

    table.$emit("page", { page: 1, rows: 15 });
    await nextTick();
    // Démonter la table détruirait le bouton de pagination focalisé : le focus repartirait sur l'en-tête.
    expect(wrapper.findComponent({ name: "RefAppTable" }).vm).toBe(table);
    expect(wrapper.findComponent({ name: "RefAppTable" }).props("loading")).toBe(true);
    expect(wrapper.find(`[data-testid="admin-${name}-loading"]`).exists()).toBe(false);

    resolveRequest({ response: { ok: true }, data: { results: [], total: 0 } });
    await flushPromises();
    expect(wrapper.findComponent({ name: "RefAppTable" }).vm).toBe(table);
  });

  it("conserve le filtre propre à l'onglet et attend 300 ms avant de revenir en première page", async () => {
    const wrapper = mountTab(component);
    await flushPromises();
    wrapper.findComponent({ name: "RefAppTable" }).vm.$emit("page", { page: 3, rows: 20 });
    await flushPromises();
    apiMock[method].mockClear();

    wrapper.findComponent({ name: "DsfrSearchBar" }).vm.$emit("update:modelValue", "nouvelle recherche");
    await nextTick();
    await vi.advanceTimersByTimeAsync(299);
    expect(apiMock[method]).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await flushPromises();

    expect(apiMock[method]).toHaveBeenCalledExactlyOnceWith({
      query: { page: 0, pageSize: 20, sortBy: sort, order: "asc", [filter]: "nouvelle recherche" },
    });
  });
});

it("garde la même table utilisateurs pendant une actualisation puis une erreur (#1830)", async () => {
  const wrapper = mountTab(AdminUsersTab);
  await flushPromises();
  const table = wrapper.findComponent({ name: "RefAppTable" }).vm;
  let rejectRequest!: (reason: unknown) => void;
  apiMock.userControllerFindAll.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectRequest = reject;
      }),
  );

  table.$emit("page", { page: 1, rows: 15 });
  await nextTick();
  expect(wrapper.findComponent({ name: "RefAppTable" }).vm).toBe(table);
  expect(wrapper.findComponent({ name: "RefAppTable" }).props("loading")).toBe(true);
  expect(wrapper.get('[data-testid="admin-users-status"]').text()).toBe("Chargement des utilisateurs…");

  rejectRequest(new Error("service indisponible"));
  await flushPromises();
  expect(wrapper.findComponent({ name: "RefAppTable" }).vm).toBe(table);
  expect(wrapper.findComponent({ name: "RefAppTable" }).props("loading")).toBe(false);
  expect(wrapper.get('[data-testid="admin-users-error"]').text()).toBe("Erreur lors du chargement des utilisateurs");

  table.$emit("page", { page: 0, rows: 15 });
  await flushPromises();
  expect(wrapper.find('[data-testid="admin-users-error"]').exists()).toBe(false);
});

describe("Données des tableaux d’administration", () => {
  const counts = { applications: 3, organizations: 2, Label: 4 };
  it.each([
    {
      component: AdminTagsTab,
      method: "tagsControllerFindAll",
      row: { name: "tag", createdAt: "2026-03-01" },
      expected: { count: 3 },
      fallback: { count: 0 },
    },
    {
      component: AdminLabelSourcesTab,
      method: "labelSourceControllerFindAll",
      row: { source: "site" },
      expected: { count: 4 },
      fallback: { count: 0 },
    },
    {
      component: AdminBusinessDivisionsTab,
      method: "businessDivisionControllerFindAll",
      row: { label: "Service" },
      expected: { applicationsCount: 3, organizationsCount: 2 },
      fallback: { applicationsCount: 0, organizationsCount: 0 },
    },
    {
      component: AdminHostingOptionsTab,
      method: "hostingOptionControllerFindAll",
      row: { building: "A", room: "10" },
      expected: { building: "A", room: "10" },
      fallback: { building: "-", room: "-" },
    },
    {
      component: AdminOrganizationsTab,
      method: "organizationsControllerFindAll",
      row: {
        maiaReferences: [{ maiaRef: "B" }, { maiaRef: "A" }],
        sigle: "DIR",
        businessDivision: { label: "Service" },
        url: "https://example.test",
      },
      expected: { maiaReferences: "A, B", sigle: "DIR", businessDivision: "Service" },
      fallback: { sigle: "-", businessDivision: "-", url: "-" },
    },
  ] as const)(
    "affiche les champs optionnels et leurs valeurs absentes ($method)",
    async ({ component, method, row, expected, fallback }) => {
      apiMock[method].mockResolvedValueOnce({ response: { ok: true }, data: { results: [{ ...row, _count: counts }, {}], total: 2 } });
      const wrapper = mountTab(component);
      await flushPromises();
      expect(wrapper.getComponent({ name: "RefAppTable" }).props("items")).toMatchObject([expected, fallback]);
    },
  );

  it("affiche les liens, le type et le rattachement de l’acteur sans masquer les valeurs manquantes", async () => {
    apiMock.actorControllerFindAll.mockResolvedValueOnce({
      response: { ok: true },
      data: {
        results: [
          {
            id: "1",
            email: "contact@example.test",
            actorTypeId: "type",
            organizationId: "org",
            firstname: "Alix",
            lastname: "Exemple",
            isGroup: true,
            application: { id: "app", label: "Catalogue" },
          },
          { id: "2", actorTypeId: "inconnu" },
        ],
        total: 2,
      },
    });
    const wrapper = mountTab(AdminActorsTab);
    await flushPromises();
    expect(wrapper.get("a").attributes("href")).toBe("/applications/app");
    expect(wrapper.text()).toContain("Produit");
    expect(wrapper.getComponent({ name: "RefAppTable" }).props("items")).toMatchObject([
      { isGroup: "Oui", organization: "org", actorType: "Produit" },
      { isGroup: "Non", firstname: "-", lastname: "-", email: "-", actorType: "-", application: null },
    ]);
    await wrapper.get('button[aria-label*="rattachement"]').trigger("keydown", { key: "Enter" });
    await wrapper.get('button[aria-label*="rattachement"]').trigger("keydown", { key: " " });
  });

  it("distingue les modifications déléguées, automatiques et absentes, puis ouvre et referme l’historique", async () => {
    const user = { role: "READER", email: "lecture@example.test", isBlocked: false, additionalPermissions: [] };
    const date = "2026-03-03T08:00:00Z";
    apiMock.userControllerFindAll.mockResolvedValueOnce({
      response: { ok: true },
      data: {
        results: [
          {
            ...user,
            id: "1",
            lastPermissionChangeAt: date,
            lastPermissionChangedByEmail: "admin@example.test",
            lastPermissionChangedByImpersonatorEmail: "via@example.test",
            organization: { path: "Services" },
            additionalPermissions: ["APP_READ"],
          },
          { ...user, id: "2", lastPermissionChangeAt: date, isBlocked: true },
          { ...user, id: "3" },
        ],
        total: 3,
      },
    });
    const wrapper = mountTab(AdminUsersTab);
    await flushPromises();
    for (const text of ["Bloqué", "Actif", "Système / utilisateur supprimé", "admin@example.test (via via@example.test)", "Jamais modifié"])
      expect(wrapper.text()).toContain(text);
    await wrapper.get('[data-testid="admin-user-connexions-btn"]').trigger("click");
    expect(wrapper.get('[role="dialog"]').text()).toContain(user.email);
    expect(wrapper.getComponent({ name: "UserConnexionLogHistory" }).props("userId")).toBe("1");
    await wrapper.get('[role="dialog"] button').trigger("click");
    expect(wrapper.get('[role="dialog"]').isVisible()).toBe(false);
  });

  it.each(cases.filter(({ name }) => ["users", "hosting-options", "business-divisions", "label-sources"].includes(name)))(
    "absorbe les réponses sans données pour $name",
    async ({ component, method, name }) => {
      const wrapper = mountTab(component);
      await flushPromises();
      apiMock[method].mockResolvedValueOnce({ response: { ok: true } });
      wrapper.getComponent({ name: "RefAppTable" }).vm.$emit("page", { page: 0, rows: 15 });
      await flushPromises();
      expect(wrapper.getComponent({ name: "RefAppTable" }).props("loading")).toBe(false);
      if (name === "users" || name === "hosting-options") {
        expect(wrapper.get(".fr-alert--error").text()).toContain("Erreur");
        apiMock[method].mockResolvedValueOnce({ response: { ok: false }, error: { message: "Indisponible" } });
        wrapper.getComponent({ name: "RefAppTable" }).vm.$emit("page", { page: 0, rows: 15 });
        await flushPromises();
        expect(wrapper.find(".fr-alert--error").exists()).toBe(true);
      }
    },
  );
});

it("actualise une seule fois les types assignables au retour dans Gestion des acteurs sans recharger les acteurs", async () => {
  const wrapper = shallowMount(
    {
      components: { AdminActorsTab },
      data: () => ({ active: true }),
      template: '<KeepAlive><AdminActorsTab v-if="active" /></KeepAlive>',
    },
    { global: { stubs: { KeepAlive: false, AdminActorsTab: false, RouterLink: true } } },
  );
  wrappers.push(wrapper);
  await flushPromises();
  expect(fetchActorTypes).toHaveBeenCalledOnce();
  await wrapper.setData({ active: false });
  await wrapper.setData({ active: true });
  await flushPromises();
  expect(fetchActorTypes).toHaveBeenCalledTimes(2);
  expect(fetchActorTypes).not.toHaveBeenCalledWith(true);
  expect(apiMock.actorControllerFindAll).toHaveBeenCalledOnce();
});
