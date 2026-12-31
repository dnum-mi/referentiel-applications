import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, KeepAlive, nextTick, ref } from "vue";
import { routeLocationKey, routerKey } from "vue-router";
import { allFalsePermissions } from "./role-permissions.fixture";
import type { RoleTypeDetailDto, RoleTypeSummaryDto } from "@/client/types.gen";
import AdminRoleTypesTab from "./AdminRoleTypesTab.vue";

const { findAllMock, findOneMock, createMock, removeMock, updateMock, addSuccessMessageMock } = vi.hoisted(() => ({
  findAllMock: vi.fn(),
  findOneMock: vi.fn(),
  createMock: vi.fn(),
  removeMock: vi.fn(),
  updateMock: vi.fn(),
  addSuccessMessageMock: vi.fn(),
}));

vi.mock("@/api/index", () => ({
  default: {
    roleTypeControllerFindAll: findAllMock,
    roleTypeControllerFindOne: findOneMock,
    roleTypeControllerCreate: createMock,
    roleTypeControllerRemove: removeMock,
    roleTypeControllerUpdate: updateMock,
  },
}));

vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => ({
    addSuccessMessage: addSuccessMessageMock,
  }),
}));

enableAutoUnmount(afterEach);

const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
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
  if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScrollIntoView);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  if (originalShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", originalShowModal);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  if (originalClose) Object.defineProperty(HTMLDialogElement.prototype, "close", originalClose);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

const freeRoleSummary: RoleTypeSummaryDto = {
  id: "role-free",
  code: "ARCHI",
  label: "Architecture",
  description: null,
  isSystem: false,
  actorTypesCount: 0,
};

const sharedRoleSummary: RoleTypeSummaryDto = {
  id: "role-ssi",
  code: "SSI",
  label: "Sécurité des SI",
  description: "Habilitations partagées entre RSI et ALS",
  isSystem: true,
  actorTypesCount: 2,
};

const sharedRoleDetail: RoleTypeDetailDto = {
  ...sharedRoleSummary,
  permissions: {
    ...allFalsePermissions,
    AppRead: true,
    HostingWrite: true,
    ComplianceRead: true,
    ComplianceWrite: true,
    ReportRead: true,
    ReportPost: true,
    MetadataRead: true,
  },
  actorTypes: [
    { id: "at-als", code: "ALS", label: "Animateur Local Sécurité", isDefault: false },
    { id: "at-rsi", code: "RSI", label: "Responsable Sécurité SI", isDefault: false },
  ],
};

const freeRoleDetail: RoleTypeDetailDto = {
  ...freeRoleSummary,
  permissions: {
    ...allFalsePermissions,
    LinkWrite: false,
    RelationRead: true,
    RelationWrite: false,
    DataRead: true,
    DataWrite: true,
    TechnologyRead: false,
    TechnologyWrite: true,
    ReportRead: true,
    ReportPost: true,
    ReportManage: true,
  },
  actorTypes: [],
};

const tableStub = {
  name: "RefAppTable",
  props: ["items", "columns", "loading"],
  template: `
    <table data-testid="admin-role-types-table">
      <tbody>
        <tr v-for="row in items" :key="row.id" :data-testid="'row-' + row.code">
          <td><slot name="body-code" :data="row">{{ row.code }}</slot></td>
          <td><slot name="body-label" :data="row">{{ row.label }}</slot></td>
          <td><slot name="body-description" :data="row">{{ row.description }}</slot></td>
          <td><slot name="body-actorTypesCount" :data="row">{{ row.actorTypesCount }}</slot></td>
          <td><slot name="body-actions" :data="row" /></td>
        </tr>
      </tbody>
    </table>
  `,
};

function renderTab(roleTypeId?: string, persistentModal = false) {
  const showTab = ref(true);
  const replace = vi.fn();
  const push = vi.fn();
  const wrapper = mount(
    defineComponent({
      setup: () => () => h(KeepAlive, null, [showTab.value ? h(AdminRoleTypesTab) : null]),
    }),
    {
      attachTo: document.body,
      global: {
        provide: {
          [routeLocationKey as symbol]: { query: { tab: roleTypeId ? "tab-role-types" : undefined, roleTypeId, filter: "SSI" } },
          [routerKey as symbol]: { replace, push },
        },
        stubs: {
          RefAppTable: tableStub,
          ...(persistentModal ? { DsfrModal: { props: ["opened"], template: '<section v-show="opened"><slot/></section>' } } : {}),
        },
      },
    },
  );
  return { wrapper, showTab, replace, push };
}

describe("AdminRoleTypesTab — consultation et création des types de rôles (#3474, #3475)", () => {
  beforeEach(() => {
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      const rects = this.closest("dialog")?.open ? [new DOMRect(0, 0, 1, 1)] : [];
      return Object.assign(rects, { item: (index: number) => rects[index] ?? null });
    });
    findAllMock.mockReset();
    findOneMock.mockReset();
    createMock.mockReset();
    removeMock.mockReset();
    updateMock.mockReset();
    addSuccessMessageMock.mockReset();

    findAllMock.mockResolvedValue({
      response: { ok: true, status: 200 },
      data: [freeRoleSummary, sharedRoleSummary],
    });
    findOneMock.mockImplementation(async ({ path }: { path: { id: string } }) => ({
      response: { ok: true, status: 200 },
      data: path.id === sharedRoleSummary.id ? sharedRoleDetail : freeRoleDetail,
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reste sur la liste si le rôle demandé a été supprimé", async () => {
    renderTab("supprimé");
    await flushPromises();
    expect(findOneMock).not.toHaveBeenCalled();
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("ouvre le rôle exact depuis le lien de la fiche du type d'acteur (#3481)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const previousTab = document.createElement("button");
    document.body.append(previousTab);
    try {
      previousTab.focus();
      const { wrapper, replace } = renderTab("role-ssi");
      await flushPromises();
      await vi.runOnlyPendingTimersAsync();
      expect(findOneMock).toHaveBeenCalledWith({ path: { id: "role-ssi" } });
      expect(document.querySelector('[data-testid="role-type-detail-label"]')?.textContent).toBe("Sécurité des SI");
      expect(document.activeElement?.closest("dialog[open]")).toBeInstanceOf(HTMLDialogElement);
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await flushPromises();
      await vi.runOnlyPendingTimersAsync();
      expect(replace).toHaveBeenCalledExactlyOnceWith({ query: { tab: "tab-role-types", roleTypeId: undefined, filter: "SSI" } });
      expect(wrapper.get('[data-testid="admin-role-types-title"]').element).toHaveFocus();
    } finally {
      previousTab.remove();
      vi.useRealTimers();
    }
  });

  it("affiche le code, le libellé, la description et le nombre de types d'acteurs associés (0 et 2), puis ouvre le détail et ses permissions exactes", async () => {
    const { wrapper } = renderTab();
    await flushPromises();

    expect(findAllMock).toHaveBeenCalledTimes(1);
    expect(wrapper.get('[data-testid="role-type-code-ARCHI"]').text()).toBe("ARCHI");
    expect(wrapper.get('[data-testid="role-type-label-ARCHI"]').text()).toBe("Architecture");
    expect(wrapper.get('[data-testid="role-type-description-ARCHI"]').text()).toBe("—");
    expect(wrapper.get('[data-testid="role-type-actor-count-ARCHI"]').text()).toBe("0");

    expect(wrapper.get('[data-testid="role-type-code-SSI"]').text()).toBe("SSI");
    expect(wrapper.get('[data-testid="role-type-label-SSI"]').text()).toBe("Sécurité des SI");
    expect(wrapper.get('[data-testid="role-type-description-SSI"]').text()).toBe("Habilitations partagées entre RSI et ALS");
    expect(wrapper.get('[data-testid="role-type-actor-count-SSI"]').text()).toBe("2");

    // Consultation du rôle partagé par 2 types d'acteurs
    const detailBtn = wrapper.get('[data-testid="admin-role-type-detail-btn-SSI"]');
    (detailBtn.element as HTMLElement).focus();
    await detailBtn.trigger("click");
    await flushPromises();

    expect(findOneMock).toHaveBeenCalledWith({ path: { id: "role-ssi" } });
    const modal = document.body.querySelector('[data-testid="admin-role-type-detail-modal"]') as HTMLElement;
    expect(modal).not.toBeNull();
    expect(modal.querySelector('[data-testid="role-type-detail-code"]')?.textContent).toContain("SSI");
    expect(modal.querySelector('[data-testid="role-type-detail-label"]')?.textContent).toBe("Sécurité des SI");
    expect(modal.querySelector('[data-testid="role-type-detail-description"]')?.textContent).toContain(
      "Habilitations partagées entre RSI et ALS",
    );
    expect(modal.querySelector('[data-testid="role-type-detail-actor-types"]')?.textContent).toContain("Animateur Local Sécurité");
    expect(modal.querySelector('[data-testid="role-type-detail-actor-types"]')?.textContent).toContain("Responsable Sécurité SI");

    expect(modal.querySelector('[data-testid="role-perm-value-App"]')?.textContent).toContain("Lecture seule");
    expect(modal.querySelector('[data-testid="role-perm-value-Hosting"]')?.textContent).toContain("Écriture seule");
    expect(modal.querySelector('[data-testid="role-perm-value-Compliance"]')?.textContent).toContain("Lecture et écriture");
    expect(modal.querySelector('[data-testid="role-perm-value-Link"]')?.textContent).toContain("Aucun droit");
    expect(modal.querySelector('[data-testid="role-perm-value-Report"]')?.textContent).toContain("Lecture, Publication");
    expect(modal.querySelector('[data-testid="role-perm-value-Metadata"]')?.textContent).toContain("Lecture seule");

    // Consultation d'un rôle libre (0 type d'acteur) avec gestion complète des signalements (Read + Post + Manage)
    const freeDetailBtn = wrapper.get('[data-testid="admin-role-type-detail-btn-ARCHI"]');
    await freeDetailBtn.trigger("click");
    await flushPromises();

    expect(modal.querySelector('[data-testid="role-type-detail-actor-types"]')?.textContent).toContain(
      "Aucun type d'acteur associé (rôle libre).",
    );
    expect(modal.querySelector('[data-testid="role-perm-value-Technology"]')?.textContent).toContain("Écriture seule");
    expect(modal.querySelector('[data-testid="role-perm-value-Report"]')?.textContent).toContain("Gestion complète");

    // Vérifie aussi un cas où seul ReportManage est actif sans Read/Post ("Gestion", et non "Gestion complète")
    findOneMock.mockResolvedValueOnce({
      response: { ok: true, status: 200 },
      data: {
        ...freeRoleDetail,
        permissions: { ...allFalsePermissions, ReportManage: true },
      },
    });
    await freeDetailBtn.trigger("click");
    await flushPromises();
    expect(modal.querySelector('[data-testid="role-perm-value-Report"]')?.textContent).toBe("Gestion");
  });

  it.each([sharedRoleDetail, freeRoleDetail])("renvoie vers la ligne de $code sans éditer les permissions dans la fiche", async (role) => {
    const { wrapper, push } = renderTab();
    await flushPromises();
    await wrapper.get(`[data-testid="admin-role-type-detail-btn-${role.code}"]`).trigger("click");
    await flushPromises();
    expect(document.querySelector("dialog[open] table :is(select, input, button)")).toBeNull();
    await clickModal("role-edit");
    expect(push).toHaveBeenCalledExactlyOnceWith({ query: { tab: "tab-app-perms-matrix", roleTypeId: role.id } });
  });

  it("garde les actions du rôle visibles au clavier, sans déplacer la vue au clic", async () => {
    const { wrapper } = renderTab();
    await flushPromises();
    const actions = wrapper.get<HTMLElement>('[data-testid="row-SSI"] .role-actions');
    const edit = actions.get('[data-testid="admin-role-type-edit-btn-SSI"]');
    actions.element.scrollIntoView = vi.fn();
    const focus = vi.spyOn(edit.element, "matches");
    focus.mockReturnValue(false);
    await edit.trigger("focusin");
    expect(actions.element.scrollIntoView).not.toHaveBeenCalled();
    focus.mockReturnValue(true);
    await edit.trigger("focusin");
    expect(actions.element.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  it("ouvre directement la matrice du rôle sélectionné sans charger sa fiche", async () => {
    const { wrapper, push } = renderTab();
    await flushPromises();
    const action = wrapper.get('[data-testid="admin-role-type-permissions-btn-SSI"]');
    expect(action.attributes("aria-label")).toBe("Modifier les permissions du type de rôle Sécurité des SI (SSI)");
    await action.trigger("click");
    expect(push).toHaveBeenCalledExactlyOnceWith({ query: { tab: "tab-app-perms-matrix", roleTypeId: sharedRoleSummary.id } });
    expect(findOneMock).not.toHaveBeenCalled();
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("modifie depuis la ligne et y rend le focus après annulation ou enregistrement", async () => {
    const { wrapper } = renderTab();
    await flushPromises();
    const edit = wrapper.get('[data-testid="admin-role-type-edit-btn-ARCHI"]');
    expect(edit.attributes("aria-label")).toBe("Modifier le type de rôle Architecture (ARCHI)");
    const row = wrapper.get<HTMLElement>('[data-testid="row-ARCHI"]').element;
    row.tabIndex = -1;
    row.focus();
    const focus = vi.spyOn(edit.element as HTMLElement, "focus");
    const form = () => wrapper.getComponent(AdminRoleTypesTab).getComponent({ name: "EditRoleTypeForm" });
    await edit.trigger("click");
    expect(focus).toHaveBeenCalled();
    await flushPromises();
    expect(form().get("input").element).toHaveValue("Architecture");
    await form().get("input").setValue("Abandon");
    await form().get('button[type="button"]').trigger("click");
    await flushPromises();
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(edit.element).toHaveFocus();
    expect(updateMock).not.toHaveBeenCalled();
    await edit.trigger("click");
    await flushPromises();
    expect(form().get("input").element).toHaveValue("Architecture");
    const label = "Architecture technique";
    await form().get("input").setValue(label);
    updateMock.mockResolvedValueOnce({ response: { ok: true }, data: { ...freeRoleDetail, label } });
    findAllMock.mockResolvedValueOnce({ response: { ok: true }, data: [{ ...freeRoleSummary, label }, sharedRoleSummary] });
    await form().get("form").trigger("submit");
    await flushPromises();
    expect(updateMock).toHaveBeenCalledExactlyOnceWith({ path: { id: freeRoleDetail.id }, body: { label, description: null } });
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(wrapper.get('[data-testid="row-ARCHI"]').text()).toContain(label);
    expect(edit.element).toHaveFocus();
  });

  it("vérifie même un rôle affiché libre et bloque la confirmation dès le premier rattachement", async () => {
    const { wrapper } = renderTab();
    await flushPromises();
    const pending = Promise.withResolvers<unknown>();
    findOneMock.mockReturnValueOnce(pending.promise);
    await openRole(wrapper, "delete");
    expect(document.querySelector('[data-testid="delete-confirm-btn"]')).toBeNull();
    pending.resolve({
      response: { ok: true },
      data: { ...freeRoleDetail, actorTypesCount: 1, actorTypes: [sharedRoleDetail.actorTypes[0]] },
    });
    await flushPromises();
    expect(document.querySelector("dialog[open]")).toHaveTextContent("Animateur Local Sécurité (ALS)");
    expect(wrapper.get('[data-testid="role-type-actor-count-ARCHI"]').text()).toBe("1");
    expect(document.querySelector('[data-testid="delete-confirm-btn"]')).toBeNull();
    expect(removeMock).not.toHaveBeenCalled();
  });

  it("ne permet de confirmer qu’après une vérification réussie des rattachements", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    findOneMock.mockRejectedValueOnce(new Error("réseau"));
    const { wrapper } = renderTab();
    await flushPromises();
    await openRole(wrapper, "delete");
    expect(document.querySelector("dialog[open]")).toHaveTextContent("Erreur lors du chargement du détail");
    expect(document.querySelector('[data-testid="delete-confirm-btn"]')).toBeNull();
    await clickModal("role-type-detail-retry-btn");
    expect(findOneMock).toHaveBeenCalledTimes(2);
    expect(modalButton("delete-confirm-btn")).toBeEnabled();
    expect(removeMock).not.toHaveBeenCalled();
  });

  it("annule sans écriture, puis confirme une seule suppression et replace le focus après le retrait de la ligne", async () => {
    const { wrapper } = renderTab();
    await flushPromises();
    const trigger = wrapper.get('[data-testid="admin-role-type-delete-btn-ARCHI"]');
    await openRole(wrapper, "delete");
    const dialog = () => document.querySelector<HTMLDialogElement>("dialog[open]")!;
    expect(dialog().textContent).toContain("Architecture (ARCHI)");
    dialog().querySelector<HTMLButtonElement>('[data-testid="delete-cancel-btn"]')!.click();
    await flushPromises();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger.element);
    expect(findOneMock).toHaveBeenCalledExactlyOnceWith({ path: { id: freeRoleSummary.id } });
    expect(removeMock).not.toHaveBeenCalled();
    expect(findAllMock).toHaveBeenCalledTimes(1);

    await openRole(wrapper, "delete");
    findAllMock.mockResolvedValueOnce({ response: { ok: true }, data: [sharedRoleSummary] });
    removeMock.mockResolvedValueOnce({ response: { ok: true, status: 204 } });
    const confirm = dialog().querySelector<HTMLButtonElement>('[data-testid="delete-confirm-btn"]')!;
    confirm.click();
    confirm.click();
    await flushPromises();
    expect(removeMock).toHaveBeenCalledTimes(1);
    expect(removeMock).toHaveBeenCalledWith({ path: { id: freeRoleSummary.id } });
    expect(findAllMock).toHaveBeenCalledTimes(2);
    expect(wrapper.find('[data-testid="row-ARCHI"]').exists()).toBe(false);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(wrapper.get('[data-testid="admin-role-types-title"]').element);
  });

  it.each(["système", "système rattaché", "rattaché", "rattachement concurrent"])(
    "explique le blocage (%s) dans la modale",
    async (scenario) => {
      const isSystem = scenario.startsWith("système");
      const actorTypes = scenario === "système" ? [] : sharedRoleDetail.actorTypes;
      const summary = { ...sharedRoleSummary, isSystem, actorTypesCount: scenario === "rattachement concurrent" ? 0 : actorTypes.length };
      findAllMock.mockResolvedValueOnce({ response: { ok: true }, data: [summary] });
      findOneMock.mockResolvedValueOnce({
        response: { ok: true },
        data: { ...sharedRoleDetail, ...summary, actorTypes: scenario === "rattachement concurrent" ? [] : actorTypes },
      });
      const { wrapper } = renderTab();
      await flushPromises();
      await wrapper.get('[data-testid="admin-role-type-delete-btn-SSI"]').trigger("click");
      await flushPromises();
      const dialog = document.querySelector<HTMLDialogElement>("dialog[open]")!;
      if (scenario === "rattachement concurrent") {
        findAllMock.mockResolvedValueOnce({ response: { ok: true }, data: [{ ...summary, actorTypesCount: 2 }] });
        removeMock.mockResolvedValueOnce({
          response: { ok: false, status: 409 },
          error: {
            code: "ROLE_TYPE_IN_USE",
            params: { actorTypes: sharedRoleDetail.actorTypes },
          },
        });
        dialog.querySelector<HTMLButtonElement>('[data-testid="delete-confirm-btn"]')!.click();
        await flushPromises();
        expect(wrapper.get('[data-testid="role-type-actor-count-SSI"]').text()).toBe("2");
      } else {
        expect(removeMock).not.toHaveBeenCalled();
      }
      expect(dialog.querySelector('[data-testid="delete-confirm-btn"]')).toBeNull();
      if (isSystem) {
        expect(dialog.textContent).toContain("Ce rôle système");
        expect(dialog.textContent).not.toContain("Réaffectez");
      } else {
        expect(dialog.textContent).toContain("Réaffectez");
      }
      if (actorTypes.length) {
        expect(Array.from(dialog.querySelectorAll("li"), (li) => li.textContent)).toEqual([
          "Animateur Local Sécurité (ALS)",
          "Responsable Sécurité SI (RSI)",
        ]);
      } else {
        expect(dialog.querySelector("li")).toBeNull();
      }
      expect(wrapper.find('[data-testid="row-SSI"]').exists()).toBe(true);
    },
  );

  it("crée un type de rôle depuis la modale, gère le doublon 409 sans perdre la saisie et ferme les modales à la désactivation KeepAlive", async () => {
    const { wrapper, showTab } = renderTab();
    await flushPromises();

    await wrapper.get('[data-testid="admin-role-type-create-btn"]').trigger("click");
    await flushPromises();

    const createModal = document.body.querySelector('[data-testid="admin-role-type-create-modal"]') as HTMLElement;
    expect(createModal).not.toBeNull();

    const inputs = createModal.querySelectorAll("input");
    const codeInput = inputs[0] as HTMLInputElement;
    const labelInput = inputs[1] as HTMLInputElement;

    codeInput.value = "SSI";
    codeInput.dispatchEvent(new Event("input"));
    labelInput.value = "Sécurité doublon";
    labelInput.dispatchEvent(new Event("input"));
    await flushPromises();

    createMock.mockResolvedValueOnce({
      response: { ok: false, status: 409 },
      error: { code: "DUPLICATE_ROLE_TYPE_CODE" },
    });

    createModal.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();

    expect(createModal.textContent).toContain("Un type de rôle portant ce code existe déjà.");
    expect(labelInput.value).toBe("Sécurité doublon");

    codeInput.value = "MOA";
    codeInput.dispatchEvent(new Event("input"));
    await flushPromises();

    createMock.mockResolvedValueOnce({
      response: { ok: true, status: 201 },
      data: {
        id: "role-moa",
        code: "MOA",
        label: "Sécurité doublon",
        description: null,
        isSystem: false,
        actorTypesCount: 0,
        permissions: allFalsePermissions,
        actorTypes: [],
      },
    });

    createModal.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();

    expect(addSuccessMessageMock).toHaveBeenCalledWith("Type de rôle créé avec succès");
    expect(findAllMock).toHaveBeenCalledTimes(2);

    // Rouvre une modale puis désactive l'onglet KeepAlive : le dialog téléporté disparaît du body et reste fermé au retour
    await wrapper.get('[data-testid="admin-role-type-create-btn"]').trigger("click");
    await flushPromises();
    expect(document.body.querySelector('[data-testid="admin-role-type-create-modal"]')).not.toBeNull();

    showTab.value = false;
    await flushPromises();
    expect(document.body.querySelector('[data-testid="admin-role-type-create-modal"]')).toBeNull();
    expect(document.body.classList.contains("modal-open")).toBe(false);

    showTab.value = true;
    await flushPromises();
    expect(document.body.querySelector('[data-testid="admin-role-type-create-modal"]')).toBeNull();
  });

  it("annonce l'état vide et conserve un focus accessible lors d'un réessai sur la liste ou dans la modale détail", async () => {
    findAllMock.mockResolvedValueOnce({ response: { ok: false, status: 500 }, error: { message: "KO" } });
    const { wrapper } = renderTab();
    await flushPromises();

    expect(wrapper.get('[data-testid="admin-role-types-error"]').text()).toContain("Erreur lors du chargement des types de rôles.");

    findAllMock.mockResolvedValueOnce({ response: { ok: true, status: 200 }, data: [sharedRoleSummary] });
    const listRetryBtn = wrapper.get('[data-testid="admin-role-types-retry-btn"]');
    (listRetryBtn.element as HTMLElement).focus();
    await listRetryBtn.trigger("click");
    expect(document.activeElement).toBe(wrapper.get('[data-testid="admin-role-types-title"]').element);
    await flushPromises();

    // Erreur puis réessai dans la modale de détail : région live permanente + maintien du focus dans le dialog
    findOneMock.mockResolvedValueOnce({ response: { ok: false, status: 500 }, error: { message: "KO" } });
    await wrapper.get('[data-testid="admin-role-type-detail-btn-SSI"]').trigger("click");
    await flushPromises();

    const detailModal = document.body.querySelector('[data-testid="admin-role-type-detail-modal"]') as HTMLDialogElement;
    const detailAlert = detailModal.querySelector('[data-testid="role-type-detail-error"]') as HTMLElement;
    expect(detailAlert.textContent).toContain("Erreur lors du chargement du détail du type de rôle.");

    const detailRetryBtn = detailModal.querySelector('[data-testid="role-type-detail-retry-btn"]') as HTMLButtonElement;
    detailRetryBtn.focus();

    let resolveDetail!: (value: unknown) => void;
    findOneMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDetail = resolve;
        }),
    );
    detailRetryBtn.click();
    await flushPromises();

    // Pendant le rechargement, le focus reste à l'intérieur du dialog (et non sur document.body)
    expect(detailModal.contains(document.activeElement)).toBe(true);

    resolveDetail({ response: { ok: true, status: 200 }, data: sharedRoleDetail });
    await flushPromises();
    expect(detailModal.querySelector('[data-testid="role-type-detail-code"]')?.textContent).toContain("SSI");

    // État vide de la liste
    findAllMock.mockResolvedValueOnce({ response: { ok: true, status: 200 }, data: [] });
    await wrapper.get('[data-testid="admin-role-types-title"]').trigger("focus");
    findAllMock.mockClear();
    findAllMock.mockResolvedValueOnce({ response: { ok: true, status: 200 }, data: [] });
    // Simule une réactivation d'onglet vers une liste vide
    wrapper.unmount();
    const emptyRender = renderTab();
    await flushPromises();
    expect(emptyRender.wrapper.get('[data-testid="admin-role-types-empty"]').text()).toContain("Aucun type de rôle enregistré.");
    expect(emptyRender.wrapper.get('[data-testid="admin-role-types-status"]').text()).toBe("Aucun type de rôle enregistré.");
  });
  it("modifie uniquement les champs éditables et rafraîchit le détail", async () => {
    const { wrapper } = renderTab();
    await flushPromises();
    await wrapper.get('[data-testid="admin-role-type-detail-btn-SSI"]').trigger("click");
    await flushPromises();
    const tab = wrapper.getComponent(AdminRoleTypesTab);
    (document.querySelector('[data-testid="role-type-edit-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    await flushPromises();
    const form = tab.getComponent({ name: "EditRoleTypeForm" });
    expect(form.findAll("input")).toHaveLength(1);
    expect(form.text()).toContain("SSI (identifiant non modifiable)");
    await form.get("input").setValue("Nouveau libellé");
    await form.get("textarea").setValue("Nouvelle description");
    updateMock.mockResolvedValue({
      response: { ok: true },
      data: { ...sharedRoleDetail, label: "Nouveau libellé", description: "Nouvelle description" },
    });
    await form.get("form").trigger("submit");
    await flushPromises();
    expect(updateMock).toHaveBeenCalledWith({
      path: { id: "role-ssi" },
      body: { label: "Nouveau libellé", description: "Nouvelle description" },
    });
    expect(document.querySelector('[data-testid="role-type-detail-label"]')?.textContent).toBe("Nouveau libellé");
    expect(document.querySelector('[data-testid="role-type-detail-actor-types"]')?.textContent).toContain("Animateur Local Sécurité");
    expect(findAllMock).toHaveBeenCalledTimes(2);
  });

  it("conserve la saisie après une erreur et permet d'annuler sans écriture", async () => {
    const { wrapper } = renderTab();
    await flushPromises();
    await wrapper.get('[data-testid="admin-role-type-detail-btn-SSI"]').trigger("click");
    await flushPromises();
    const tab = wrapper.getComponent(AdminRoleTypesTab);
    (document.querySelector('[data-testid="role-type-edit-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    const form = tab.getComponent({ name: "EditRoleTypeForm" });
    await form.get("input").setValue("Saisie conservée");
    updateMock.mockResolvedValue({ response: { ok: false, status: 500 } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await form.get("form").trigger("submit");
    await flushPromises();
    expect(form.get("input").element.value).toBe("Saisie conservée");
    expect(
      form
        .findAll('[role="alert"]')
        .map((alert) => alert.text())
        .join(" "),
    ).toContain("Votre saisie est conservée");
    await form
      .findAll("button")
      .find((button) => button.text() === "Annuler")!
      .trigger("click");
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-testid="role-type-detail-label"]')?.textContent).toBe(sharedRoleDetail.label);
  });

  function modalButton(testId: string) {
    const button = document.querySelector<HTMLButtonElement>(`dialog[open] [data-testid="${testId}"]`);
    if (!button) throw new Error(`Commande ${testId} introuvable`);
    return button;
  }
  async function clickModal(testId: string) {
    modalButton(testId).click();
    await flushPromises();
  }

  type RoleTab = ReturnType<typeof renderTab>["wrapper"];
  async function openRole(wrapper: RoleTab, action: "detail" | "delete" = "detail") {
    await wrapper.get(`[data-testid="admin-role-type-${action}-btn-ARCHI"]`).trigger("click");
    await flushPromises();
  }

  async function openCreate(wrapper: RoleTab) {
    await wrapper.get('[data-testid="admin-role-type-create-btn"]').trigger("click");
    await flushPromises();
    const form = wrapper.getComponent(AdminRoleTypesTab).getComponent({ name: "CreateRoleTypeForm" });
    const [code, label] = form.findAll("input");
    await code.setValue("MOA");
    await label.setValue("Pilotage");
    return form;
  }

  function submitTwice(form: Element) {
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    form.dispatchEvent(new Event("submit", { cancelable: true }));
  }

  it("autorise une description vide, refuse un libellé vide et déduplique la validation de la modification", async () => {
    const { wrapper } = renderTab();
    await flushPromises();
    await openRole(wrapper);
    await clickModal("role-type-edit-btn");
    const form = wrapper.getComponent(AdminRoleTypesTab).getComponent({ name: "EditRoleTypeForm" });
    expect(form.get("textarea").element).toHaveValue("");
    await form.get("input").setValue("   ");
    await form.get("form").trigger("submit");
    expect(updateMock).not.toHaveBeenCalled();
    await form.get("input").setValue(" Rôle modifié ");
    updateMock.mockResolvedValueOnce({ response: { ok: true }, data: { ...freeRoleDetail, label: "Rôle modifié" } });
    submitTwice(form.get("form").element);
    await flushPromises();
    expect(updateMock).toHaveBeenCalledExactlyOnceWith({
      path: { id: freeRoleSummary.id },
      body: { label: "Rôle modifié", description: null },
    });
    expect(document.querySelector('[data-testid="role-type-detail-label"]')).toHaveTextContent("Rôle modifié");
  });

  it("conserve la création après une erreur HTTP ou réseau puis rend la main au bouton lors de l’annulation", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { wrapper } = renderTab();
    await flushPromises();
    const form = await openCreate(wrapper);
    createMock.mockResolvedValueOnce({ response: { ok: false, status: 500 } }).mockRejectedValueOnce(new Error("réseau"));
    for (let i = 1; i <= 2; i++) {
      submitTwice(form.get("form").element);
      await flushPromises();
      expect(createMock).toHaveBeenCalledTimes(i);
      expect(form.text()).toContain("Votre saisie est conservée");
      expect(form.findAll("input")[1].element).toHaveValue("Pilotage");
    }
    await form.get('button[type="button"]').trigger("click");
    await flushPromises();
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(wrapper.get('[data-testid="admin-role-type-create-btn"]').element).toHaveFocus();
  });

  it.each([
    [{ code: "ROLE_TYPE_SYSTEM" }, "Ce rôle système"],
    [{ code: "ROLE_TYPE_SYSTEM", params: { actorTypes: sharedRoleDetail.actorTypes } }, "Animateur Local Sécurité (ALS)"],
    [{ code: "ROLE_TYPE_IN_USE" }, "Un rattachement a empêché la suppression"],
    [{ code: "ROLE_TYPE_IN_USE", params: { actorTypes: [null, { label: "Groupe sans code" }] } }, "Groupe sans code"],
  ])("conserve le rôle et indique le blocage signalé par le serveur (%o)", async (error, message) => {
    const { wrapper } = renderTab();
    await flushPromises();
    await openRole(wrapper, "delete");
    removeMock.mockResolvedValueOnce({ response: { ok: false, status: 409 }, error });
    await clickModal("delete-confirm-btn");
    expect(document.querySelector("dialog[open]")).toHaveTextContent(message);
    expect(document.querySelector('[data-testid="delete-confirm-btn"]')).toBeNull();
    expect(wrapper.get('[data-testid="row-ARCHI"]').text()).toContain("Architecture");
  });

  it("permet de réessayer la suppression après une réponse en erreur ou une interruption réseau", async () => {
    const { wrapper } = renderTab();
    await flushPromises();
    await openRole(wrapper, "delete");
    removeMock.mockResolvedValueOnce({ response: { ok: false, status: 500 }, error: {} }).mockRejectedValueOnce(new Error("réseau"));
    for (let i = 1; i <= 2; i++) {
      await clickModal("delete-confirm-btn");
      expect(removeMock).toHaveBeenCalledTimes(i);
      expect(document.querySelector("dialog[open]")).toHaveTextContent("Erreur lors de la suppression du type de rôle");
      expect(modalButton("delete-confirm-btn")).toBeEnabled();
    }
    expect(addSuccessMessageMock).not.toHaveBeenCalled();
  });

  describe.each(["réponse", "rejet"])("ignore tout retour précédent après désactivation – %s", (outcome) => {
    it.each(["liste", "détail", "création", "modification", "suppression"] as const)("ignore la requête de %s", async (action) => {
      const pending = Promise.withResolvers<unknown>();
      const apiAction = {
        liste: findAllMock,
        détail: findOneMock,
        création: createMock,
        modification: updateMock,
        suppression: removeMock,
      }[action]!;
      apiAction.mockReturnValueOnce(pending.promise);
      const { wrapper, showTab } = renderTab();
      await flushPromises();
      switch (action) {
        case "liste":
          expect(wrapper.get('[data-testid="admin-role-types-loading"]').text()).toContain("Chargement");
          break;
        case "détail":
          await openRole(wrapper);
          expect(document.querySelector("dialog[open]")).toHaveTextContent("Chargement du détail");
          break;
        case "création": {
          const create = await openCreate(wrapper);
          await create.get("form").trigger("submit");
          break;
        }
        case "modification":
          await openRole(wrapper);
          await clickModal("role-type-edit-btn");
          await wrapper.getComponent(AdminRoleTypesTab).getComponent({ name: "EditRoleTypeForm" }).get("form").trigger("submit");
          break;
        case "suppression":
          await openRole(wrapper, "delete");
          modalButton("delete-confirm-btn").click();
          modalButton("delete-cancel-btn").click();
          await flushPromises();
          expect(modalButton("delete-confirm-btn")).toBeDisabled();
          break;
      }
      expect(apiAction).toHaveBeenCalledOnce();
      showTab.value = false;
      await flushPromises();
      expect(document.querySelector("dialog[open]")).toBeNull();
      showTab.value = true;
      await flushPromises();
      if (outcome === "réponse") pending.resolve({ response: { ok: true }, data: action === "liste" ? [] : sharedRoleDetail });
      else pending.reject(new Error("réponse obsolète"));
      await flushPromises();
      expect(wrapper.get('[data-testid="admin-role-types-error"]').text()).toBe("");
      expect(wrapper.get('[data-testid="admin-role-types-status"]').text()).toContain("2 types de rôles");
      expect(wrapper.get('[data-testid="row-ARCHI"]').text()).toContain("Architecture");
      expect(document.querySelector("dialog[open]")).toBeNull();
      expect(addSuccessMessageMock).not.toHaveBeenCalled();
      expect(findAllMock).toHaveBeenCalledTimes(2);
    });
  });
  it("réinitialise le formulaire de création même si la modale reste montée, avec le titre comme repli sans événement souris", async () => {
    const { wrapper } = renderTab(undefined, true);
    await flushPromises();
    const open = wrapper
      .findAllComponents({ name: "DsfrButton" })
      .find((button) => button.attributes("data-testid") === "admin-role-type-create-btn");
    if (!open) throw new Error("Bouton de création introuvable");
    open.vm.$emit("click");
    await flushPromises();
    const tab = wrapper.getComponent(AdminRoleTypesTab);
    const form = tab.getComponent({ name: "CreateRoleTypeForm" });
    await form.get("input").setValue("MOA");
    await form.get('button[type="button"]').trigger("click");
    await flushPromises();
    expect(tab.findComponent({ name: "CreateRoleTypeForm" }).exists()).toBe(false);
    expect(wrapper.get('[data-testid="admin-role-types-title"]').element).toHaveFocus();
    await wrapper.get('[data-testid="admin-role-type-create-btn"]').trigger("click");
    await flushPromises();
    expect(tab.getComponent({ name: "CreateRoleTypeForm" }).get("input").element).toHaveValue("");
  });

  it.each(["création", "suppression"])("ne reprend pas le focus en quittant l’onglet à la fermeture de la modale de %s", async (action) => {
    const { wrapper, showTab } = renderTab();
    await flushPromises();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const destination = document.createElement("button");
    document.body.append(destination);
    try {
      let cancel: HTMLButtonElement;
      if (action === "création") {
        const form = await openCreate(wrapper);
        cancel = form.get<HTMLButtonElement>('button[type="button"]').element;
      } else {
        await openRole(wrapper, "delete");
        cancel = modalButton("delete-cancel-btn");
      }
      const trigger = action === "création" ? "admin-role-type-create-btn" : "admin-role-type-delete-btn-ARCHI";
      const returnFocus = vi.spyOn(wrapper.get<HTMLButtonElement>(`[data-testid="${trigger}"]`).element, "focus");

      // Le DSFR place le focus dans la modale avec un temporisateur.
      await vi.runOnlyPendingTimersAsync();
      expect(document.activeElement?.closest("dialog[open]")).toBeInstanceOf(HTMLDialogElement);
      cancel.click();
      showTab.value = false;
      // Le confinement du focus prend fin au démontage de la modale par Vue.
      await nextTick();
      destination.focus();
      await vi.runOnlyPendingTimersAsync();
      await flushPromises();
      expect(returnFocus).not.toHaveBeenCalled();
      expect(destination).toHaveFocus();
      expect(document.querySelector("dialog[open]")).toBeNull();
      expect(createMock).not.toHaveBeenCalled();
      expect(removeMock).not.toHaveBeenCalled();
    } finally {
      destination.remove();
      vi.useRealTimers();
    }
  });
});
