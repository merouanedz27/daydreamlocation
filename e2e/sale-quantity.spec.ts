import { as, expect, expectNotFrozen, test } from "./fixtures";
import { drawer } from "./helpers";

/**
 * VENTE au compteur : un modèle dans une taille = une ligne, avec un compteur
 * (− / nombre / +). Chaque unité reste une PIÈCE du stock ; « + » prend la
 * suivante libre, et on ne dépasse jamais ce qui reste en boutique.
 * Stock : `e2e/sale-stock.sql` (5 paires « E2E Chaussettes », taille 42).
 */
as("owner");

test("vendre plusieurs paires du même article avec le compteur", async ({ page }) => {
  await page.goto("/fr/commandes/vente");
  await page.getByRole("button", { name: "Liste" }).click();
  const d = drawer(page);
  await d.getByRole("searchbox").fill("E2E Chaussettes");
  // UNE ligne pour le modèle dans sa taille, avec ce qu'il en reste.
  const option = d.locator('li[role="option"]').filter({ hasText: "E2E Chaussettes" });
  await expect(option).toHaveCount(1);
  const dispo = (await option.textContent())!.match(/(\d+) dispo/);
  expect(dispo, "nombre disponible affiché").toBeTruthy();
  const available = Number(dispo![1]);
  expect(available).toBeGreaterThanOrEqual(3);
  await option.locator("button").first().click();
  await expect(d).toBeHidden();

  const qty = page.getByRole("textbox", { name: "Quantité — E2E Chaussettes" });
  await expect(qty).toHaveValue("1");

  // « + » deux fois : trois paires, le prix suit (3 × 300).
  const plus = page.getByRole("button", { name: "Ajouter un E2E Chaussettes" });
  await plus.click();
  await plus.click();
  await expect(qty).toHaveValue("3");
  await expect(page.locator("#s-price")).toHaveValue(/^900/);

  // Taper plus que le stock : on s'arrête à ce qui reste, et on le dit.
  await qty.fill("99");
  await qty.press("Enter");
  await expect(qty).toHaveValue(String(available));
  await expect(page.getByText(`Seulement ${available} disponibles`)).toBeVisible();
  await expect(plus).toBeDisabled();

  // « − » retire une paire ; 0 vide la ligne.
  await page.getByRole("button", { name: "Retirer un E2E Chaussettes" }).click();
  await expect(qty).toHaveValue(String(available - 1));
  await qty.fill("0");
  await qty.press("Enter");
  await expect(qty).toHaveCount(0);
  await expectNotFrozen(page);
});
