import { effectScope, ref, nextTick } from "vue";
import { useNotesDialog } from "./use-notes-dialog";

const { save, error } = vi.hoisted(() => ({ save: vi.fn(), error: vi.fn() }));
vi.mock("@/stores/reportStore", () => ({ useReportStore: () => ({ updateNotes: save }) }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: error }) }));

it("synchronise les notes reçues et transmet une seule fois les modifications", async () => {
  const scope = effectScope();
  const notes = ref("ancienne");
  const refresh = vi.fn();
  const dialog = scope.run(() => useNotesDialog(notes, refresh))!;
  try {
    dialog.openDialog();
    notes.value = "récente";
    await nextTick();
    expect(dialog.editedNotes.value).toBe("récente");
    dialog.editedNotes.value = "saisie";
    dialog.handleReset();
    expect(dialog.editedNotes.value).toBe("récente");
    dialog.editedNotes.value = "à enregistrer";
    await Promise.all([dialog.submit("id"), dialog.submit("id")]);
    expect(save).toHaveBeenCalledExactlyOnceWith("id", "à enregistrer");
    expect(refresh).toHaveBeenCalledOnce();
    expect(dialog.isOpen.value).toBe(false);
  } finally {
    scope.stop();
  }
});

it.each(["ouverte", "fermée", "démontée"])("présente une erreur de note au bon endroit, modale %s", async (status) => {
  const scope = effectScope();
  const refresh = vi.fn();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  save.mockRejectedValueOnce(new Error("indisponible"));
  error.mockClear();
  try {
    const dialog = scope.run(() => useNotesDialog("originale", refresh))!;
    dialog.openDialog();
    dialog.editedNotes.value = "saisie";
    const pending = dialog.submit("note");
    if (status === "fermée") dialog.handleClose();
    if (status === "démontée") scope.stop();
    await pending;
    if (status === "ouverte") {
      expect(dialog.submissionError.value).toContain("enregistrement");
      expect(dialog.editedNotes.value).toBe("saisie");
      expect(error).not.toHaveBeenCalled();
    } else {
      expect(error).toHaveBeenCalledWith(expect.stringContaining("enregistrement"));
      expect(dialog.submissionError.value).toBe("");
    }
    expect(refresh).not.toHaveBeenCalled();
  } finally {
    scope.stop();
    log.mockRestore();
  }
});
