import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 375, height: 800 },
]) {
  test(`consulte les sources au clavier, change d'application et reste en lecture seule (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const requests: string[] = [];
    await page.route("**/api/v2/**", async (route) => {
      expect(route.request().method()).toBe("GET");
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/users"))
        await route.fulfill({ json: { results: [{ id: "user", email: "alice@example.test" }], total: 1 } });
      else if (url.pathname.endsWith("/applications"))
        await route.fulfill({
          json: {
            results: [
              { id: "app-a", label: "Application A" },
              { id: "app-b", label: "Application B" },
            ],
            technicalDebtPoints: [],
            total: 2,
          },
        });
      else if (url.pathname.endsWith("/permission-diagnostics")) {
        const isA = url.searchParams.get("applicationId") === "app-a";
        requests.push(url.searchParams.get("applicationId")!);
        await route.fulfill({
          json: {
            context: "account",
            generatedAt: "2026-12-11T12:00:00.000Z",
            user: {
              id: "user",
              email: "alice@example.test",
              role: "VISITOR",
              type: "human",
              isBlocked: false,
              scopeOrganizationPath: null,
            },
            application: { id: isA ? "app-a" : "app-b", label: isA ? "Application A" : "Application B" },
            assignments: isA
              ? [
                  {
                    id: "actor",
                    kind: "individual",
                    organizationPath: "/MI",
                    actorType: { id: "type", code: "RSSI", label: "Responsable SSI", role: { id: "role", code: "SSI", label: "Sécurité" } },
                  },
                ]
              : [],
            defaultActorType: null,
            permissions: [
              {
                permission: "ComplianceRead",
                label: "Lecture des conformités",
                scope: "application",
                granted: true,
                sources: [
                  { kind: "individual-permission", label: "Permission individuelle" },
                  ...(isA ? [{ kind: "actor-role", label: "Rôle Sécurité (SSI) hérité de Responsable SSI" }] : []),
                ],
              },
              {
                permission: "ComplianceWrite",
                label: "Écriture des conformités",
                scope: "application",
                granted: isA,
                sources: isA ? [{ kind: "actor-role", label: "Rôle Sécurité (SSI) hérité de Responsable SSI" }] : [],
              },
              {
                permission: "AppList",
                label: "Liste des applications",
                scope: "global",
                granted: true,
                sources: [{ kind: "global-role", label: "Rôle global : Utilisateur" }],
              },
            ],
          },
        });
      } else throw new Error(`Requête inattendue : ${url.pathname}`);
    });
    await page.goto("/tests/browser/fixtures/permissionDiagnostic.html");
    const user = page.getByRole("combobox", { name: "Utilisateur", exact: true });
    const application = page.getByRole("combobox", { name: "Application", exact: true });
    const consult = page.getByRole("button", { name: "Consulter les droits" });
    await expect(consult).toBeDisabled();
    await user.fill("alice");
    await expect(page.getByRole("option", { name: "alice@example.test" })).toBeVisible();
    await user.press("ArrowDown");
    await user.press("Enter");
    await expect(user).toBeFocused();
    await application.fill("Application");
    await expect(page.getByRole("option", { name: "Application A" })).toBeVisible();
    await application.press("ArrowDown");
    await application.press("Enter");
    await consult.focus();
    await consult.press("Enter");
    const result = page.getByTestId("diagnostic-result");
    await expect(result).toBeVisible();
    await expect(result.getByTestId("diagnostic-ComplianceRead").locator("li")).toHaveCount(2);
    await expect(result.getByTestId("diagnostic-ComplianceWrite")).toContainText("Accordé");
    await expect(result.getByRole("button")).toHaveCount(0);
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="permission-diagnostic"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
    await application.fill("Application");
    await expect(result).toHaveCount(0);
    await expect(consult).toBeDisabled();
    await expect(page.getByRole("option", { name: "Application B" })).toBeVisible();
    await application.press("ArrowDown");
    await application.press("ArrowDown");
    await application.press("Enter");
    await consult.focus();
    await consult.press("Enter");
    await expect(result).toContainText("Application B");
    await expect(result).not.toContainText("Responsable SSI");
    await expect(result.getByTestId("diagnostic-ComplianceRead").locator("li")).toHaveCount(1);
    await expect(result.getByTestId("diagnostic-ComplianceWrite")).toContainText("Refusé");
    expect(requests).toEqual(["app-a", "app-b"]);
  });
}
