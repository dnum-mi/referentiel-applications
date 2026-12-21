import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/vue";
import { reactive } from "vue";
import { flushPromises } from "@vue/test-utils";
import { Permission, Roles, type MaiaOrganizationSuggestionDto, type OrganizationDto, type UserEntity } from "@/client/types.gen";
import UserActions from "./UserActions.vue";

const { currentUserMock, hasPermissionsMock, syncOrganizationMock, syncDirectMock, fetchUserMock } = vi.hoisted(() => ({
  currentUserMock: {
    user: {
      id: "current-user",
      role: "ADMIN",
      scopeOrganization: null as { path: string } | null,
    },
  },
  hasPermissionsMock: vi.fn(),
  syncOrganizationMock: vi.fn(),
  syncDirectMock: vi.fn(),
  fetchUserMock: vi.fn(),
}));

const { blockMock, unblockMock, updateUserMock, impersonateMock, errorMessageMock } = vi.hoisted(() => ({
  blockMock: vi.fn(),
  unblockMock: vi.fn(),
  updateUserMock: vi.fn(),
  impersonateMock: vi.fn(),
  errorMessageMock: vi.fn(),
}));

vi.mock("@/api/index", () => ({
  default: {
    userControllerSyncOrganizationFromMaiaByEmail: (...args: unknown[]) => syncOrganizationMock(...args),
    userControllerSyncOrganizationFromMaia: syncDirectMock,
    userControllerUpdate: (...args: unknown[]) => updateUserMock(...args),
    userControllerBlock: (...args: unknown[]) => blockMock(...args),
    userControllerUnblock: (...args: unknown[]) => unblockMock(...args),
  },
}));

vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => ({
    addErrorMessage: errorMessageMock,
    addSuccessMessage: vi.fn(),
  }),
}));

vi.mock("@/stores/organizationStore", () => ({
  useOrganizationStore: () => ({
    organizations: {},
    find: async () => [createOrganization("/MI/SG/Bureau"), createOrganization("/MI/DGPN")],
  }),
}));

vi.mock("@/stores/userStore", () => ({
  useUserStore: () => ({
    get user() {
      return currentUserMock.user;
    },
    hasPermissions: hasPermissionsMock,
    isWithinScope: (targetOrganizationPath?: string | null) => {
      const scopePath = currentUserMock.user.scopeOrganization?.path;
      if (!scopePath) return true;
      return targetOrganizationPath === scopePath || !!targetOrganizationPath?.startsWith(`${scopePath}/`);
    },
    startImpersonation: impersonateMock,
    fetchUser: fetchUserMock,
  }),
}));

const targetUser = {
  role: Roles.VISITOR,
  organization: null,
  scopeOrganization: null,
  type: "human",
  emailNotificationsEnabled: true,
  gristDocIds: [],
  gristUrl: null,
  hasGristApiKey: false,
  followedApplications: [],
  additionalPermissions: [],
  id: "target-user",
  email: "target@example.gouv.fr",
  organizationId: null,
  scopeOrganizationId: null,
  lastPermissionChangeAt: null,
  lastPermissionChangedByEmail: null,
  lastPermissionChangedByImpersonatorEmail: null,
  isBlocked: false,
  blockedAt: null,
} satisfies Required<UserEntity>;

function createOrganization(path: string): OrganizationDto {
  return {
    id: path,
    path,
    url: null,
    sigle: null,
    parentId: null,
    businessDivisionId: null,
    maiaReferences: [],
  };
}

function createTargetUser(organizationPath: string): Required<UserEntity> {
  return {
    ...targetUser,
    organization: createOrganization(organizationPath),
    organizationId: organizationPath,
  };
}

function maiaResponse(organizationPath: string | null) {
  return {
    response: { ok: true },
    data: {
      organizationId: organizationPath,
      organizationPath,
      firstName: "Camille",
      lastName: "Exemple",
      fullName: "Camille Exemple",
    } satisfies MaiaOrganizationSuggestionDto,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

const global = {
  stubs: {
    DsfrButton: {
      props: {
        label: String,
        disabled: Boolean,
      },
      emits: ["click"],
      template: '<button type="button" :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
    },
    DsfrModal: {
      props: {
        opened: Boolean,
      },
      template: '<div v-if="opened"><slot /><slot name="footer" /></div>',
    },
    DsfrCheckboxSet: true,
    DsfrRadioButtonSet: true,
    OrganizationSearchSelect: true,
  },
};

describe("UserActions", () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    hasPermissionsMock.mockReset();
    syncOrganizationMock.mockReset();
    syncDirectMock.mockReset();
    updateUserMock.mockReset();
    blockMock.mockReset();
    unblockMock.mockReset();
    impersonateMock.mockReset();
    errorMessageMock.mockReset();
    fetchUserMock.mockReset();
    currentUserMock.user.scopeOrganization = null;
    currentUserMock.user.id = "current-user";
    currentUserMock.user.role = Roles.ADMIN;
    syncOrganizationMock.mockResolvedValue({
      response: { ok: true },
      data: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("propose une délégation bêta explicite sans la cocher pour un administrateur", async () => {
    hasPermissionsMock.mockReturnValue(true);
    const admin = { ...targetUser, role: Roles.ADMIN, additionalPermissions: [] };
    updateUserMock.mockResolvedValue({ response: { ok: true }, data: { ...admin, additionalPermissions: [Permission.BETA_FEATURES] } });
    render(UserActions, { props: { user: admin }, global: { ...global, stubs: { ...global.stubs, DsfrCheckboxSet: false } } });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    const capability = screen.getByRole("checkbox", { name: /Accéder aux fonctionnalités bêta/ });
    expect(capability).not.toBeChecked();
    expect(capability).toBeEnabled();
    await fireEvent.click(capability);
    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));
    expect(updateUserMock).toHaveBeenCalledWith({
      path: { id: admin.id },
      body: { role: Roles.ADMIN, organizationId: null, scopeOrganizationId: null, additionalPermissions: [Permission.BETA_FEATURES] },
    });
  });

  it("propose une délégation de priorité explicite sans la cocher pour un administrateur", async () => {
    hasPermissionsMock.mockReturnValue(true);
    const admin = { ...targetUser, role: Roles.ADMIN, additionalPermissions: [] };
    updateUserMock.mockResolvedValue({
      response: { ok: true },
      data: { ...admin, additionalPermissions: [Permission.APP_WRITE_PRIORITY] },
    });
    render(UserActions, { props: { user: admin }, global: { ...global, stubs: { ...global.stubs, DsfrCheckboxSet: false } } });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    const capability = screen.getByRole("checkbox", { name: /Modifier la priorité de redémarrage/ });
    expect(capability).not.toBeChecked();
    expect(capability).toBeEnabled();
    await fireEvent.click(capability);
    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));
    expect(updateUserMock).toHaveBeenCalledWith({
      path: { id: admin.id },
      body: { role: Roles.ADMIN, organizationId: null, scopeOrganizationId: null, additionalPermissions: [Permission.APP_WRITE_PRIORITY] },
    });
  });

  it("permet à un admin local de changer le rôle en conservant les capacités supplémentaires", async () => {
    hasPermissionsMock.mockImplementation((permissions: Permission[]) => permissions.includes(Permission.ADMIN_PANEL_MANAGE));
    currentUserMock.user.scopeOrganization = createOrganization("/MI/SG");
    const user = { ...createTargetUser("/MI/SG"), additionalPermissions: [Permission.BETA_FEATURES] };
    updateUserMock.mockResolvedValue({ data: user });
    render(UserActions, {
      props: { user },
      global: { ...global, stubs: { ...global.stubs, DsfrCheckboxSet: false, DsfrRadioButtonSet: false } },
    });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    expect(screen.getByText(/seul un administrateur global peut les modifier/i)).toBeVisible();
    for (const checkbox of screen.getAllByRole("checkbox")) expect(checkbox).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Accéder aux fonctionnalités bêta/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Administrateur/ })).toBeDisabled();
    await fireEvent.click(screen.getByRole("radio", { name: /Lecture totale/ }));
    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));
    expect(updateUserMock).toHaveBeenCalledWith({
      path: { id: user.id },
      body: {
        role: Roles.READER,
        organizationId: user.organizationId,
        scopeOrganizationId: null,
        additionalPermissions: [Permission.BETA_FEATURES],
      },
    });
  });

  it.each([null, "/MI/SG"])("limite le choix du périmètre pour un admin local (périmètre initial %s)", async (initialScope) => {
    hasPermissionsMock.mockImplementation((permissions: Permission[]) => permissions.includes(Permission.ADMIN_PANEL_MANAGE));
    currentUserMock.user.scopeOrganization = createOrganization("/MI/SG");
    const user = {
      ...createTargetUser("/MI/SG"),
      role: Roles.ADMIN,
      scopeOrganizationId: initialScope,
      scopeOrganization: initialScope ? createOrganization(initialScope) : null,
    };
    render(UserActions, {
      props: { user },
      global: { ...global, stubs: { ...global.stubs, OrganizationSearchSelect: false, DsfrRadioButtonSet: false } },
    });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    expect(screen.getByRole("radio", { name: /Administrateur/ })).toBeEnabled();
    const scope = within(screen.getByTestId("user-organization-search-scope"));
    expect(scope.getByText(/Seul un administrateur global peut retirer un périmètre existant/)).toBeVisible();
    await fireEvent.update(scope.getByRole("textbox"), "MI/");
    expect(await scope.findByRole("option", { name: "/MI/DGPN" })).toBeDisabled();
    expect(scope.getByRole("option", { name: "/MI/SG/Bureau" })).toBeEnabled();
    const emptyOption = scope.getByRole("option", { name: "" });
    if (initialScope) expect(emptyOption).toBeDisabled();
    else expect(emptyOption).toBeEnabled();
  });

  it("garde le focus et l’erreur de blocage dans la fenêtre et refuse le double envoi", async () => {
    hasPermissionsMock.mockReturnValue(true);
    const pending = deferred<{ error: { code: string; message: string } }>();
    blockMock.mockReturnValueOnce(pending.promise);
    render(UserActions, { props: { user: targetUser }, global });
    await fireEvent.click(screen.getByTestId("admin-user-block-btn"));
    const button = screen.getByTestId("admin-block-user-confirm-btn");
    button.focus();
    await fireEvent.click(button);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    await fireEvent.click(button);
    expect(blockMock).toHaveBeenCalledOnce();
    pending.resolve({ error: { code: "USER_EDIT_OUT_OF_SCOPE", message: "You do not have permission to edit this user." } });
    await flushPromises();
    expect(screen.getByTestId("user-block-error")).toHaveTextContent("Vous n'avez pas les permissions pour modifier cet utilisateur");
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-disabled", "false");
    expect(errorMessageMock).not.toHaveBeenCalled();
    blockMock.mockResolvedValueOnce({ data: { ...targetUser, isBlocked: true } });
    await fireEvent.click(button);
    await flushPromises();
    expect(screen.queryByTestId("user-block-error")).not.toBeInTheDocument();
  });

  it("annonce le refus de blocage même si la fenêtre a été fermée pendant l’attente", async () => {
    hasPermissionsMock.mockReturnValue(true);
    const pending = deferred<{ error: { code: string; message: string } }>();
    blockMock.mockReturnValueOnce(pending.promise);
    render(UserActions, { props: { user: targetUser }, global });
    await fireEvent.click(screen.getByTestId("admin-user-block-btn"));
    await fireEvent.click(screen.getByTestId("admin-block-user-confirm-btn"));
    await fireEvent.click(screen.getByTestId("admin-block-user-cancel-btn"));
    const opener = screen.getByTestId("admin-user-block-btn");
    opener.focus();
    pending.resolve({ error: { code: "USER_EDIT_OUT_OF_SCOPE", message: "You do not have permission to edit this user." } });
    await flushPromises();
    expect(errorMessageMock).toHaveBeenCalledWith("Vous n'avez pas les permissions pour modifier cet utilisateur");
    expect(opener).toHaveFocus();
  });

  it("rend l’impersonation disponible après refus sans perdre le focus ni doubler la demande", async () => {
    const pending = deferred<void>();
    impersonateMock.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error("Refus serveur"));
    render(UserActions, { props: { user: targetUser }, global });
    const button = screen.getByTestId("admin-user-impersonate-btn");
    button.focus();
    await fireEvent.click(button);
    await fireEvent.click(button);
    expect(impersonateMock).toHaveBeenCalledOnce();
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    pending.resolve();
    await flushPromises();
    await fireEvent.click(button);
    await flushPromises();
    expect(errorMessageMock).toHaveBeenCalledWith("Impossible d'impersonner cet utilisateur");
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-disabled", "false");
    expect(button).toHaveAttribute("aria-busy", "false");
  });

  it("demande confirmation après la saisie et garde l'édition si l'enregistrement confirmé est refusé", async () => {
    hasPermissionsMock.mockReturnValue(true);
    vi.mocked(window.confirm).mockReturnValueOnce(false).mockReturnValueOnce(true);
    updateUserMock.mockResolvedValue({
      response: { ok: false },
      error: { code: "USER_EDIT_OUT_OF_SCOPE", message: "You do not have permission to edit this user." },
    });
    render(UserActions, {
      props: { user: targetUser },
      global: { ...global, stubs: { ...global.stubs, DsfrRadioButtonSet: false } },
    });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    await fireEvent.click(screen.getByRole("radio", { name: /Écriture totale/ }));
    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));
    expect(updateUserMock).not.toHaveBeenCalled();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining(targetUser.email));
    expect(screen.getByRole("radio", { name: /Écriture totale/ })).toBeChecked();

    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("user-edit-error")).toHaveTextContent("Vous n'avez pas les permissions pour modifier cet utilisateur"),
    );
    expect(updateUserMock).toHaveBeenCalledOnce();
    expect(updateUserMock).toHaveBeenCalledWith({
      path: { id: targetUser.id },
      body: expect.objectContaining({ role: Roles.CONTRIBUTOR }),
    });
    expect(screen.getByTestId("admin-edit-user-modal")).toContainElement(screen.getByTestId("user-edit-error"));
    expect(screen.getByRole("radio", { name: /Écriture totale/ })).toBeChecked();
  });

  it("confirme la synchronisation MAIA directe et empêche un second envoi pendant l'attente", async () => {
    hasPermissionsMock.mockReturnValue(true);
    vi.mocked(window.confirm).mockReturnValueOnce(false).mockReturnValueOnce(true);
    const request = deferred<{ response: { ok: true }; data: typeof targetUser }>();
    syncDirectMock.mockReturnValue(request.promise);
    render(UserActions, { props: { user: targetUser }, global });
    const button = screen.getByTestId("admin-user-sync-maia-btn");
    await fireEvent.click(button);
    expect(syncDirectMock).not.toHaveBeenCalled();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("synchronisation de l'organisation"));
    await fireEvent.click(button);
    expect(syncDirectMock).toHaveBeenCalledWith({ path: { id: targetUser.id } });
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute("aria-disabled", "true");
    await fireEvent.click(button);
    expect(syncDirectMock).toHaveBeenCalledOnce();
    expect(window.confirm).toHaveBeenCalledTimes(2);
    request.resolve({ response: { ok: true }, data: targetUser });
    await flushPromises();
    expect(button).toHaveAttribute("aria-disabled", "false");
  });

  it.each([
    { isBlocked: false, visibleLabel: "Bloquer", name: "Bloquer l’accès de cet utilisateur" },
    { isBlocked: true, visibleLabel: "Rétablir", name: "Rétablir l’accès de cet utilisateur" },
  ])("reprend le texte visible $visibleLabel dans le nom de la confirmation", async ({ isBlocked, visibleLabel, name }) => {
    hasPermissionsMock.mockReturnValue(true);
    render(UserActions, { props: { user: { ...targetUser, isBlocked } }, global });
    await fireEvent.click(screen.getByTestId("admin-user-block-btn"));
    const confirm = screen.getByTestId("admin-block-user-confirm-btn");
    expect(confirm).toHaveTextContent(visibleLabel);
    expect(confirm).toHaveAccessibleName(name);
  });

  it.each<{ role: Roles; inherited: string[] }>([
    { role: Roles.VISITOR, inherited: [] },
    { role: Roles.READER, inherited: ["Voir les données MDIT"] },
    { role: Roles.CONTRIBUTOR, inherited: ["Voir les données MDIT", "Créer une application", "Créer un signalement global"] },
    {
      role: Roles.ADMIN,
      inherited: [
        "Voir les données MDIT",
        "Créer une application",
        "Créer un signalement global",
        "Exporter les données",
        "Consulter les technologies",
      ],
    },
  ])("coche et grise les capacités héritées du rôle $role", async ({ role, inherited }) => {
    hasPermissionsMock.mockReturnValue(true);
    render(UserActions, {
      props: { user: { ...targetUser, role } },
      global: { ...global, stubs: { ...global.stubs, DsfrCheckboxSet: false } },
    });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    for (const label of [
      "Voir les données MDIT",
      "Créer une application",
      "Créer un signalement global",
      "Exporter les données",
      "Consulter les technologies",
      "Accéder aux fonctionnalités bêta",
      "Gérer les campagnes de mise en qualité",
      "Gérer les campagnes dette IT",
    ]) {
      const checkbox = screen.getByRole("checkbox", { name: new RegExp(label) });
      if (inherited.includes(label)) {
        expect(checkbox).toBeChecked();
        expect(checkbox).toBeDisabled();
      } else {
        expect(checkbox).not.toBeChecked();
        if (role !== Roles.VISITOR || label !== "Consulter les technologies") expect(checkbox).toBeEnabled();
      }
    }
  });

  it("permet d'attribuer explicitement la consultation des technologies à un lecteur", async () => {
    hasPermissionsMock.mockReturnValue(true);
    const reader = { ...targetUser, role: Roles.READER };
    updateUserMock.mockResolvedValue({ data: { ...reader, additionalPermissions: [Permission.TECHNOLOGY_LIST] } });
    render(UserActions, {
      props: { user: reader },
      global: { ...global, stubs: { ...global.stubs, DsfrCheckboxSet: false, DsfrRadioButtonSet: false } },
    });

    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    const capability = screen.getByRole("checkbox", { name: /Consulter les technologies/ });
    expect(capability).not.toBeChecked();
    expect(capability).toBeEnabled();
    await fireEvent.click(capability);
    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));

    await waitFor(() =>
      expect(updateUserMock).toHaveBeenCalledWith({
        path: { id: reader.id },
        body: { role: Roles.READER, organizationId: null, scopeOrganizationId: null, additionalPermissions: [Permission.TECHNOLOGY_LIST] },
      }),
    );
  });

  it.each([null, "MI/DNUM"])("affiche l'accès hérité d'un administrateur (%s) sans enregistrer de délégation", async (scope) => {
    hasPermissionsMock.mockReturnValue(true);
    const admin = {
      ...targetUser,
      role: Roles.ADMIN,
      scopeOrganizationId: scope,
      scopeOrganization: scope ? createOrganization(scope) : null,
    };
    updateUserMock.mockResolvedValue({ data: admin });
    render(UserActions, {
      props: { user: admin },
      global: { ...global, stubs: { ...global.stubs, DsfrCheckboxSet: false } },
    });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    const capability = screen.getByRole("checkbox", { name: /Consulter les technologies/ });
    expect(capability).toBeDisabled();
    expect(capability).toBeChecked();
    expect(screen.getAllByText("Accès inclus dans le rôle Administrateur, dans son périmètre.")).toHaveLength(5);

    await fireEvent.click(screen.getByRole("checkbox", { name: "Gérer les campagnes de mise en qualité" }));
    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));
    expect(updateUserMock).toHaveBeenCalledWith({
      path: { id: admin.id },
      body: {
        role: Roles.ADMIN,
        organizationId: null,
        scopeOrganizationId: scope,
        additionalPermissions: [Permission.QUALITY_CAMPAIGN_MANAGE],
      },
    });
  });

  it.each([Roles.ADMIN, Roles.CONTRIBUTOR])(
    "ne crée pas de délégation lors d'un passage par le rôle Administrateur vers %s",
    async (role) => {
      hasPermissionsMock.mockReturnValue(true);
      const reader = { ...targetUser, role: Roles.READER };
      updateUserMock.mockResolvedValue({ data: { ...reader, role } });
      render(UserActions, {
        props: { user: reader },
        global: { ...global, stubs: { ...global.stubs, DsfrCheckboxSet: false, DsfrRadioButtonSet: false } },
      });
      await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
      await fireEvent.click(screen.getByRole("radio", { name: /Administrateur/ }));
      expect(screen.getByRole("checkbox", { name: /Consulter les technologies/ })).toBeChecked();

      if (role === Roles.CONTRIBUTOR) {
        await fireEvent.click(screen.getByRole("radio", { name: /Écriture totale/ }));
        expect(screen.getByRole("checkbox", { name: /Consulter les technologies/ })).not.toBeChecked();
        expect(screen.getByRole("checkbox", { name: /Consulter les technologies/ })).toBeEnabled();
      }

      await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));
      expect(updateUserMock).toHaveBeenCalledWith({
        path: { id: reader.id },
        body: { role, organizationId: null, scopeOrganizationId: null, additionalPermissions: [] },
      });
    },
  );

  it("conserve la délégation explicite lors d'une rétrogradation et permet son retrait", async () => {
    hasPermissionsMock.mockReturnValue(true);
    const admin = { ...targetUser, role: Roles.ADMIN, additionalPermissions: [Permission.TECHNOLOGY_LIST] };
    updateUserMock.mockResolvedValue({ data: { ...admin, role: Roles.READER, additionalPermissions: [] } });
    render(UserActions, {
      props: { user: admin },
      global: { ...global, stubs: { ...global.stubs, DsfrCheckboxSet: false, DsfrRadioButtonSet: false } },
    });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    await fireEvent.click(screen.getByRole("radio", { name: /Lecture totale/ }));
    const capability = screen.getByRole("checkbox", { name: /Consulter les technologies/ });
    expect(capability).toBeChecked();
    expect(capability).toBeEnabled();
    await fireEvent.click(capability);
    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));
    expect(updateUserMock).toHaveBeenCalledWith({
      path: { id: admin.id },
      body: { role: Roles.READER, organizationId: null, scopeOrganizationId: null, additionalPermissions: [] },
    });
  });

  it("réserve cette capacité aux profils de lecture, écriture et administration", async () => {
    hasPermissionsMock.mockReturnValue(true);
    render(UserActions, {
      props: { user: targetUser },
      global: { ...global, stubs: { ...global.stubs, DsfrCheckboxSet: false, DsfrRadioButtonSet: false } },
    });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    expect(screen.getByRole("checkbox", { name: /Consulter les technologies/ })).toBeDisabled();
    expect(screen.getByText(/Disponible pour les niveaux Lecture totale, Écriture totale et Administrateur/)).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("radio", { name: /Lecture totale/ }));
    expect(screen.getByRole("checkbox", { name: /Consulter les technologies/ })).toBeEnabled();
  });

  it("refait la recherche MAIA à la réouverture après un refus HTTP", async () => {
    hasPermissionsMock.mockReturnValue(true);
    syncOrganizationMock
      .mockResolvedValueOnce({ response: { ok: false, status: 503 }, error: { message: "MAIA indisponible" } })
      .mockResolvedValueOnce(maiaResponse("MININT/ORGANISATION-RETROUVÉE"));
    render(UserActions, { props: { user: targetUser }, global });

    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    await waitFor(() => expect(screen.queryByText(/Récupération de la suggestion MAIA/)).not.toBeInTheDocument());
    const errorText = screen.getByText(/Impossible de récupérer la suggestion MAIA/).textContent;
    const retryButton = screen.queryByRole("button", { name: "Réessayer la recherche MAIA" });
    await fireEvent.click(screen.getByRole("button", { name: "Annuler la modification" }));
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));

    await waitFor(() => expect(syncOrganizationMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("MININT/ORGANISATION-RETROUVÉE")).toBeInTheDocument();
    expect(errorText).toMatch(/MAIA/);
    expect(retryButton).not.toBeNull();
    expect(screen.queryByText(/Impossible de récupérer la suggestion MAIA/)).not.toBeInTheDocument();
    expect(screen.getByTestId("user-edit-error")).toBeEmptyDOMElement();
  });

  it.each([
    ["MININT/ORGANISATION-MAIA", "VALIDÉE"],
    ["MININT/AUTRE-ORGANISATION", "NON VALIDÉE"],
  ])("affiche l'organisation proposée par MAIA avec le badge %s → %s", async (currentOrganization, badge) => {
    hasPermissionsMock.mockReturnValue(true);
    syncOrganizationMock.mockResolvedValue(maiaResponse("MININT/ORGANISATION-MAIA"));
    render(UserActions, { props: { user: createTargetUser(currentOrganization) }, global });

    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));

    expect(await screen.findByText("Organisation MAIA :")).toBeInTheDocument();
    expect(screen.getByText("MININT/ORGANISATION-MAIA")).toBeInTheDocument();
    expect(screen.getByTestId("user-org-not-validated-badge")).toHaveTextContent(new RegExp(`^${badge}$`));
    expect(screen.queryByText(/Impossible de récupérer la suggestion MAIA/)).not.toBeInTheDocument();
    expect(screen.getByTestId("user-edit-error")).toBeEmptyDOMElement();
  });

  it("signale une erreur réseau et permet de relancer la recherche MAIA dans la même fenêtre", async () => {
    hasPermissionsMock.mockReturnValue(true);
    syncOrganizationMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(maiaResponse("MININT/APRÈS-RELANCE"));
    render(UserActions, { props: { user: targetUser }, global });

    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    expect(await screen.findByText(/Impossible de récupérer la suggestion MAIA/)).toHaveAttribute("role", "alert");
    expect(screen.queryByTestId("user-org-not-validated-badge")).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Réessayer la recherche MAIA" }));

    expect(await screen.findByText("MININT/APRÈS-RELANCE")).toBeInTheDocument();
    expect(syncOrganizationMock).toHaveBeenCalledTimes(2);
    expect(syncOrganizationMock).toHaveBeenLastCalledWith({ path: { email: targetUser.email } });
    expect(screen.queryByText(/Impossible de récupérer la suggestion MAIA/)).not.toBeInTheDocument();
    expect(screen.getByTestId("user-edit-error")).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: "Réessayer la recherche MAIA" })).not.toBeInTheDocument();
  });

  it("explique l'absence d'organisation lorsque MAIA répond sans chemin", async () => {
    hasPermissionsMock.mockReturnValue(true);
    syncOrganizationMock.mockResolvedValue(maiaResponse(null));
    render(UserActions, { props: { user: targetUser }, global });

    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));

    expect(await screen.findByText(/aucune organisation.*MAIA|MAIA.*aucune organisation/i)).toBeInTheDocument();
    expect(screen.queryByTestId("user-org-not-validated-badge")).not.toBeInTheDocument();
    expect(screen.queryByText(/Impossible de récupérer la suggestion MAIA/)).not.toBeInTheDocument();
    expect(screen.getByTestId("user-edit-error")).toBeEmptyDOMElement();
  });

  it("actualise aussi une suggestion MAIA réussie à chaque réouverture", async () => {
    hasPermissionsMock.mockReturnValue(true);
    syncOrganizationMock
      .mockResolvedValueOnce(maiaResponse("MININT/ANCIENNE-ORGANISATION"))
      .mockResolvedValueOnce(maiaResponse("MININT/NOUVELLE-ORGANISATION"));
    render(UserActions, { props: { user: targetUser }, global });

    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    expect(await screen.findByText("MININT/ANCIENNE-ORGANISATION")).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "Annuler la modification" }));
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));

    expect(await screen.findByText("MININT/NOUVELLE-ORGANISATION")).toBeInTheDocument();
    expect(screen.queryByText("MININT/ANCIENNE-ORGANISATION")).not.toBeInTheDocument();
    expect(syncOrganizationMock).toHaveBeenCalledTimes(2);
  });

  it("ignore les réponses des fenêtres précédentes pendant et après la recherche courante", async () => {
    hasPermissionsMock.mockReturnValue(true);
    const first = deferred<ReturnType<typeof maiaResponse>>();
    const second = deferred<ReturnType<typeof maiaResponse>>();
    const current = deferred<ReturnType<typeof maiaResponse>>();
    syncOrganizationMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(current.promise);
    const { rerender } = render(UserActions, { props: { user: targetUser }, global });

    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    await fireEvent.click(screen.getByRole("button", { name: "Annuler la modification" }));
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    await fireEvent.click(screen.getByRole("button", { name: "Annuler la modification" }));
    const nextUser = { ...targetUser, id: "next-user", email: "next@example.gouv.fr" };
    await rerender({ user: nextUser });
    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    expect(syncOrganizationMock).toHaveBeenLastCalledWith({ path: { email: nextUser.email } });

    first.resolve(maiaResponse("MININT/RÉPONSE-ANCIENNE-1"));
    await flushPromises();

    expect(screen.getByText(/Récupération de la suggestion MAIA/)).toBeInTheDocument();
    expect(screen.queryByText("MININT/RÉPONSE-ANCIENNE-1")).not.toBeInTheDocument();

    current.resolve(maiaResponse("MININT/ORGANISATION-ACTUELLE"));
    expect(await screen.findByText("MININT/ORGANISATION-ACTUELLE")).toBeInTheDocument();
    second.resolve(maiaResponse("MININT/RÉPONSE-ANCIENNE-2"));
    await flushPromises();

    expect(screen.getByText("MININT/ORGANISATION-ACTUELLE")).toBeInTheDocument();
    expect(screen.queryByText("MININT/RÉPONSE-ANCIENNE-2")).not.toBeInTheDocument();
    expect(screen.queryByText(/Récupération de la suggestion MAIA/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Impossible de récupérer la suggestion MAIA/)).not.toBeInTheDocument();
    expect(screen.getByTestId("user-edit-error")).toBeEmptyDOMElement();
  });

  it("disables user edition without the administration permission", async () => {
    hasPermissionsMock.mockReturnValue(false);

    render(UserActions, {
      props: { user: targetUser },
      global,
    });

    const editButton = screen.getByTestId("admin-user-edit-btn");
    expect(editButton).toBeDisabled();

    await fireEvent.click(editButton);

    expect(screen.queryByTestId("admin-edit-user-modal")).not.toBeInTheDocument();
    expect(syncOrganizationMock).not.toHaveBeenCalled();
    expect(hasPermissionsMock).toHaveBeenCalledWith([Permission.ADMIN_PANEL_MANAGE]);
  });

  it("désactive la modification quand la permission du panneau est déléguée à un non-administrateur", () => {
    hasPermissionsMock.mockReturnValue(true);
    currentUserMock.user.role = Roles.CONTRIBUTOR;
    render(UserActions, { props: { user: targetUser }, global });
    expect(screen.getByTestId("admin-user-edit-btn")).toBeDisabled();
  });

  it("allows a global administrator to edit any user", async () => {
    hasPermissionsMock.mockReturnValue(true);

    render(UserActions, {
      props: { user: createTargetUser("/HORS-PERIMETRE") },
      global,
    });

    const editButton = screen.getByTestId("admin-user-edit-btn");
    expect(editButton).toBeEnabled();

    await fireEvent.click(editButton);

    await waitFor(() => expect(screen.getByTestId("admin-edit-user-modal")).toBeInTheDocument());
    expect(syncOrganizationMock).toHaveBeenCalledWith({
      path: { email: targetUser.email },
    });
  });

  it("allows a scoped administrator to edit a user within their scope", async () => {
    hasPermissionsMock.mockReturnValue(true);
    currentUserMock.user.scopeOrganization = createOrganization("/MININT/DTNUM");

    render(UserActions, {
      props: { user: createTargetUser("/MININT/DTNUM/SDAN") },
      global,
    });

    const editButton = screen.getByTestId("admin-user-edit-btn");
    expect(editButton).toBeEnabled();

    await fireEvent.click(editButton);

    await waitFor(() => expect(screen.getByTestId("admin-edit-user-modal")).toBeInTheDocument());
  });

  it("blocks a scoped administrator from editing a user outside their scope", async () => {
    hasPermissionsMock.mockReturnValue(true);
    currentUserMock.user.scopeOrganization = createOrganization("/MININT/DTNUM");

    render(UserActions, {
      props: { user: createTargetUser("/MININT/DGPN") },
      global,
    });

    const editButton = screen.getByTestId("admin-user-edit-btn");
    expect(editButton).toBeDisabled();

    await fireEvent.click(editButton);

    expect(screen.queryByTestId("admin-edit-user-modal")).not.toBeInTheDocument();
    expect(syncOrganizationMock).not.toHaveBeenCalled();
  });

  it("blocks the access of a user after confirmation", async () => {
    hasPermissionsMock.mockReturnValue(true);
    blockMock.mockResolvedValue({
      error: undefined,
      data: { ...targetUser, isBlocked: true },
    });

    render(UserActions, {
      props: { user: targetUser },
      global,
    });

    await fireEvent.click(screen.getByTestId("admin-user-block-btn"));
    await waitFor(() => expect(screen.getByTestId("admin-block-user-modal")).toBeInTheDocument());

    await fireEvent.click(screen.getByTestId("admin-block-user-confirm-btn"));

    await waitFor(() => expect(blockMock).toHaveBeenCalledWith({ path: { id: targetUser.id } }));
  });

  it("does not show the block button for the requestor's own account", () => {
    hasPermissionsMock.mockReturnValue(true);
    currentUserMock.user.id = targetUser.id;

    render(UserActions, {
      props: { user: targetUser },
      global,
    });

    expect(screen.queryByTestId("admin-user-block-btn")).not.toBeInTheDocument();
    currentUserMock.user.id = "current-user";
  });

  it("refreshes the current user's session after editing one's own account (#2608)", async () => {
    hasPermissionsMock.mockReturnValue(true);
    currentUserMock.user.id = targetUser.id;
    updateUserMock.mockResolvedValue({
      error: undefined,
      data: { ...targetUser, additionalPermissions: [Permission.QUALITY_CAMPAIGN_MANAGE] },
    });

    render(UserActions, {
      props: { user: targetUser },
      global,
    });

    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    await waitFor(() => expect(screen.getByTestId("admin-edit-user-modal")).toBeInTheDocument());

    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));

    await waitFor(() => expect(updateUserMock).toHaveBeenCalled());
    expect(fetchUserMock).toHaveBeenCalled();
  });

  it("does not refresh the session when editing a different user", async () => {
    hasPermissionsMock.mockReturnValue(true);
    updateUserMock.mockResolvedValue({
      error: undefined,
      data: targetUser,
    });

    render(UserActions, {
      props: { user: targetUser },
      global,
    });

    await fireEvent.click(screen.getByTestId("admin-user-edit-btn"));
    await waitFor(() => expect(screen.getByTestId("admin-edit-user-modal")).toBeInTheDocument());

    await fireEvent.click(screen.getByTestId("admin-save-perms-btn"));

    await waitFor(() => expect(updateUserMock).toHaveBeenCalled());
    expect(fetchUserMock).not.toHaveBeenCalled();
  });

  it("shows the impersonate button to a global administrator for any user", () => {
    hasPermissionsMock.mockReturnValue(true);

    render(UserActions, {
      props: { user: createTargetUser("/HORS-PERIMETRE") },
      global,
    });

    expect(screen.getByTestId("admin-user-impersonate-btn")).toBeInTheDocument();
  });

  it("shows the impersonate button to a scoped administrator within their scope", () => {
    hasPermissionsMock.mockReturnValue(true);
    currentUserMock.user.scopeOrganization = createOrganization("/MININT/DTNUM");

    render(UserActions, {
      props: { user: createTargetUser("/MININT/DTNUM/SDAN") },
      global,
    });

    expect(screen.getByTestId("admin-user-impersonate-btn")).toBeInTheDocument();
  });

  it("hides the impersonate button from a scoped administrator outside their scope", () => {
    hasPermissionsMock.mockReturnValue(true);
    currentUserMock.user.scopeOrganization = createOrganization("/MININT/DTNUM");

    render(UserActions, {
      props: { user: createTargetUser("/MININT/DGPN") },
      global,
    });

    expect(screen.queryByTestId("admin-user-impersonate-btn")).not.toBeInTheDocument();
  });
  it("rétablit l’accès après confirmation du déblocage", async () => {
    hasPermissionsMock.mockReturnValue(true);
    unblockMock.mockResolvedValueOnce({ data: targetUser });
    const wrapper = render(UserActions, { props: { user: { ...targetUser, isBlocked: true } }, global });
    await fireEvent.click(screen.getByTestId("admin-user-block-btn"));
    expect(screen.getByTestId("user-unblock-confirm-text")).toHaveTextContent(targetUser.email);
    await fireEvent.click(screen.getByTestId("admin-block-user-confirm-btn"));
    await flushPromises();
    expect(unblockMock).toHaveBeenCalledExactlyOnceWith({ path: { id: targetUser.id } });
    expect(wrapper.emitted().userUpdated).toEqual([[targetUser]]);
    expect(screen.queryByTestId("admin-block-user-modal")).not.toBeInTheDocument();
  });

  it("refuse un clic tardif sur Bloquer si la ligne change pour le compte courant", async () => {
    hasPermissionsMock.mockReturnValue(true);
    const user = reactive({ ...targetUser });
    render(UserActions, { props: { user }, global });
    const block = screen.getByTestId("admin-user-block-btn");
    user.id = currentUserMock.user.id;
    block.click();
    await flushPromises();
    expect(screen.queryByTestId("admin-user-block-btn")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-block-user-modal")).not.toBeInTheDocument();
  });

  it.each([true, false])("signale le rejet du blocage au bon endroit, fenêtre fermée = %s", async (closed) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    hasPermissionsMock.mockReturnValue(true);
    const pending = Promise.withResolvers<never>();
    blockMock.mockReturnValueOnce(pending.promise);
    render(UserActions, { props: { user: targetUser }, global });
    await fireEvent.click(screen.getByTestId("admin-user-block-btn"));
    await fireEvent.click(screen.getByTestId("admin-block-user-confirm-btn"));
    if (closed) await fireEvent.click(screen.getByTestId("admin-block-user-cancel-btn"));
    pending.reject(new Error("réseau"));
    await flushPromises();
    if (closed) {
      expect(errorMessageMock).toHaveBeenCalledExactlyOnceWith("Une erreur est survenue");
      expect(screen.queryByTestId("user-block-error")).not.toBeInTheDocument();
    } else {
      expect(screen.getByTestId("user-block-error")).toHaveTextContent("Vous pouvez réessayer");
      expect(errorMessageMock).not.toHaveBeenCalled();
    }
  });

  it("permet de relancer MAIA après un échec HTTP puis réseau", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    hasPermissionsMock.mockReturnValue(true);
    syncDirectMock.mockResolvedValueOnce({ response: { ok: false, status: 500 } }).mockRejectedValueOnce(new Error("réseau"));
    const wrapper = render(UserActions, { props: { user: targetUser }, global });
    const sync = screen.getByTestId("admin-user-sync-maia-btn");
    for (let i = 1; i <= 2; i++) {
      await fireEvent.click(sync);
      await flushPromises();
      expect(errorMessageMock).toHaveBeenNthCalledWith(i, "Erreur lors de la synchronisation MAIA");
      expect(sync).toHaveAttribute("aria-busy", "false");
    }
    expect(wrapper.emitted().userUpdated).toBeUndefined();
  });

  it("ignore les commandes émises à la fermeture de l’édition et le rejet tardif de MAIA", async () => {
    hasPermissionsMock.mockReturnValue(true);
    const pending = Promise.withResolvers<never>();
    const suggestion = maiaResponse("/MI/SG");
    suggestion.data.organizationId = null;
    syncOrganizationMock.mockRejectedValueOnce(new Error("réseau")).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(suggestion);
    render(UserActions, { props: { user: targetUser }, global });
    const open = screen.getByTestId("admin-user-edit-btn");
    await fireEvent.click(open);
    await flushPromises();
    const retry = screen.getByRole("button", { name: "Réessayer la recherche MAIA" });
    const save = screen.getByTestId("admin-save-perms-btn");
    screen.getByTestId("admin-cancel-btn").click();
    retry.click();
    save.click();
    await flushPromises();
    expect(updateUserMock).not.toHaveBeenCalled();
    expect(syncOrganizationMock).toHaveBeenCalledTimes(1);
    await fireEvent.click(open);
    await fireEvent.click(screen.getByTestId("admin-cancel-btn"));
    await fireEvent.click(open);
    pending.reject(new Error("erreur tardive"));
    await flushPromises();
    expect(screen.getByTestId("user-maia-suggestion")).toHaveTextContent("/MI/SG");
    expect(screen.getByTestId("user-org-not-validated-badge")).toHaveTextContent(/^VALIDÉE$/);
  });

  it("préserve les deux organisations après une erreur et remet le focus sur le bouton d’édition imbriqué", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    hasPermissionsMock.mockReturnValue(true);
    updateUserMock.mockRejectedValueOnce(new Error("réseau")).mockResolvedValueOnce({ data: targetUser });
    const stubs = {
      ...global.stubs,
      DsfrButton: {
        ...global.stubs.DsfrButton,
        inheritAttrs: false,
        template: '<span><button v-bind="$attrs" @click="$emit(\'click\')">{{label}}</button></span>',
      },
      DsfrModal: { props: ["opened"], template: '<section v-show="opened"><slot/><slot name="footer"/></section>' },
      OrganizationSearchSelect: {
        props: ["modelValue"],
        emits: ["update:modelValue"],
        template: '<input :value="modelValue" @input="$emit(\'update:modelValue\',$event.target.value)"/>',
      },
    };
    render(UserActions, { props: { user: { ...targetUser, role: Roles.READER } }, global: { stubs } });
    const open = screen.getByTestId("admin-user-edit-btn");
    await fireEvent.click(open);
    const org = screen.getByTestId("user-organization-search");
    const scope = screen.getByTestId("user-organization-search-scope");
    await fireEvent.update(org, "org-1");
    await fireEvent.update(scope, "org-2");
    const submit = screen.getByTestId("admin-save-perms-btn");
    await fireEvent.click(submit);
    await flushPromises();
    expect(screen.getByTestId("user-edit-error")).toHaveTextContent("Une erreur est survenue lors de la mise à jour");
    expect(org).toHaveValue("org-1");
    expect(scope).toHaveValue("org-2");
    await fireEvent.click(submit);
    await flushPromises();
    expect(updateUserMock).toHaveBeenLastCalledWith({
      path: { id: targetUser.id },
      body: { role: Roles.READER, organizationId: "org-1", scopeOrganizationId: "org-2", additionalPermissions: [] },
    });
    expect(open).toHaveFocus();
  });
});
