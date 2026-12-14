import { enableAutoUnmount, mount } from "@vue/test-utils";
import type { DataApplicationDto } from "@/client/types.gen";
import DataApplicationModal from "./DataApplicationModal.vue";

const { findDescriptions, createApplicationData, createFamily, addErrorMessage } = vi.hoisted(() => ({
  findDescriptions: vi.fn(),
  createApplicationData: vi.fn(),
  createFamily: vi.fn(),
  addErrorMessage: vi.fn(),
}));

const dataApi = vi.hoisted(() => ({
  tagsControllerFindAll: vi.fn(),
  applicationControllerSearch: vi.fn(),
  dataCatalogControllerCreateDescription: vi.fn(),
  dataCatalogControllerUpdateDescription: vi.fn(),
  dataCatalogControllerUpdateApplicationData: vi.fn(),
  dataSensibilityControllerFindAll: vi.fn(),
  dataFamilyControllerFindAll: vi.fn(),
}));
const ok = { response: { ok: true } };
const failed = { response: { ok: false } };
const source = { id: "source", label: "Sources" };
const tag = { id: "tag", name: "Adresses", createdAt: "2026-03-16" };
const sensibility = { id: "public", label: "Public", color: "#123456" };

vi.mock("@/api/index", () => ({
  default: {
    dataCatalogControllerFindAllDescriptions: findDescriptions,
    dataCatalogControllerCreateApplicationData: createApplicationData,
    ...dataApi,
    dataFamilyControllerCreate: createFamily,
  },
}));
vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => ({ addErrorMessage, addSuccessMessage: vi.fn() }),
}));

const description = { id: "description-1", name: "Adresse", families: [{ id: "family-1", path: "Identité" }] };
enableAutoUnmount(afterEach);

async function renderModal(initialItem?: DataApplicationDto, errorMessage = "") {
  const wrapper = mount(DataApplicationModal, {
    attachTo: document.body,
    props: { applicationId: "app-1", initialItem, errorMessage },
    global: {
      stubs: {
        DsfrModal: { template: '<div role="dialog"><button class="fr-btn--close">Fermer</button><slot /></div>' },
        AccessibleAutocomplete: true,
      },
    },
  });
  await vi.advanceTimersByTimeAsync(0);
  return wrapper;
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const mock of Object.values(dataApi)) mock.mockReset();
  dataApi.dataSensibilityControllerFindAll.mockResolvedValue({ data: { results: [sensibility] } });
  dataApi.dataFamilyControllerFindAll.mockResolvedValue({ data: { results: [...description.families, { id: "autre", path: "Métier" }] } });
  dataApi.dataCatalogControllerUpdateDescription.mockResolvedValue(ok);
  dataApi.dataCatalogControllerUpdateApplicationData.mockResolvedValue(ok);
  dataApi.dataCatalogControllerCreateDescription.mockResolvedValue({ ...ok, data: description });
  dataApi.tagsControllerFindAll.mockResolvedValue({ data: { results: [tag] } });
  dataApi.applicationControllerSearch.mockResolvedValue({ data: { results: [source] } });
  findDescriptions.mockReset();
  createApplicationData.mockReset().mockResolvedValue({ response: { ok: true } });
  createFamily.mockReset();
  addErrorMessage.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("DataApplicationModal — recherche de descriptions", () => {
  it("nomme la recherche, les aides et relie l'erreur au champ réellement ciblé", async () => {
    const wrapper = await renderModal();
    const input = wrapper.get('[data-testid="data-description-search-input"]');
    expect(input.element).toHaveAccessibleName(/Donnée d'application \(obligatoire\)/);
    expect(input.element).toBeRequired();
    expect(input.element).toHaveAttribute("aria-describedby", "data-description-search-tooltip-desc");
    for (const tooltip of wrapper.findAll(".fr-btn--tooltip")) expect(tooltip.element).toHaveAccessibleName();

    await wrapper.get("form").trigger("submit");
    await vi.advanceTimersByTimeAsync(0);
    expect(input.element).toHaveFocus();
    expect(input.element).toHaveAttribute("aria-invalid", "true");
    expect(input.element).toHaveAttribute("aria-describedby", "data-description-search-tooltip-desc data-description-search-error");
    expect(wrapper.get("#data-description-search-error").text()).toContain("Veuillez sélectionner une donnée existante");
    expect(createApplicationData).not.toHaveBeenCalled();
  });

  it("affiche les erreurs de nom et de famille, avec focus, sans perdre la saisie", async () => {
    const wrapper = await renderModal();
    await wrapper.get('[data-testid="data-application-create-description-toggle"]').trigger("click");
    const name = wrapper.get('[data-testid="new-description-name-input"]');
    expect(name.element).toHaveAccessibleName(/Nom de la donnée \(obligatoire\)/);
    expect(name.element).toHaveFocus();
    await name.setValue("   ");
    await wrapper.get("form").trigger("submit");
    await vi.advanceTimersByTimeAsync(0);
    expect(name.element).toHaveFocus();
    expect(name.element).toHaveAttribute("aria-invalid", "true");
    expect(name.element).toHaveAttribute("aria-describedby", "new-description-name-tooltip-desc new-description-name-error");
    expect(wrapper.get("#new-description-name-error").text()).toBe("Veuillez renseigner un nom.");

    await name.setValue("Adresse postale");
    await wrapper.get('[data-testid="new-description-create-family-toggle"]').trigger("click");
    const family = wrapper.get('[data-testid="new-family-path-input"]');
    expect(family.element).toHaveFocus();
    await wrapper.get('[data-testid="new-family-add-btn"]').trigger("click");
    expect(family.element).toHaveFocus();
    expect(family.element).toHaveAttribute("aria-invalid", "true");
    expect(family.element).toHaveAttribute("aria-describedby", "new-family-path-error");
    expect(wrapper.get("#new-family-path-error").text()).toBe("Veuillez renseigner un chemin de famille.");
    expect(name.element).toHaveValue("Adresse postale");
    expect(createFamily).not.toHaveBeenCalled();
    expect(dataApi.dataCatalogControllerCreateDescription).not.toHaveBeenCalled();
    expect(createApplicationData).not.toHaveBeenCalled();
  });

  it("garde un nom pendant l'enregistrement", async () => {
    findDescriptions.mockResolvedValue({ data: [description] });
    createApplicationData.mockReturnValue(new Promise(() => {}));
    const wrapper = await renderModal();
    await wrapper.get('[data-testid="data-description-search-input"]').setValue("Adresse (Identité)");
    await vi.advanceTimersByTimeAsync(300);
    await wrapper.get("form").trigger("submit");
    await vi.advanceTimersByTimeAsync(0);
    expect(wrapper.get('[data-testid="data-application-submit-btn"]').element).toHaveAccessibleName("Rattacher");
    expect(wrapper.get('[data-testid="data-application-submit-btn"]').element).toBeDisabled();
  });

  it("conserve la sélection nom + famille sans la rechercher à nouveau", async () => {
    findDescriptions.mockResolvedValue({ data: [description] });
    const wrapper = await renderModal();
    const input = wrapper.get('[data-testid="data-description-search-input"]');
    await input.setValue("Adr");
    await vi.advanceTimersByTimeAsync(300);
    await input.setValue("Adresse (Identité)");
    await vi.advanceTimersByTimeAsync(300);

    expect(findDescriptions).toHaveBeenCalledTimes(1);
    expect(wrapper.get('[data-testid="data-description-option-description-1"]').text()).toBe("Adresse (Identité)");
    await wrapper.get("form").trigger("submit");
    await vi.advanceTimersByTimeAsync(0);
    expect(createApplicationData).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({ dataDescriptionId: "description-1" }),
      }),
    );
    expect(wrapper.emitted("dataCreated")).toHaveLength(1);
    wrapper.unmount();
  });

  it("ne restaure pas la liste après effacement pendant une requête", async () => {
    let resolve!: (value: { data: (typeof description)[] }) => void;
    findDescriptions.mockImplementation(
      () =>
        new Promise((res) => {
          resolve = res;
        }),
    );
    const wrapper = await renderModal();
    const input = wrapper.get('[data-testid="data-description-search-input"]');
    await input.setValue("Adr");
    await vi.advanceTimersByTimeAsync(300);
    await input.setValue("");
    resolve({ data: [description] });
    await vi.advanceTimersByTimeAsync(300);

    expect(wrapper.findAll("#dataDescriptionsList option")).toHaveLength(0);
    expect(findDescriptions).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it("garde le brouillon et le focus après un refus API, avec un seul appel et une alerte locale", async () => {
    findDescriptions.mockResolvedValue({ data: [description] });
    let resolve!: (value: { response: { ok: false } }) => void;
    createApplicationData.mockReturnValue(new Promise((release) => (resolve = release)));
    const wrapper = await renderModal();
    const descriptionInput = wrapper.get('[data-testid="data-description-search-input"]');
    await descriptionInput.setValue("Adresse (Identité)");
    await vi.advanceTimersByTimeAsync(300);
    const submit = wrapper.get<HTMLButtonElement>('[data-testid="data-application-submit-btn"]');
    submit.element.focus();
    const submission = wrapper.get("form").trigger("submit");
    // jsdom garde le focus sur disabled ; reproduire le blur avant le rendu.
    submit.element.blur();
    await submission;
    await wrapper.get("form").trigger("submit");
    await vi.advanceTimersByTimeAsync(0);
    expect(createApplicationData).toHaveBeenCalledTimes(1);
    expect(wrapper.get(".fr-btn--close").element).toHaveFocus();
    resolve({ response: { ok: false } });
    await vi.advanceTimersByTimeAsync(0);
    expect(wrapper.get('[data-testid="data-application-submit-error"]').element).toHaveAttribute("role", "alert");
    expect(wrapper.get('[data-testid="data-application-submit-error"]').text()).toContain("enregistrement de la donnée");
    expect(descriptionInput.element).toHaveValue("Adresse (Identité)");
    expect(submit.element).toHaveFocus();
    expect(addErrorMessage).not.toHaveBeenCalled();
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  it("respecte le focus choisi dans un champ pendant l'attente", async () => {
    findDescriptions.mockResolvedValue({ data: [description] });
    let resolve!: (value: { response: { ok: false } }) => void;
    createApplicationData.mockReturnValue(new Promise((release) => (resolve = release)));
    const wrapper = await renderModal();
    await wrapper.get('[data-testid="data-description-search-input"]').setValue("Adresse (Identité)");
    await vi.advanceTimersByTimeAsync(300);
    wrapper.get<HTMLButtonElement>('[data-testid="data-application-submit-btn"]').element.focus();
    await wrapper.get("form").trigger("submit");
    const example = wrapper.get<HTMLInputElement>('[data-testid="data-application-example-input"]');
    example.element.focus();
    resolve({ response: { ok: false } });
    await vi.advanceTimersByTimeAsync(0);
    expect(example.element).toHaveFocus();
  });

  it("garde une annonce globale après fermeture, sans reprendre le focus", async () => {
    findDescriptions.mockResolvedValue({ data: [description] });
    let resolve!: (value: { response: { ok: false } }) => void;
    createApplicationData.mockReturnValue(new Promise((release) => (resolve = release)));
    const wrapper = await renderModal();
    await wrapper.get('[data-testid="data-description-search-input"]').setValue("Adresse (Identité)");
    await vi.advanceTimersByTimeAsync(300);
    wrapper.get<HTMLButtonElement>('[data-testid="data-application-submit-btn"]').element.focus();
    await wrapper.get("form").trigger("submit");
    await wrapper.get('[data-testid="data-application-cancel-btn"]').trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
    wrapper.unmount();
    const destination = document.createElement("button");
    document.body.append(destination);
    destination.focus();
    resolve({ response: { ok: false } });
    await vi.advanceTimersByTimeAsync(0);
    expect(addErrorMessage).toHaveBeenCalledWith("Une erreur est survenue lors de l'enregistrement de la donnée.");
    expect(destination).toHaveFocus();
    destination.remove();
  });
});

describe("Catalogue et usages associés", () => {
  type Modal = Awaited<ReturnType<typeof renderModal>>;
  const entry: DataApplicationDto = {
    id: "d1",
    applicationId: "app-1",
    dataDescriptionId: description.id,
    dataDescription: { id: description.id, name: "Adresse" },
  };
  const details: DataApplicationDto = {
    ...entry,
    dataDescription: {
      ...description,
      description: "Description",
      officialUrl: "https://example.fr",
      tags: [tag],
      applicationsSource: [source],
    },
    sensibility,
    example: "Exemple",
    openDataStatus: "EXPOSED",
    isReference: true,
    businessUsage: "Usage",
    documentationUrl: ["https://example.fr/doc"],
    volumetry: 7,
    monthlyVolumetry: 0,
    updateFrequency: "DAILY",
    conservation: "Deux ans",
  };
  const field = (wrapper: Modal, id: string) => wrapper.get(`[data-testid="${id}"]`);
  const update = async (wrapper: Modal, id: string, value: string) => {
    const target = field(wrapper, id);
    await (target.find("select").exists() ? target.get("select") : target).setValue(value);
  };
  const click = (wrapper: Modal, id: string) => field(wrapper, id).trigger("click");
  async function submit(wrapper: Modal) {
    await wrapper.get("form").trigger("submit");
    await vi.advanceTimersByTimeAsync(0);
  }
  function autocomplete(wrapper: Modal, name: string) {
    return wrapper
      .findAllComponents({ name: "AccessibleAutocomplete" })
      .find((control) => control.attributes("data-testid") === `new-description-${name}-search`)!
      .props();
  }

  it("préserve le nom, les familles, les tags et les applications sources sélectionnés lors de la création", async () => {
    const wrapper = await renderModal();
    await click(wrapper, "data-application-create-description-toggle");
    await update(wrapper, "new-description-name-input", "  Adresse  ");
    await update(wrapper, "new-description-description-input", "Description");
    await update(wrapper, "new-description-official-url-input", "https://example.fr");
    for (const [name, list, query, option, label] of [
      ["family", "families", "IDEN", description.families[0], "Identité"],
      ["tag", "tags", " Adr ", tag, "Adresses"],
      ["application-source", "applications-source", " Sou ", source, "Sources"],
    ] as const) {
      const control = autocomplete(wrapper, name);
      expect(await control.search(query)).toEqual([option]);
      expect(control.displayLabel(option)).toBe(label);
      expect(control.displayLabel(null)).toBe("");
      control.onChange(null);
      control.onChange(option);
      control.onChange(option);
      await vi.advanceTimersByTimeAsync(0);
      const selected = field(wrapper, "new-description-" + list);
      expect(selected.findAll("li")).toHaveLength(1);
      expect(selected.text()).toContain(label);
      if (name === "family") expect(await control.search(query)).toEqual([]);
      await selected.get("button").trigger("click");
      expect(wrapper.find(`[data-testid="new-description-${list}"]`).exists()).toBe(false);
      control.onChange(option);
    }
    expect(dataApi.tagsControllerFindAll).toHaveBeenCalledWith({ query: { name: "Adr", page: 0, pageSize: 10 } });
    expect(dataApi.applicationControllerSearch).toHaveBeenCalledWith({ query: { search: "Sou", pageSize: 10 } });
    for (const [id, value] of [
      ["sensibility-select", "public"],
      ["open-data-select", "EXPOSED"],
      ["update-frequency-select", "DAILY"],
      ["business-usage-input", "Usage"],
      ["example-input", "Exemple"],
      ["conservation-input", "Deux ans"],
      ["volumetry-input", "7"],
      ["monthly-volumetry-input", "0"],
      ["documentation-input", " https://example.fr/doc \n \nhttps://example.fr/plus "],
    ] as const)
      await update(wrapper, "data-application-" + id, value);
    await wrapper.get('input[type="checkbox"]').setValue(true);
    await submit(wrapper);
    expect(dataApi.dataCatalogControllerCreateDescription).toHaveBeenCalledWith({
      body: {
        name: "Adresse",
        description: "Description",
        officialUrl: "https://example.fr",
        familyIds: ["family-1"],
        tagIds: ["tag"],
        applicationSourceIds: ["source"],
      },
    });
    expect(createApplicationData).toHaveBeenCalledWith({
      path: { applicationId: "app-1" },
      body: {
        dataDescriptionId: description.id,
        sensibilityId: "public",
        example: "Exemple",
        openDataStatus: "EXPOSED",
        isReference: true,
        businessUsage: "Usage",
        documentationUrl: ["https://example.fr/doc", "https://example.fr/plus"],
        volumetry: 7,
        monthlyVolumetry: 0,
        updateFrequency: "DAILY",
        conservation: "Deux ans",
      },
    });
    expect(wrapper.emitted("dataCreated")).toEqual([[]]);
    expect(wrapper.emitted("close")).toEqual([[]]);
  });

  it("ajoute une famille après correction et remet le focus sur la commande", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    createFamily
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(ok)
      .mockResolvedValueOnce({ ...ok, data: { id: "f", path: "Noms" } });
    const wrapper = await renderModal();
    await click(wrapper, "data-application-create-description-toggle");
    await click(wrapper, "new-description-create-family-toggle");
    await update(wrapper, "new-family-path-input", " Noms ");
    for (let attempt = 0; attempt < 2; attempt++) {
      await click(wrapper, "new-family-add-btn");
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.get("#new-family-path-error").text()).toContain("Erreur lors de la création");
      expect(field(wrapper, "new-family-path-input").element).toHaveFocus();
    }
    await click(wrapper, "new-family-add-btn");
    await vi.advanceTimersByTimeAsync(0);
    expect(createFamily).toHaveBeenLastCalledWith({ body: { path: "Noms" } });
    expect(field(wrapper, "new-description-families").text()).toContain("Noms");
    expect(field(wrapper, "new-description-create-family-toggle").element).toHaveFocus();
    await click(wrapper, "new-description-create-family-toggle");
    await click(wrapper, "new-family-cancel-btn");
    expect(wrapper.find('[data-testid="new-family-path-input"]').exists()).toBe(false);
    await click(wrapper, "data-application-cancel-new-description");
    expect(field(wrapper, "data-description-search-input").element).toHaveFocus();
  });

  it("édite les champs de la description sans rechercher de nouveau la donnée", async () => {
    const wrapper = await renderModal(details, "Message du parent");
    expect(field(wrapper, "data-application-submit-error").text()).toContain("Message du parent");
    expect(field(wrapper, "data-description-search-input").element).toHaveValue("Adresse (Identité)");
    expect(field(wrapper, "new-description-description-input").element).toHaveValue("Description");
    await vi.advanceTimersByTimeAsync(300);
    expect(findDescriptions).not.toHaveBeenCalled();
    await update(wrapper, "new-description-name-input", "Nom corrigé");
    await submit(wrapper);
    expect(dataApi.dataCatalogControllerUpdateDescription).toHaveBeenCalledWith({
      path: { id: description.id },
      body: {
        name: "Nom corrigé",
        description: "Description",
        officialUrl: "https://example.fr",
        familyIds: ["family-1"],
        tagIds: ["tag"],
        applicationSourceIds: ["source"],
      },
    });
    expect(dataApi.dataCatalogControllerUpdateApplicationData).toHaveBeenCalledWith({
      path: { applicationId: "app-1", dataApplicationId: "d1" },
      body: expect.objectContaining({ isReference: true, volumetry: 7, monthlyVolumetry: 0, documentationUrl: ["https://example.fr/doc"] }),
    });
    expect(details.dataDescription.name).toBe("Adresse");
    expect(wrapper.emitted("dataUpdated")).toEqual([[]]);
  });

  it("bloque une modification au premier échec et conserve la saisie après un refus du rattachement", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    dataApi.dataCatalogControllerUpdateDescription.mockResolvedValueOnce(failed);
    dataApi.dataCatalogControllerUpdateApplicationData.mockResolvedValueOnce(failed);
    const wrapper = await renderModal(entry);
    await update(wrapper, "new-description-name-input", "");
    await submit(wrapper);
    expect(field(wrapper, "new-description-name-input").element).toHaveFocus();
    expect(dataApi.dataCatalogControllerUpdateDescription).not.toHaveBeenCalled();
    await update(wrapper, "new-description-name-input", "Corrigé");
    await submit(wrapper);
    expect(dataApi.dataCatalogControllerUpdateApplicationData).not.toHaveBeenCalled();
    await submit(wrapper);
    expect(wrapper.emitted("close")).toBeUndefined();
    expect(field(wrapper, "new-description-name-input").element).toHaveValue("Corrigé");
    expect(field(wrapper, "data-application-submit-error").text()).toContain("enregistrement de la donnée");
  });

  it.each([ok, failed])("ne rattache pas une description sans réponse exploitable", async (response) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    dataApi.dataCatalogControllerCreateDescription.mockResolvedValueOnce(response);
    const wrapper = await renderModal();
    await click(wrapper, "data-application-create-description-toggle");
    await update(wrapper, "new-description-name-input", "Nom");
    await submit(wrapper);
    expect(createApplicationData).not.toHaveBeenCalled();
    expect(field(wrapper, "data-application-submit-error").text()).toContain("enregistrement de la donnée");
  });

  it("présente des propositions vides si les listes de choix n’ont pas de résultats", async () => {
    dataApi.dataFamilyControllerFindAll.mockResolvedValueOnce({});
    dataApi.dataSensibilityControllerFindAll.mockResolvedValueOnce({});
    dataApi.tagsControllerFindAll.mockResolvedValueOnce({});
    dataApi.applicationControllerSearch.mockResolvedValueOnce({});
    findDescriptions.mockResolvedValueOnce({});
    const wrapper = await renderModal();
    await update(wrapper, "data-description-search-input", "introuvable");
    await vi.advanceTimersByTimeAsync(300);
    expect(field(wrapper, "data-descriptions-list").findAll("option")).toHaveLength(0);
    await click(wrapper, "data-application-create-description-toggle");
    for (const name of ["family", "tag", "application-source"]) expect(await autocomplete(wrapper, name).search("absente")).toEqual([]);
  });

  it("attend le chargement des options et signale un rejet sans rattacher", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let reject!: (error: Error) => void;
    dataApi.dataFamilyControllerFindAll.mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    const wrapper = await renderModal();
    expect(field(wrapper, "data-application-options-loading").element).toBeVisible();
    await submit(wrapper);
    expect(createApplicationData).not.toHaveBeenCalled();
    reject(new Error("réseau"));
    await vi.advanceTimersByTimeAsync(0);
    expect(addErrorMessage).toHaveBeenCalledWith(expect.stringContaining("chargement des options"));
    expect(field(wrapper, "data-description-search-input").element).toBeVisible();
  });
});

it("omet une volumétrie non numérique et conserve une valeur mensuelle nulle", async () => {
  const initialItem: DataApplicationDto = {
    id: "usage",
    dataDescriptionId: description.id,
    applicationId: "app-1",
    dataDescription: description,
    volumetry: 3,
    monthlyVolumetry: 0,
  };
  const wrapper = await renderModal(initialItem);
  const input = wrapper
    .findAllComponents({ name: "DsfrInput" })
    .find((control) => control.find('[data-testid="data-application-volumetry-input"]').exists())!;
  input.vm.$emit("update:modelValue", Number.NaN);
  await wrapper.get("form").trigger("submit");
  await vi.advanceTimersByTimeAsync(0);
  expect(dataApi.dataCatalogControllerUpdateApplicationData).toHaveBeenCalledWith({
    path: { applicationId: "app-1", dataApplicationId: "usage" },
    body: expect.objectContaining({ volumetry: undefined, monthlyVolumetry: 0 }),
  });
});
