import { Logger } from "@nestjs/common";
import { createServer, type RequestListener, type Server } from "node:http";
import { MaiaUnavailableException } from "../errors/maia-unavailable.exception";
import { getFullNameFromMaia, getOrganizationPathFromMaia } from "./maia.tools";

describe("MAIA — requêtes bornées et erreurs explicites", () => {
  const previousEnv = { ...process.env };
  let server: Server;

  beforeEach(() => {
    process.env.MOCK_MAIA_SERVICE = "false";
    process.env.MAIA_API_URL = "http://maia.test/find";
    process.env.MAIA_TIMEOUT_MS = "1000";
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    process.env = { ...previousEnv };
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      server = undefined;
    }
  });

  async function serve(handler: RequestListener) {
    server = createServer(handler);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Port absent");
    process.env.MAIA_API_URL = `http://127.0.0.1:${address.port}/find`;
  }

  it("conserve les informations d'une réponse MAIA valide", async () => {
    jest.spyOn(global, "fetch").mockImplementation(async () =>
      Response.json({
        data: [
          {
            values: {
              structure: { values: { fullCode: "  DIRECTION/SERVICE  " } },
              firstName: "Jean",
              lastName: "DUPONT",
              fullName: "Jean DUPONT",
            },
          },
        ],
      }),
    );
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).resolves.toBe("DIRECTION/SERVICE");
    await expect(getFullNameFromMaia("person@example.com")).resolves.toEqual({
      firstName: "Jean",
      lastName: "DUPONT",
      fullName: "Jean DUPONT",
    });
  });

  it("distingue une personne absente d'une panne", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ data: [] }));
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).resolves.toBeNull();
  });

  it("accepte les champs MAIA absents ou nuls", async () => {
    jest.spyOn(global, "fetch").mockImplementation(async () =>
      Response.json({
        data: [{ values: { structure: null, firstName: null } }],
      }),
    );
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).resolves.toBeNull();
    await expect(getFullNameFromMaia("person@example.com")).resolves.toEqual({
      lastName: "",
      firstName: "",
      fullName: "",
    });
  });

  it("convertit une panne réseau en erreur MAIA 503", async () => {
    jest
      .spyOn(global, "fetch")
      .mockRejectedValue(new TypeError("fetch failed"));
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).rejects.toMatchObject({
      reason: "network",
      status: 503,
    });
  });

  it("contrôle HTTP avant de décoder un corps HTML en erreur", async () => {
    const response = new Response("<html>indisponible</html>", { status: 500 });
    const json = jest.spyOn(response, "json");
    jest.spyOn(global, "fetch").mockResolvedValue(response);
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).rejects.toMatchObject({
      reason: "http",
      upstreamStatus: 500,
      status: 503,
    });
    expect(json).not.toHaveBeenCalled();
  });

  it("préserve l'erreur HTTP lorsque l'annulation du corps échoue", async () => {
    const response = new Response("indisponible", { status: 503 });
    const cancel = jest
      .spyOn(response.body, "cancel")
      .mockRejectedValue(new Error("stream closed"));
    jest.spyOn(global, "fetch").mockResolvedValue(response);

    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).rejects.toMatchObject({ reason: "http", upstreamStatus: 503 });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("signale une erreur HTTP même si la réponse n'a pas de corps", async () => {
    jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(null, { status: 502 }));
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).rejects.toMatchObject({ reason: "http", upstreamStatus: 502 });
  });

  it("convertit une réponse 200 HTML en erreur explicite", async () => {
    jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response("<html>erreur</html>"));
    await expect(
      getFullNameFromMaia("person@example.com"),
    ).rejects.toMatchObject({
      reason: "response",
      status: 503,
    });
  });

  it.each([
    null,
    [],
    { data: "invalide" },
    { data: [null] },
    { data: [{ values: "invalide" }] },
    { data: [{ values: { firstName: 42 } }] },
    { data: [{ values: { structure: "invalide" } }] },
    { data: [{ values: { structure: { values: "invalide" } } }] },
    { data: [{ values: { structure: { values: { fullCode: 42 } } } }] },
    { data: [{ values: { structure: ["invalide"] } }] },
  ])("refuse une réponse JSON de structure invalide : %p", async (payload) => {
    jest.spyOn(global, "fetch").mockResolvedValue(Response.json(payload));
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).rejects.toBeInstanceOf(MaiaUnavailableException);
  });

  it.each([
    { data: [{}] },
    { data: [{ values: null }] },
    { data: [{ values: { structure: {} } }] },
    { data: [{ values: { structure: { values: null } } }] },
    { data: [{ values: { structure: { values: { fullCode: "  " } } } }] },
    { data: [{ values: { structure: [] } }] },
    {
      data: [
        {
          values: {
            structure: [{ values: null }, { values: { fullCode: "   " } }],
          },
        },
      ],
    },
  ])(
    "traite une réponse sans organisation comme une absence : %p",
    async (payload) => {
      jest.spyOn(global, "fetch").mockResolvedValue(Response.json(payload));
      await expect(
        getOrganizationPathFromMaia("person@example.com"),
      ).resolves.toBeNull();
    },
  );

  it("borne une vraie requête lorsque le serveur ne répond pas", async () => {
    await serve((_request, _response) => undefined);
    process.env.MAIA_TIMEOUT_MS = "40";
    const started = Date.now();
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).rejects.toMatchObject({ reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("borne également la lecture d'un corps qui reste ouvert", async () => {
    await serve((_request, response) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.write('{"data":[');
    });
    process.env.MAIA_TIMEOUT_MS = "100";
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).rejects.toMatchObject({ reason: "timeout" });
  });

  it("signale une URL absente sans lancer de requête", async () => {
    delete process.env.MAIA_API_URL;
    const fetch = jest.spyOn(global, "fetch");
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).rejects.toMatchObject({ reason: "configuration" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("propage et journalise une panne de création du signal avant la requête", async () => {
    const error = new Error("unable to initialize timeout");
    jest.spyOn(AbortSignal, "timeout").mockImplementationOnce(() => {
      throw error;
    });
    const fetch = jest.spyOn(global, "fetch");
    const log = jest.spyOn(Logger.prototype, "log").mockImplementation();
    await expect(
      getOrganizationPathFromMaia("person@example.org"),
    ).rejects.toBe(error);
    expect(fetch).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "maia_api_call",
        outcome: "error",
        upstreamStatus: undefined,
      }),
    );
  });

  // #3021 : une ligne `maia_api_call` par appel envoyé, comptée dans Grafana.
  describe("maia_api_call log", () => {
    const maiaCalls = (log: jest.SpyInstance) =>
      log.mock.calls
        .map(([fields]) => fields as Record<string, unknown>)
        .filter((fields) => fields?.msg === "maia_api_call");

    it("journalise un appel réussi, sans l'email recherché", async () => {
      const log = jest.spyOn(Logger.prototype, "log").mockImplementation();
      jest
        .spyOn(global, "fetch")
        .mockResolvedValue(Response.json({ data: [] }));
      await getFullNameFromMaia("secret.person@example.com");
      expect(maiaCalls(log)).toEqual([
        {
          msg: "maia_api_call",
          operation: "fullName",
          outcome: "success",
          upstreamStatus: undefined,
          durationMs: expect.any(Number),
        },
      ]);
      expect(JSON.stringify(log.mock.calls)).not.toContain("secret.person");
    });

    it("journalise un échec avec sa raison et le statut MAIA, sans l'email recherché", async () => {
      const log = jest.spyOn(Logger.prototype, "log").mockImplementation();
      const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
      jest
        .spyOn(global, "fetch")
        .mockResolvedValue(new Response("KO", { status: 502 }));
      await expect(
        getOrganizationPathFromMaia("secret.person@example.com"),
      ).rejects.toBeInstanceOf(MaiaUnavailableException);
      expect(maiaCalls(log)).toEqual([
        expect.objectContaining({
          operation: "organization",
          outcome: "http",
          upstreamStatus: 502,
        }),
      ]);
      expect(JSON.stringify(log.mock.calls)).not.toContain("secret.person");
      expect(JSON.stringify(warn.mock.calls)).not.toContain("secret.person");
    });

    it("ne journalise rien quand aucun appel n'est envoyé", async () => {
      const log = jest.spyOn(Logger.prototype, "log").mockImplementation();
      delete process.env.MAIA_API_URL;
      await expect(
        getOrganizationPathFromMaia("person@example.com"),
      ).rejects.toMatchObject({ reason: "configuration" });
      process.env.MOCK_MAIA_SERVICE = "true";
      await getOrganizationPathFromMaia("person@example.com");
      expect(maiaCalls(log)).toHaveLength(0);
    });
  });

  it("préserve le mode bouchonné sans accès réseau", async () => {
    process.env.MOCK_MAIA_SERVICE = "true";
    process.env.MOCK_MAIA_ORGANIZATION = "ORG/MOCK";
    const fetch = jest.spyOn(global, "fetch");
    await expect(
      getOrganizationPathFromMaia("person@example.com"),
    ).resolves.toBe("ORG/MOCK");
    await expect(getFullNameFromMaia("person@example.com")).resolves.toEqual({
      firstName: "John",
      lastName: "DOE",
      fullName: "John DOE",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([undefined, "", "   "])(
    "utilise l'organisation de repli quand le mode bouchonné n'en fournit pas : %j",
    async (organization) => {
      process.env.MOCK_MAIA_SERVICE = "true";
      if (organization === undefined) delete process.env.MOCK_MAIA_ORGANIZATION;
      else process.env.MOCK_MAIA_ORGANIZATION = organization;
      const fetch = jest.spyOn(global, "fetch");
      await expect(
        getOrganizationPathFromMaia("person@example.com"),
      ).resolves.toBe("ORGANISATION");
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("ignore un email vide ou composé d'espaces sans interroger MAIA", async () => {
    const fetch = jest.spyOn(global, "fetch");
    await expect(getOrganizationPathFromMaia("   ")).resolves.toBeNull();
    await expect(getFullNameFromMaia("  ")).resolves.toEqual({
      lastName: "",
      firstName: "",
      fullName: "",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("extrait le premier code d'un tableau de structures et cible l'entrée correspondant exactement au courriel", async () => {
    jest.spyOn(global, "fetch").mockImplementation(async () =>
      Response.json({
        data: [
          {
            values: {
              mail: "alice.dupont@example.com",
              firstName: "Alice",
              lastName: "DUPONT",
              fullName: "Alice DUPONT",
              structure: { values: { fullCode: "AUTRE/DIRECTION" } },
            },
          },
          {
            values: {
              mail: [42, " DUPONT@example.com "],
              firstName: "Jean",
              lastName: "DUPONT",
              fullName: "Jean DUPONT",
              structure: [
                { values: null },
                { values: { fullCode: "   " } },
                { values: { fullCode: "  MININT/DNUM/SDIT  " } },
              ],
            },
          },
          {
            values: {
              mail: "homonyme.invalide@example.com",
              structure: "entrée voisine bruyante non sélectionnée",
            },
          },
        ],
      }),
    );

    const [organizationPath, identity] = await Promise.all([
      getOrganizationPathFromMaia("  dupont@example.com "),
      getFullNameFromMaia("dupont@example.com"),
    ]);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(organizationPath).toBe("MININT/DNUM/SDIT");
    expect(identity).toEqual({
      firstName: "Jean",
      lastName: "DUPONT",
      fullName: "Jean DUPONT",
    });
  });

  it("sélectionne aussi une correspondance exacte lorsque mail est une chaîne simple", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(
      Response.json({
        data: [
          {
            values: {
              mail: "zoe.martin@example.com",
              firstName: "Zoé",
              lastName: "MARTIN",
              structure: { values: { fullCode: "DIR/A" } },
            },
          },
          {
            values: {
              mail: "martin@example.com",
              firstName: "Paul",
              lastName: "MARTIN",
              structure: { values: { fullCode: "DIR/B" } },
            },
          },
        ],
      }),
    );

    await expect(
      getOrganizationPathFromMaia("MARTIN@example.com"),
    ).resolves.toBe("DIR/B");
  });
});
