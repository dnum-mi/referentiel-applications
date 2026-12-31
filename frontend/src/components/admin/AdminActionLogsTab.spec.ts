import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, KeepAlive, ref } from "vue";
import type { ActionLogDto } from "@/client/types.gen";
import AdminActionLogsTab from "./AdminActionLogsTab.vue";

const { findAllMock } = vi.hoisted(() => ({ findAllMock: vi.fn() }));
vi.mock("@/api/index", () => ({
  default: { actionLogControllerFindAll: findAllMock },
}));

enableAutoUnmount(afterEach);

const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

afterAll(() => {
  if (originalShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", originalShowModal);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  if (originalClose) Object.defineProperty(HTMLDialogElement.prototype, "close", originalClose);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

const directLog: ActionLogDto = {
  id: "log-direct-1",
  createdAt: "2026-06-10T08:15:42.000Z" as unknown as Date,
  method: "POST",
  path: "/api/v2/applications",
  statusCode: 201,
  user: { id: "user-admin", email: "admin@example.com" },
  impersonatorId: null,
  impersonator: null,
};

const impersonatedLog: ActionLogDto = {
  id: "log-imp-2",
  createdAt: "2026-06-10T09:30:05.000Z" as unknown as Date,
  method: "PATCH",
  path: "/api/v2/users/me",
  statusCode: 200,
  user: { id: "user-target", email: "cible@example.com" },
  impersonatorId: "user-admin",
  impersonator: { id: "user-admin", email: "admin@example.com" },
};

const tableStub = {
  name: "RefAppTable",
  props: ["items", "columns", "loading", "rows", "first", "totalRecords"],
  emits: ["page"],
  template: `
    <table data-testid="admin-action-logs-table">
      <tbody>
        <tr v-for="row in items" :key="row.id" :data-testid="'row-' + row.id">
          <td><slot name="body-date" :data="row">{{ row.date }}</slot></td>
          <td>{{ row.method }}</td>
          <td>{{ row.path }}</td>
          <td>{{ row.statusCode }}</td>
          <td><slot name="body-user" :data="row">{{ row.user }}</slot></td>
          <td><slot name="body-actions" :data="row" /></td>
        </tr>
      </tbody>
    </table>
  `,
};

function renderTab(visible = ref(true)) {
  return mount(
    defineComponent({
      setup: () => () => h(KeepAlive, null, { default: () => (visible.value ? h(AdminActionLogsTab) : null) }),
    }),
    {
      attachTo: document.body,
      global: {
        stubs: {
          RefAppTable: tableStub,
        },
      },
    },
  );
}

describe("AdminActionLogsTab — filtres combinés et modale de détail (#2228)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      const rects = this.closest("dialog")?.open ? [new DOMRect(0, 0, 1, 1)] : [];
      return Object.assign(rects, { item: (index: number) => rects[index] ?? null });
    });
    findAllMock.mockReset();
    findAllMock.mockResolvedValue({
      response: { ok: true },
      data: { results: [impersonatedLog, directLog], total: 2 },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("combine période, méthode HTTP, identité effective, administrateur réel, impersonation seule et recherche libre, puis réinitialise en une seule requête", async () => {
    // Une page d’indice 2 existe dès le 41e résultat.
    findAllMock.mockResolvedValue({ response: { ok: true }, data: { results: [directLog, impersonatedLog], total: 42 } });
    const wrapper = renderTab();
    await flushPromises();

    expect(findAllMock).toHaveBeenCalledTimes(1);
    expect(findAllMock).toHaveBeenLastCalledWith({
      query: {
        page: 0,
        pageSize: 20,
        search: undefined,
        method: undefined,
        userEmail: undefined,
        impersonatorEmail: undefined,
        impersonatedOnly: undefined,
        createdAtGte: undefined,
        createdAtLte: undefined,
      },
    });

    wrapper.findComponent({ name: "RefAppTable" }).vm.$emit("page", { page: 2, rows: 20 });
    await flushPromises();
    expect(findAllMock).toHaveBeenLastCalledWith(expect.objectContaining({ query: expect.objectContaining({ page: 2, pageSize: 20 }) }));
    findAllMock.mockClear();

    // Filtres immédiats : méthode HTTP, bornes temporelles et case « Sous impersonation uniquement ».
    await wrapper.get<HTMLSelectElement>('select[data-testid="admin-action-logs-method"]').setValue("PATCH");
    await flushPromises();
    expect(findAllMock).toHaveBeenLastCalledWith(expect.objectContaining({ query: expect.objectContaining({ page: 0, method: "PATCH" }) }));

    await wrapper.get<HTMLInputElement>('input[data-testid="admin-action-logs-date-from"]').setValue("2026-06-10T08:00");
    await wrapper.get<HTMLInputElement>('input[data-testid="admin-action-logs-date-to"]').setValue("2026-06-10T10:00");
    await wrapper.get<HTMLInputElement>('[data-testid="admin-action-logs-impersonated-only"] input').setValue(true);
    await flushPromises();

    // Filtres texte différés de 300 ms : identité effective, administrateur réel et recherche libre.
    findAllMock.mockClear();
    await wrapper.get<HTMLInputElement>('input[data-testid="admin-action-logs-user-email"]').setValue("  cible@example.com  ");
    await wrapper.get<HTMLInputElement>('input[data-testid="admin-action-logs-impersonator-email"]').setValue(" admin@example.com ");
    await wrapper
      .get<HTMLInputElement>('[data-testid="admin-action-logs-search"] input, input[data-testid="admin-action-logs-search"]')
      .setValue(" /users/me ");

    await vi.advanceTimersByTimeAsync(299);
    expect(findAllMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await flushPromises();

    expect(findAllMock).toHaveBeenCalledExactlyOnceWith({
      query: {
        page: 0,
        pageSize: 20,
        search: "/users/me",
        method: "PATCH",
        userEmail: "cible@example.com",
        impersonatorEmail: "admin@example.com",
        impersonatedOnly: true,
        createdAtGte: new Date("2026-06-10T08:00").toISOString(),
        createdAtLte: new Date("2026-06-10T10:00").toISOString(),
      },
    });

    // Réinitialiser efface tous les critères en déclenchant une seule lecture API, même après le délai de debounce.
    findAllMock.mockClear();
    await wrapper.get('[data-testid="admin-action-logs-reset"]').trigger("click");
    await flushPromises();
    await vi.advanceTimersByTimeAsync(350);
    await flushPromises();

    expect(findAllMock).toHaveBeenCalledExactlyOnceWith({
      query: {
        page: 0,
        pageSize: 20,
        search: undefined,
        method: undefined,
        userEmail: undefined,
        impersonatorEmail: undefined,
        impersonatedOnly: undefined,
        createdAtGte: undefined,
        createdAtLte: undefined,
      },
    });
  });

  it("restitue des identités distinctes et ouvre/ferme le détail au clavier en conservant filtres, pagination et focus", async () => {
    findAllMock.mockResolvedValue({
      response: { ok: true },
      data: { results: [impersonatedLog, directLog], total: 42 },
    });
    const wrapper = renderTab();
    await flushPromises();

    // Passer sur la page 1 avec un filtre méthode actif avant d'ouvrir le détail.
    await wrapper.get<HTMLSelectElement>('select[data-testid="admin-action-logs-method"]').setValue("PATCH");
    await flushPromises();
    wrapper.findComponent({ name: "RefAppTable" }).vm.$emit("page", { page: 1, rows: 20 });
    await flushPromises();
    expect(wrapper.findComponent({ name: "RefAppTable" }).props("first")).toBe(20);

    // Dans le tableau : horodatage complet (avec secondes) et distinction action impersonnée vs directe.
    const impRow = wrapper.get('[data-testid="row-log-imp-2"]');
    expect(impRow.get("time").attributes("datetime")).toBe("2026-06-10T09:30:05.000Z");
    expect(impRow.get("time").text()).toMatch(/^\d{2}\/06\/2026 \d{2}:30:05$/);
    expect(impRow.get('[data-testid="action-log-row-log-imp-2-user"]').text()).toBe("cible@example.com");
    expect(impRow.get('[data-testid="action-log-row-log-imp-2-impersonator"]').text()).toBe("Administrateur réel (via admin@example.com)");

    const directRow = wrapper.get('[data-testid="row-log-direct-1"]');
    expect(directRow.get('[data-testid="action-log-row-log-direct-1-user"]').text()).toBe("admin@example.com");
    expect(directRow.find('[data-testid="action-log-row-log-direct-1-impersonator"]').exists()).toBe(false);

    // Vérifier le nom accessible contextuel commençant par le libellé visible « Voir » (RGAA 2.5.3).
    const detailButtons = wrapper.findAll<HTMLButtonElement>('[data-testid="admin-action-log-detail-btn"]');
    expect(detailButtons).toHaveLength(2);
    expect(detailButtons[0].text()).toBe("Voir");
    expect(detailButtons[0].attributes("aria-label")).toBe("Voir le détail de l'action PATCH /api/v2/users/me");

    // Ouvrir le détail de l'action sous impersonation : aucune requête supplémentaire, filtres et page conservés.
    findAllMock.mockClear();
    // Comme dans WebKit, le clic seul ne donne pas le focus au bouton.
    const triggerFocused = vi.fn();
    detailButtons[0].element.addEventListener("focus", triggerFocused);
    await detailButtons[0].trigger("click");
    expect(triggerFocused).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(100);
    await flushPromises();

    const modal = document.body.querySelector('[data-testid="admin-action-log-detail-modal"]');
    expect(modal).not.toBeNull();
    expect(modal?.querySelector('[data-testid="action-log-detail-id"]')?.textContent?.trim()).toBe("log-imp-2");
    expect(modal?.querySelector('[data-testid="action-log-detail-date"] time')?.getAttribute("datetime")).toBe("2026-06-10T09:30:05.000Z");
    expect(modal?.querySelector('[data-testid="action-log-detail-date"]')?.textContent?.trim()).toMatch(/^\d{2}\/06\/2026 \d{2}:30:05$/);
    expect(modal?.querySelector('[data-testid="action-log-detail-method"]')?.textContent?.trim()).toBe("PATCH");
    expect(modal?.querySelector('[data-testid="action-log-detail-path"]')?.textContent?.trim()).toBe("/api/v2/users/me");
    expect(modal?.querySelector('[data-testid="action-log-detail-status"]')?.textContent?.trim()).toBe("200");
    expect(modal?.querySelector('[data-testid="action-log-detail-user"]')?.textContent?.trim()).toBe("cible@example.com");
    expect(modal?.querySelector('[data-testid="action-log-detail-impersonator"]')?.textContent?.trim()).toBe("admin@example.com");

    // Fermer au clavier via Échap : le focus revient sur le bouton « Voir » d'origine, page et filtre intacts, 0 refetch.
    const closeBtn = modal?.querySelector<HTMLElement>("button");
    closeBtn?.focus();
    closeBtn?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    await vi.advanceTimersByTimeAsync(0);

    expect(detailButtons[0].element).toHaveFocus();
    expect(wrapper.get<HTMLSelectElement>('select[data-testid="admin-action-logs-method"]').element.value).toBe("PATCH");
    expect(wrapper.findComponent({ name: "RefAppTable" }).props("first")).toBe(20);
    expect(findAllMock).not.toHaveBeenCalled();

    // Ouvrir ensuite l'action directe sans impersonation : la ligne « Administrateur réel » est absente.
    detailButtons[1].element.focus();
    await detailButtons[1].trigger("click");
    await vi.advanceTimersByTimeAsync(100);
    await flushPromises();

    const directModal = document.body.querySelector('[data-testid="admin-action-log-detail-modal"]');
    expect(directModal?.querySelector('[data-testid="action-log-detail-id"]')?.textContent?.trim()).toBe("log-direct-1");
    expect(directModal?.querySelector('[data-testid="action-log-detail-user"]')?.textContent?.trim()).toBe("admin@example.com");
    expect(directModal?.querySelector('[data-testid="action-log-detail-impersonator"]')).toBeNull();
  });

  it("annule la recherche différée et ignore une réponse reçue pendant la désactivation de l’onglet", async () => {
    const visible = ref(true);
    const wrapper = renderTab(visible);
    await flushPromises();

    const pending = Promise.withResolvers<unknown>();
    findAllMock.mockReturnValueOnce(pending.promise);
    await wrapper.get('select[data-testid="admin-action-logs-method"]').setValue("POST");
    await wrapper.get('input[data-testid="admin-action-logs-user-email"]').setValue("admin@example.com");
    visible.value = false;
    await flushPromises();
    pending.resolve({ response: { ok: true }, data: { results: [], total: 0 } });
    await vi.advanceTimersByTimeAsync(350);
    await flushPromises();
    expect(findAllMock).toHaveBeenCalledTimes(2);

    const refreshed = Promise.withResolvers<unknown>();
    findAllMock.mockReturnValueOnce(refreshed.promise);
    visible.value = true;
    await flushPromises();
    expect(findAllMock).toHaveBeenLastCalledWith({
      query: expect.objectContaining({ page: 0, method: "POST", userEmail: "admin@example.com" }),
    });
    expect(wrapper.findAll("tbody tr")).toHaveLength(2);
    expect(wrapper.getComponent({ name: "RefAppTable" }).props("loading")).toBe(true);
    refreshed.resolve({ response: { ok: true }, data: { results: [directLog], total: 1 } });
    await flushPromises();
    expect(wrapper.findAll("tbody tr")).toHaveLength(1);
    expect(wrapper.get('[data-testid="row-log-direct-1"]').text()).toContain("admin@example.com");
    expect(wrapper.get('[data-testid="admin-action-logs-status"]').text()).toBe("1 action journalisée.");
  });

  it("conserve la dernière page et ses lignes si le changement de pagination est refusé", async () => {
    findAllMock
      .mockResolvedValueOnce({ response: { ok: true }, data: { results: [impersonatedLog], total: 55 } })
      .mockResolvedValueOnce({ response: { ok: true }, data: { results: [directLog], total: 55 } })
      .mockResolvedValueOnce({ response: { ok: false, status: 503 } });
    const wrapper = renderTab();
    await flushPromises();
    const table = wrapper.getComponent({ name: "RefAppTable" });
    table.vm.$emit("page", { page: 1, rows: 20 });
    await flushPromises();
    expect(table.props("first")).toBe(20);
    table.vm.$emit("page", { page: 2, rows: 25 });
    await flushPromises();
    expect(findAllMock).toHaveBeenLastCalledWith({ query: expect.objectContaining({ page: 2, pageSize: 25 }) });
    expect(table.props("first")).toBe(20);
    expect(table.props("rows")).toBe(20);
    expect(table.props("loading")).toBe(false);
    expect(wrapper.get('[data-testid="row-log-direct-1"]').text()).toContain("admin@example.com");
    expect(wrapper.get('[data-testid="admin-action-logs-error"]').text()).toContain("Erreur lors du chargement");
    expect(wrapper.get('[data-testid="admin-action-logs-status"]').text()).toBe("");
  });

  it("ignore les réponses obsolètes lorsque deux changements de filtres se chevauchent", async () => {
    const wrapper = renderTab();
    await flushPromises();

    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;
    findAllMock
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );

    await wrapper.get<HTMLSelectElement>('select[data-testid="admin-action-logs-method"]').setValue("POST");
    await wrapper.get<HTMLSelectElement>('select[data-testid="admin-action-logs-method"]').setValue("PATCH");

    // La seconde requête (plus sélective) aboutit avant la première : ses résultats s'affichent et le chargement s'arrête.
    resolveSecond({
      response: { ok: true },
      data: { results: [impersonatedLog], total: 1 },
    });
    await flushPromises();

    expect(wrapper.findComponent({ name: "RefAppTable" }).props("loading")).toBe(false);
    expect(wrapper.get('[data-testid="admin-action-logs-status"]').text()).toBe("1 action journalisée.");
    expect(wrapper.findAll("tbody tr")).toHaveLength(1);
    expect(wrapper.find('[data-testid="row-log-imp-2"]').exists()).toBe(true);

    // La réponse tardive de la première requête ne doit ni écraser les lignes ni modifier le compteur annoncé.
    resolveFirst({
      response: { ok: true },
      data: { results: [directLog, impersonatedLog], total: 99 },
    });
    await flushPromises();

    expect(wrapper.get('[data-testid="admin-action-logs-status"]').text()).toBe("1 action journalisée.");
    expect(wrapper.findAll("tbody tr")).toHaveLength(1);
    expect(wrapper.find('[data-testid="row-log-imp-2"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="row-log-direct-1"]').exists()).toBe(false);
  });
});
