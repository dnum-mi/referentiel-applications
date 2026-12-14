import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { ref } from "vue";
import { Roles, type ContactAdminDto } from "@/client/types.gen";
import UserInfoTab from "./UserInfoTab.vue";

afterEach(() => cleanup());

const contactAdminMock = vi.fn();

vi.mock("@/api/index", () => ({
  default: { userControllerGetMyContactAdmin: (...args: unknown[]) => contactAdminMock(...args) },
}));

const role = ref<Roles>(Roles.READER);
const scopeOrganization = ref<{ path: string } | null>(null);
const fetchUser = vi.fn().mockResolvedValue(undefined);
const emailNotificationsEnabled = ref<boolean | undefined>(false);
const currentUser = ref("user-1");
const auth = ref<{ downgraded: boolean; level: string }>();
const organization = ref<{ path: string } | null>({ path: "MI/DNUM" });
const updateEmailPreferences = vi.fn();

vi.mock("@/stores/userStore", () => ({
  useUserStore: () => ({
    get user() {
      return {
        id: currentUser.value,
        email: "agent@interieur.gouv.fr",
        emailNotificationsEnabled: emailNotificationsEnabled.value,
        organization: organization.value,
        scopeOrganization: scopeOrganization.value,
      };
    },
    // Getter : un vrai store Pinia déroule ses refs, un objet simple exposerait le ComputedRef.
    get userRole() {
      return role.value;
    },
    get authLevel() {
      return auth.value;
    },
    get isAuthDowngraded() {
      return auth.value?.downgraded;
    },
    fetchUser,
    updateEmailPreferences,
  }),
}));

const renderTab = () => render(UserInfoTab, { global: { stubs: { UserPermissions: true } } });

const localAdmin: ContactAdminDto = { email: "admin.local@interieur.gouv.fr", source: "local" };

describe("UserInfoTab — administrateur à contacter", () => {
  beforeEach(() => {
    currentUser.value = "user-1";
    auth.value = undefined;
    organization.value = { path: "MI/DNUM" };
    role.value = Roles.READER;
    scopeOrganization.value = null;
    fetchUser.mockClear();
    contactAdminMock.mockReset().mockResolvedValue({ data: localAdmin });
    emailNotificationsEnabled.value = false;
    updateEmailPreferences.mockReset().mockImplementation(async (enabled: boolean) => {
      emailNotificationsEnabled.value = enabled;
    });
  });

  it("affiche l'administrateur en lien mailto avec l'origine de la résolution", async () => {
    renderTab();

    const link = await screen.findByTestId("user-profile-contact-admin-link");
    expect(screen.getByRole("rowheader", { name: "Contact de l'administrateur fonctionnel" })).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "mailto:admin.local@interieur.gouv.fr");
    expect(link).toHaveTextContent("admin.local@interieur.gouv.fr");
    expect(screen.getByTestId("user-profile-contact-admin-source")).toHaveTextContent("administrateur de votre périmètre");
  });

  it.each([
    ["global", "administrateur global"],
    ["support", "support"],
  ] as const)("libelle l'origine « %s »", async (source, label) => {
    contactAdminMock.mockResolvedValue({ data: { email: "contact@interieur.gouv.fr", source } });

    renderTab();

    expect(await screen.findByTestId("user-profile-contact-admin-source")).toHaveTextContent(label);
  });

  // Un administrateur global n'a personne au-dessus de lui : pas de ligne, pas même d'appel réseau.
  it("masque la ligne et n'appelle pas l'API pour un administrateur global", async () => {
    role.value = Roles.ADMIN;

    renderTab();

    await waitFor(() => expect(fetchUser).toHaveBeenCalled());
    await screen.findByTestId("user-profile-email");
    expect(screen.queryByTestId("user-profile-contact-admin")).not.toBeInTheDocument();
    expect(contactAdminMock).not.toHaveBeenCalled();
  });

  // Un admin scopé a un administrateur à contacter (le backend l'exclut lui-même de la résolution).
  it("affiche la ligne pour un administrateur scopé", async () => {
    role.value = Roles.ADMIN;
    scopeOrganization.value = { path: "MI/DNUM" };

    renderTab();

    const link = await screen.findByTestId("user-profile-contact-admin-link");
    expect(link).toHaveAttribute("href", "mailto:admin.local@interieur.gouv.fr");
    expect(contactAdminMock).toHaveBeenCalled();
  });

  it("n'empêche pas l'affichage du profil si le chargement échoue", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    contactAdminMock.mockRejectedValue(new Error("réseau"));

    renderTab();

    expect(await screen.findByTestId("user-profile-email")).toHaveTextContent("agent@interieur.gouv.fr");
    await waitFor(() => expect(contactAdminMock).toHaveBeenCalled());
    expect(screen.queryByTestId("user-profile-contact-admin")).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it("associe l'aide visible au véritable champ de notification", () => {
    renderTab();
    const checkbox = screen.getByRole("checkbox", { name: "Recevoir les notifications par email" });
    expect(checkbox).toHaveAccessibleDescription("Lorsque des changements sont apportés à vos applications suivies.");
  });

  it("restitue la préférence enregistrée, son succès et le focus sur le contrôle DSFR", async () => {
    render(UserInfoTab, { global: { stubs: { UserPermissions: true } } });
    const checkbox = screen.getByRole("checkbox", { name: "Recevoir les notifications par email" });
    expect(checkbox).not.toBeChecked();
    await fireEvent.click(checkbox);
    await waitFor(() => expect(updateEmailPreferences).toHaveBeenCalledWith(true));
    await waitFor(() => expect(checkbox).toHaveFocus());
    expect(checkbox).toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent("Vos préférences de notification ont été mises à jour avec succès.");
  });

  it("annonce le refus et restitue la préférence inchangée", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    updateEmailPreferences.mockRejectedValue(new Error("refus"));
    render(UserInfoTab, { global: { stubs: { UserPermissions: true } } });
    const checkbox = screen.getByRole("checkbox", { name: "Recevoir les notifications par email" });
    await fireEvent.click(checkbox);
    await waitFor(() => expect(screen.getByTestId("email-preferences-error")).toHaveAttribute("role", "alert"));
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toHaveFocus();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    consoleError.mockRestore();
  });

  it.each(["succès", "refus"] as const)("préserve le lien rejoint pendant la mise à jour différée (%s)", async (outcome) => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let finish = () => {};
    updateEmailPreferences.mockImplementationOnce(
      (enabled: boolean) =>
        new Promise<void>((resolve, reject) => {
          finish = () => {
            if (outcome === "refus") reject(new Error("refus"));
            else {
              emailNotificationsEnabled.value = enabled;
              resolve();
            }
          };
        }),
    );
    render(UserInfoTab, { global: { stubs: { UserPermissions: true } } });
    const link = await screen.findByTestId("user-profile-contact-admin-link");
    const checkbox = screen.getByRole("checkbox", { name: "Recevoir les notifications par email" });
    checkbox.focus();
    await fireEvent.click(checkbox);
    expect(checkbox).toBeDisabled();
    link.focus();
    finish();
    await waitFor(() => expect(checkbox).not.toBeDisabled());
    expect(link).toHaveFocus();
    expect(checkbox).toHaveProperty("checked", outcome === "succès");
    consoleError.mockRestore();
  });

  it("affiche le niveau effectif de la session et le libellé d’une organisation manquante", async () => {
    organization.value = null;
    auth.value = { level: "strong", downgraded: false };
    renderTab();
    expect(screen.getByText("Non renseignée")).toBeVisible();
    expect(screen.getByTestId("user-profile-auth-level")).toHaveTextContent("Forte");
    auth.value = { level: "weak", downgraded: true };
    expect(await screen.findByTestId("user-profile-auth-level-badge")).toHaveTextContent("Limitée");
  });

  it.each([true, false])("ignore un retour de préférence du compte précédent (échec %s)", async (failure) => {
    const pending = Promise.withResolvers<void>();
    updateEmailPreferences.mockReturnValueOnce(pending.promise);
    renderTab();
    const checkbox = screen.getByRole("checkbox");
    await fireEvent.click(checkbox);
    await fireEvent.change(checkbox);
    expect(updateEmailPreferences).toHaveBeenCalledOnce();
    currentUser.value = "autre";
    emailNotificationsEnabled.value = undefined;
    if (failure) pending.reject(new Error("ancienne session"));
    else pending.resolve();
    await waitFor(() => expect(checkbox).not.toBeDisabled());
    expect(screen.queryByText(/préférences de notification ont été/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Erreur lors de la mise/)).not.toBeInTheDocument();
  });
});
