import { effectScope, reactive, ref, type EffectScope, type Ref } from "vue";
import { RelationType, type RelationDto } from "@/client/types.gen";
import { useRelationManager } from "./use-relation-manager";
import { RelationReadError } from "@/models/relations";

const { addSuccessMessage, addErrorMessage, deleteRelation } = vi.hoisted(() => ({
  addSuccessMessage: vi.fn(),
  addErrorMessage: vi.fn(),
  deleteRelation: vi.fn(),
}));
const storeMock = reactive({
  relations: [] as (RelationDto & { isSource: boolean })[],
  activeApplicationId: "app-a" as string | null,
  contextVersion: 0,
  fetchRelationsByApplication: vi.fn(),
  createRelation: vi.fn(),
  updateRelation: vi.fn(),
});
vi.mock("@/stores/relationStore", () => ({ useRelationStore: () => storeMock }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage, addErrorMessage }) }));
vi.mock("@/api/index", () => ({ default: { relationControllerDelete: deleteRelation } }));

function makeRelation(overrides: Partial<RelationDto & { isSource: boolean }> = {}) {
  return {
    id: "rel-1",
    applicationSourceId: "app-a",
    applicationTargetId: "app-b",
    sourceApplication: { id: "app-a", label: "Application A" },
    targetApplication: { id: "app-b", label: "Application B" },
    type: RelationType.IS_CORRELATED_WITH,
    isSource: true,
    ...overrides,
  } as RelationDto & { isSource: boolean };
}

const scopes: EffectScope[] = [];
function createManager(applicationId = ref("app-a")) {
  const scope = effectScope();
  scopes.push(scope);
  return { manager: scope.run(() => useRelationManager(applicationId))!, applicationId, scope };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
function switchApplication(applicationId: Ref<string>, id: string) {
  applicationId.value = id;
  storeMock.contextVersion++;
  storeMock.activeApplicationId = id;
  storeMock.relations = [makeRelation({ id: `rel-${id}`, applicationSourceId: id })];
}
beforeEach(() => {
  vi.clearAllMocks();
  storeMock.activeApplicationId = "app-a";
  storeMock.contextVersion = 1;
  storeMock.relations = [makeRelation()];
  storeMock.fetchRelationsByApplication.mockResolvedValue(true);
  storeMock.createRelation.mockResolvedValue(true);
  storeMock.updateRelation.mockResolvedValue(true);
  deleteRelation.mockResolvedValue({ response: { ok: true } });
});
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
});

describe("useRelationManager — libellé de la corrélation (#2287)", () => {
  it("affiche le même libellé sur la fiche source et sur la fiche cible", () => {
    const fromSource = createManager().manager.rows.value[0];
    storeMock.activeApplicationId = "app-b";
    storeMock.relations = [makeRelation({ isSource: false })];
    const fromTarget = createManager(ref("app-b")).manager.rows.value[0];
    expect(fromSource.Relation).toBe("Est corrélée à");
    expect(fromTarget.Relation).toBe(fromSource.Relation);
  });

  it("garde les libellés orientés distincts pour les autres types", () => {
    storeMock.relations = [makeRelation({ type: RelationType.IS_PART_OF, isSource: true })];
    const fromSource = createManager().manager.rows.value[0];
    storeMock.activeApplicationId = "app-b";
    storeMock.relations = [makeRelation({ type: RelationType.IS_PART_OF, isSource: false })];
    const fromTarget = createManager(ref("app-b")).manager.rows.value[0];
    expect(fromSource.Relation).toBe("Fait partie de");
    expect(fromTarget.Relation).not.toBe(fromSource.Relation);
  });

  it("présente l'application liée quel que soit le sens de stockage", () => {
    storeMock.activeApplicationId = "app-b";
    storeMock.relations = [makeRelation({ isSource: false })];
    const row = createManager(ref("app-b")).manager.rows.value[0];
    expect(row["Application Source"]).toBe("Application B");
    expect(row["Application Cible"]).toMatchObject({ label: "Application A", id: "app-a" });
  });

  it("lit le même remplacement depuis les fiches du successeur et de l’application remplacée", () => {
    const replacement = makeRelation({ type: RelationType.IN_REPLACEMENT_OF });
    storeMock.relations = [replacement];
    expect(createManager().manager.rows.value[0]).toMatchObject({ Relation: "Remplace", "Application Cible": { label: "Application B" } });
    storeMock.activeApplicationId = "app-b";
    storeMock.relations = [{ ...replacement, isSource: false }];
    expect(createManager(ref("app-b")).manager.rows.value[0]).toMatchObject({
      Relation: "Remplacée par",
      "Application Cible": { label: "Application A" },
    });
  });
});

describe("useRelationManager — suppression de relations (#2383)", () => {
  it.each([403, 409, 500])("garde la confirmation et la sélection après un refus HTTP %i", async (status) => {
    const { manager } = createManager();
    manager.rows.value[0].Actions.delete();
    deleteRelation.mockResolvedValueOnce({ response: { ok: false, status } });
    await manager.confirmDelete();
    expect(addSuccessMessage).not.toHaveBeenCalled();
    expect(storeMock.fetchRelationsByApplication).not.toHaveBeenCalled();
    expect(manager.showDeleteConfirmation.value).toBe(true);
    expect(manager.selectedRelationIds.value).toEqual(["rel-1"]);
    expect(manager.deleteError.value).toContain("réessayer");
    expect(addErrorMessage).toHaveBeenCalledWith(manager.deleteError.value);
    manager.cancelDelete();
    manager.removeSelectedRelations();
    expect(manager.deleteError.value).toBe("");
  });

  it("attend tout le lot et ne rejoue que les échecs HTTP et réseau", async () => {
    const { manager } = createManager();
    manager.selectedRelationIds.value = ["rel-1", "rel-2", "rel-3"];
    manager.removeSelectedRelations();
    const pending = deferred<{ response: { ok: boolean } }>();
    deleteRelation
      .mockRejectedValueOnce(new Error("Réseau"))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ response: { ok: false, status: 409 }, error: {} });
    const operation = manager.confirmDelete();
    await manager.confirmDelete();
    expect(deleteRelation).toHaveBeenCalledTimes(3);
    expect(manager.isDeleting.value).toBe(true);
    expect(storeMock.fetchRelationsByApplication).not.toHaveBeenCalled();
    pending.resolve({ response: { ok: true } });
    await operation;
    expect(addSuccessMessage).not.toHaveBeenCalled();
    expect(storeMock.fetchRelationsByApplication).toHaveBeenCalledExactlyOnceWith("app-a");
    expect(manager.selectedRelationIds.value).toEqual(["rel-1", "rel-3"]);
    expect(manager.showDeleteConfirmation.value).toBe(true);
    expect(manager.deleteError.value).toContain("1 relation supprimée sur 3");
    expect(manager.isDeleting.value).toBe(false);

    deleteRelation.mockClear();
    await manager.confirmDelete();
    expect(deleteRelation.mock.calls.map(([{ path }]) => path.id)).toEqual(["rel-1", "rel-3"]);
    expect(manager.selectedRelationIds.value).toEqual([]);
    expect(manager.showDeleteConfirmation.value).toBe(false);
    expect(manager.deleteError.value).toBe("");
    expect(addSuccessMessage).toHaveBeenCalledOnce();
  });

  it("ignore les demandes de suppression concurrentes sans remplacer la sélection en cours", async () => {
    storeMock.relations = [makeRelation(), makeRelation({ id: "rel-2" })];
    const { manager } = createManager();
    const pending = deferred<{ response: { ok: boolean } }>();
    deleteRelation.mockReturnValueOnce(pending.promise);
    manager.rows.value[0].Actions.delete();
    const operation = manager.confirmDelete();
    manager.cancelDelete();
    manager.rows.value[1].Actions.delete();
    manager.removeSelectedRelations();
    expect(manager.showDeleteConfirmation.value).toBe(false);
    expect(manager.selectedRelationIds.value).toEqual(["rel-1"]);
    expect(deleteRelation).toHaveBeenCalledExactlyOnceWith({ path: { applicationId: "app-a", id: "rel-1" } });
    pending.resolve({ response: { ok: true } });
    await operation;
    expect(manager.isDeleting.value).toBe(false);
    expect(manager.selectedRelationIds.value).toEqual([]);
  });

  it("annonce les deux suppressions confirmées et propose de réessayer la troisième", async () => {
    const { manager } = createManager();
    manager.selectedRelationIds.value = ["rel-1", "rel-2", "rel-3"];
    manager.removeSelectedRelations();
    deleteRelation.mockResolvedValueOnce({ response: { ok: false, status: 409 } });
    await manager.confirmDelete();
    expect(manager.deleteError.value).toContain("2 relations supprimées sur 3.");
    expect(manager.selectedRelationIds.value).toEqual(["rel-1"]);
    expect(manager.showDeleteConfirmation.value).toBe(true);
    expect(addErrorMessage).toHaveBeenCalledWith(manager.deleteError.value);
    expect(addSuccessMessage).not.toHaveBeenCalled();
  });

  it("ignore le bilan si la fiche change entre la relecture et la notification", async () => {
    const { manager, applicationId } = createManager();
    const started = deferred<void>();
    const refresh = deferred<boolean>();
    storeMock.fetchRelationsByApplication.mockImplementationOnce(() => {
      started.resolve();
      return refresh.promise;
    });
    manager.rows.value[0].Actions.delete();
    const operation = manager.confirmDelete();
    await started.promise;
    refresh.resolve(true);
    switchApplication(applicationId, "app-b");
    manager.rows.value[0].Actions.delete();
    await operation;
    expect(manager.selectedRelationIds.value).toEqual(["rel-app-b"]);
    expect(manager.showDeleteConfirmation.value).toBe(true);
    expect(addSuccessMessage).not.toHaveBeenCalled();
    expect(addErrorMessage).not.toHaveBeenCalled();
  });

  it("ne propose pas de supprimer à nouveau après un échec de relecture", async () => {
    const { manager } = createManager();
    manager.rows.value[0].Actions.delete();
    storeMock.fetchRelationsByApplication.mockRejectedValueOnce(new RelationReadError());
    await manager.confirmDelete();
    expect(manager.showDeleteConfirmation.value).toBe(false);
    expect(manager.selectedRelationIds.value).toEqual([]);
    expect(addSuccessMessage).not.toHaveBeenCalled();
    expect(addErrorMessage).toHaveBeenCalledWith(expect.stringContaining("actualisée"));
    await manager.confirmDelete();
    expect(deleteRelation).toHaveBeenCalledOnce();
  });

  it("conserve uniquement les échecs si la relecture du lot partiel échoue", async () => {
    const { manager } = createManager();
    manager.selectedRelationIds.value = ["rel-1", "rel-2"];
    manager.removeSelectedRelations();
    deleteRelation.mockResolvedValueOnce({ response: { ok: true }, error: new Error("Décodage") });
    storeMock.fetchRelationsByApplication.mockRejectedValueOnce(new RelationReadError());
    await manager.confirmDelete();
    expect(manager.selectedRelationIds.value).toEqual(["rel-1"]);
    expect(manager.deleteError.value).toContain("1 relation supprimée sur 2");
    expect(manager.deleteError.value).toContain("actualisée");
    expect(addSuccessMessage).not.toHaveBeenCalled();
  });
});

describe("useRelationManager — contexte de fiche (#2951)", () => {
  it("ne présente pas les relations d'une autre application", () => {
    const { manager, applicationId } = createManager();
    applicationId.value = "app-b";
    expect(manager.rows.value).toEqual([]);
  });

  it("réinitialise sélection, page et modales au changement de fiche et à la purge", () => {
    const { manager, applicationId } = createManager();
    manager.currentPage.value = 4;
    manager.rows.value[0].Actions.edit();
    manager.rows.value[0].Actions.delete();
    manager.openAddRelationModal();
    switchApplication(applicationId, "app-b");
    expect(manager.selectedRelationIds.value).toEqual([]);
    expect(manager.currentPage.value).toBe(0);
    expect(manager.relationToEdit.value).toBeNull();
    expect(manager.showDeleteConfirmation.value).toBe(false);
    expect(manager.isAddRelationModalOpen.value).toBe(false);
    expect(manager.isEditRelationModalOpen.value).toBe(false);
    manager.rows.value[0].Actions.delete();
    storeMock.contextVersion++;
    storeMock.activeApplicationId = null;
    storeMock.relations = [];
    expect(manager.selectedRelationIds.value).toEqual([]);
    expect(manager.showDeleteConfirmation.value).toBe(false);
    expect(manager.rows.value).toEqual([]);
  });

  it("invalide les actions des anciennes lignes même après A → B → A", () => {
    const { manager, applicationId } = createManager();
    const oldRow = manager.rows.value[0];
    switchApplication(applicationId, "app-b");
    switchApplication(applicationId, "app-a");
    oldRow.Actions.edit();
    oldRow.Actions.delete();
    expect(manager.isEditRelationModalOpen.value).toBe(false);
    expect(manager.showDeleteConfirmation.value).toBe(false);
  });

  it("utilise la fiche courante réactive pour modifier une relation entrante", async () => {
    const { manager, applicationId } = createManager();
    switchApplication(applicationId, "app-b");
    const relation = makeRelation({ id: "incoming", applicationTargetId: "app-b", isSource: false });
    storeMock.relations = [relation];
    await manager.handleUpdateRelation(relation);
    expect(storeMock.updateRelation).toHaveBeenCalledWith(relation, "app-b");
    expect(addSuccessMessage).toHaveBeenCalledOnce();
  });

  it.each(["success", "failure"] as const)(
    "ignore une modification tardive (%s) sans fermer la modale de la nouvelle fiche",
    async (outcome) => {
      const pending = deferred<boolean>();
      storeMock.updateRelation.mockReturnValueOnce(pending.promise);
      const { manager, applicationId } = createManager();
      const operation = manager.handleUpdateRelation(makeRelation());
      switchApplication(applicationId, "app-b");
      manager.rows.value[0].Actions.edit();
      if (outcome === "success") pending.resolve(true);
      else pending.reject(new Error("Ancien contexte"));
      await operation;
      expect(manager.isEditRelationModalOpen.value).toBe(true);
      expect(manager.relationToEdit.value?.id).toBe("rel-app-b");
      expect(addSuccessMessage).not.toHaveBeenCalled();
      expect(addErrorMessage).not.toHaveBeenCalled();
    },
  );

  it("ignore une création terminée après A → B → A", async () => {
    const pending = deferred<boolean>();
    storeMock.createRelation.mockReturnValueOnce(pending.promise);
    const { manager, applicationId } = createManager();
    const operation = manager.handleCreateRelation(makeRelation());
    switchApplication(applicationId, "app-b");
    switchApplication(applicationId, "app-a");
    manager.openAddRelationModal();
    pending.resolve(true);
    await operation;
    expect(manager.isAddRelationModalOpen.value).toBe(true);
    expect(addSuccessMessage).not.toHaveBeenCalled();
  });

  it("ferme la modale si la création a réussi et que seule la relecture a échoué", async () => {
    storeMock.createRelation.mockRejectedValueOnce(new RelationReadError());
    const { manager } = createManager();
    manager.openAddRelationModal();
    await manager.handleCreateRelation({ successorId: "app-b" });
    expect(manager.isAddRelationModalOpen.value).toBe(false);
    expect(addErrorMessage).toHaveBeenCalledWith("Relation créée. La liste des relations n’a pas pu être actualisée.");
  });

  it("ne relance pas un chargement de l'ancienne fiche après suppression groupée", async () => {
    const pending = deferred<{ response: { ok: boolean } }>();
    deleteRelation.mockReturnValueOnce(pending.promise);
    const { manager, applicationId } = createManager();
    manager.selectedRelationIds.value = ["rel-1"];
    const operation = manager.confirmDelete();
    expect(deleteRelation).toHaveBeenCalledWith({ path: { applicationId: "app-a", id: "rel-1" } });
    switchApplication(applicationId, "app-b");
    manager.rows.value[0].Actions.delete();
    pending.resolve({ response: { ok: true } });
    await operation;
    expect(storeMock.fetchRelationsByApplication).not.toHaveBeenCalled();
    expect(manager.selectedRelationIds.value).toEqual(["rel-app-b"]);
    expect(manager.showDeleteConfirmation.value).toBe(true);
    expect(addSuccessMessage).not.toHaveBeenCalled();
  });

  it("ignore les effets d'une mutation après démontage", async () => {
    const pending = deferred<boolean>();
    storeMock.createRelation.mockReturnValueOnce(pending.promise);
    const { manager, scope } = createManager();
    const operation = manager.handleCreateRelation(makeRelation());
    scope.stop();
    pending.resolve(true);
    await operation;
    expect(addSuccessMessage).not.toHaveBeenCalled();
  });
});
