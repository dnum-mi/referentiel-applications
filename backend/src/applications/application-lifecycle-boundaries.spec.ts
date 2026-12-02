jest.mock("src/metadatas/metadatas.service", () => ({
  MetadatasService: class {},
}));
import { isDeleted } from "./constants/status-groups";
import { ApplicationService } from "./application.service";
import { ApplicationRepository } from "./infrastructure/repository/application.repository";
import type { Requestor } from "src/user/entities/user.entity";

it("crée la fiche même lorsque le type d'acteur Créateur n'est pas configuré", async () => {
  const application = { id: "a", label: "Nouvelle application" };
  const tx = {
    application: { create: jest.fn().mockResolvedValue(application) },
    applicationStatus: { create: jest.fn().mockResolvedValue({}) },
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ email: "a@example.test", organizationId: null }),
    },
    actorType: { findFirst: jest.fn().mockResolvedValue(null) },
    actor: { create: jest.fn() },
  };
  const metadata = { createMetadata: jest.fn().mockResolvedValue({}) };
  const search = { scheduleRefresh: jest.fn() };
  const service = new ApplicationService(
    {
      $transaction: async (run: (client: typeof tx) => Promise<unknown>) =>
        run(tx),
    } as never,
    undefined,
    { findByNames: async () => [] } as never,
    metadata as never,
    undefined,
    undefined,
    { can: async () => true } as never,
    search as never,
    { updateCurrentStatus: jest.fn() } as never,
    undefined,
  );
  jest.spyOn(service, "updateApplicationQuality").mockResolvedValue(undefined);
  await expect(
    service.createApplication({ id: "u" } as Requestor, {
      label: application.label,
      shortName: "NA",
      description: "Description",
      status: { status: "under_construction" },
    }),
  ).resolves.toEqual(application);
  expect(tx.application.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ priorityRestart: null }),
    }),
  );
  expect(tx.actor.create).not.toHaveBeenCalled();
  expect(metadata.createMetadata).toHaveBeenCalledTimes(1);
  expect(search.scheduleRefresh).toHaveBeenCalled();
});

it("charge une page vide avec la pagination par défaut", async () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const tx = { application: { findMany } };
  const repo = new ApplicationRepository({
    $transaction: async (run: (client: typeof tx) => Promise<unknown>) =>
      run(tx),
  } as never);
  await expect(
    repo.findMatchingApplicationsPage({}, {}, () => []),
  ).resolves.toMatchObject({ results: [], total: 0, averageIq: 0 });
  expect(findMany).toHaveBeenCalledTimes(1);
});

it.each([
  ["deleted", true],
  ["decommissioned", false],
  [undefined, false],
] as const)(
  "ne confond pas le statut supprimé et le retrait du service (%s)",
  (status, expected) => {
    expect(isDeleted(status)).toBe(expected);
  },
);
