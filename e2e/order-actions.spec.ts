import { as, expect, expectNotFrozen, test } from "./fixtures";
import type { Page } from "@playwright/test";
import { createOrder, drawer } from "./helpers";

/** ⋯ → Annuler la commande → confirmer : la commande passe « Annulée ». */
async function cancelFromMenu(page: Page) {
  await page.getByRole("button", { name: "Autres actions sur la commande" }).click();
  await drawer(page).getByRole("button", { name: "Annuler la commande" }).click();
  await expect(drawer(page).getByRole("button", { name: "Garder la commande" })).toBeVisible();
  await drawer(page).getByRole("button", { name: "Annuler la commande" }).click();
  await expect(page.getByText("Commande annulée", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expectNotFrozen(page);
}

/**
 * Le menu ⋯ en HAUT de la fiche commande : sur l'iPhone du client, le bas de
 * la fiche (« Supprimer ») restait hors d'atteinte. Annuler et supprimer se
 * font donc aussi d'ici, sans faire défiler la page.
 */

test.describe("propriétaire", () => {
  as("owner");

  test("supprimer une commande depuis le menu du haut", async ({ page }) => {
    const name = "E2E Menu Suppr";
    await createOrder(page, name, 9);

    await page.getByRole("button", { name: "Autres actions sur la commande" }).click();
    await drawer(page).getByRole("button", { name: "Supprimer cette commande" }).click();
    // La confirmation habituelle, avec le geste sûr par défaut.
    await expect(drawer(page).getByRole("button", { name: "Garder la commande" })).toBeVisible();
    await drawer(page).getByRole("button", { name: "Supprimer définitivement" }).click();

    await expect(page).toHaveURL(/\/fr\/commandes(\?.*)?$/, { timeout: 60_000 });
    await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(0);
    await expectNotFrozen(page);
  });

  test("fermer le menu sans rien faire", async ({ page }) => {
    await createOrder(page, "E2E Menu Garde", 10);
    const url = page.url();
    await page.getByRole("button", { name: "Autres actions sur la commande" }).click();
    await drawer(page).getByRole("button", { name: "Annuler la commande" }).click();
    await drawer(page).getByRole("button", { name: "Garder la commande" }).click();
    await expect(drawer(page)).toHaveCount(0);
    await expect(page).toHaveURL(url);
    await expectNotFrozen(page);

    // Puis l'annulation pour de bon, d'ici aussi : les pièces redeviennent
    // libres (les autres tests en ont besoin).
    await cancelFromMenu(page);
  });
});

test.describe("employé", () => {
  as("staff");

  test("le menu propose l'annulation, jamais la suppression", async ({ page }) => {
    await createOrder(page, "E2E Menu Staff", 11);
    await page.getByRole("button", { name: "Autres actions sur la commande" }).click();
    await expect(drawer(page).getByRole("button", { name: "Annuler la commande" })).toBeVisible();
    await expect(drawer(page).getByRole("button", { name: "Supprimer cette commande" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toHaveCount(0);
    await cancelFromMenu(page);
  });
});
