import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, KeepAlive, ref } from "vue";
import { Permission, type PermissionDiagnosticDto } from "@/client/types.gen";
import PermissionDiagnosticTab from "./PermissionDiagnosticTab.vue";

const { users, applications, inspect } = vi.hoisted(() => ({ users: vi.fn(), applications: vi.fn(), inspect: vi.fn() }));
vi.mock("@/api", () => ({
  default: {
    userControllerFindAll: users,
    applicationControllerSearch: applications,
    permissionDiagnosticControllerInspect: inspect,
  },
}));
const success = <T>(data: T) => ({ response: { ok: true, status: 200 }, data });
const person = { id: "user-a", email: "alice@example.test" };
const applicationA = { id: "app-a", label: "Application A" };
const applicationB = { id: "app-b", label: "Application B" };
const result: PermissionDiagnosticDto = {
  context: "account",
  generatedAt: new Date("2026-12-11T12:00:00.000Z"),
  user: { ...person, role: "VISITOR", type: "human", isBlocked: false, scopeOrganizationPath: null },
  application: applicationA,
  applicationInScope: true,
  assignments: [
    {
      id: "actor-a",
      kind: "individual",
      organizationPath: "/MI",
      actorType: { id: "type-a", code: "RSSI", label: "Responsable SSI", role: { id: "role-a", code: "SSI", label: "Sécurité" } },
    },
  ],
  defaultActorType: null,
  permissions: [
    {
      permission: Permission.COMPLIANCE_READ,
      label: "Lecture des conformités",
      scope: "application",
      granted: true,
      sources: [
        { kind: "individual-permission", label: "Permission individuelle" },
        { kind: "actor-role", label: "Affectation individuelle : Responsable SSI — rôle Sécurité (SSI)", actorId: "actor-a" },
      ],
    },
    { permission: Permission.COMPLIANCE_WRITE, label: "Écriture des conformités", scope: "application", granted: false, sources: [] },
    {
      permission: Permission.APP_LIST,
      label: "Liste des applications",
      scope: "global",
      granted: true,
      sources: [{ kind: "global-role", label: "Rôle global : Utilisateur" }],
    },
  ],
};

describe("Diagnostic des droits (#3486)", () => {
  let wrapper: ReturnType<typeof mount>;
  beforeEach(() => {
    vi.useFakeTimers();
    users.mockReset().mockResolvedValue(success({ results: [person] }));
    applications
      .mockReset()
      .mockImplementation(async ({ query }: { query: { search: string } }) =>
        success({ results: [query.search.includes("B") ? applicationB : applicationA] }),
      );
    inspect.mockReset().mockResolvedValue(success(result));
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    wrapper?.unmount();
    vi.useRealTimers();
  });
  const render = () => {
    wrapper = mount(PermissionDiagnosticTab);
  };
  async function choose(id: string, value: string) {
    const input = wrapper.get(`#${id}`);
    await input.setValue(value);
    await vi.advanceTimersByTimeAsync(350);
    await flushPromises();
    await input.trigger("keydown", { key: "ArrowDown" });
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
  }
  async function selectBoth() {
    await choose("diagnostic-user", "alice");
    await choose("diagnostic-application", "Application A");
  }
  async function submit() {
    await wrapper.get("form").trigger("submit");
    await flushPromises();
  }

  it("distingue deux applications homonymes au clavier et rappelle l’identifiant sélectionné", async () => {
    render();
    await choose("diagnostic-user", "alice");
    const other = { ...applicationB, label: applicationA.label };
    applications.mockResolvedValueOnce(success({ results: [applicationA, other] }));
    inspect.mockResolvedValueOnce(success({ ...result, application: other }));
    const input = wrapper.get("#diagnostic-application");
    await input.setValue(applicationA.label);
    await vi.advanceTimersByTimeAsync(350);
    await flushPromises();
    expect(wrapper.findAll('[role="option"]').map((option) => option.text())).toEqual(["Application A — app-a", "Application A — app-b"]);
    await input.trigger("keydown", { key: "ArrowDown" });
    await input.trigger("keydown", { key: "ArrowDown" });
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    await submit();
    expect(inspect).toHaveBeenLastCalledWith({ query: { userId: person.id, applicationId: other.id } });
    expect(wrapper.get('[data-testid="diagnostic-result"]').text()).toContain(other.id);
  });

  it("explique le refus hors périmètre tout en montrant les sources configurées", async () => {
    render();
    await selectBoth();
    inspect.mockResolvedValueOnce(
      success({
        ...result,
        applicationInScope: false,
        permissions: result.permissions.map((row) => ({ ...row, granted: row.scope === "global" })),
      }),
    );
    await submit();
    const panel = wrapper.get('[data-testid="diagnostic-result"]');
    expect(panel.text()).toContain("hors du périmètre administratif");
    expect(panel.get('[data-testid="diagnostic-ComplianceRead"]').text()).toContain("Refusé");
    expect(panel.text()).toContain("Permission individuelle");
  });

  it("sélectionne au clavier, affiche les rôles et les deux sources, puis retire les sources de A sur B", async () => {
    render();
    expect(wrapper.get('[data-testid="diagnostic-submit"]').attributes("disabled")).toBeDefined();
    await selectBoth();
    expect(users).toHaveBeenCalledWith({ query: { search: "alice", pageSize: 20, type: ["human", "bot"] } });
    expect(applications).toHaveBeenCalledWith({ query: { search: "Application A", pageSize: 20, iq__isNull: true } });
    await submit();
    expect(inspect).toHaveBeenLastCalledWith({ query: { userId: person.id, applicationId: applicationA.id } });
    const first = wrapper.get('[data-testid="diagnostic-result"]');
    expect(first.text()).toContain("Sécurité (SSI)");
    expect(first.text()).toContain("Responsable SSI");
    expect(first.get('[data-testid="diagnostic-ComplianceRead"]').findAll("li")).toHaveLength(2);
    expect(first.get('[data-testid="diagnostic-ComplianceRead"]').text()).toContain("Accordé");
    expect(first.get('[data-testid="diagnostic-ComplianceWrite"]').text()).toContain("Refusé");
    expect(first.text()).toContain("Autres droits globaux");
    // Aucun contrôle d'édition ni formulaire dans le résultat.
    expect(first.findAll("button,input,select,textarea,form")).toHaveLength(0);
    const second: PermissionDiagnosticDto = {
      ...result,
      application: applicationB,
      assignments: [],
      permissions: result.permissions.map((row) => ({ ...row, sources: row.sources.filter((source) => source.kind !== "actor-role") })),
    };
    inspect.mockResolvedValueOnce(success(second));
    await choose("diagnostic-application", "Application B");
    expect(wrapper.find('[data-testid="diagnostic-result"]').exists()).toBe(false);
    await submit();
    expect(inspect).toHaveBeenLastCalledWith({ query: { userId: person.id, applicationId: applicationB.id } });
    expect(wrapper.get('[data-testid="diagnostic-result"]').text()).not.toContain("Responsable SSI");
    expect(wrapper.get('[data-testid="diagnostic-ComplianceRead"]').findAll("li")).toHaveLength(1);
  });

  it("limite la tabulation aux tableaux qui débordent et conserve leurs intitulés", async () => {
    render();
    await selectBoth();
    await submit();
    const tables = wrapper.findAll("table").map(({ element }) => element);
    expect(tables).toHaveLength(3);
    expect(tables[0]).toHaveAccessibleName("Affectations de l’utilisateur sur l’application sélectionnée");
    expect(tables[1]).toHaveAccessibleName("Droits applicatifs et sources configurées");
    expect(tables[2]).toHaveAccessibleName("Autres droits globaux et sources configurées");
    expect(tables.map((table) => table.tabIndex)).toEqual([-1, -1, -1]);

    for (const table of tables) {
      Object.defineProperties(table, {
        clientWidth: { value: 320 },
        scrollWidth: { get: () => (table.tFoot ? 480 : 320) },
      });
      table.createTFoot();
      await flushPromises();
      expect(table.tabIndex).toBe(0);
      table.deleteTFoot();
      await flushPromises();
      expect(table.tabIndex).toBe(-1);
    }
  });

  it("efface immédiatement un résultat dès la frappe et refuse de consulter une sélection incomplète", async () => {
    render();
    await selectBoth();
    await submit();
    await wrapper.get("#diagnostic-user").setValue("autre");
    // Avant même le debounce de la recherche.
    expect(wrapper.find('[data-testid="diagnostic-result"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="diagnostic-submit"]').attributes("disabled")).toBeDefined();
    await submit();
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it("ignore une réponse tardive de A après la sélection de B", async () => {
    render();
    await selectBoth();
    let resolve!: (value: unknown) => void;
    inspect.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await submit();
    await submit();
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(wrapper.get('[data-testid="diagnostic-status"]').text()).toContain("Calcul");
    await choose("diagnostic-application", "Application B");
    resolve(success(result));
    await flushPromises();
    expect(wrapper.find('[data-testid="diagnostic-result"]').exists()).toBe(false);
  });

  it("ignore l’échec tardif de A après le chargement du diagnostic de B", async () => {
    render();
    await selectBoth();
    const previous = Promise.withResolvers<never>();
    inspect.mockReturnValueOnce(previous.promise).mockResolvedValueOnce(success({ ...result, application: applicationB }));
    await submit();
    await choose("diagnostic-application", "Application B");
    await submit();
    previous.reject(new Error("Diagnostic A indisponible"));
    await flushPromises();
    expect(wrapper.get('[data-testid="diagnostic-result"]').text()).toContain("Application B");
    expect(wrapper.get('[data-testid="diagnostic-status"]').text()).toBe("Diagnostic chargé.");
    expect(wrapper.findAll('[role="alert"]').every((alert) => !alert.text())).toBe(true);
  });

  it.each([403, 409, "network"])("annonce l'échec %s, conserve les sélections et permet un réessai", async (failure) => {
    render();
    await selectBoth();
    if (failure === "network") inspect.mockRejectedValueOnce(new Error("indisponible"));
    else inspect.mockResolvedValueOnce({ response: { ok: false, status: failure }, error: {} });
    await submit();
    expect(wrapper.find('[data-testid="diagnostic-result"]').exists()).toBe(false);
    expect(
      wrapper
        .findAll('[role="alert"]')
        .map((alert) => alert.text())
        .join(" "),
    ).toContain(failure === 409 ? "Les droits ont changé" : "Impossible de charger");
    await submit();
    expect(wrapper.get('[data-testid="diagnostic-result"]').text()).toContain(person.email);
    expect(inspect).toHaveBeenCalledTimes(2);
  });

  it("oublie l'instantané et la requête lors du changement d'onglet KeepAlive", async () => {
    const show = ref(true);
    wrapper = mount(defineComponent({ setup: () => () => h(KeepAlive, () => (show.value ? h(PermissionDiagnosticTab) : null)) }));
    await selectBoth();
    let resolve!: (value: unknown) => void;
    inspect.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await submit();
    show.value = false;
    await flushPromises();
    resolve(success(result));
    await flushPromises();
    show.value = true;
    await flushPromises();
    expect(wrapper.find('[data-testid="diagnostic-result"]').exists()).toBe(false);
    await submit();
    expect(wrapper.find('[data-testid="diagnostic-result"]').exists()).toBe(true);
  });

  it("affiche le blocage, les affectations de groupe sans rôle et le type par défaut", async () => {
    render();
    await selectBoth();
    inspect.mockResolvedValueOnce(
      success({
        ...result,
        user: { ...result.user, isBlocked: true, scopeOrganizationPath: "/MI" },
        assignments: [{ id: "group", kind: "group", organizationPath: null, actorType: null }],
        defaultActorType: {
          id: "default",
          code: null,
          label: "Défaut",
          role: { id: "default-role", code: "DEFAULT", label: "Consultation" },
        },
      }),
    );
    await submit();
    expect(wrapper.get('[data-testid="diagnostic-result"] output').text()).toContain("Ce compte est bloqué");
    expect(wrapper.text()).toContain("Groupe");
    expect(wrapper.text()).toContain("Sans type d’acteur");
    expect(wrapper.text()).toContain("Type par défaut : Défaut");
    inspect.mockResolvedValueOnce(success({ ...result, user: { ...result.user, type: "bot" }, assignments: [] }));
    await submit();
    expect(wrapper.text()).toContain("Compte machine");
  });

  it.each(["users", "applications"])("signale une recherche %s indisponible", async (failure) => {
    render();
    (failure === "users" ? users : applications).mockResolvedValueOnce({ response: { ok: false, status: 403 } });
    await wrapper.get(failure === "users" ? "#diagnostic-user" : "#diagnostic-application").setValue("recherche");
    await vi.advanceTimersByTimeAsync(350);
    await flushPromises();
    expect(wrapper.findAll('[role="alert"]').some((alert) => alert.text().length > 0)).toBe(true);
    expect(inspect).not.toHaveBeenCalled();
  });
});
