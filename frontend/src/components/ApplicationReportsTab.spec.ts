import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { mount, flushPromises } from "@vue/test-utils";
import PrimeVue from "primevue/config";
import type { ApplicationWithPerms } from "@/models/Application";
import ApplicationReportsTab from "./ApplicationReportsTab.vue";

const { find, create, successToast, errorToast } = vi.hoisted(() => ({
  find: vi.fn(),
  create: vi.fn(),
  successToast: vi.fn(),
  errorToast: vi.fn(),
}));
vi.mock("@/api", () => ({ default: { applicationReportsControllerFindAll: find, applicationReportsControllerCreate: create } }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage: successToast, addErrorMessage: errorToast }) }));
vi.mock("@/stores/userStore", () => ({
  useUserStore: () => ({
    hasPermissions: (needed: string[], granted: string[]) => needed.some((permission) => granted.includes(permission)),
  }),
}));
const failed = () => ({ error: { message: "Indisponible" }, response: { ok: false } });
const success = () => ({ response: { ok: true } });
function renderTab(stubTable = true) {
  return render(ApplicationReportsTab, {
    // Seuls l'identifiant et les permissions de l'application sont utilisés dans cet onglet.
    props: { application: { id: "app-1", myPerms: new Set(["ReportPost"]) } as ApplicationWithPerms },
    global: {
      plugins: [[PrimeVue, { unstyled: true }]],
      stubs: { RefAppTable: stubTable ? { template: "<table />" } : false, AppLoader: true },
    },
  });
}
beforeEach(() => {
  find.mockReset().mockResolvedValue({ data: { results: [], total: 0 }, response: { ok: true } });
  create.mockReset();
  successToast.mockReset();
  errorToast.mockReset();
});
afterEach(() => {
  cleanup();
  document.querySelector('[data-testid="another-command"]')?.remove();
});

describe("ApplicationReportsTab — signalement et retour de focus", () => {
  it("réserve les notes et le statut aux gestionnaires de la fiche sans requête par ligne", async () => {
    const results = ["a", "b", null].map((applicationId, index) => ({
      id: "signal-" + index,
      description: "Erreur " + index,
      applicationId,
      createdAt: "2026-03-10T12:00:00Z",
      notes: "Note",
      status: "in_pending",
    }));
    find.mockResolvedValue({ data: { results, total: results.length }, response: { ok: true } });
    const application = { id: "a", myPerms: new Set(["ReportManage"]) } as ApplicationWithPerms;
    const w = mount(ApplicationReportsTab, {
      props: { application },
      global: { plugins: [[PrimeVue, { unstyled: true }]], stubs: { AppLoader: true, Notes: true, ReportStatusTag: true } },
    });
    try {
      await flushPromises();
      expect(find).toHaveBeenCalledOnce();
      expect(w.findAllComponents({ name: "Notes" })).toHaveLength(1);
      expect(w.getComponent({ name: "Notes" }).props()).toMatchObject({ reportId: "signal-0", applicationId: "a", isEditing: true });
      expect(w.getComponent({ name: "ReportStatusTag" }).props()).toMatchObject({ report: { id: "signal-0" }, isEditing: true });
      w.getComponent({ name: "Notes" }).vm.$emit("refresh");
      await flushPromises();
      expect(find).toHaveBeenCalledTimes(2);
      w.getComponent({ name: "ReportStatusTag" }).vm.$emit("refresh");
      await flushPromises();
      expect(find).toHaveBeenCalledTimes(3);
      expect(w.find('[data-testid="reports-report-issue"]').exists()).toBe(false);
      await w.setProps({ application: { ...application, myPerms: new Set() } });
      expect(w.findComponent({ name: "Notes" }).exists()).toBe(false);
      expect(w.findComponent({ name: "ReportStatusTag" }).exists()).toBe(false);
    } finally {
      w.unmount();
    }
  });

  it("présente l'absence de signalement sans région d'annonce", async () => {
    renderTab(false);
    const message = await screen.findByText("Aucun signalement proposé.");
    expect(message.tagName).toBe("P");
    expect(message.closest('output, [role="status"], [aria-live]')).toBeNull();
  });

  it("conserve la saisie et le focus après une réponse refusée, avec une erreur locale et aucun faux succès", async () => {
    create.mockResolvedValue(failed());
    renderTab();
    const field = screen.getByRole("textbox", { name: /Décrivez votre signalement/ });
    await fireEvent.update(field, "Description conservée");
    const button = screen.getByTestId("report-issue-submit-btn");
    button.focus();
    await fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId("report-issue-error")).toHaveTextContent("Votre saisie est conservée"));
    expect(field).toHaveValue("Description conservée");
    expect(button).toHaveFocus();
    expect(successToast).not.toHaveBeenCalled();
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("empêche un envoi concurrent sans retirer le bouton de la navigation puis cible le champ après succès", async () => {
    let finish!: (result: ReturnType<typeof success>) => void;
    create.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    renderTab();
    const field = screen.getByRole("textbox", { name: /Décrivez votre signalement/ });
    await fireEvent.update(field, "Signalement local");
    const button = screen.getByTestId("report-issue-submit-btn");
    button.focus();
    await fireEvent.click(button);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    await fireEvent.click(button);
    expect(create).toHaveBeenCalledTimes(1);
    finish(success());
    await waitFor(() => expect(field).toHaveValue(""));
    await waitFor(() => expect(field).toHaveFocus());
    expect(successToast).toHaveBeenCalledTimes(1);
  });

  it("respecte le déplacement volontaire pendant l'envoi", async () => {
    let finish!: (result: ReturnType<typeof success>) => void;
    create.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    renderTab();
    const field = screen.getByRole("textbox", { name: /Décrivez votre signalement/ });
    await fireEvent.update(field, "Signalement local");
    const button = screen.getByTestId("report-issue-submit-btn");
    button.focus();
    await fireEvent.click(button);
    const anotherCommand = document.createElement("button");
    anotherCommand.setAttribute("data-testid", "another-command");
    anotherCommand.textContent = "Autre commande";
    document.body.appendChild(anotherCommand);
    anotherCommand.focus();
    finish(success());
    await waitFor(() => expect(field).toHaveValue(""));
    expect(anotherCommand).toHaveFocus();
  });

  it("affiche un échec de chargement comme une erreur au lieu d'un tableau vide", async () => {
    find.mockResolvedValue(failed());
    renderTab();
    await waitFor(() => expect(screen.getByTestId("reports-load-error")).toHaveTextContent("Erreur lors du chargement"));
    expect(screen.getByTestId("reports-load-error")).toHaveAttribute("role", "alert");
    expect(screen.queryByTestId("reports-table")).not.toBeInTheDocument();
  });
});
it("affiche les auteurs directs et délégués, trie et pagine les signalements", async () => {
  const results = [
    { notifier: { email: "m@example.org" } },
    {},
    { notifier: { email: "n@example.org" }, impersonator: { email: "admin@example.org" } },
    { impersonator: { email: "a@example.org" } },
  ].map((r, index) => ({ ...r, description: "Description " + index, createdAt: "2026-03-10T12:00:00Z" }));
  find.mockResolvedValueOnce({ response: { ok: true }, data: { results, total: results.length } });
  const w = mount(ApplicationReportsTab, {
    props: { application: { id: "a", myPerms: new Set() } as ApplicationWithPerms },
    global: { plugins: [[PrimeVue, { unstyled: true }]], stubs: { AppLoader: true } },
  });
  try {
    await flushPromises();
    const table = w.getComponent({ name: "RefAppTable" });
    expect(table.props("items").map((r: { Auteur: string }) => r.Auteur)).toEqual([
      "m@example.org",
      "Inconnu",
      "n@example.org (via admin@example.org)",
      "Inconnu (via a@example.org)",
    ]);
    expect(w.text()).toContain("10/03/2026");
    for (const sortField of ["Auteur", ""]) {
      table.vm.$emit("sort", { sortField, sortOrder: 1 });
      await flushPromises();
      expect(table.props("sortField")).toBe(sortField || "Date");
      expect(table.props("sortOrder")).toBe(1);
    }
    table.vm.$emit("page", { page: 1, rows: 2 });
    await flushPromises();
    expect(table.props("first")).toBe(2);
    expect(table.props("rows")).toBe(2);
  } finally {
    w.unmount();
  }
});
it("conserve le texte sans effectuer l’envoi si l’identifiant manque", async () => {
  const { rerender } = renderTab();
  await rerender({ application: { id: "", myPerms: new Set(["ReportPost"]) } });
  const text = screen.getByRole("textbox");
  await fireEvent.update(text, "À conserver");
  await fireEvent.click(screen.getByTestId("report-issue-submit-btn"));
  expect(create).not.toHaveBeenCalled();
  expect(text).toHaveValue("À conserver");
  expect(screen.getByTestId("report-issue-error")).toHaveTextContent("Votre saisie est conservée");
});
