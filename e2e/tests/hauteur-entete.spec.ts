import { test } from "../fixtures/test";
import { ChromePage, loginAs } from "../pom";

for (const role of ["admin", "user"] as const) {
  test(`En-tête compact et recherche réservée au catalogue pour ${role}`, async ({
    page,
  }) => {
    await loginAs(page, role);
    const chrome = new ChromePage(page);
    await chrome.open();
    await chrome.expectQuickSearchAbsent();
    for (const width of [320, 390, 720, 1024, 1440])
      await chrome.expectHeaderLayout(width);
    await chrome.navigateViaSpaToSearch();
    for (const width of [1440, 1024, 770, 390, 320]) {
      await chrome.expectHeaderLayout(width);
      await chrome.expectCatalogueSearch(width);
    }
  });
}
