import { createHmac, randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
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
test.describe("message d'événement — propriétaire", () => {
  as("owner");

  test("compose, choisit, confirme, envoie à tous", async ({ page }) => {
    test.setTimeout(300_000);
    await page.goto("/fr/messages");
    const send = page.getByRole("button", { name: /^Envoyer à \d+/ });
    await expect(send).toBeEnabled();
    const all = Number((await send.textContent())!.match(/\d+/)![0]);
    expect(all).toBeGreaterThan(1);

    await send.click();
    await expect(page.locator("[data-slot=field-error]")).toHaveCount(2);

    await page.locator("#e-title").fill(TITLE);
    await page.locator("#e-body").fill("Bonjour ");
    await page.getByRole("button", { name: "Insérer le nom" }).click();
    await expect(page.locator("#e-body")).toHaveValue("Bonjour {nom}");

    await page.locator('li input[type="checkbox"]:checked').first().uncheck();
    await expect(send).toHaveText(new RegExp(`Envoyer à ${all - 1}(\\D|$)`));

    await send.click();
    const d = drawer(page);
    await expect(d).toContainText(TITLE);
    await d.getByRole("button", { name: "Envoyer maintenant" }).dblclick();

    await expect(page).toHaveURL(/\/fr\/messages\/[0-9a-f-]{36}/, { timeout: 60_000 });
    await expect(page.locator('[data-status="queued"]')).toHaveText(
      String(all - 1),
      { timeout: 150_000 },
    );

    // Le double toucher n'a créé qu'un envoi.
    expect(await sql("select 1 from event_campaigns where title = $1", [TITLE])).toHaveLength(1);

    await page.getByRole("link", { name: "Réutiliser ce message" }).click();
    await expect(page.locator("#e-body")).toHaveValue("Bonjour {nom}", { timeout: 60_000 });
  });

  test("tout le monde : décoche, recoche, suit la recherche", async ({ page }) => {
    await page.goto("/fr/messages");
    const send = page.getByRole("button", { name: /^Envoyer à \d+/ });
    await expect(send).toBeEnabled();
    const all = Number((await send.textContent())!.match(/\d+/)![0]);

    // La case « tout » décoche ET recoche, y compris les lignes non affichées.
    const everyone = page.locator("#e-all");
    await everyone.click();
    await expect(everyone).not.toBeChecked();
    await expect(page.locator('section li input[type="checkbox"]:checked')).toHaveCount(0);
    await expect(page.getByTestId("e-selected")).toHaveText(`0 / ${all}`);
    await expect(send).toBeDisabled();

    // Avec une recherche, elle ne touche que les clients trouvés.
    const row = page.locator("section li").first();
    const phone = (await row.locator("bdi").nth(1).textContent())!;
    await page.getByRole("searchbox", { name: "Chercher un client" }).fill(phone);
    await everyone.click();
    await expect(send).toHaveText(/Envoyer à 1(\D|$)/);
    await page.getByRole("searchbox", { name: "Chercher un client" }).fill("");
    await expect(page.getByTestId("e-selected")).toHaveText(`1 / ${all}`);
    expect(await everyone.evaluate((el) => (el as HTMLInputElement).indeterminate)).toBe(true);

    // Sélection partielle : un toucher coche tout le monde.
    await everyone.click();
    await expect(send).toHaveText(new RegExp(`Envoyer à ${all}(\D|$)`));
  });

  test("essai : numéro refusé puis accepté", async ({ page }) => {
    await page.goto("/fr/messages");
    await page.locator("#e-body").fill("Essai");
    await page.locator("#e-test").fill("123");
    await page.getByRole("button", { name: "Essayer" }).click();
    await expect(page.locator("[data-slot=field-error]")).toBeVisible({ timeout: 60_000 });
    await page.locator("#e-test").fill("0555 12 34 56");
    await page.getByRole("button", { name: "Essayer" }).click();
    await expect(page.getByText("Message d'essai envoyé")).toBeVisible();
  });

  test("arabe : pas de débordement à 390 px", async ({ page }) => {
    await page.goto("/ar/messages");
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
    await page.goto(`/fr/messages/${id}`);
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

    await page.goto("/fr/messages");
    await page.getByText(/^Messages envoyés/).click();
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
    await expect(page).toHaveURL(/\/fr\/messages$/);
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
    await page.goto("/fr/messages");
    await expect(page).toHaveURL(/\/fr\/commandes$/);
  });
});
