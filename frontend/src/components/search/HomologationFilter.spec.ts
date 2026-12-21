import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { ref } from "vue";
import type { Filters } from "@/composables/use-application-search";
import HomologationFilter from "./HomologationFilter.vue";
const filters = ref<Filters>({});
const setFilter = vi.fn();
vi.mock("@/composables/use-application-search", () => ({ useApplicationSearch: () => ({ filters, setFilter }) }));
afterEach(cleanup);
beforeEach(() => {
  filters.value = {};
  setFilter.mockReset();
});
it("applies an inclusive interval and resets pagination", async () => {
  render(HomologationFilter);
  await fireEvent.update(screen.getByLabelText("Date de fin à partir du"), "2026-11-09");
  await fireEvent.update(screen.getByLabelText("Date de fin jusqu’au (inclus)"), "2026-11-10");
  await fireEvent.click(screen.getByRole("button", { name: "Appliquer les dates" }));
  expect(setFilter).toHaveBeenCalledWith({
    homologationDateFrom: "2026-11-09",
    homologationDateTo: "2026-11-10",
    homologationDateMode: "range",
    page: 0,
  });
});
it("rejects reversed dates without changing the selection", async () => {
  render(HomologationFilter);
  await fireEvent.update(screen.getByLabelText("Date de fin à partir du"), "2026-11-10");
  await fireEvent.update(screen.getByLabelText("Date de fin jusqu’au (inclus)"), "2026-11-09");
  await fireEvent.click(screen.getByRole("button", { name: "Appliquer les dates" }));
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(setFilter).not.toHaveBeenCalled();
});
it("expired enforces completed status", async () => {
  render(HomologationFilter);
  await fireEvent.update(screen.getByLabelText("Filtre temporel"), "expired");
  expect(setFilter).toHaveBeenCalledWith({ homologationDateMode: "expired", homologationStatus: "homologuee", page: 0 });
});

it("retire les bornes, le filtre d’expiration et le statut déclaré", async () => {
  filters.value = { homologationDateMode: "expired", homologationStatus: "homologuee", homologationDateFrom: "2025-01-01" };
  render(HomologationFilter);
  await fireEvent.update(screen.getByLabelText("Statut déclaré"), "");
  expect(setFilter).toHaveBeenLastCalledWith({ homologationStatus: undefined, homologationDateMode: undefined, page: 0 });
  await fireEvent.update(screen.getByLabelText("Date de fin à partir du"), "");
  await fireEvent.click(screen.getByRole("button", { name: "Appliquer les dates" }));
  expect(setFilter).toHaveBeenLastCalledWith({
    homologationDateFrom: undefined,
    homologationDateTo: undefined,
    homologationDateMode: undefined,
    page: 0,
  });
  await fireEvent.update(screen.getByLabelText("Date de fin jusqu’au (inclus)"), "2027-01-01");
  await fireEvent.click(screen.getByRole("button", { name: "Appliquer les dates" }));
  expect(setFilter).toHaveBeenLastCalledWith({
    homologationDateFrom: undefined,
    homologationDateTo: "2027-01-01",
    homologationDateMode: "range",
    page: 0,
  });
  await fireEvent.update(screen.getByLabelText("Filtre temporel"), "");
  expect(setFilter).toHaveBeenLastCalledWith({ homologationDateMode: undefined, page: 0 });
  filters.value = { homologationDateMode: "missing" };
  await fireEvent.update(screen.getByLabelText("Statut déclaré"), "homologuee");
  expect(setFilter).toHaveBeenLastCalledWith({ homologationDateMode: "missing", homologationStatus: "homologuee", page: 0 });
});
