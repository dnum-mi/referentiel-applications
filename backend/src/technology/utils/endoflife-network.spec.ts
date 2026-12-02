import { Logger } from "@nestjs/common";
import { fetch } from "undici";
import {
  fetchProductCatalog,
  fetchProductReleases,
  clearProductCatalogCache,
  isEndoflifeDisabled,
  isEndoflifeOutageMemoized,
  resolveProductReleases,
} from "./endoflife.utils";

jest.mock("undici", () => ({ fetch: jest.fn() }));
jest.mock("src/common/http/outbound-dispatcher", () => ({
  createWarnThrottle: () => () => mockShouldWarn(),
  describeFetchError: (error: unknown) => String(error),
  getOutboundDispatcher: () => undefined,
}));

const fetchMock = fetch as unknown as jest.Mock;
const mockShouldWarn = jest.fn().mockReturnValue(true);

const ok = (body: unknown) => ({
  ok: true,
  status: 200,
  body: null,
  json: async () => body,
});
const httpStatus = (status: number) => ({
  ok: status < 400,
  status,
  body: { cancel: async () => undefined },
  json: async () => ({}),
});
const catalog = ok({ result: [{ name: "postgresql", label: "PostgreSQL" }] });
const releases = ok({
  result: { releases: [{ name: "15", eolFrom: "2027-11-11" }] },
});

describe("endoflife.utils — couche réseau", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date("2026-09-04T10:00:00Z") });
    clearProductCatalogCache();
    fetchMock.mockReset();
    mockShouldWarn.mockReset().mockReturnValue(true);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("respecte l'interrupteur d'exploitation en dehors de l'environnement de test", () => {
    jest.replaceProperty(process, "env", {
      ...process.env,
      NODE_ENV: "production",
      ENDOFLIFE_ENABLED: "true",
    });
    expect(isEndoflifeDisabled()).toBe(false);
    process.env.ENDOFLIFE_ENABLED = "false";
    expect(isEndoflifeDisabled()).toBe(true);
    process.env.NODE_ENV = "test";
    process.env.ENDOFLIFE_ENABLED = "true";
    expect(isEndoflifeDisabled()).toBe(true);
  });

  it("réutilise le catalogue pendant sa durée de validité", async () => {
    fetchMock.mockResolvedValueOnce(catalog);
    const products = await fetchProductCatalog();
    expect(products).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "postgresql" })]),
    );
    await expect(fetchProductCatalog()).resolves.toEqual(products);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("conserve le dernier catalogue connu quand son rafraîchissement échoue", async () => {
    fetchMock.mockResolvedValueOnce(catalog);
    const previous = await fetchProductCatalog();
    jest.setSystemTime(new Date("2026-09-05T11:00:00Z"));
    fetchMock.mockRejectedValueOnce(new Error("offline"));

    await expect(fetchProductCatalog()).resolves.toBe(previous);
    expect(isEndoflifeOutageMemoized()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ignore les entrées sans nom et conserve les métadonnées des produits", async () => {
    fetchMock.mockResolvedValueOnce(
      ok({
        result: [
          null,
          {},
          { name: "" },
          {
            name: "nodejs",
            label: "Node.js",
            category: "lang",
            aliases: ["node"],
          },
          { name: "postgresql" },
        ],
      }),
    );
    await expect(fetchProductCatalog()).resolves.toEqual([
      { name: "nodejs", label: "Node.js", category: "lang", aliases: ["node"] },
      { name: "postgresql", label: null, category: null, aliases: [] },
    ]);
  });

  it.each(["", "../nodejs", "https://example.org", "Node.js", "node_js"])(
    "refuse le slug %s avant tout appel sortant",
    async (slug) => {
      await expect(fetchProductReleases(slug)).resolves.toBe("not-found");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([null, {}, { result: null }, { result: {} }])(
    "renvoie une liste vide lorsque les cycles sont absents : %p",
    async (payload) => {
      fetchMock.mockResolvedValueOnce(ok(payload));
      await expect(fetchProductReleases("nodejs")).resolves.toEqual([]);
    },
  );

  it("préserve le diagnostic HTTP lorsque la fermeture du corps échoue", async () => {
    const cancel = jest.fn().mockRejectedValue(new Error("stream closed"));
    const warning = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    fetchMock.mockResolvedValueOnce({ ...httpStatus(503), body: { cancel } });

    await expect(fetchProductReleases("nodejs")).resolves.toBeNull();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(isEndoflifeOutageMemoized()).toBe(true);
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining("statut HTTP 503"),
    );
  });

  it("tolère une erreur HTTP sans corps et applique la limitation des avertissements", async () => {
    mockShouldWarn.mockReturnValue(false);
    const warning = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    fetchMock.mockResolvedValueOnce({ ...httpStatus(503), body: null });

    await expect(fetchProductReleases("nodejs")).resolves.toBeNull();
    expect(warning.mock.calls.flat()).not.toEqual(
      expect.arrayContaining([expect.stringContaining("Échec GET")]),
    );
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining("injoignable"),
    );
  });

  it("n'annonce qu'une ouverture du disjoncteur pour des échecs concurrents", async () => {
    const warning = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    fetchMock.mockRejectedValue(new Error("offline"));
    await expect(
      Promise.all([
        fetchProductReleases("nodejs"),
        fetchProductReleases("postgresql"),
      ]),
    ).resolves.toEqual([null, null]);
    expect(
      warning.mock.calls.filter(([line]) =>
        String(line).includes("injoignable"),
      ),
    ).toHaveLength(1);
  });

  it("signale une indisponibilité si le catalogue est accessible mais pas les cycles", async () => {
    fetchMock
      .mockResolvedValueOnce(catalog)
      .mockRejectedValueOnce(new Error("offline"));
    await expect(resolveProductReleases("PostgreSQL")).resolves.toEqual({
      status: "unavailable",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  describe("disjoncteur (#2513)", () => {
    it("après un échec réseau, plus aucune requête pendant une minute : catalogue ET produit ne coûtent qu'UN appel", async () => {
      fetchMock.mockRejectedValue(new Error("ETIMEDOUT"));

      expect(await resolveProductReleases("PostgreSQL")).toEqual({
        status: "unavailable",
      });
      // Le catalogue a échoué ; la requête produit a été court-circuitée.
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(isEndoflifeOutageMemoized()).toBe(true);

      expect(await resolveProductReleases("MySQL")).toEqual({
        status: "unavailable",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("un 5xx et un 404 sur le catalogue ouvrent aussi le disjoncteur", async () => {
      fetchMock.mockResolvedValueOnce(httpStatus(503));
      await resolveProductReleases("PostgreSQL");
      expect(isEndoflifeOutageMemoized()).toBe(true);

      clearProductCatalogCache();
      fetchMock.mockResolvedValueOnce(httpStatus(404));
      await resolveProductReleases("PostgreSQL");
      expect(isEndoflifeOutageMemoized()).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("se referme après une minute et une réponse réussie", async () => {
      fetchMock.mockRejectedValueOnce(new Error("ECONNRESET"));
      await resolveProductReleases("PostgreSQL");
      expect(isEndoflifeOutageMemoized()).toBe(true);

      jest.setSystemTime(new Date("2026-09-04T10:01:01Z"));
      fetchMock.mockResolvedValueOnce(catalog).mockResolvedValueOnce(releases);
      expect(await resolveProductReleases("PostgreSQL")).toMatchObject({
        status: "resolved",
        slug: "postgresql",
      });
      expect(isEndoflifeOutageMemoized()).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("un 404 produit (cas nominal avec catalogue) n'ouvre pas le disjoncteur", async () => {
      fetchMock
        .mockResolvedValueOnce(catalog)
        .mockResolvedValueOnce(httpStatus(404));
      // « pgsql » n'est pas dans le catalogue → unknown-product sans appel produit ;
      // on force un produit du catalogue dont l'API répondrait 404.
      expect(await resolveProductReleases("PostgreSQL")).toEqual({
        status: "unknown-product",
      });
      expect(isEndoflifeOutageMemoized()).toBe(false);
    });
  });

  describe("catalogue (#2520)", () => {
    it("des résolutions concurrentes ne téléchargent le catalogue qu'une fois", async () => {
      const twoProducts = ok({
        result: [
          { name: "postgresql", label: "PostgreSQL" },
          { name: "mysql", label: "MySQL" },
        ],
      });
      fetchMock.mockImplementation(async (url: string) =>
        url.endsWith("/products") ? twoProducts : releases,
      );
      const [a, b] = await Promise.all([
        resolveProductReleases("PostgreSQL"),
        resolveProductReleases("MySQL"),
      ]);
      expect(a).toMatchObject({ status: "resolved", slug: "postgresql" });
      expect(b).toMatchObject({ status: "resolved", slug: "mysql" });
      // 1 catalogue + 2 produits — et non 2 catalogues + 2 produits.
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });

  describe("mode dégradé sans catalogue (#2514)", () => {
    // Un catalogue en 200 mais sans `result` (proxy qui répond une page à la place de
    // l'API) laisse le cache vide SANS ouvrir le disjoncteur : c'est le seul chemin
    // par lequel la résolution tente encore un slug deviné.
    const emptyCatalog = ok({ unexpected: true });

    it("ne tente aucun produit si la saisie ne contient pas de nom exploitable", async () => {
      fetchMock.mockResolvedValueOnce(emptyCatalog);
      await expect(resolveProductReleases(" . / ")).resolves.toEqual({
        status: "unavailable",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("un 404 sur un slug deviné vaut « unavailable », jamais « produit non suivi »", async () => {
      fetchMock
        .mockResolvedValueOnce(emptyCatalog)
        .mockResolvedValueOnce(httpStatus(404));
      expect(await resolveProductReleases("Spring Boot")).toEqual({
        status: "unavailable",
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("un échec réseau sur le produit vaut « unavailable »", async () => {
      fetchMock
        .mockResolvedValueOnce(emptyCatalog)
        .mockRejectedValueOnce(new Error("ETIMEDOUT"));
      expect(await resolveProductReleases("PostgreSQL")).toEqual({
        status: "unavailable",
      });
    });

    it("une résolution positive sur un slug deviné reste acceptée", async () => {
      fetchMock
        .mockResolvedValueOnce(emptyCatalog)
        .mockResolvedValueOnce(releases);
      expect(await resolveProductReleases("PostgreSQL")).toMatchObject({
        status: "resolved",
        slug: "postgresql",
      });
    });

    it("avec un catalogue, un produit absent reste « produit non suivi » (persisté)", async () => {
      fetchMock.mockResolvedValueOnce(catalog);
      expect(await resolveProductReleases("Outil maison")).toEqual({
        status: "unknown-product",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
