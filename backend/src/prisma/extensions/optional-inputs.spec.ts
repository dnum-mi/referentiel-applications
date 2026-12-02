import { requestContext } from "src/common/request-context";
import { metadataImpersonatorExtension } from "./metadata-impersonator.extension";
import { paginationExtension } from "./pagination.extension";

function definition<T>(extension: unknown): T {
  return (extension as (client: { $extends: (value: T) => T }) => T)({
    $extends: (value) => value,
  });
}

it("pagine sans options en conservant toutes les lignes", async () => {
  const config = definition<{
    model: {
      $allModels: {
        paginate: (this: unknown, args?: unknown) => Promise<unknown>;
      };
    };
  }>(paginationExtension);
  const context = {
    findMany: jest.fn().mockResolvedValue([{ id: "a" }]),
    count: jest.fn().mockResolvedValue(1),
  };
  await expect(config.model.$allModels.paginate.call(context)).resolves.toEqual(
    { results: [{ id: "a" }], total: 1 },
  );
  expect(context.findMany).toHaveBeenCalledWith({
    skip: undefined,
    take: undefined,
  });
});

it.each([undefined, "admin"])(
  "crée une métadonnée en lot avec un contexte %s",
  async (impersonatorId) => {
    type Args = { data: Record<string, unknown> | Record<string, unknown>[] };
    const config = definition<{
      query: {
        metadata: {
          createMany: (input: {
            args: Args;
            query: (args: Args) => Promise<unknown>;
          }) => Promise<unknown>;
        };
      };
    }>(metadataImpersonatorExtension);
    const args: Args = { data: { description: "historique" } };
    const query = jest.fn().mockResolvedValue({ count: 1 });
    await expect(
      requestContext.run({ impersonatorId }, () =>
        config.query.metadata.createMany({ args, query }),
      ),
    ).resolves.toEqual({ count: 1 });
    expect(query).toHaveBeenCalledWith({
      data: impersonatorId
        ? { description: "historique", impersonatorId }
        : { description: "historique" },
    });
  },
);
