/**
 * Walks the site as a visitor would, on a desktop and a phone.
 * Run a server first, then: BASE=http://localhost:8787 npm run test:browser
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:8787', shots = process.env.SHOTS, live = process.env.SEC !== 'off';
if (shots) mkdirSync(shots, { recursive: true });
const apple = fileURLToPath(new URL('../data/apple.csv', import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const csv = (value: number) => ({ name: `prices-${value}.csv`, mimeType: 'text/csv', buffer: Buffer.from(`date,close\n2024-01-02,10\n2024-01-03,${value}\n2024-01-04,12\n`) });

async function journey(name: string, options: Parameters<typeof browser.newContext>[0]) {
  const context = await browser.newContext(options), page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const check = async (label: string) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(wide <= 0, `${name} ${label}: page is ${wide}px too wide`);
    assert.equal(await page.locator('h1').count(), 1, `${name} ${label}: one main heading`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-${label}.png`, fullPage: true });
  };
  const open = async (path: string, label: string) => { await page.goto(base + path); await page.locator('h1').first().waitFor(); await check(label); };
  const finding = (p: Page) => p.locator('.finding').innerText();

  await open('/', 'home');
  await page.locator('.causes button').first().click();
  assert.equal(await page.locator('.span').count(), 1, 'choosing a cause marks it on the chart');
  await page.locator('.plot').first().focus();
  await page.keyboard.press('Home');
  assert.match(await page.locator('.tip').first().innerText(), /Feb 17, 2015[\s\S]*127\.83[\s\S]*122\.905/);

  // One file, two columns, then a shared report opened by somebody else and deleted by its owner.
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  await page.getByRole('heading', { name: 'Compare two versions of a file' }).waitFor();
  await page.locator('input[type=file]').first().setInputFiles(apple);
  await page.getByRole('button', { name: 'Compare two columns of this file' }).click();
  assert.equal(await finding(page), '500 values differ. Eight dividends explain them.');
  await check('compare');
  await page.getByLabel('Find a date').fill('2015-02-17');
  assert.equal(await page.locator('.scroll tbody tr').count(), 1);
  await page.getByRole('button', { name: 'Share this report' }).click();
  await page.getByRole('button', { name: 'Upload and get a link' }).click();
  const link = page.locator('a[href^="/r/"]'); await link.waitFor();
  const path = (await link.getAttribute('href'))!;
  const other = await (await browser.newContext(options)).newPage();
  await other.goto(base + path);
  await other.locator('.finding').waitFor();
  assert.equal(await finding(other), '500 values differ. Eight dividends explain them.');
  assert.equal(await other.getByRole('button', { name: 'Delete', exact: true }).count(), 0, 'only the owner can delete');
  await page.goto(base + path);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete it for everyone' }).click();
  await page.waitForURL('**/compare');
  const gone = await context.request.get(`${base}/v1/comparisons/${path.slice(3)}`);
  assert.equal(gone.status(), 404);

  // A bad file is explained.
  await page.locator('input[type=file]').first().setInputFiles({ name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('hello\nworld') });
  assert.match(await page.getByRole('alert').innerText(), /No date column found/);

  // Library: create, add two versions, compare, look one value up, reopen, delete.
  await page.goto(`${base}/library`); await check('library-start');
  await page.getByRole('button', { name: 'Create a library' }).click();
  const key = await page.locator('.confirm code').innerText();
  await page.getByLabel('Name').fill('Test prices'); await page.getByRole('button', { name: 'Add', exact: true }).click();
  for (const value of [11, 11.5]) {
    await page.locator('.add input[type=file]').setInputFiles(csv(value));
    await page.getByRole('button', { name: 'Save version' }).click();
    await page.locator('.rows th[scope=row]', { hasText: `Version ${value === 11 ? 1 : 2}` }).first().waitFor();
  }
  await page.locator('.finding').waitFor();
  assert.match(await finding(page), /1 value differs/);
  await page.getByLabel('Date in the data').fill('2024-01-03'); await page.getByRole('button', { name: 'Look it up' }).click();
  await page.getByRole('cell', { name: '11.5' }).first().waitFor(); await check('dataset');
  await page.goto(`${base}/library`); await page.getByRole('button', { name: 'Close on this browser' }).click();
  await page.getByLabel('Library key').fill(key); await page.getByRole('button', { name: 'Open', exact: true }).click();
  await page.getByRole('link', { name: 'Test prices' }).waitFor(); await check('library');
  await page.getByRole('button', { name: 'Delete library' }).click(); await page.getByRole('button', { name: /for good/ }).click();
  await page.getByRole('button', { name: 'Create a library' }).waitFor();

  await open('/companies', 'companies');
  await page.getByLabel('Find a company').fill('nke'); assert.equal(await page.locator('.companies tbody tr').count(), 1);
  if (live) {
    await page.goto(`${base}/companies/VZ/net-income`); await page.locator('.finding').waitFor({ timeout: 30_000 });
    assert.match(await page.locator('.scroll').innerText(), /6\.428bn[\s\S]*2\.193bn/); await check('verizon');
    await page.getByRole('combobox', { name: /^Company/ }).selectOption('AAPL'); await page.getByRole('combobox', { name: /^Figure/ }).selectOption('diluted-eps');
    await page.getByText(/split/).first().waitFor({ timeout: 30_000 }); await check('apple-eps');
  }
  for (const p of ['developers', 'what-it-does', 'method', 'changelog', 'privacy', 'terms']) await open(`/${p}`, p);
  assert.deepEqual(errors, [], `${name}: no errors in the browser`);
  await open('/nowhere', 'missing');
  console.log(`${name}: passed`);
}
try {
  await Promise.all([journey('desktop', { viewport: { width: 1280, height: 900 } }), journey('phone', { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })]);
} finally { await browser.close(); }
