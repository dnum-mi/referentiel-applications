import { onTestFinished } from "vitest";
import { effectScope, ref, reactive } from "vue";
import { RelationType, type RelationDto } from "@/client";
import { useRelationManager } from "./use-relation-manager";

const { remove, error, success } = vi.hoisted(() => ({ remove: vi.fn(), error: vi.fn(), success: vi.fn() }));
const relation = {
  id: "r1",
  applicationSourceId: "a",
  applicationTargetId: "b",
  isSource: true,
  type: RelationType.IS_PART_OF,
  sourceApplication: { id: "a", label: "Source" },
  targetApplication: { id: "b", label: "Cible" },
  mediationService: null,
  mediationServiceId: null,
};
const store = reactive({
  activeApplicationId: "a",
  contextVersion: 1,
  relations: [relation] as Array<RelationDto & { isSource: boolean }>,
  fetchRelationsByApplication: vi.fn(),
  createRelation: vi.fn(),
  updateRelation: vi.fn(),
});
vi.mock("@/stores/relationStore", () => ({ useRelationStore: () => store }));
vi.mock("@/api/index", () => ({ default: { relationControllerDelete: remove } }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: error, addSuccessMessage: success }) }));

function open() {
  const scope = effectScope();
  const id = ref("a");
  const manager = scope.run(() => useRelationManager(id))!;
  onTestFinished(() => scope.stop());
  return manager;
}

beforeEach(() => {
  vi.resetAllMocks();
  store.activeApplicationId = "a";
  store.relations = [relation];
  remove.mockResolvedValue({ response: { ok: true } });
  store.fetchRelationsByApplication.mockResolvedValue(true);
});

it("utilise les identifiants si les libellés de relation sont absents", () => {
  const manager = useRelationManager("a");
  const unnamed = {
    ...relation,
    sourceApplication: { id: "a", label: "" },
    targetApplication: { id: "b", label: "" },
    type: "nouveau" as RelationType,
  };
  store.relations = [unnamed, { ...unnamed, id: "r2", applicationSourceId: "", applicationTargetId: "" }];
  expect(manager.rows.value[0]).toMatchObject({ "Application Source": "a", "Application Cible": { label: "b" }, Relation: "nouveau" });
  expect(manager.rows.value[1]).toMatchObject({
    "Application Source": "❌ Source inconnue",
    "Application Cible": { label: "❌ Cible inconnue" },
  });
});

it("demande une sélection, permet l'annulation puis confirme uniquement les lignes supprimées", async () => {
  const manager = open();
  manager.removeSelectedRelations();
  expect(error).toHaveBeenCalledWith("Aucune sélection.");
  manager.selectedRelationIds.value = ["r1", "r2"];
  manager.removeSelectedRelations();
  expect(manager.showDeleteConfirmation.value).toBe(true);
  manager.cancelDelete();
  expect(manager.showDeleteConfirmation.value).toBe(false);
  expect(remove).not.toHaveBeenCalled();
  manager.removeSelectedRelations();
  await manager.confirmDelete();
  expect(remove.mock.calls.map(([request]) => request.path)).toEqual([
    { applicationId: "a", id: "r1" },
    { applicationId: "a", id: "r2" },
  ]);
  expect(store.fetchRelationsByApplication).toHaveBeenCalledWith("a");
  expect(manager.selectedRelationIds.value).toEqual([]);
  expect(manager.showDeleteConfirmation.value).toBe(false);
  expect(success).toHaveBeenCalledOnce();
});

it("garde la confirmation et les choix après une erreur de transport", async () => {
  const manager = open();
  manager.rows.value[0].Actions.delete();
  remove.mockRejectedValueOnce(new Error("réseau"));
  await manager.confirmDelete();
  expect(manager.selectedRelationIds.value).toEqual(["r1"]);
  expect(manager.showDeleteConfirmation.value).toBe(true);
  expect(success).not.toHaveBeenCalled();
});

it("ne confirme pas une suppression si la relecture n'a pas été publiée", async () => {
  store.fetchRelationsByApplication.mockResolvedValueOnce(false);
  const manager = open();
  manager.rows.value[0].Actions.delete();
  await manager.confirmDelete();
  expect(success).not.toHaveBeenCalled();
});

it("ne relance pas une action si le contexte courant a changé", async () => {
  const manager = open();
  store.activeApplicationId = "autre";
  manager.openAddRelationModal();
  expect(manager.isAddRelationModalOpen.value).toBe(false);
  await manager.confirmDelete();
  await manager.handleCreateRelation(relation);
  await manager.handleUpdateRelation(relation);
  expect(remove).not.toHaveBeenCalled();
  expect(store.createRelation).not.toHaveBeenCalled();
  expect(store.updateRelation).not.toHaveBeenCalled();
});

it("réserve le message de refus spécifique aux successeurs puis autorise une nouvelle tentative", async () => {
  store.createRelation
    .mockRejectedValueOnce(new Error("refus", { cause: 403 }))
    .mockRejectedValueOnce(new Error("réseau"))
    .mockResolvedValueOnce(true);
  const manager = open();
  manager.openAddRelationModal();
  await manager.handleCreateRelation({ successorId: "b" });
  expect(manager.successorForbidden.value).toBe(true);
  expect(manager.isAddRelationModalOpen.value).toBe(true);
  expect(error).not.toHaveBeenCalled();
  await manager.handleCreateRelation(relation);
  expect(manager.successorForbidden.value).toBe(false);
  expect(error).toHaveBeenCalledWith(expect.stringContaining("création"));
  await expect(manager.handleCreateRelation(relation)).resolves.toBe(true);
  expect(success).toHaveBeenCalledWith(expect.stringContaining("créée"));
  expect(manager.isAddRelationModalOpen.value).toBe(false);
});

it("évite les doubles soumissions et les mises à jour de lignes disparues", async () => {
  const manager = open();
  store.createRelation.mockResolvedValueOnce(false);
  store.updateRelation.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("réseau"));
  await Promise.all([manager.handleCreateRelation(relation), manager.handleCreateRelation(relation)]);
  expect(store.createRelation).toHaveBeenCalledOnce();
  await manager.handleUpdateRelation({ ...relation, id: "absente" });
  expect(store.updateRelation).not.toHaveBeenCalled();
  manager.rows.value[0].Actions.edit();
  await manager.handleUpdateRelation(relation);
  await manager.handleUpdateRelation(relation);
  expect(manager.isEditRelationModalOpen.value).toBe(true);
  expect(error).toHaveBeenCalledWith(expect.stringContaining("mise à jour"));
  expect(success).not.toHaveBeenCalled();
});

it("ignore les refus différés de création et de suppression après changement de fiche", async () => {
  const manager = open();
  manager.rows.value[0].Actions.delete();
  remove.mockRejectedValueOnce(new Error("ancienne suppression"));
  store.createRelation.mockRejectedValueOnce(new Error("ancienne création"));
  const pending = Promise.all([manager.confirmDelete(), manager.handleCreateRelation(relation)]);
  store.activeApplicationId = "autre";
  await pending;
  expect(error).not.toHaveBeenCalled();
  expect(success).not.toHaveBeenCalled();
});
