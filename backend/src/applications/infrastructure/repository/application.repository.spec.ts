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
