import { expect, type Page } from "@playwright/test";

export class ActorTypeRoleForm {
  constructor(private readonly page: Page) {}

  async create(input: {
    code: string;
    label: string;
    roleTypeId: string;
    roleLabel: string;
  }): Promise<string> {
    await this.page.getByTestId("app-perms-create-actor-type-btn").click();
    const modal = this.page.getByTestId("create-actor-type-modal");
    await expect(modal).toBeVisible();
    await modal.getByLabel("Code *", { exact: true }).fill(input.code);
    await modal.getByLabel("Libellé *", { exact: true }).fill(input.label);
    await expect(
      modal.getByTestId("create-actor-type-submit-btn"),
    ).toBeDisabled();
    await modal
      .getByLabel("Type de rôle *", { exact: true })
      .selectOption(input.roleTypeId);
    await expect(
      modal.getByRole("heading", {
        name: `Permissions héritées de ${input.roleLabel}`,
      }),
    ).toBeVisible();
    await expect(modal.getByTestId("role-perm-value-Compliance")).toHaveText(
      "Lecture et écriture",
    );
    const created = this.page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/actorTypes") &&
        response.request().method() === "POST",
    );
    await modal.getByTestId("create-actor-type-submit-btn").click();
    const response = await created;
    expect(response.status()).toBe(201);
    const actorType = await response.json();
    expect(actorType.roleTypeId).toBe(input.roleTypeId);
    await expect(modal).toBeHidden();
    return actorType.id;
  }
}
