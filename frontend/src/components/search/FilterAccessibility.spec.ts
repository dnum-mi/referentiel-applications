import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { DsfrCheckbox, DsfrCheckboxSet, DsfrSelect, DsfrInput } from "@gouvminint/vue-dsfr";
import type { Filters } from "@/composables/use-application-search";
import { complianceFilterCriteria, complianceFilterTooltips } from "@/constants/dictionary";
import ActorFilter from "./ActorFilter.vue";
import ApplicationFilter from "./ApplicationFilter.vue";
import CampaignFilter from "./CampaignFilter.vue";
import ComplianceFilter from "./ComplianceFilter.vue";
import DataFilter from "./DataFilter.vue";
import HostingFilter from "./HostingFilter.vue";
import PriorityRestartFilter from "./PriorityRestartFilter.vue";
import QualityFilter from "./QualityFilter.vue";
import RelationFilter from "./RelationFilter.vue";
import StatusFilter from "./StatusFilter.vue";
import SuggestionsInput from "../SuggestionsInput.vue";
import TagSearchSelect from "../common/TagSearchSelect.vue";

const filters = ref<Partial<Filters>>({ tag: [], iqGte: 0, iqLte: 100 });
const setFilter = vi.fn((patch: Partial<Filters>) => Object.assign(filters.value, patch));
vi.mock("@/composables/use-application-search", () => ({ useApplicationSearch: () => ({ filters, setFilter }) }));
vi.mock("@/stores/actorTypeStore", () => ({
  useActorTypeStore: () => ({
    actorTypes: [
      { id: "2", label: "Produit", code: "MOA" },
      { id: "1", label: "Équipe", code: "MOE" },
    ],
    fetchAll: vi.fn(),
  }),
}));
vi.mock("@/stores/organizationStore", () => ({
  useOrganizationStore: () => ({ find: vi.fn().mockResolvedValue([{ id: "1", path: "Région / Ouest" }]) }),
}));
vi.mock("@/stores/hostingStore", () => ({
  useHostingStore: () => ({
    getAllHostingOptions: vi.fn().mockResolvedValue([
      { provider: "Zone 10", site: "Est" },
      { provider: "Zone 2", site: "Ouest" },
      { provider: "Zone 2", site: "Ouest" },
    ]),
  }),
}));
vi.mock("@/composables/use-mdit-campaigns", () => ({
  useMditCampaigns: () => ({ campaigns: ref([{ year: 2026, label: "Campagne 2026" }, { year: 2025 }]), loadActiveCampaigns: vi.fn() }),
}));
vi.mock("@/api/index", () => ({ default: {} }));
enableAutoUnmount(afterEach);

beforeEach(() => {
  filters.value = { tag: [], iqGte: 0, iqLte: 100 };
  setFilter.mockClear();
});

describe("Aides et champs de filtres", () => {
  it.each([
    { label: "Acteurs", component: ActorFilter },
    { label: "Application", component: ApplicationFilter },
    { label: "Campagne", component: CampaignFilter },
    { label: "Conformité", component: ComplianceFilter },
    { label: "Données", component: DataFilter },
    { label: "Hébergement", component: HostingFilter },
    { label: "Priorité", component: PriorityRestartFilter },
    { label: "Qualité", component: QualityFilter },
    { label: "Relations", component: RelationFilter },
    { label: "Statuts", component: StatusFilter },
  ])("nomme les aides de $label et conserve leur description DSFR", async ({ component }) => {
    const wrapper = mount(component, { attachTo: document.body, global: { stubs: { SuggestionsInput: true } } });
    await flushPromises();
    const helpButtons = wrapper.findAll(".fr-btn--tooltip");
    expect(helpButtons.length).toBeGreaterThan(0);
    for (const help of helpButtons) {
      expect(help.element).toHaveAccessibleName(/Afficher l’aide sur/);
      expect(help.element).toHaveAccessibleDescription();
      expect(help.element.closest("label, legend")).toBeNull();
      expect(help.attributes("type")).toBe("button");
    }
  });

  it("conserve le lien entre le champ de recherche et son aide, et la mise à jour du filtre", async () => {
    const wrapper = mount(ApplicationFilter, { attachTo: document.body });
    const input = wrapper.get('[data-testid="application-filter-label"]');
    expect(input.element).toHaveAccessibleName("Nom de l’application");
    expect(input.element).toHaveAccessibleDescription("Recherche les applications dont le nom contient le texte saisi.");
    await input.setValue("Exemple");
    expect(setFilter).toHaveBeenCalledWith({ search: "Exemple", page: 0 });
  });

  it("conserve les noms natifs des bornes IQ et leur comportement de correction", async () => {
    const wrapper = mount(QualityFilter);
    const min = wrapper.get('[data-testid="quality-filter-min"]');
    const max = wrapper.get('[data-testid="quality-filter-max"]');
    expect(min.element).toHaveAccessibleName("IQ minimum");
    expect(max.element).toHaveAccessibleName("IQ maximum");
    await min.setValue(40);
    await max.setValue(30);
    expect(setFilter).toHaveBeenLastCalledWith({ iqGte: 30, iqLte: 30, page: 0 });
  });

  it.each([
    {
      component: StatusFilter,
      selector: 'input[name="status-option-none"]',
      name: "Sans statut",
      description: "Affiche uniquement les applications sans statut renseigné.",
    },
    {
      component: HostingFilter,
      selector: 'input[name="hosting-missing-checkbox"]',
      name: "Sans hébergement",
      description: "Affiche uniquement les applications sans hébergement renseigné.",
    },
  ])("limite le nom de la case $name à son intitulé et conserve l’aide", async ({ component, selector, name, description }) => {
    const wrapper = mount(component, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.get(selector).element).toHaveAccessibleName(name);
    expect(wrapper.get(selector).element).toHaveAccessibleDescription(description);
  });

  it("nomme le groupe de conformité sans doubler le titre de l’accordéon et conserve les aides individuelles", () => {
    const wrapper = mount(ComplianceFilter, { attachTo: document.body });
    const group = wrapper.get("fieldset");
    expect(group.element).toHaveAccessibleName("Critères de conformité");
    expect(group.get("legend").classes()).toContain("fr-sr-only");
    expect(group.element).not.toHaveAttribute("aria-describedby");
    expect(group.findAll(".fr-btn--tooltip")).toHaveLength(complianceFilterCriteria.length);
    for (const criterion of complianceFilterCriteria) {
      const select = group.get(`[data-testid="compliance-option-${criterion}"]`);
      expect(select.element).toHaveAccessibleDescription(complianceFilterTooltips[criterion]);
    }
  });

  it.each([
    { component: QualityFilter, name: "Indice de qualité" },
    { component: StatusFilter, name: "Statut de l'application" },
    { component: PriorityRestartFilter, name: "Priorité de redémarrage" },
    { component: TagSearchSelect, name: "Tags" },
  ])("limite le nom du groupe $name à son intitulé", async ({ component, name }) => {
    const wrapper = mount(component, { attachTo: document.body, props: { tooltipContent: "Aide à la recherche" } });
    await flushPromises();
    const fieldset = wrapper.findAll("fieldset").find((group) => group.find("legend").text() === name);
    if (!fieldset) throw new Error(`Groupe de filtres introuvable : ${name}`);
    expect(fieldset.element).toHaveAccessibleName(name);
    const help = fieldset.get(".fr-btn--tooltip");
    expect(fieldset.attributes("aria-describedby")?.split(/\s+/)).toContain(help.attributes("aria-describedby"));
    expect(fieldset.element).toHaveAccessibleDescription(/.+/);
    for (const help of wrapper.findAll(".fr-btn--tooltip")) expect(help.element.closest("label, legend")).toBeNull();
  });

  it("sépare le bouton d’aide du nom des champs à suggestions", () => {
    const wrapper = mount(SuggestionsInput, {
      attachTo: document.body,
      props: { label: "Direction métier", placeholder: "Rechercher", tooltipContent: "Recherche les directions métier." },
    });
    const input = wrapper.get('[role="combobox"]');
    expect(input.element).toHaveAccessibleName("Direction métier");
    expect(input.element).toHaveAccessibleDescription(/Recherche les directions métier\./);
    expect(wrapper.get(".fr-btn--tooltip").element.closest("label")).toBeNull();
  });

  it("conserve l’aide d’une case à cocher lorsque DSFR ajoute une erreur", () => {
    const wrapper = mount(
      {
        components: { DsfrCheckbox },
        template:
          '<div><span id="checkbox-help">Aide du filtre.</span><DsfrCheckbox label="Filtre" aria-describedby="checkbox-help" error-message="Erreur du filtre." /></div>',
      },
      { attachTo: document.body },
    );
    expect(wrapper.get('input[type="checkbox"]').element).toHaveAccessibleName("Filtre");
    expect(wrapper.get('input[type="checkbox"]').element).toHaveAccessibleDescription("Aide du filtre. Erreur du filtre.");
  });
});

describe("Modifications des critères de recherche", () => {
  it("trie les fournisseurs, élimine les doublons et restreint les sites selon le fournisseur", async () => {
    const wrapper = mount(HostingFilter);
    await flushPromises();
    const selects = wrapper.findAllComponents(DsfrSelect);
    const provider = selects[0];
    const site = selects[2];
    expect(
      provider
        .findAll("option")
        .map((item) => item.element.value)
        .filter(Boolean),
    ).toEqual(["Zone 2", "Zone 10"]);
    provider.vm.$emit("update:modelValue", "Zone 2");
    await flushPromises();
    expect(
      site
        .findAll("option")
        .map((item) => item.element.value)
        .filter(Boolean),
    ).toEqual(["Ouest"]);
    expect(filters.value.hostingProvider).toBe("Zone 2");
    provider.vm.$emit("update:modelValue", null);
    expect(filters.value.hostingProvider).toBeUndefined();
    const checkbox = wrapper.getComponent(DsfrCheckbox);
    checkbox.vm.$emit("update:modelValue", [true]);
    await flushPromises();
    expect(checkbox.props("modelValue")).toEqual([true]);
    checkbox.vm.$emit("update:modelValue", []);
    expect(filters.value.missingHosting).toBeUndefined();
  });

  it("synchronise le code acteur, les absences de MOA ou MOE et les suggestions", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = mount(ActorFilter);
      const select = wrapper.getComponent(DsfrSelect);
      expect(
        select
          .findAll("option")
          .map((item) => item.element.value)
          .filter(Boolean)
          .slice(0, 2),
      ).toEqual(["1", "2"]);
      for (const value of ["1", "missingMoa", "missingMoe", ""]) {
        select.vm.$emit("update:modelValue", value);
        await flushPromises();
        expect(select.props("modelValue")).toBe(value);
        expect(filters.value).toMatchObject({
          actorType: value === "1" ? "MOE" : undefined,
          missingMoa: value === "missingMoa" ? true : undefined,
          missingMoe: value === "missingMoe" ? true : undefined,
          page: 0,
        });
      }
      filters.value.actorType = "autre";
      await flushPromises();
      expect(select.props("modelValue")).toBe("");
      setFilter.mockClear();
      select.vm.$emit("update:modelValue", "inconnu");
      expect(setFilter).not.toHaveBeenCalled();
      const [email, organization] = wrapper.findAllComponents(DsfrInput);
      email.vm.$emit("update:modelValue", "contact@example.test");
      organization.vm.$emit("update:modelValue", "Ouest");
      expect(filters.value).toMatchObject({ actorEmail: "contact@example.test", organization: "Ouest" });
      await vi.advanceTimersByTimeAsync(350);
      await flushPromises();
      expect(wrapper.get("datalist option").text()).toBe("Région / Ouest");
      email.vm.$emit("update:modelValue", "");
      organization.vm.$emit("update:modelValue", "");
      expect(filters.value.actorEmail).toBeUndefined();
      expect(filters.value.organization).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("déplace un critère de conformité entre les trois groupes exclusifs et le retire", async () => {
    const wrapper = mount(ComplianceFilter);
    const select = wrapper.findAllComponents(DsfrSelect).find((field) => field.find('option[value="unset"]').exists())!;
    for (const state of ["present", "absent", "unset", "all"]) {
      select.vm.$emit("update:modelValue", state);
      await flushPromises();
      expect(select.props("modelValue")).toBe(state);
      const groups = [filters.value.compliancePresent__in, filters.value.complianceAbsent__in, filters.value.complianceUnset__in];
      expect(groups.map((group) => group?.length ?? 0)).toEqual(["present", "absent", "unset"].map((key) => Number(key === state)));
      expect(filters.value.page).toBe(0);
    }
  });

  it("borne l’IQ, refuse les valeurs invalides et rétablit les extrêmes lors de l’effacement", async () => {
    const wrapper = mount(QualityFilter);
    const [min, max] = wrapper.findAllComponents(DsfrInput);
    for (const input of [min, max]) input.vm.$emit("update:modelValue", "abc");
    expect(setFilter).not.toHaveBeenCalled();
    min.vm.$emit("update:modelValue", "105");
    expect(filters.value.iqGte).toBe(100);
    max.vm.$emit("update:modelValue", "-1");
    expect(filters.value).toMatchObject({ iqGte: 0, iqLte: 0 });
    min.vm.$emit("update:modelValue", null);
    max.vm.$emit("update:modelValue", undefined);
    expect(filters.value).toMatchObject({ iqGte: 0, iqLte: 100 });
    const checkbox = wrapper.getComponent(DsfrCheckbox);
    checkbox.vm.$emit("update:modelValue", [true]);
    await flushPromises();
    expect(checkbox.props("modelValue")).toEqual([true]);
    checkbox.vm.$emit("update:modelValue", []);
    expect(filters.value.iq__isNull).toBe(false);
  });

  it("réinitialise la page en changeant de millésime et garde le choix pour une entrée invalide", async () => {
    const wrapper = mount(CampaignFilter);
    const select = wrapper.getComponent(DsfrSelect);
    expect(select.props("options")?.[1]).toEqual({ text: "2025", value: "2025" });
    select.vm.$emit("update:modelValue", "2025");
    await flushPromises();
    expect(select.props("modelValue")).toBe("2025");
    select.vm.$emit("update:modelValue", "abc");
    expect(filters.value).toMatchObject({ millesime: 2025, page: 0 });
    expect(setFilter).toHaveBeenCalledTimes(1);
  });

  it("met à jour les tags, les liens et la source de données", async () => {
    const apps = mount(ApplicationFilter);
    apps.getComponent(TagSearchSelect).vm.$emit("update:tags", ["interne"]);
    await apps.get('[data-testid="application-filter-link"]').setValue("dossier");
    const data = mount(DataFilter);
    await data.get("input").setValue("source");
    expect(filters.value).toMatchObject({ tag: ["interne"], link: "dossier", dataSourceName: "source", page: 0 });
  });

  it.each([
    { component: StatusFilter, key: "currentStatus__in" },
    { component: PriorityRestartFilter, key: "priorityRestart" },
  ] as const)("synchronise le groupe et la case $key", async ({ component, key }) => {
    const wrapper = mount(component);
    const group = wrapper.getComponent(DsfrCheckboxSet);
    const checkbox = group.getComponent(DsfrCheckbox);
    const value = checkbox.props("value");
    checkbox.vm.$emit("update:modelValue", [value]);
    await flushPromises();
    expect(filters.value[key]).toEqual([value]);
    group.vm.$emit("update:modelValue", []);
    expect(filters.value[key] ?? []).toHaveLength(0);
  });
});

it("rétablit les bornes par défaut et remonte le maximum au nouveau minimum", async () => {
  filters.value = {};
  const wrapper = mount(QualityFilter);
  expect(wrapper.get("#quality-filter-summary").text()).toContain("entre 0% et 100%");
  const [min, max] = wrapper.findAllComponents(DsfrInput);
  max.vm.$emit("update:modelValue", 40);
  min.vm.$emit("update:modelValue", 55);
  expect(filters.value).toMatchObject({ iqGte: 55, iqLte: 55 });
});
