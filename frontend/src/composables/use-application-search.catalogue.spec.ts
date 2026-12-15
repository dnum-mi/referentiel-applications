import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import { routeNames } from "@/router/route-names";
import SearchHeader from "@/components/search/SearchHeader.vue";
import ApplicationSearchPage from "@/views/ApplicationSearchPage.vue";

const search = vi.hoisted(() =>
  vi.fn(async ({ query }: { query: { q?: string } }) => ({
    response: { ok: true },
    data: { results: [], technicalDebtPoints: [], total: query.q === "Atlas" ? 50 : 1, averageIq: 0 },
  })),
);
vi.mock("@/api/index.js", () => ({ default: { applicationControllerSearch: search } }));
vi.mock("@/stores/statisticsStore", () => ({
  useStatisticsStore: () => ({ countApplications: vi.fn().mockResolvedValue(50), countTechnicalDebtPoints: vi.fn() }),
}));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => ({ hasApplicationAccess: true }) }));
vi.mock("@/components/ApplicationSearchActions.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/ApplicationTableView.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/search/SidebarFilter.vue", () => ({ default: { template: "<div />" } }));

enableAutoUnmount(afterEach);

it("actualise une seule fois le catalogue déjà monté à la soumission puis au retour dans l’historique", async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/recherche-application", name: routeNames.SEARCHAPP, component: ApplicationSearchPage }],
  });
  await router.push({ name: routeNames.SEARCHAPP, query: { q: "Atlas", page: "2" } });
  const page = mount(
    {
      components: { SearchHeader, ApplicationSearchPage },
      template: "<header><SearchHeader /></header><ApplicationSearchPage />",
    },
    { global: { plugins: [router], stubs: { AppLoader: true } } },
  );
  await flushPromises();
  const status = page.get('[data-testid="application-results-status"]');
  expect(search).toHaveBeenCalledOnce();
  expect(status.text()).toBe("50 applications trouvées. Page 3 sur 4.");

  const input = page.get<HTMLInputElement>("#app-search");
  expect(input.element.value).toBe("Atlas");
  await input.setValue("navettes bleues");
  await page.get('form[role="search"]').trigger("submit");
  await flushPromises();
  expect(search).toHaveBeenCalledTimes(2);
  expect(search).toHaveBeenLastCalledWith({ query: expect.objectContaining({ q: "navettes bleues", page: 0 }) });
  expect(status.text()).toBe("1 application trouvée. Page 1 sur 1.");

  await router.replace({ query: router.currentRoute.value.query, hash: "#application-results" });
  await flushPromises();
  expect(search).toHaveBeenCalledTimes(2);

  router.back();
  await flushPromises();
  expect(search).toHaveBeenCalledTimes(3);
  expect(search).toHaveBeenLastCalledWith({ query: expect.objectContaining({ q: "Atlas", page: 2 }) });
  expect(input.element.value).toBe("Atlas");
  expect(status.text()).toBe("50 applications trouvées. Page 3 sur 4.");
});
