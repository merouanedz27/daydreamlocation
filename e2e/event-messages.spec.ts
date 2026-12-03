import { createHmac, randomUUID } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import pg from "pg";
import { as, expect, test } from "./fixtures";
import { drawer } from "./helpers";

const TITLE = `E2E offre ${Date.now()}`;

/** La base LOCALE, en dur : jamais celle d'un fichier d'environnement. */
async function sql(text: string, values: unknown[] = []) {
  const client = new pg.Client("postgresql://postgres:postgres@127.0.0.1:56322/postgres");
  await client.connect();
  try {
    return (await client.query(text, values)).rows;
  } finally {
    await client.end();
  }
}

function receipt(request: APIRequestContext, event: string, messageId: string, tamper = false) {
  const body = JSON.stringify({ event, payload: { messageId, reason: "E2E" } });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", "e2e-secret").update(body + timestamp).digest("hex");
  return request.post("/api/messages/webhook", {
    data: Buffer.from(tamper ? body.replace("E2E", "E2F") : body),
    headers: {
      "content-type": "application/json",
      "x-timestamp": timestamp,
      "x-signature": signature,
    },
  });
}

/** Canal factice (`src/lib/messaging/fake.ts`) : rien ne part jamais. */
/** La liste n'apparaît qu'une fois cherchée : « 05 » / « 06 » / « 07 » trouve un mobile. */
const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Chercher un client" });
const everyone = (page: Page) => page.getByRole("button", { name: /^Tout sélectionner \(/ });

test.describe("message d'événement — propriétaire", () => {
  as("owner");

  test("compose, choisit, confirme, envoie à tous", async ({ page }) => {
    test.setTimeout(300_000);
    await page.goto("/fr/evenements");
    const send = page.getByRole("button", { name: /^Envoyer à \d+/ });
    // Personne de choisi, personne de listé.
    await expect(send).toHaveText(/Envoyer à 0/);
    await expect(send).toBeDisabled();
    await expect(page.getByTestId("e-found")).toHaveCount(0);
    await expect(page.getByTestId("e-chips")).toHaveCount(0);
    await expect(page.getByText("Cherchez un client ou choisissez une période.")).toBeVisible();

    await everyone(page).click();
    const all = Number((await send.textContent())!.match(/\d+/)![0]);
    expect(all).toBeGreaterThan(1);

    await send.click();
    await expect(page.locator("[data-slot=field-error]")).toHaveCount(2);

    await page.locator("#e-title").fill(TITLE);
    await page.locator("#e-body").fill("Bonjour ");
    await page.getByRole("button", { name: "Insérer le nom" }).click();
    await expect(page.locator("#e-body")).toHaveValue("Bonjour {nom}");

    await page.getByTestId("e-chips").getByRole("button").first().click();
    await expect(send).toHaveText(new RegExp(`Envoyer à ${all - 1}(\\D|$)`));

    await send.click();
    const d = drawer(page);
    await expect(d).toContainText(TITLE);
    await d.getByRole("button", { name: "Envoyer maintenant" }).dblclick();

    await expect(page).toHaveURL(/\/fr\/evenements\/[0-9a-f-]{36}/, { timeout: 60_000 });
    await expect(page.locator('[data-status="queued"]')).toHaveText(
      String(all - 1),
      { timeout: 150_000 },
    );

    // Le double toucher n'a créé qu'un envoi.
    expect(await sql("select 1 from event_campaigns where title = $1", [TITLE])).toHaveLength(1);

    await expect(page.locator('[data-state="queued"]')).toBeVisible();

    await page.getByRole("link", { name: "Réutiliser ce message" }).click();
    await expect(page.locator("#e-body")).toHaveValue("Bonjour {nom}", { timeout: 60_000 });
    await expect(send).toHaveText(/Envoyer à 0/);
  });

  test("chercher : lignes surlignées, la sélection survit aux filtres", async ({ page }) => {
    const [{ phone }] = await sql(
      `select customer_phone as phone from orders
       where status <> 'annulee' and customer_phone ~ '^0[5-7][0-9]{8}$' limit 1`,
    );
    await page.goto("/fr/evenements");
    const send = page.getByRole("button", { name: /^Envoyer à \d+/ });
    const found = page.getByTestId("e-found");

    // Une seule lettre ne cherche pas encore.
    await searchBox(page).fill("0");
    await expect(found).toHaveCount(0);

    await searchBox(page).fill(phone);
    await expect(found.locator("li")).toHaveCount(1);
    await expect(found.locator("mark")).toHaveText(phone);
    await expect(found.locator("input:checked")).toHaveCount(0);

    // « Tous les clients trouvés » ne touche que ceux-là.
    await page.locator("#e-all").click();
    await expect(send).toHaveText(/Envoyer à 1(\D|$)/);
    await expect(page.getByTestId("e-selected")).toHaveText("1 / 1");

    await searchBox(page).fill("zzzzzz");
    await expect(page.getByText("Aucun client trouvé.")).toBeVisible();
    await expect(send).toHaveText(/Envoyer à 1(\D|$)/);

    await page.getByRole("button", { name: "Effacer la recherche" }).last().click();
    await expect(found).toHaveCount(0);
    await expect(page.getByTestId("e-chips").getByRole("button")).toHaveCount(1);

    // Les dates trouvent, elles ne retirent personne.
    await page.locator("#e-from").click();
    await page.locator("[data-slot=calendar] button[data-day]").last().click();
    await expect(page.getByRole("button", { name: "Effacer les dates" })).toBeVisible();
    await expect(send).toHaveText(/Envoyer à 1(\D|$)/);
    await page.getByRole("button", { name: "Effacer les dates" }).click();

    await page.getByRole("button", { name: "Tout décocher" }).click();
    await expect(send).toBeDisabled();
  });

  test("statut coloré suit les accusés, puis retour à la liste", async ({ page, request }) => {
    const id = randomUUID();
    const [m] = await sql(
      `with c as (insert into event_campaigns (id, title, body, status)
         values ($1, 'E2E statut', 'Bonjour', 'done') returning id)
       insert into event_campaign_recipients (campaign_id, phone, name, body, status)
       select id, '0799333333', 'E2E', 'Bonjour', 'queued' from c returning message_id`,
      [id],
    );
    // L'ancienne adresse mène à la nouvelle.
    await page.goto(`/fr/messages/${id}`);
    await expect(page).toHaveURL(new RegExp(`/fr/evenements/${id}`));
    await expect(page.locator('[data-state="queued"]')).toHaveText("Remis au téléphone");

    // Sans recharger : l'écran relit tout seul.
    expect((await receipt(request, "sms:sent", m.message_id)).status()).toBe(200);
    await expect(page.locator('[data-state="sent"]')).toHaveText("Envoyé", { timeout: 40_000 });
    expect((await receipt(request, "sms:delivered", m.message_id)).status()).toBe(200);
    await page.reload();
    await expect(page.locator('[data-state="delivered"]')).toHaveText("Reçu");

    await page.getByRole("main").getByRole("link", { name: "Événements" }).first().click();
    await expect(page).toHaveURL(/\/fr\/evenements$/);
    await expect(
      page.locator(`[data-campaign="${id}"] [data-state="delivered"]`),
    ).toHaveText("Reçu", { timeout: 30_000 });

    await page.goto(`/ar/evenements/${id}`);
    await expect(page.locator('[data-state="delivered"]')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("essai : numéro refusé puis accepté", async ({ page }) => {
    await page.goto("/fr/evenements");
    await page.locator("#e-body").fill("Essai");
    await page.locator("#e-test").fill("123");
    await page.getByRole("button", { name: "Essayer" }).click();
    await expect(page.locator("[data-slot=field-error]")).toBeVisible({ timeout: 60_000 });
    await page.locator("#e-test").fill("0555 12 34 56");
    await page.getByRole("button", { name: "Essayer" }).click();
    await expect(page.getByText("Message d'essai envoyé")).toBeVisible();
  });

  test("arabe : pas de débordement à 390 px", async ({ page }) => {
    await page.goto("/ar/evenements");
    await expect(page.locator("#e-body")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("reprise après fermeture, échec signé, renvoi", async ({ page, request }) => {
    test.setTimeout(300_000);
    const id = randomUUID();
    const [first] = await sql(
      `with c as (insert into event_campaigns (id, title, body, status)
         values ($1, 'E2E reprise', 'Bonjour', 'sending') returning id)
       insert into event_campaign_recipients (campaign_id, phone, name, body)
       select c.id, p, 'E2E ' || p, 'Bonjour' from c, unnest(array['0799111111', '0799222222']) p
       returning message_id`,
      [id],
    );

    // Rouverte depuis l'historique : rien ne part seul.
    await page.goto(`/fr/evenements/${id}`);
    await expect(page.locator('[data-status="pending"]')).toHaveText("2");
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.locator('[data-status="queued"]')).toHaveText("2", { timeout: 90_000 });

    expect((await receipt(request, "sms:failed", first.message_id, true)).status()).toBe(401);
    expect((await receipt(request, "sms:failed", first.message_id)).status()).toBe(200);
    expect((await receipt(request, "sms:failed", first.message_id)).status()).toBe(200);
    await page.reload();
    await expect(page.locator('[data-status="failed"]')).toHaveText("1");

    await page.getByRole("button", { name: "Renvoyer les échecs" }).click();
    await expect(page.locator('[data-status="queued"]')).toHaveText("2", { timeout: 90_000 });
    await expect(page.locator('[data-status="failed"]')).toHaveText("0");
  });

  test("historique : appui long, tout sélectionner, supprimer", async ({ page }) => {
    const ids = [randomUUID(), randomUUID()];
    for (const id of ids) {
      await sql(
        `insert into event_campaigns (id, title, body, status) values ($1, $2, 'B', 'done')`,
        [id, `E2E suppr ${id.slice(0, 4)}`],
      );
    }
    const row = (id: string) => page.locator(`[data-campaign="${id}"]`);

    await page.goto("/fr/evenements");
    const more = page.getByRole("button", { name: /^Tout afficher/ });
    await expect(row(ids[1])).toBeVisible();
    if (await more.isVisible()) await more.click();
    // Vrai appui long au doigt.
    await row(ids[0]).dispatchEvent("pointerdown", { pointerType: "touch", clientX: 50, clientY: 50 });
    const bar = page.getByRole("toolbar");
    await expect(bar).toContainText("Sélection : 1");
    await row(ids[0]).dispatchEvent("pointerup", { pointerType: "touch" });
    // Le « clic » du relâché est avalé ; ensuite un toucher coche.
    await row(ids[0]).dispatchEvent("click");

    const everything = bar.getByRole("checkbox", { name: "Tout sélectionner" });
    const total = await page.locator("[data-campaign]").count();
    if (!(await everything.isChecked())) await everything.click();
    await expect(bar).toContainText(`Sélection : ${total}`);
    await everything.click();
    await expect(bar).toHaveCount(0);

    // Deux à la fois — les nôtres seulement, l'historique local reste.
    await row(ids[0]).getByRole("link").click({ button: "right" });
    await row(ids[1]).getByRole("link").click();
    await expect(bar).toContainText("Sélection : 2");
    await expect(page).toHaveURL(/\/fr\/evenements$/);
    await bar.getByRole("button", { name: "Supprimer" }).click();
    await drawer(page).getByRole("button", { name: "Supprimer" }).click();
    for (const id of ids) await expect(row(id)).toHaveCount(0, { timeout: 60_000 });

    await page.reload();
    await expect(page.locator("#e-body")).toBeVisible();
    for (const id of ids) await expect(row(id)).toHaveCount(0);
  });

  test("webhook sans signature : refusé", async ({ request }) => {
    const res = await request.post("/api/messages/webhook", { data: { event: "sms:sent" } });
    expect(res.status()).toBe(401);
  });
});

test.describe("message d'événement — employé", () => {
  as("staff");
  test("renvoyé aux commandes", async ({ page }) => {
    await page.goto("/fr/evenements");
    await expect(page).toHaveURL(/\/fr\/commandes$/);
  });
});
