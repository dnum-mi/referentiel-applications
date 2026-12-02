import { ApplicationRepository } from "./application.repository";

it("associe les tags existants et aplatit le nombre de consultations pour l'export", async () => {
  const application = { create: jest.fn(), findMany: jest.fn() };
  const repo = new ApplicationRepository({ application } as never);
  const data = { label: "Alpha", shortName: "A", description: "Fiche" };
  await repo.create(data, [{ name: "prioritaire" }]);
  expect(application.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: {
        ...data,
        labels: undefined,
        quality: 0,
        tags: { connect: [{ name: "prioritaire" }] },
      },
    }),
  );
  application.findMany.mockResolvedValue([
    {
      id: "a",
      _count: { applicationViews: 9 },
      technicalDebtInfo: [],
      rgaaCompliances: [{ score_percentage: 44 }],
    },
  ]);
  await expect(
    repo.findSearchItems({ id: "a" }, { label: "asc" }),
  ).resolves.toEqual([
    {
      id: "a",
      applicationViews: 9,
      technicalDebtInfo: null,
      rgaaScorePercentage: 44,
    },
  ]);
});

it("renvoie un historique de dette vide lorsque la fiche n'a pas d'évaluation", async () => {
  const findMany = jest
    .fn()
    .mockResolvedValue([{ id: "a", technicalDebtInfo: [] }]);
  const aggregate = jest.fn().mockResolvedValue({ _max: { millesime: null } });
  const repo = new ApplicationRepository({
    application: { findMany },
    technicalDebtInfo: { aggregate },
  } as never);
  await expect(repo.findTechnicalDebtPoints({}, {})).resolves.toEqual([
    { id: "a", technicalDebtInfo: null },
  ]);
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      select: expect.objectContaining({
        technicalDebtInfo: expect.objectContaining({ where: undefined }),
      }),
    }),
  );
  await expect(repo.findLatestMillesime()).resolves.toBeNull();
});

it("filtre la dette par millésime et renvoie la liste des campagnes", async () => {
  const findMany = jest
    .fn()
    .mockResolvedValue([{ id: "a", technicalDebtInfo: [{ millesime: 2026 }] }]);
  const years = jest
    .fn()
    .mockResolvedValue([{ millesime: 2026 }, { millesime: 2025 }]);
  const repo = new ApplicationRepository({
    application: { findMany },
    technicalDebtInfo: { findMany: years },
  } as never);
  await expect(repo.findTechnicalDebtPoints({}, {}, 2026)).resolves.toEqual([
    { id: "a", technicalDebtInfo: { millesime: 2026 } },
  ]);
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      select: expect.objectContaining({
        technicalDebtInfo: expect.objectContaining({
          where: { millesime: 2026 },
        }),
      }),
    }),
  );
  await expect(repo.findDistinctMillesimes()).resolves.toEqual([2026, 2025]);
});
