import { createPinia, setActivePinia } from "pinia";
import { formatMessage, useToasterStore } from "./toasterStore";

describe("toasterStore", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("laisse le temps de lire le message jusqu'à sa fermeture", () => {
    const store = useToasterStore();
    store.addErrorMessage("Enregistrement refusé");
    vi.advanceTimersByTime(60_000);
    expect(store.messages).toHaveLength(1);
    expect(store.messages[0].closeable).toBe(true);
    store.removeMessage(store.messages[0].id);
    expect(store.messages).toHaveLength(0);
  });
});

it("complète uniquement les paramètres de présentation manquants", () => {
  const message = {
    id: "confirm",
    type: "success" as const,
    titleTag: "h2" as const,
    closeable: false,
    description: "Sauvegarde",
    timeout: 3000,
  };
  expect(formatMessage(message)).toEqual(message);
  expect(formatMessage({ description: "Chargement" })).toEqual({
    id: expect.stringMatching(/^toaster-[a-z0-9]{5}$/),
    description: "Chargement",
    titleTag: "h3",
    closeable: true,
    type: "info",
    timeout: 0,
  });
});

it("remplace la notification temporisée et annule sa première échéance", () => {
  vi.useFakeTimers();
  try {
    setActivePinia(createPinia());
    const store = useToasterStore();
    const message = { id: "save", description: "En cours", timeout: 1000 };
    store.addErrorMessage("");
    store.addMessage(message);
    vi.advanceTimersByTime(500);
    store.addSuccessMessage({ ...message, description: "Terminé" });
    vi.advanceTimersByTime(500);
    expect(store.messages.map((m) => m.description)).toEqual(["Terminé"]);
    vi.advanceTimersByTime(500);
    expect(store.messages).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
