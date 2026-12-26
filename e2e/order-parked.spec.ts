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
 * celui d'un collègue (file partagée `parked_orders`). Aucune commande n'existe
 * avant « Enregistrer ».
 */
as("owner");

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

  await pickStockSize(page, PANTALON);
  await pickFirstUnit(page, PANTALON);
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  // Plus personne n'attend : le bon à imprimer.
  await expect(page).toHaveURL(/\/fr\/imprimer\/commande\/\d+\?nouvelle=1$/, { timeout: 60_000 });
  await expectNotFrozen(page);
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
  const chipG = page.getByRole("button", { name: "Reprendre E2E Attente G" });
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

    // --- Repris : il disparaît du premier téléphone, sans recharger.
    await expect(chipG).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await staff.close();
  }
});

test("page fermée pendant la reprise : le client revient en attente", async ({ page, context }) => {
  await openForm(page);
  await fillCustomer(page, "E2E Attente H");
  await page.getByRole("button", { name: /Mettre E2E Attente H en attente/ }).click();
  await expect(page.locator("#q-name")).toHaveValue("");

  await page.goto("/fr/commandes/en-attente");
  const card = page.getByRole("link", { name: "Reprendre la commande de E2E Attente H" });
  const href = (await card.getAttribute("href"))!;
  const id = new URL(href, page.url()).searchParams.get("attente")!;

  // La base efface le client, mais la réponse n'arrive jamais au téléphone.
  let taken = () => {};
  const done = new Promise<void>((resolve) => (taken = resolve));
  await page.route("**/commandes/nouvelle*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST" || !request.postData()?.includes(id)) return route.continue();
    await route.fetch();
    taken();
  });
  await card.click();
  await done;
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto("/fr/commandes/en-attente");
  const back = reopened.getByRole("link", { name: "Reprendre la commande de E2E Attente H" });
  await expect(back).toBeVisible({ timeout: 30_000 });
  await back.click();
  await expect(reopened.locator("#q-name")).toHaveValue("E2E Attente H", { timeout: 60_000 });
  await reopened.close();
});

test("retirer un client de l'attente", async ({ page }) => {
  await openForm(page);
  await fillCustomer(page, "E2E Attente C");
  await page.getByRole("button", { name: /Mettre E2E Attente C en attente/ }).click();
  await expect(page.getByRole("button", { name: "Reprendre E2E Attente C" })).toBeVisible();

  await page.getByRole("button", { name: "Retirer E2E Attente C de l'attente" }).click();
  await drawer(page).getByRole("button", { name: "Retirer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reprendre E2E Attente C" })).toHaveCount(0);
});

test("sans nom, rien n'est mis en attente", async ({ page }) => {
  await openForm(page);
  await page.locator("#q-phone").fill("0555000111");
  await page.getByRole("button", { name: "En attente" }).click();
  await expect(page.locator("#q-name")).toBeFocused();
  await expect(page.getByRole("button", { name: /^Reprendre / })).toHaveCount(0);
});
