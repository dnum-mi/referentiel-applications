import { expect } from "@playwright/test";
import { BasePage } from "./base.page";

/** Page Object — Page d'accueil publique (`/`, `HomePage`). */
export class HomePage extends BasePage {
  private title = () => this.byTestId("home-title");
  private betaTitle = () =>
    this.page.getByRole("heading", { name: "Envie de devenir beta testeur ?" });
  private betaContactLink = () =>
    this.page.getByRole("link", { name: /Contacter l’équipe sur Tchap/ });

  async open(): Promise<void> {
    await this.goto("/");
    await expect(this.title()).toBeVisible();
  }

  /** Atteint la home sans être redirigé vers Keycloak (page publique, `requiresAuth: false`). */
  async openExpectingPublicAccess(): Promise<void> {
    await this.goto("/");
    await expect(this.title()).toBeVisible();
    await expect(this.page).not.toHaveURL(/\/realms\//);
  }

  async expectIntroductionWithoutTiles(): Promise<void> {
    const intro = this.byTestId("home-introduction");
    await expect(intro).toBeVisible();
    await expect(intro).toHaveJSProperty("tabIndex", -1);
    await intro.hover();
    await expect(intro).not.toHaveCSS("cursor", "pointer");
    const main = this.page.getByRole("main");
    await expect(
      main.getByRole("heading", { name: "Objectifs du référentiel" }),
    ).toHaveCount(0);
    await expect(main.locator(".fr-tile")).toHaveCount(0);
  }

  /** L'invitation obsolète à devenir beta testeur et son lien dédié sont absents. */
  async expectBetaSectionAbsent(): Promise<void> {
    await expect(this.betaTitle()).toHaveCount(0);
    await expect(this.betaContactLink()).toHaveCount(0);
  }
}
