import { usePaginatedTable } from "./use-paginated-table";

const ok = (total: number, ...results: string[]) => ({ response: { ok: true }, data: { results, total } });

describe("Pagination côté serveur", () => {
  it("revient à la dernière page valide après suppression puis conserve le format choisi", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce(ok(11, "dernier"))
      .mockResolvedValueOnce(ok(10))
      .mockResolvedValueOnce(ok(10, "sixième"))
      .mockResolvedValueOnce(ok(10, "premier"));
    const table = usePaginatedTable<string>(15, load, "Indisponible");
    await table.onPage({ page: 2, rows: 5 });
    expect(table.firstIndex.value).toBe(10);
    await table.refresh();
    expect(load).toHaveBeenLastCalledWith({ page: 1, pageSize: 5 });
    expect(table.data.value.results).toEqual(["sixième"]);
    expect(table.firstIndex.value).toBe(5);
    expect(table.isLoading.value).toBe(false);
    await table.resetPage();
    expect(load).toHaveBeenLastCalledWith({ page: 0, pageSize: 5 });
    expect(table.firstIndex.value).toBe(0);
  });

  it("ignore un rejet tardif sans interrompre une nouvelle requête", async () => {
    const old = Promise.withResolvers<never>();
    const latest = Promise.withResolvers<ReturnType<typeof ok>>();
    const load = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const table = usePaginatedTable<string>(5, load, "Indisponible");
    const first = table.refresh();
    const second = table.onPage({ page: 1, rows: 10 });
    old.reject(new Error("hors ligne"));
    await first;
    expect(table.errorMessage.value).toBe("");
    expect(table.isLoading.value).toBe(true);
    latest.resolve(ok(12, "onzième"));
    await second;
    expect(table.data.value.results).toEqual(["onzième"]);
    expect(table.itemsPerPage.value).toBe(10);
  });
});
