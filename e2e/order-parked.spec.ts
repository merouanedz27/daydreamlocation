import { stateFile } from "./accounts";
import { as, expect, expectNotFrozen, test } from "./fixtures";
import {
  PANTALON,
  VESTE,
  drawer,
  fillCustomer,
  openOrderForm as openForm,
  pickEventDate,
  pickFirstUnit,
  pickStockSize,
  waitAvailability,
} from "./helpers";

/**
 * Commandes EN ATTENTE : plusieurs clients servis en même temps. Le client A
 * est mis de côté, B est enregistré, puis A reprend — sur ce téléphone ou sur
 * celui d'un collègue (file partagée `parked_orders`). L'ouvrir ne le retire
 * pas : il reste jusqu'à l'enregistrement de sa commande ou sa suppression.
 */
as("owner");
// Plusieurs écrans et deux téléphones par test, sur un `next dev` qui compile.
test.setTimeout(360_000);

const DAY = 24;

test("mettre un client en attente, servir le suivant, reprendre le premier", async ({ page }) => {
  // --- Client A : une veste, puis « En attente ».
  await openForm(page);
  await fillCustomer(page, "E2E Attente A");
  await pickEventDate(page, DAY);
  await pickStockSize(page, VESTE);
  await pickFirstUnit(page, VESTE);
  const status = await page.getByText(/Pièce du stock/).first().textContent();
  const vesteRef = status!.replace("Pièce du stock", "").split("·")[0].trim();

  await page.getByRole("button", { name: /Mettre E2E Attente A en attente/ }).click();
  await expect(page.locator("#q-name")).toHaveValue("");
  const chipA = page.getByRole("button", { name: "Reprendre E2E Attente A" });
  await expect(chipA).toBeVisible();

  // Survit au rechargement : la file est en base.
  await page.reload();
  await expect(chipA).toBeVisible();

  // --- Client B, même date : la veste de A est grisée, tenue par A.
  await fillCustomer(page, "E2E Attente B");
  await pickEventDate(page, DAY);
  await page.locator(`#q-slot-${VESTE}`).click();
  await drawer(page).getByRole("searchbox").fill(vesteRef);
  const held = drawer(page).locator('li[role="option"]').first();
  await expect(held).toHaveAttribute("aria-disabled", "true");
  await expect(held).toContainText("en attente — E2E Attente A");
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toBeHidden();

  await pickStockSize(page, VESTE);
  await pickFirstUnit(page, VESTE);
  await pickStockSize(page, PANTALON);
  await pickFirstUnit(page, PANTALON);
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();

  // --- Un seul client attendait : la saisie le reprend aussitôt, sans
  // passer par la liste des commandes.
  await expect(page.locator("#q-name")).toHaveValue("E2E Attente A", { timeout: 60_000 });
  await expect(page).toHaveURL(/\/fr\/commandes\/nouvelle$/);
  await expect(page.getByText(new RegExp(`Pièce du stock ${vesteRef}`))).toBeVisible();
  await expect(page.getByRole("button", { name: /^Reprendre / })).toHaveCount(0);
  await waitAvailability(page);

  // Ouvert, il attend toujours : la page « En attente » le montre encore.
  await page.goto("/fr/commandes/en-attente");
  const cardA = page.getByRole("link", { name: "Reprendre la commande de E2E Attente A" });
  await expect(cardA).toBeVisible();
  await cardA.click();
  await expect(page.locator("#q-name")).toHaveValue("E2E Attente A", { timeout: 60_000 });
  await waitAvailability(page);

  await pickStockSize(page, PANTALON);
  await pickFirstUnit(page, PANTALON);
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  // Plus personne n'attend : le bon à imprimer.
  await expect(page).toHaveURL(/\/fr\/imprimer\/commande\/\d+\?nouvelle=1$/, { timeout: 60_000 });
  await expectNotFrozen(page);
  // Enregistré : lui seul a quitté la file.
  await page.goto("/fr/commandes/en-attente");
  await expect(page.getByText("Aucun client en attente")).toBeVisible();
});

test("plusieurs clients en attente : « Enregistrer » ouvre la page En attente", async ({ page }) => {
  await openForm(page);
  for (const name of ["E2E Attente D", "E2E Attente E"]) {
    await fillCustomer(page, name);
    await page.getByRole("button", { name: new RegExp(`Mettre ${name} en attente`) }).click();
    await expect(page.locator("#q-name")).toHaveValue("");
  }

  await fillCustomer(page, "E2E Attente F");
  await pickEventDate(page, DAY + 1);
  await pickStockSize(page, VESTE);
  await pickFirstUnit(page, VESTE);
  await pickStockSize(page, PANTALON);
  await pickFirstUnit(page, PANTALON);
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();

  await expect(page).toHaveURL(/\/fr\/commandes\/en-attente$/, { timeout: 60_000 });
  await expect(page.getByRole("link", { name: /^Reprendre la commande de / })).toHaveCount(2);
  // L'onglet de la barre basse compte les clients qui attendent.
  await expect(page.getByRole("navigation", { name: "Navigation principale" })).toContainText("En attente (2)");

  await page.getByRole("link", { name: "Reprendre la commande de E2E Attente D" }).click();
  await expect(page.locator("#q-name")).toHaveValue("E2E Attente D", { timeout: 30_000 });
  await expect(page).toHaveURL(/\/fr\/commandes\/nouvelle$/);
  await expect(page.getByRole("button", { name: "Reprendre E2E Attente E" })).toBeVisible();
  await expectNotFrozen(page);

  // La file est partagée : E ne doit pas rester pour les tests suivants.
  await page.getByRole("button", { name: "Retirer E2E Attente E de l'attente" }).click();
  await drawer(page).getByRole("button", { name: "Retirer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reprendre E2E Attente E" })).toHaveCount(0);

  // D, ouvert dans la saisie, attend toujours. Retiré, la saisie se vide aussi.
  await page.goto("/fr/commandes/en-attente");
  await page.getByRole("button", { name: "Retirer E2E Attente D de l'attente" }).click();
  await drawer(page).getByRole("button", { name: "Retirer", exact: true }).click();
  await expect(page.getByText("Aucun client en attente")).toBeVisible();
  await openForm(page);
  await expect(page.locator("#q-name")).toHaveValue("");
});

test("un client mis en attente se reprend sur le téléphone d'un collègue", async ({
  page,
  browser,
}) => {
  // --- Le propriétaire met G en attente, avec une veste.
  await openForm(page);
  await fillCustomer(page, "E2E Attente G");
  await pickEventDate(page, DAY + 2);
  await pickStockSize(page, VESTE);
  await pickFirstUnit(page, VESTE);
  await page.getByRole("button", { name: /Mettre E2E Attente G en attente/ }).click();
  // `exact` : sans lui, « G » trouverait aussi « G2 ».
  const chipG = page.getByRole("button", { name: "Reprendre E2E Attente G", exact: true });
  await expect(chipG).toBeVisible();

  // --- Un employé, sur un AUTRE téléphone, le voit avec le nom de l'auteur.
  const staff = await browser.newContext({ storageState: stateFile("staff") });
  const other = await staff.newPage();
  try {
    await other.goto("/fr/commandes/en-attente");
    const card = other.getByRole("link", { name: "Reprendre la commande de E2E Attente G" });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card).toContainText("par Propriétaire (test)");
    await expect(card).toContainText("1 pièce");

    await card.click();
    await expect(other.locator("#q-name")).toHaveValue("E2E Attente G", { timeout: 60_000 });
    await expect(other.getByText(/Pièce du stock/).first()).toBeVisible();

    // --- Modifié là-bas : le premier téléphone le suit, sans recharger.
    await other.locator("#q-name").fill("E2E Attente G2");
    await other.getByRole("button", { name: /Mettre E2E Attente G2 en attente/ }).click();
    const chipG2 = page.getByRole("button", { name: "Reprendre E2E Attente G2" });
    await expect(chipG2).toBeVisible({ timeout: 60_000 });
    await expect(chipG).toHaveCount(0);

    // --- Retiré là-bas : il disparaît ici aussi.
    await other.getByRole("button", { name: "Retirer E2E Attente G2 de l'attente" }).click();
    await drawer(other).getByRole("button", { name: "Retirer", exact: true }).click();
    await expect(chipG2).toHaveCount(0, { timeout: 60_000 });
  } finally {
    await staff.close();
  }
});

test("deux téléphones modifient le même client : aucune saisie perdue", async ({
  page,
  browser,
}) => {
  await openForm(page);
  await fillCustomer(page, "E2E Attente H");
  await page.getByRole("button", { name: /Mettre E2E Attente H en attente/ }).click();
  await page.getByRole("button", { name: "Reprendre E2E Attente H" }).click();
  await expect(page.locator("#q-name")).toHaveValue("E2E Attente H");

  const staff = await browser.newContext({ storageState: stateFile("staff") });
  const other = await staff.newPage();
  try {
    await other.goto("/fr/commandes/en-attente");
    await other.getByRole("link", { name: "Reprendre la commande de E2E Attente H" }).click();
    await expect(other.locator("#q-name")).toHaveValue("E2E Attente H", { timeout: 60_000 });
    await other.locator("#q-name").fill("E2E Attente H staff");
    await other.getByRole("button", { name: /Mettre E2E Attente H staff en attente/ }).click();
    // Arrivée en base, et connue du premier téléphone par le temps réel.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("dd.quickOrders.shared")), {
        timeout: 60_000,
      })
      .toContain("E2E Attente H staff");

    // Parti de l'ancienne version : gardé à part, avec un message.
    await page.locator("#q-name").fill("E2E Attente H owner");
    await page.getByRole("button", { name: /Mettre E2E Attente H owner en attente/ }).click();
    await expect(page.getByText(/gardée en attente à part/)).toBeVisible({ timeout: 60_000 });
    for (const name of ["E2E Attente H staff", "E2E Attente H owner"]) {
      await page.getByRole("button", { name: `Retirer ${name} de l'attente` }).click();
      await drawer(page).getByRole("button", { name: "Retirer", exact: true }).click();
      // Ouvert jusqu'à la réponse de la base, le tiroir masque le reste de l'écran.
      await expect(drawer(page)).toBeHidden({ timeout: 60_000 });
      await expect(page.getByRole("button", { name: `Reprendre ${name}` })).toHaveCount(0);
    }
  } finally {
    await staff.close();
  }
});

test("retirer un client de l'attente", async ({ page }) => {
  await openForm(page);
  await fillCustomer(page, "E2E Attente C");
  await page.getByRole("button", { name: /Mettre E2E Attente C en attente/ }).click();
  await expect(page.getByRole("button", { name: "Reprendre E2E Attente C" })).toBeVisible();

  await page.getByRole("button", { name: "Retirer E2E Attente C de l'attente" }).click();
  await drawer(page).getByRole("button", { name: "Retirer", exact: true }).click();
  const chip = page.getByRole("button", { name: "Reprendre E2E Attente C" });
  await expect(chip).toHaveCount(0);

  // Retiré en base aussi, une fois l'envoi fini : il ne revient pas.
  await page.waitForLoadState("networkidle");
  await page.goto("/fr/commandes/en-attente");
  await expect(page.getByText("Aucun client en attente")).toBeVisible();
});

test("sans nom, rien n'est mis en attente", async ({ page }) => {
  await openForm(page);
  await page.locator("#q-phone").fill("0555000111");
  await page.getByRole("button", { name: "En attente" }).click();
  await expect(page.locator("#q-name")).toBeFocused();
  await expect(page.getByRole("button", { name: /^Reprendre / })).toHaveCount(0);
});
