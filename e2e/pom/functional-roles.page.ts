import { expect } from "@playwright/test";
import { AdminPage } from "./admin.page";

export class FunctionalRolesPage extends AdminPage {
  async expectMatrixRight(
    type: string,
    right: "Technology" | "Compliance",
    value: string,
  ) {
    const row = this.byTestId("role-matrix-table")
      .getByRole("row")
      .filter({
        has: this.byTestId(`role-matrix-actor-${type}`),
      });
    const cell = row.getByTestId(new RegExp(`-${right}$`));
    const level = value === "RW" ? "Write" : value === "RO" ? "Read" : "none";
    await expect(cell.getByRole("combobox")).toHaveValue(level);
  }

  async expectRoleDetails(
    code: string,
    actors: string[],
    rights: Record<string, string>,
  ) {
    const detail = this.byTestId("admin-role-type-detail-modal");
    await expect(detail.getByTestId("role-type-detail-code")).toHaveText(code);
    for (const actor of actors)
      await expect(
        detail.getByTestId("role-type-detail-actor-types"),
      ).toContainText(actor);
    for (const [key, value] of Object.entries(rights))
      await expect(detail.getByTestId(`role-perm-value-${key}`)).toHaveText(
        value,
      );
  }

  async expectRoleLabel(label: string) {
    await expect(this.byTestId("role-type-detail-label")).toHaveText(label);
  }

  async setComplianceWrite(
    enabled: boolean,
    impact?: { included: string[]; excluded: string },
  ) {
    const detail = this.byTestId("admin-role-type-detail-modal");
    const compliance = detail.getByTestId("role-perm-value-Compliance");
    const read = "Lecture seule";
    const write = "Lecture et écriture";
    await expect(compliance).toHaveText(enabled ? read : write);
    await detail.getByTestId("role-edit").click();
    // Le bouton fait défiler aucun droit, lecture, puis lecture et écriture.
    await compliance.getByRole("button").click();
    if (!enabled) await compliance.getByRole("button").click();
    await detail.getByTestId("role-preview").click();
    await expect(compliance).toContainText(
      enabled ? `${read} → ${write}` : `${write} → ${read}`,
    );
    if (impact) {
      const preview = detail.getByTestId("role-permission-impact");
      for (const name of impact.included)
        await expect(preview).toContainText(name);
      await expect(preview).not.toContainText(impact.excluded);
    }
    await detail.getByTestId("role-confirm").click();
    await expect(compliance).toHaveText(enabled ? write : read);
    await this.page.keyboard.press("Escape");
    await expect(detail).toBeHidden();
  }

  async reassignRole(
    type: string,
    role: string,
    options?: { cancel: boolean; change: RegExp; assignments: string[] },
  ) {
    const name = "Modifier le rôle d’un type d’acteur";
    await this.page.getByRole("button", { name }).click();
    const dialog = this.page.getByRole("dialog", { name });
    await dialog.getByLabel("Type d’acteur").selectOption(type);
    await dialog.getByLabel("Nouveau rôle").selectOption(role);
    await dialog.getByRole("button", { name: "Prévisualiser" }).click();
    if (options) {
      await expect(dialog).toContainText(options.change, {
        useInnerText: true,
      });
      for (const assignment of options.assignments)
        await expect(
          dialog.getByText(assignment, { exact: true }),
        ).toBeVisible();
    }
    await dialog
      .getByRole("button", {
        name: options?.cancel ? "Annuler" : "Confirmer le changement de rôle",
      })
      .click();
    await expect(dialog).toBeHidden();
  }

  async openPermissionHistory() {
    await this.byTestId("app-perms-history-btn").click();
    await expect(this.byTestId("app-perms-matrix-history-table")).toBeVisible();
  }

  async expectPermissionEvent(
    id: string,
    operation: string,
    change: string,
    details?: { object: string; author?: string; date?: string },
  ) {
    const row = this.byTestId("app-perms-matrix-history-table")
      .getByRole("row")
      .filter({ hasText: operation })
      .filter({ hasText: id });
    await expect(row).toContainText(change);
    if (details) await expect(row).toContainText(details.object);
    if (details?.author)
      await expect(
        row.getByText(details.author, { exact: true }),
      ).toBeVisible();
    if (details?.date) await expect(row).toContainText(details.date);
  }

  async closePermissionHistory() {
    await this.page.keyboard.press("Escape");
    await expect(this.byTestId("app-perms-matrix-history-table")).toBeHidden();
  }

  private async selectDiagnostic(name: string, value: string) {
    const diagnostic = this.byTestId("permission-diagnostic");
    const field = diagnostic.getByRole("combobox", { name });
    await field.fill(value);
    await expect(diagnostic.getByTestId("diagnostic-result")).toBeHidden();
    await expect(
      diagnostic.getByRole("option", { name: value, exact: true }),
    ).toBeVisible();
    await field.press("ArrowDown");
    await field.press("Enter");
  }

  async openDiagnostic(email: string) {
    await this.page.getByRole("tab", { name: "Diagnostic des droits" }).click();
    await this.selectDiagnostic("Utilisateur", email);
  }

  async expectComplianceSources(
    email: string,
    application: string,
    source: { inherited: string } | { absent: string },
  ) {
    const diagnostic = this.byTestId("permission-diagnostic");
    const result = diagnostic.getByTestId("diagnostic-result");
    const write = result.getByTestId("diagnostic-ComplianceWrite");
    await this.selectDiagnostic("Application", application);
    await diagnostic.getByTestId("diagnostic-submit").click();
    await expect(
      result.getByRole("heading", { name: `${email} — ${application}` }),
    ).toBeVisible();
    await expect(
      result.locator("input, button, select, textarea, [contenteditable=true]"),
    ).toHaveCount(0);
    await expect(write).toContainText("Accordé");
    await expect(write).toContainText("Permission individuelle");
    if ("inherited" in source) {
      await expect(write).toContainText(source.inherited);
    } else {
      await expect(result).toContainText(
        "Aucune affectation applicable sur cette application.",
      );
      await expect(result).not.toContainText(source.absent);
    }
  }
}
