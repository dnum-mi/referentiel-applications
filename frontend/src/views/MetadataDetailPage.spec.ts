import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import MetadataDetailPage from "./MetadataDetailPage.vue";

const { find, route, push } = vi.hoisted(() => ({
  find: vi.fn(),
  route: { params: { id: "event" }, query: { from: "/historique?page=2" } },
  push: vi.fn(),
}));
vi.mock("@/api/index", () => ({ default: { metadatasControllerFindOne: find } }));
vi.mock("vue-router", () => ({ useRoute: () => route, useRouter: () => ({ push }) }));

function openDetail() {
  return mount(MetadataDetailPage, {
    global: {
      stubs: {
        DsfrButton: { template: "<button/>" },
        DsfrTag: { props: ["label"], template: "<span>{{label}}</span>" },
        RouterLink: RouterLinkStub,
        AppLoader: true,
      },
    },
  });
}

const response = { ok: true };
const metadata = { id: "event", createdAt: "2026-03-14T12:00:00Z", action: "update" };
enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.resetAllMocks();
  route.params.id = "event";
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it("charge le détail, affiche le contexte de la modification puis revient à la page d'origine", async () => {
  const description = [
    "Édition de la fiche",
    'Ancienne(s) valeur(s): {"tags":["ancien","historique"],"population":null}',
    'Nouvelle(s) valeur(s): {"acteurs":[{"name":"Gestion"},{"name":"Support"}],"statut":{"libelle":"validé"},"nombre":3}',
    "  ",
    "Modification **validée**",
    "Nouvelle(s) valeur(s): {incomplet}",
  ].join("\n");
  find.mockResolvedValueOnce({
    response,
    data: {
      ...metadata,
      applicationId: "app-1",
      application: { label: "Paie" },
      createdBy: { email: "editeur@example.org" },
      impersonator: { email: "admin@example.org" },
      description,
    },
  });
  const wrapper = openDetail();
  await wrapper.vm.$nextTick();
  expect(wrapper.find('[data-testid="metadata-loader"]').exists()).toBe(true);
  await flushPromises();
  expect(find).toHaveBeenCalledExactlyOnceWith({ path: { id: "event" } });
  expect(wrapper.find('[data-testid="metadata-loader"]').exists()).toBe(false);
  expect(wrapper.getComponent(RouterLinkStub).props("to")).toEqual({ name: "application", params: { id: "app-1" } });
  expect(wrapper.get('[data-testid="metadata-application-link"]').text()).toBe("Paie");
  expect(wrapper.get('[data-testid="metadata-type"]').text()).toBe("Modification");
  expect(wrapper.get('[data-testid="metadata-date"]').text()).toContain("14/03/2026");
  expect(wrapper.get('[data-testid="metadata-author"]').text().replace(/\s+/g, " ")).toContain(
    "editeur@example.org (via admin@example.org)",
  );
  const detail = wrapper.get('[data-testid="metadata-description"]');
  expect(detail.get("p").text()).toBe("Édition de la fiche");
  expect(detail.get("strong").text()).toBe("validée");
  expect(detail.findAll(".detail-line").map((line) => line.text())).toEqual([
    "Ancienne(s) valeur(s):",
    "• tags: ancien, historique",
    "• population: null",
    "Nouvelle(s) valeur(s):",
    "• acteurs: Gestion, Support",
    '• statut: {"libelle":"validé"}',
    "• nombre: 3",
    "Modification validée",
    "Nouvelle(s) valeur(s): {incomplet}",
  ]);
  await wrapper.get('[data-testid="back-button"]').trigger("click");
  expect(push).toHaveBeenCalledExactlyOnceWith(route.query.from);
});

it.each([
  { applicationId: null, label: "-" },
  { applicationId: "absente", label: "Application inconnue" },
])("présente les données partielles d'une application $applicationId", async ({ applicationId, label }) => {
  find.mockResolvedValueOnce({ response, data: { ...metadata, applicationId } });
  const wrapper = openDetail();
  await flushPromises();
  expect(wrapper.get('[data-testid="metadata-author"]').text()).toBe("Inconnu");
  expect(wrapper.get('[data-testid="metadata-application"]').text()).toBe(label);
  expect(wrapper.find(".description-details").exists()).toBe(false);
});

it("n'interroge pas le serveur sans identifiant", async () => {
  route.params.id = "";
  const wrapper = openDetail();
  await flushPromises();
  expect(find).not.toHaveBeenCalled();
  expect(wrapper.get('[role="alert"]').text()).toContain("manquant");
});

it.each([
  { error: "réseau", message: "Erreur lors de la récupération", result: null },
  { error: "serveur", message: "Erreur lors de la récupération", result: { response: { ok: false, status: 500 } } },
  { error: "vide", message: "Métadonnée non trouvée", result: { response } },
])("affiche l'échec $error au lieu de laisser le chargement actif", async ({ result, message }) => {
  if (result) find.mockResolvedValueOnce(result);
  else find.mockRejectedValueOnce(new Error("réseau"));
  const wrapper = openDetail();
  await flushPromises();
  expect(wrapper.find('[data-testid="metadata-loader"]').exists()).toBe(false);
  expect(wrapper.get('[role="alert"]').text()).toContain(message);
});
