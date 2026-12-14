import { flushPromises, mount } from "@vue/test-utils";
import PrimeVue from "primevue/config";
import RefAppTable from "./RefAppTable.vue";
import DataTable from "primevue/datatable";
import { primeVueFrenchLocale } from "@/constants/primevue-locale";
import { defineComponent, h, ref } from "vue";

describe("RefAppTable", () => {
  describe("accès clavier à la zone défilante", () => {
    let resize: ResizeObserverCallback;

    beforeEach(() => {
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(callback: ResizeObserverCallback) {
            resize = callback;
          }
          observe = vi.fn();
          unobserve = vi.fn();
          disconnect = vi.fn();
        },
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    it.each(["horizontal", "vertical"])("rend le défilement %s accessible au clavier seulement quand nécessaire", async (axis) => {
      const wrapper = mount(RefAppTable, {
        attachTo: document.body,
        props: {
          items: [{ label: "Portail", status: "En production" }],
          columns: [
            { field: "label", header: "Application", sortable: true },
            { field: "status", header: "Statut" },
          ],
          caption: "Applications du référentiel",
        },
        global: { plugins: [[PrimeVue, { unstyled: true }]] },
      });
      await flushPromises();
      const container = wrapper.get<HTMLElement>('[data-pc-section="tablecontainer"]');
      let overflows = true;
      Object.defineProperties(container.element, {
        clientWidth: { configurable: true, get: () => 240 },
        scrollWidth: { configurable: true, get: () => (overflows && axis === "horizontal" ? 600 : 240) },
        clientHeight: { configurable: true, get: () => 80 },
        scrollHeight: { configurable: true, get: () => (overflows && axis === "vertical" ? 200 : 80) },
      });
      resize([], {} as ResizeObserver);
      await flushPromises();
      expect(container.attributes("tabindex")).toBe("0");
      expect(container.attributes("role")).toBe("region");
      expect(container.element).toHaveAccessibleName("Applications du référentiel — zone défilante");
      container.element.focus();
      expect(document.activeElement).toBe(container.element);

      overflows = false;
      resize([], {} as ResizeObserver);
      await flushPromises();
      expect(container.attributes("tabindex")).toBeUndefined();
      expect(container.attributes("role")).toBeUndefined();
      expect(container.attributes("aria-label")).toBeUndefined();
      expect(wrapper.get("tbody").text()).toContain("Portail");
      expect(wrapper.get(".ref-table-sort-button").element).toHaveAccessibleName("Application");
      wrapper.unmount();
    });
  });

  it.each([false, true])("affiche un message vide statique, après retrait de la dernière ligne : %s", async (removeLastRow) => {
    const wrapper = mount(RefAppTable, {
      props: {
        items: removeLastRow ? [{ description: "Signalement" }] : [],
        columns: [{ field: "description", header: "Description" }],
        emptyMessage: "Aucun signalement proposé.",
      },
      global: { plugins: [[PrimeVue, { unstyled: true }]] },
    });
    if (removeLastRow) {
      expect(wrapper.get("tbody").text()).toBe("Signalement");
      await wrapper.setProps({ items: [] });
    }
    const message = wrapper.get("tbody p");
    expect(message.text()).toBe("Aucun signalement proposé.");
    expect(message.element.closest('output, [role="status"], [aria-live]')).toBeNull();
    wrapper.unmount();
  });

  it("nomme les cases selon leur état réel et synchronise la sélection individuelle et globale", async () => {
    const items = [
      { id: "1", label: "Alpha" },
      { id: "2", label: "Bravo" },
    ];
    const selected = ref<unknown[]>([]);
    const host = defineComponent({
      setup: () => () =>
        h(RefAppTable, {
          items,
          columns: [{ field: "label", header: "Application" }],
          dataKey: "id",
          selectable: true,
          selection: selected.value,
          "onUpdate:selection": (value) => {
            selected.value = value;
          },
        }),
    });
    const wrapper = mount(host, {
      attachTo: document.body,
      global: { plugins: [[PrimeVue, { locale: primeVueFrenchLocale, unstyled: true }]] },
    });
    const header = wrapper.get<HTMLInputElement>('thead input[type="checkbox"]');
    const rows = wrapper.findAll<HTMLInputElement>('tbody input[type="checkbox"]');
    expect(header.element).toHaveAccessibleName("Tout sélectionner");
    expect(header.element.checked).toBe(false);
    for (const row of rows) {
      expect(row.element).toHaveAccessibleName("Sélectionner la ligne");
      expect(row.element.checked).toBe(false);
    }
    rows[0].element.focus();
    await rows[0].setValue(true);
    expect(selected.value).toEqual([items[0]]);
    expect(rows[0].element).toHaveAccessibleName("Désélectionner la ligne");
    expect(rows[1].element).toHaveAccessibleName("Sélectionner la ligne");
    expect(header.element).toHaveAccessibleName("Tout sélectionner");
    expect(document.activeElement).toBe(rows[0].element);
    await rows[0].setValue(false);
    expect(selected.value).toEqual([]);
    expect(rows[0].element).toHaveAccessibleName("Sélectionner la ligne");
    header.element.focus();
    await header.setValue(true);
    expect(selected.value).toEqual(items);
    expect(header.element.checked).toBe(true);
    expect(header.element).toHaveAccessibleName("Tout désélectionner");
    for (const row of rows) {
      expect(row.element.checked).toBe(true);
      expect(row.element).toHaveAccessibleName("Désélectionner la ligne");
    }
    expect(document.activeElement).toBe(header.element);
    await header.setValue(false);
    expect(selected.value).toEqual([]);
    expect(header.element.checked).toBe(false);
    expect(header.element).toHaveAccessibleName("Tout sélectionner");
    for (const row of rows) {
      expect(row.element.checked).toBe(false);
      expect(row.element).toHaveAccessibleName("Sélectionner la ligne");
    }
    wrapper.unmount();
  });

  it("conserve le tri avec une commande d’aide distincte et laisse le navigateur activer son bouton au clavier", async () => {
    const wrapper = mount(RefAppTable, {
      props: {
        items: [{ label: "Bravo" }, { label: "Alpha" }],
        columns: [{ field: "label", header: "Application", sortable: true }],
      },
      slots: { "header-label": '<button type="button">Afficher l’aide</button>' },
      global: { plugins: [[PrimeVue, { unstyled: true }]] },
    });
    const sort = wrapper.get<HTMLButtonElement>(".ref-table-sort-button");
    expect(sort.element).toHaveAccessibleName("Application");
    expect(wrapper.get("th").findAll("button")).toHaveLength(2);
    for (const [key, code] of [
      ["Enter", "Enter"],
      [" ", "Space"],
    ]) {
      const event = new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true });
      sort.element.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    await sort.trigger("click");
    expect(wrapper.emitted("sort")).toEqual([[{ sortField: "label", sortOrder: 1 }]]);
    expect(wrapper.findAll("tbody td").map((cell) => cell.text())).toEqual(["Alpha", "Bravo"]);
    await wrapper.get('th button[type="button"]:not(.ref-table-sort-button)').trigger("click");
    expect(wrapper.emitted("sort")).toHaveLength(1);
    wrapper.unmount();
  });

  it("applique une largeur depuis le formulaire sans tri ni pagination", async () => {
    const wrapper = mount(RefAppTable, {
      props: {
        items: [{ label: "Portail", status: "Production" }],
        columns: [
          { field: "label", header: "Application" },
          { field: "status", header: "Statut" },
        ],
      },
      global: { plugins: [[PrimeVue, { unstyled: true }]] },
    });
    const details = wrapper.get("details");
    await details.trigger("toggle");
    const form = wrapper.findAll("form")[0];
    const input = form.get("input");
    expect(form.get("label").attributes("for")).toBe(input.attributes("id"));
    await input.setValue("420");
    await form.trigger("submit");
    expect((wrapper.get("thead th").element as HTMLElement).style.width).toBe("420px");
    expect((wrapper.get("thead th").element as HTMLElement).style.getPropertyPriority("width")).toBe("important");
    expect((wrapper.get("table").element as HTMLElement).style.width).toBe("620px");
    expect(wrapper.emitted("columnResize")).toEqual([[{ field: "label", width: "420px" }]]);
    expect(wrapper.emitted("sort")).toBeUndefined();
    expect(wrapper.emitted("page")).toBeUndefined();
    wrapper.unmount();
  });

  it("préserve le glissement souris après un réglage de largeur et synchronise la colonne voisine", async () => {
    const wrapper = mount(RefAppTable, {
      props: {
        items: [{ label: "Portail" }],
        columns: [
          { field: "label", header: "Application", width: "300px" },
          { field: "status", header: "Statut", width: "200px" },
        ],
      },
      global: { plugins: [[PrimeVue, { unstyled: true }]] },
    });
    const header = wrapper.get("thead th").element;
    expect((header as HTMLElement).dataset.columnField).toBe("label");
    wrapper.findComponent(DataTable).vm.$emit("column-resize-end", { element: header, delta: 50 });
    await wrapper.vm.$nextTick();
    expect(wrapper.findAll("thead th").map((cell) => (cell.element as HTMLElement).style.width)).toEqual(["350px", "150px"]);
    expect(wrapper.emitted("columnResize")).toEqual([[{ field: "label", width: "350px" }], [{ field: "status", width: "150px" }]]);
    wrapper.unmount();
  });

  it("associe les cellules aux en-têtes et nomme la table et sa pagination en français", () => {
    const wrapper = mount(RefAppTable, {
      props: {
        items: [{ id: "1", label: "Portail", status: "En production" }],
        columns: [
          { field: "label", header: "Application", sortable: true },
          { field: "status", header: "Statut" },
        ],
        dataKey: "id",
        caption: "Applications du référentiel",
        paginator: true,
        totalRecords: 12,
      },
      global: { plugins: [[PrimeVue, { locale: primeVueFrenchLocale, unstyled: true }]] },
    });
    const table = wrapper.get("table");
    expect(wrapper.get(`[id="${table.attributes("aria-labelledby")}"]`).text()).toBe("Applications du référentiel");
    expect(wrapper.findAll("thead th").map((header) => header.attributes("scope"))).toEqual(["col", "col"]);
    expect(wrapper.findAll("thead th[tabindex='0']")).toHaveLength(0);
    expect(wrapper.find('[aria-label^="Page suivante ("]').exists()).toBe(true);
    expect(wrapper.get("label").text()).toBe("Application — largeur en pixels");
    expect(wrapper.get<HTMLSelectElement>('[data-testid="pagination-rows-select"]').element.labels?.[0]?.textContent).toBe(
      "Résultats par page",
    );
    expect(wrapper.findAll('nav[aria-label="Pagination"]')).toHaveLength(1);
    wrapper.unmount();
  });

  it("conserve la commande focalisée aux bornes et annonce la pagination client", async () => {
    const wrapper = mount(RefAppTable, {
      attachTo: document.body,
      props: {
        items: Array.from({ length: 12 }, (_, id) => ({ id, label: `Application ${id}` })),
        columns: [{ field: "label", header: "Application" }],
        paginator: true,
        rows: 5,
      },
      global: { plugins: [[PrimeVue, { locale: primeVueFrenchLocale, unstyled: true }]] },
    });
    const last = wrapper.get<HTMLButtonElement>('[data-testid="pagination-last"]');
    last.element.focus();
    await last.trigger("click");
    expect(document.activeElement).toBe(last.element);
    expect(last.attributes("aria-disabled")).toBe("true");
    expect(last.element.disabled).toBe(false);
    expect(wrapper.get('[data-testid="pagination-page-status"]').attributes()).toMatchObject({
      "aria-live": "polite",
      "aria-atomic": "true",
    });
    expect(wrapper.get('[data-testid="pagination-page-status"]').text()).toBe("Page 3 sur 3");
    expect(wrapper.findAll("tbody tr")).toHaveLength(2);
    const events = wrapper.emitted("page")?.length;
    await last.trigger("click");
    expect(wrapper.emitted("page")).toHaveLength(events!);
    const first = wrapper.get<HTMLButtonElement>('[data-testid="pagination-first"]');
    first.element.focus();
    await first.trigger("click");
    expect(document.activeElement).toBe(first.element);
    expect(wrapper.get('[data-testid="pagination-page-status"]').text()).toBe("Page 1 sur 3");
    expect(wrapper.findAll("tbody tr")).toHaveLength(5);
    wrapper.unmount();
  });

  it("émet une seule requête quand une nouvelle taille dépasse la dernière page serveur", async () => {
    const wrapper = mount(RefAppTable, {
      attachTo: document.body,
      props: {
        items: [{ label: "Dernière application" }],
        columns: [{ field: "label", header: "Application" }],
        lazy: true,
        paginator: true,
        rows: 5,
        first: 40,
        totalRecords: 42,
      },
      global: { plugins: [[PrimeVue, { unstyled: true }]] },
    });
    const select = wrapper.get<HTMLSelectElement>('[data-testid="pagination-rows-select"]');
    select.element.focus();
    await select.setValue("50");
    expect(wrapper.emitted("page")).toHaveLength(1);
    expect(wrapper.emitted("page")?.[0]?.[0]).toMatchObject({ page: 0, first: 0, rows: 50 });
    await wrapper.setProps({ rows: 50, first: 0, loading: true });
    await wrapper.setProps({ loading: false, items: [{ label: "Page rechargée" }] });
    expect(document.activeElement).toBe(select.element);
    expect(wrapper.get('[data-testid="pagination-page-status"]').text()).toBe("Page 1 sur 1");
    wrapper.unmount();
  });
});

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(performance.now());
    return 1;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const named = { field: "label", header: "Titre", sortable: true };
const state = { field: "status", header: "État" };
function renderTable(columns = [named, state], lazy = false) {
  return mount(RefAppTable, {
    props: { items: [{ label: "B", status: "Ancien" }], columns, lazy },
    global: { plugins: [[PrimeVue, { unstyled: true }]] },
  });
}

it("synchronise le tri serveur, attend 120 ms et rétablit les lignes à la réception", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("scrollY", 130);
  const w = renderTable(undefined, true);
  const viewer = w.getComponent(DataTable);
  try {
    await w.setProps({ sortField: "label", sortOrder: 1 });
    await w.get(".ref-table-sort-button").trigger("click");
    expect(w.emitted("sort")?.at(-1)).toEqual([{ sortField: "label", sortOrder: -1 }]);
    expect(window.scrollTo).toHaveBeenCalledWith(0, 130);
    await vi.advanceTimersByTimeAsync(80);
    viewer.vm.$emit("sort", { sortField: "label", sortOrder: 1 });
    await vi.advanceTimersByTimeAsync(119);
    expect(w.get("tbody").text()).toContain("Ancien");
    await vi.advanceTimersByTimeAsync(1);
    expect(w.findAll('[aria-label="Chargement en cours"]')).toHaveLength(2);
    await w.setProps({ items: [{ label: "A", status: "Actuel" }] });
    expect(w.get("tbody").text()).toContain("Actuel");
    viewer.vm.$emit("sort", {});
    expect(w.emitted("sort")?.at(-1)).toEqual([{ sortField: "", sortOrder: 1 }]);
    await w.setProps({ items: [{ label: "B", status: "Dernier" }] });
    await vi.advanceTimersByTimeAsync(121);
    expect(w.get("tbody").text()).toContain("Dernier");
  } finally {
    w.unmount();
  }
});
it("ignore les largeurs invalides et tient compte de la sélection et des colonnes remplacées", async () => {
  const w = renderTable();
  await w.setProps({
    selectable: true,
    columns: [
      { ...named, width: "150px" },
      { ...state, width: "200px" },
    ],
  });
  const form = w.get("form");
  for (const bad of ["59", "100.5", "2001"]) {
    await form.get("input").setValue(bad);
    await form.trigger("submit");
  }
  expect(w.emitted("columnResize")).toBeUndefined();
  expect(w.get("table").element.style.width).toBe("398px");
  await form.get("input").setValue("350");
  await form.trigger("submit");
  expect(w.get("table").element.style.width).toBe("598px");
  await w.setProps({
    columns: [
      { ...named, width: "150px" },
      { ...state, width: "210px" },
    ],
  });
  expect(w.get("table").element.style.width).toBe("608px");
  await w.setProps({ columns: [{ ...state, width: "210px" }] });
  expect(w.get("form input").element).toHaveValue(210);
  await w.setProps({ columns: [named, { ...state, width: "210px" }] });
  expect(w.get("table").element.style.width).toBe("458px");
  w.unmount();
});
it.each([0, 1])("mémorise le rendu du premier glissement sur la colonne %i puis borne la dernière", async (index) => {
  const w = renderTable();
  await w.setProps({ columns: [{ ...named, width: "45%" }, state] });
  const headers = w.findAll<HTMLElement>("thead th");
  expect(headers[0].element.style.width).toBe("45%");
  const table = w.getComponent(DataTable);
  for (const field of ["", "absente"]) {
    const element = document.createElement("th");
    element.dataset.columnField = field;
    table.vm.$emit("column-resize-end", { element, delta: 65 });
  }
  expect(w.emitted("columnResize")).toBeUndefined();
  table.vm.$emit("column-resize-end", { element: headers[index].element, delta: 65 });
  await flushPromises();
  expect(w.emitted("columnResize")).toHaveLength(2 - index);
  table.vm.$emit("column-resize-end", { element: headers[1].element, delta: 2500 });
  await flushPromises();
  expect(w.emitted("columnResize")?.at(-1)).toEqual([{ field: "status", width: "2000px" }]);
  w.unmount();
});
it("conserve un en-tête non triable personnalisé et une pagination sans total", () => {
  const w = mount(RefAppTable, {
    props: { items: [], columns: [state], paginator: true },
    slots: { "header-status": "Mon en-tête" },
    global: {
      plugins: [[PrimeVue, { unstyled: true }]],
      stubs: {
        DataTable: { template: '<div><slot name="paginatorcontainer" :page="0" :rows="5" /></div>' },
        PaginationFooter: { props: ["totalFiltered"], template: "<span>{{totalFiltered}}</span>" },
      },
    },
  });
  expect(w.get("span").text()).toBe("0");
  w.unmount();
  const table = mount(RefAppTable, {
    props: { items: [], columns: [state] },
    slots: { "header-status": "Mon en-tête" },
    global: { plugins: [[PrimeVue, { unstyled: true }]] },
  });
  expect(table.get("th").text()).toContain("Mon en-tête");
  expect(table.find(".ref-table-sort-button").exists()).toBe(false);
  table.unmount();
});
