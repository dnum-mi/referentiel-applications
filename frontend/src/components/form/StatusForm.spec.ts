import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import StatusForm from "./StatusForm.vue";
import LinkForm from "./LinkForm.vue";

afterEach(cleanup);

it("envoie le statut choisi, sa version et la date, sans mutation du statut initial", async () => {
  const initialData = { status: "in_production" as const, version: "2.0", statusDate: new Date(2026, 1, 1) };
  const { emitted, rerender } = render(StatusForm, { props: { initialData } });
  const status = screen.getByRole("combobox");
  expect(status).toHaveValue("in_production");
  expect(screen.getByTestId("status-date-input")).toHaveValue("2026-02-01");
  await fireEvent.update(status, "decommissioned");
  await fireEvent.update(screen.getByTestId("status-date-input"), "2026-03-10");
  await fireEvent.update(screen.getByTestId("status-version-input"), "2.1");
  await fireEvent.click(screen.getByTestId("status-submit-btn"));
  expect(emitted().submit).toEqual([[{ status: "decommissioned", version: "2.1", statusDate: "2026-03-10" }]]);
  expect(initialData.status).toBe("in_production");
  await rerender({ isSubmitting: true });
  expect(screen.getByTestId("status-submit-btn")).toBeDisabled();
  expect(screen.getByTestId("status-submit-btn")).toHaveTextContent("En cours");
});

it("présente une création vide et peut l'annuler", async () => {
  const { emitted } = render(StatusForm);
  expect(screen.getByRole("combobox")).toHaveValue("");
  expect(screen.getByTestId("status-version-input")).toHaveValue("");
  await fireEvent.click(screen.getByTestId("status-cancel-btn"));
  expect(emitted().cancel).toEqual([[]]);
  expect(emitted().submit).toBeUndefined();
});

it("bloque les envois supplémentaires d’un lien en cours d’enregistrement", async () => {
  const { emitted } = render(LinkForm, { props: { isSubmitting: true } });
  expect(screen.getByTestId("link-submit-btn")).toBeDisabled();
  await fireEvent.submit(screen.getByTestId("link-form"));
  expect(emitted().submit).toBeUndefined();
  expect(screen.queryByText(/Veuillez compléter/)).toBeNull();
  await fireEvent.click(screen.getByTestId("link-cancel-btn"));
  expect(emitted().cancel).toEqual([[]]);
});
