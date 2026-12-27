// Reproducible browser E2E verification against an isolated Compose + Caddy SPA stack.
// Usage (via scripts/phase8-e2e.ps1 or with PLAYWRIGHT_CORE pointing to playwright-core):
//   BASE_URL=http://127.0.0.1:8088 PAYMENT_WEBHOOK_SECRET=... node scripts/phase8-e2e.mjs
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const playwrightPkg = process.env.PLAYWRIGHT_CORE ?? 'playwright-core';
const { chromium } = require(playwrightPkg);

const BASE = (process.env.BASE_URL ?? 'http://127.0.0.1:8088').replace(/\/$/, '');
const WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET ?? '';
const CHROME_PATH = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = process.env.SCREENSHOT_DIR ?? join(process.cwd(), 'docs', 'screenshots');
assert.ok(WEBHOOK_SECRET.length > 0, 'PAYMENT_WEBHOOK_SECRET required');
await mkdir(OUT, { recursive: true });

// 1. Caddy same-origin routing verification (SPA must NOT intercept backend routes)
async function checkRoute(path, expectStatus, expectContentType) {
  const res = await fetch(BASE + path, { redirect: 'manual' });
  assert.equal(res.status, expectStatus, `${path} expected ${expectStatus}, got ${res.status}`);
  const ct = res.headers.get('content-type') ?? '';
  if (expectContentType) assert.match(ct, expectContentType, `${path} unexpected content-type: ${ct}`);
}

await checkRoute('/', 200, /text\/html/);
await checkRoute('/customer', 200, /text\/html/);
await checkRoute('/engineering', 200, /text\/html/);
await checkRoute('/actuator/health', 200, /json/);
await checkRoute('/v3/api-docs', 200, /json/);
await checkRoute('/api/auth/me', 401, /json/);
await checkRoute('/api/nonexistent', 401, /json/);
const docsRes = await fetch(BASE + '/docs', { redirect: 'follow' });
assert.equal(docsRes.status, 200, '/docs should return 200 after redirect');
assert.match(await docsRes.text(), /swagger/i, '/docs must serve Swagger UI, not SPA');
console.log('CADDY_ROUTING: PASS');

const browser = await chromium.launch({
  executablePath: CHROME_PATH,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const pageErrors = [];
const consoleErrors = [];

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const text = m.text();
      if (!text.includes('tile.openstreetmap.org') && !text.includes('fonts.g')) {
        consoleErrors.push(text);
      }
    }
  });

  // 2. Landing page (desktop, tablet, mobile)
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.getByText(/Live backend: UP/i).waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, 'landing-desktop.png'), fullPage: false });

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(250);
  const tabletOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
  assert.equal(tabletOverflow, false, 'Landing page horizontal overflow at 768px');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
  assert.equal(mobileOverflow, false, 'Landing page horizontal overflow at 390px');
  await page.screenshot({ path: join(OUT, 'landing-mobile.png'), fullPage: false });

  // 3. Engineering dashboard (light + dark)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(BASE + '/engineering', { waitUntil: 'domcontentloaded' });
  await page.getByText('Engineering Performance Dashboard').waitFor();
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, 'engineering-desktop.png'), fullPage: false });

  await page.getByRole('button', { name: /Switch to dark theme/i }).click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(OUT, 'engineering-dark.png'), fullPage: false });
  await page.getByRole('button', { name: /Switch to light theme/i }).click();

  // 4. Architecture explorer
  await page.goto(BASE + '/architecture', { waitUntil: 'domcontentloaded' });
  await page.getByText('Architecture Explorer').waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, 'architecture-desktop.png'), fullPage: false });

  // 5. Guided end-to-end 15-step demo workflow
  await page.goto(BASE + '/demo', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /1\. Provision Demo Actors/i }).click();
  await page.getByText(/Provisioned 1 customer, 1 restaurant, and 2 riders/i).waitFor();

  await page.getByRole('button', { name: /2\. Ping Rider GPS/i }).click();
  await page.getByText(/is online at/i).waitFor();

  await page.getByRole('button', { name: /3\. Place ₹500 Order/i }).click();
  await page.getByText(/Active Order:/i).waitFor();

  const orderId = (await page.locator('code').first().textContent())?.trim() ?? '';
  assert.match(orderId, /^[0-9a-f-]{36}$/i, `Invalid orderId extracted: ${orderId}`);

  // External CLI-style HMAC-SHA256 webhook payment (never signed in browser!)
  const body = JSON.stringify({
    id: randomUUID(),
    type: 'payment.succeeded',
    data: { order_id: orderId, amount: 500 },
  });
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', WEBHOOK_SECRET).update(`${ts}.${body}`).digest('hex');
  const whRes = await fetch(BASE + '/api/payments/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Signature': `t=${ts},v1=${sig}` },
    body,
  });
  assert.equal(whRes.status, 200, 'Signed payment webhook failed');

  await page.getByRole('button', { name: /Refresh Status/i }).click();
  await page.getByText(/payment=SUCCEEDED/i).waitFor();

  // Restaurant accepts & marks READY
  await page.getByRole('link', { name: /Restaurant/i }).last().click();
  await page.getByRole('heading', { name: 'Restaurant Portal' }).waitFor();
  await page.getByRole('button', { name: /Accept Order/i }).click();
  await page.getByText(/transitioned to ACCEPTED/i).waitFor();
  await page.getByRole('button', { name: /Mark READY/i }).click();
  await page.getByText(/marked READY/i).waitFor();
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(OUT, 'restaurant-desktop.png'), fullPage: false });

  const switchViaOps = async (label) => {
    await page.getByRole('link', { name: 'Operations', exact: true }).click();
    await page.getByRole('heading', { name: 'Operations Command Center' }).waitFor();
    await page
      .getByText(label, { exact: true })
      .locator('xpath=ancestor::div[contains(@class,"justify-between")][1]')
      .getByRole('button', { name: 'Use' })
      .click();
  };

  // Wrong-role guard: Restaurant cannot access Rider controls
  await page.getByRole('link', { name: 'Rider', exact: true }).click();
  await page.getByText(/This portal requires RIDER/i).waitFor();

  // Rider goes online, accepts offer
  await switchViaOps('Rider #1 (cap 2)');
  await page.getByRole('link', { name: 'Rider', exact: true }).click();
  await page.getByRole('heading', { name: 'Rider Portal' }).waitFor();
  await page.getByRole('button', { name: /Go Online/i }).click();
  await page.getByRole('button', { name: /Accept Offer/i }).waitFor({ timeout: 25000 });
  await page.getByRole('button', { name: /Accept Offer/i }).click();
  await page.getByText(/Accepted offer!/i).waitFor();

  // Mobile-first Rider screenshot
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'rider-mobile.png'), fullPage: false });

  // Customer sees live SSE + AI support
  await page.setViewportSize({ width: 1440, height: 900 });
  await switchViaOps('Customer #1');
  await page.getByRole('link', { name: 'Customer', exact: true }).click();
  await page.getByRole('heading', { name: 'Customer Portal' }).waitFor();
  await page.getByText(/SSE: connected/i).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: /Where is my order right now\?/i }).click();
  await page.getByText(/RIDER_EN_ROUTE_TO_PICKUP|AWAITING_RIDER|RIDER_OFFER_PENDING/i).waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, 'customer-desktop.png'), fullPage: false });

  // Operations command center with live session data
  await page.getByRole('link', { name: 'Operations', exact: true }).click();
  await page.getByRole('heading', { name: 'Operations Command Center' }).waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, 'ops-desktop.png'), fullPage: false });

  // Rider picks up & delivers
  await switchViaOps('Rider #1 (cap 2)');
  await page.getByRole('link', { name: 'Rider', exact: true }).click();
  await page.getByRole('button', { name: 'Pick Up' }).click();
  await page.getByText(/marked PICKED_UP/i).waitFor();
  await page.getByRole('button', { name: 'Deliver' }).click();
  await page.getByText(/delivered and rider slot released/i).waitFor();

  // Customer confirms terminal SSE DELIVERED state
  await switchViaOps('Customer #1');
  await page.getByRole('link', { name: 'Customer', exact: true }).click();
  await page.getByText(/Order DELIVERED/i).waitFor({ timeout: 15000 });
  await page.getByText(/SSE: terminal/i).waitFor({ timeout: 15000 });

  assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join(' | ')}`);
  assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join(' | ')}`);
  console.log(JSON.stringify({
    status: 'E2E_PASSED',
    order_id: orderId,
    page_errors: pageErrors.length,
    console_errors: consoleErrors.length,
    responsive_overflow_768: tabletOverflow,
    responsive_overflow_390: mobileOverflow,
  }));
} finally {
  await browser.close();
}
