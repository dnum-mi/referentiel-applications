import { test } from "../fixtures/test";
import { ChromePage, loginAs } from "../pom";

for (const role of ["admin", "user"] as const) {
  test(`En-tête avec recherche et accès rapides pour ${role}`, async ({
    page,
  }) => {
    await loginAs(page, role);
    const chrome = new ChromePage(page);
    for (const width of [1440, 1024, 720, 390, 320])
      await chrome.expectHeaderLayout(width);
  });
}
