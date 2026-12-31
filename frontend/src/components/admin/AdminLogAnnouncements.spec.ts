import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, KeepAlive } from "vue";
import AdminActionLogsTab from "./AdminActionLogsTab.vue";
import AdminEmailLogsTab from "./AdminEmailLogsTab.vue";

const { actionLogs, emailLogs } = vi.hoisted(() => ({ actionLogs: vi.fn(), emailLogs: vi.fn() }));
vi.mock("@/api/index", () => ({ default: { actionLogControllerFindAll: actionLogs, emailControllerFindLogs: emailLogs } }));
enableAutoUnmount(afterEach);
beforeEach(() => {
  actionLogs.mockReset();
  emailLogs.mockReset();
});

const cases = [
  {
    name: "actions",
    component: AdminActionLogsTab,
    apiMock: actionLogs,
    errorId: "admin-action-logs-error",
    statusId: "admin-action-logs-status",
    loading: "Chargement du journal des actions…",
    message: "Erreur lors du chargement du journal des actions.",
    empty: "Aucune action journalisée.",
  },
  {
    name: "e-mails",
    component: AdminEmailLogsTab,
    apiMock: emailLogs,
    errorId: "admin-email-logs-error",
    statusId: "admin-email-logs-status",
    loading: "Chargement de l'historique des e-mails…",
    message: "Erreur lors du chargement de l'historique des e-mails.",
    empty: "Aucun e-mail envoyé pour le moment.",
  },
];

describe.each(cases)("Annonce du journal des $name", ({ component, apiMock, errorId, statusId, loading, message, empty }) => {
  function renderTab() {
    return mount(
      { setup: () => () => h(KeepAlive, null, [h(component)]) },
      {
        attachTo: document.body,
        global: { stubs: { RefAppTable: true } },
      },
    );
  }

  it("annonce le refus tardif dans une région existante sans reprendre le focus", async () => {
    let resolve!: (value: { response: { ok: false } }) => void;
    apiMock.mockReturnValue(new Promise((release) => (resolve = release)));
    const wrapper = renderTab();
    const alert = wrapper.get(`[data-testid="${errorId}"]`);
    expect(alert.element).toHaveAttribute("role", "alert");
    expect(alert.element).toHaveAttribute("aria-live", "assertive");
    expect(alert.element).toHaveAttribute("aria-atomic", "true");
    expect(alert.element).toBeEmptyDOMElement();
    expect(alert.element).not.toHaveClass("fr-alert");
    const destination = document.createElement("button");
    document.body.append(destination);
    destination.focus();
    resolve({ response: { ok: false } });
    await flushPromises();
    expect(wrapper.get(`[data-testid="${errorId}"]`).element).toBe(alert.element);
    expect(alert.text()).toBe(message);
    expect(destination).toHaveFocus();
    expect(wrapper.text()).not.toContain(empty);
    destination.remove();
  });

  it("garde la région silencieuse après une lecture vide réussie", async () => {
    apiMock.mockResolvedValue({ response: { ok: true }, data: { results: [], total: 0 } });
    const wrapper = renderTab();
    await flushPromises();
    const alert = wrapper.get(`[data-testid="${errorId}"]`);
    expect(alert.element).toBeEmptyDOMElement();
    expect(alert.element).not.toHaveClass("fr-alert");
    expect(wrapper.text()).toContain(empty);
  });

  it("annonce le chargement puis le résultat vide hors du tableau occupé", async () => {
    let resolve!: (value: { response: { ok: true }; data: { results: never[]; total: number } }) => void;
    apiMock.mockReturnValue(new Promise((release) => (resolve = release)));
    const wrapper = renderTab();
    await flushPromises();
    const status = wrapper.get(`[data-testid="${statusId}"]`);
    expect(status.element.tagName).toBe("OUTPUT");
    expect(status.element).toHaveAttribute("aria-live", "polite");
    expect(status.element).toHaveAttribute("aria-atomic", "true");
    expect(status.element.closest('[aria-busy="true"]')).toBeNull();
    expect(status.text()).toBe(loading);
    resolve({ response: { ok: true }, data: { results: [], total: 0 } });
    await flushPromises();
    expect(wrapper.get(`[data-testid="${statusId}"]`).element).toBe(status.element);
    expect(status.text()).toBe(empty);
    expect(wrapper.get(`[data-testid="${errorId}"]`).element).toBeEmptyDOMElement();
  });
});

const LogTable = defineComponent({
  props: { items: Array, first: Number, rows: Number },
  emits: ["page"],
  template:
    '<section><div v-for="row in items">{{row.user}}<slot name="body-path" :data="row"/><slot name="body-wasSent" :data="row"/><slot name="body-actions" :data="row"/></div></section>',
});

function withLogs(component: typeof AdminActionLogsTab | typeof AdminEmailLogsTab) {
  const field = {
    props: ["modelValue"],
    emits: ["update:modelValue"],
    template: '<input :value="modelValue" @input="$emit(\'update:modelValue\',$event.target.value)"/>',
  };
  return mount(
    { setup: () => () => h(KeepAlive, null, [h(component)]) },
    {
      global: {
        stubs: {
          RefAppTable: LogTable,
          DsfrInputGroup: field,
          DsfrSearchBar: field,
          DsfrBadge: { props: ["label"], template: "<span>{{label}}</span>" },
          DsfrButton: { props: ["label"], template: "<button>{{label}}</button>" },
          EmailPreviewModal: {
            props: ["log", "opened"],
            emits: ["close"],
            template: '<button v-if="opened" class="preview" @click="$emit(\'close\')">{{log.subject}}</button>',
          },
        },
      },
    },
  );
}
it("distingue la consultation déléguée, l’administration globale et une action sans contexte de consultation", async () => {
  const log = { createdAt: "2026-05-01T14:37:05", user: { email: "membre@example.test" }, statusCode: 200 };
  actionLogs.mockResolvedValue({
    response: { ok: true },
    data: {
      results: [
        { ...log, id: "1", accessRole: "READER", accessPermission: "TechnologyList", accessScope: "/SG/BUREAU" },
        { ...log, id: "2", accessRole: "ADMIN", accessScope: null },
        { ...log, id: "3" },
      ],
      total: 3,
    },
  });
  const wrapper = withLogs(AdminActionLogsTab);
  await flushPromises();
  expect(wrapper.getComponent(LogTable).props("items")).toMatchObject([
    { date: expect.stringContaining("14:37"), access: "Consulter les technologies · /SG/BUREAU" },
    { access: "Administrateur · Périmètre global" },
    { access: null },
  ]);
  expect(wrapper.text()).toContain("Consulter les technologies · /SG/BUREAU");
  expect(wrapper.text()).toContain("Administrateur · Périmètre global");
});

it("n’attribue pas un périmètre global à un visiteur dont l’accès aux technologies a été refusé", async () => {
  const refusal = {
    id: "1",
    createdAt: "2026-05-01T14:37:05",
    user: { email: "visiteur@example.test" },
    path: "/technologies/end-of-life",
    statusCode: 403,
    accessRole: "VISITOR",
    accessScope: null,
  };
  actionLogs.mockResolvedValue({ response: { ok: true }, data: { results: [refusal], total: 1 } });
  const wrapper = withLogs(AdminActionLogsTab);
  await flushPromises();
  expect(wrapper.text()).toContain("Utilisateur · Sans périmètre défini");
  expect(wrapper.text()).not.toContain("Périmètre global");
});

it("affiche les auteurs et réinitialise la pagination lors d’une recherche ou d’un changement de dates", async () => {
  vi.useFakeTimers();
  try {
    const log = { id: "1", createdAt: "2026-05-01", user: { email: "membre@example.test" } };
    const result = {
      response: { ok: true },
      data: { results: [log, { ...log, id: "2", impersonator: { email: "admin@example.test" } }], total: 22 },
    };
    actionLogs.mockResolvedValue(result);
    const wrapper = withLogs(AdminActionLogsTab);
    await flushPromises();
    expect(wrapper.text()).toContain("22 actions journalisées");
    expect(wrapper.text()).toContain("membre@example.test (via admin@example.test)");
    wrapper.getComponent(LogTable).vm.$emit("page", { page: 1, rows: 20 });
    await flushPromises();
    expect(wrapper.getComponent(LogTable).props("first")).toBe(20);
    const search = wrapper.get('[data-testid="admin-action-logs-search"]');
    const from = wrapper.get('[data-testid="admin-action-logs-date-from"]');
    const to = wrapper.get('[data-testid="admin-action-logs-date-to"]');
    actionLogs.mockResolvedValue({ response: { ok: true }, data: { results: [log], total: 1 } });
    await search.setValue("action");
    await vi.advanceTimersByTimeAsync(310);
    expect(wrapper.text()).toContain("1 action journalisée.");
    await from.setValue("2026-05-01T10:00");
    await to.setValue("2026-06-01T11:00");
    await flushPromises();
    expect(actionLogs).toHaveBeenLastCalledWith({
      query: {
        page: 0,
        pageSize: 20,
        search: "action",
        createdAtGte: new Date("2026-05-01T10:00").toISOString(),
        createdAtLte: new Date("2026-06-01T11:00").toISOString(),
      },
    });
  } finally {
    vi.useRealTimers();
  }
});

it("distingue les envois réussis et ouvre l’aperçu du message demandé", async () => {
  const log = { id: "1", subject: "Bilan", sentAt: "2026-01-03", wasSent: true };
  emailLogs
    .mockResolvedValueOnce({ response: { ok: true }, data: { results: [log, { ...log, id: "2", wasSent: false }], total: 2 } })
    .mockResolvedValue({ response: { ok: true }, data: { results: [log], total: 1 } });
  const wrapper = withLogs(AdminEmailLogsTab);
  await flushPromises();
  expect(wrapper.text()).toContain("2 e-mails");
  expect(wrapper.text()).toContain("Non envoyé");
  await wrapper.get("button").trigger("click");
  expect(wrapper.get(".preview").text()).toBe("Bilan");
  await wrapper.get(".preview").trigger("click");
  expect(wrapper.find(".preview").exists()).toBe(false);
  wrapper.getComponent(LogTable).vm.$emit("page", { page: 0, rows: 25 });
  await flushPromises();
  expect(wrapper.text()).toContain("1 e-mail dans l'historique");
});
