// Static checks for index.html. Run: node --test test/*.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');

test('no em dash anywhere', () => {
  assert.equal(html.includes('\u2014'), false);
});

test('data files are valid', () => {
  const gh = JSON.parse(readFileSync(join(root, 'data/github.json'), 'utf8'));
  assert.match(gh.asOf, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(gh.days.length >= 360);
  for (const [d, n] of gh.days) { assert.match(d, /^\d{4}-\d{2}-\d{2}$/); assert.ok(Number.isInteger(n) && n >= 0); }
  const travel = JSON.parse(readFileSync(join(root, 'data/travel.json'), 'utf8'));
  assert.ok(travel.countries.some((c) => c.code === travel.basedIn));
  for (const c of travel.countries) { assert.ok(Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180); assert.ok(c.name && c.flag); }
});

test('helpers', async () => {
  const app = await import(join(root, 'app.js'));
  assert.deepEqual(app.monthlyFromDays([['2026-10-31', 2], ['2026-11-01', 3], ['2026-11-02', 4]]), [['2026-10', 2], ['2026-11', 7]]);
  const rev = { products: {
    a: { currency: 'cad', months: [['2026-10', 100], ['2026-11', 200]], last30: 200 },
    b: { currency: 'cad', months: [['2026-10', 50], ['2026-11', 0]], last30: 0 },
    c: { currency: 'usd', months: [['2026-10', 999], ['2026-11', 999]], last30: 999 },
  } };
  const r = app.combineRevenue(rev);
  assert.equal(r.currency, 'cad');
  assert.equal(r.total, 350);
  assert.deepEqual(r.months, [['2026-10', 150], ['2026-11', 200]]);
  assert.equal(app.combineRevenue({ products: {} }), null);
  assert.equal(app.money(123456, 'cad'), 'CA$1,235');
  assert.equal(app.heatLevel(0, 10), 0);
  assert.equal(app.heatLevel(10, 10), 4);
});

test('revenue badges target existing product cards', () => {
  for (const id of ['inviteo', 'stoxx', 'creatorpay', 'ejectpad']) assert.ok(html.includes(`data-product="${id}"`), id);
});

test('local assets referenced by the page exist', () => {
  const refs = [...html.matchAll(/(?:src|href)="((?!https?:|#|data:)[^"]+)"/g)].map((r) => r[1]);
  assert.ok(refs.length > 0);
  for (const r of refs) assert.ok(existsSync(join(root, r)), `missing ${r}`);
});

test('section counts match the cards shown', () => {
  const parts = html.split('<section class="proj"').slice(1);
  assert.equal(parts.length, 5);
  for (const part of parts) {
    const block = part.split('</section>')[0];
    const n = Number(block.match(/<h2>[^<]+<\/h2><span>(\d+)<\/span>/)[1]);
    assert.equal((block.match(/<article class="card/g) || []).length, n);
  }
});

test('every filter button targets a section', () => {
  const sections = [...html.matchAll(/data-section="([a-z]+)"/g)].map((m) => m[1]);
  const filters = [...html.matchAll(/data-filter="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(filters, ['all', ...sections]);
});

test('sidebar project count matches non-product cards', () => {
  const claimed = Number(html.match(/<b>(\d+)<\/b> projects across/)[1]);
  const total = (html.match(/<article class="card/g) || []).length;
  const products = (html.match(/data-product="/g) || []).length;
  assert.equal(total - products, claimed);
});

// Only these repos are public. Anything else linked from the page would 404 or leak a private name.
const PUBLIC_REPOS = new Set([
  'KaremBenChikha/sim2paper', 'KaremBenChikha/claude-code-router', 'KaremBenChikha/claude-code-blueprint',
  'KaremBenChikha/agv-hybride', 'KaremBenChikha/smart-aquarium', 'KaremBenChikha/ball-and-beam',
  'KaremBenChikha/face-mask-detection', 'KaremBenChikha/object-detection-yolo',
  'KaremBenChikha/image-classification-sagemaker', 'KaremBenChikha/simple-image-classification',
  'Karemverse/homelab', 'Karemverse/karemverse.github.io', 'KaremBenChikha/tubescribe',
  'KaremBenChikha/forex-autopsy',
  'KaremBenChikha/rattle-bench',
  'KaremBenChikha/parallel-universes',
]);

test('repo links point only at public repos', () => {
  const repos = [...html.matchAll(/href="https:\/\/github\.com\/([^/"]+\/[^/"]+)"/g)].map((m) => m[1]);
  assert.ok(repos.length >= 11);
  for (const r of repos) assert.ok(PUBLIC_REPOS.has(r), r);
});

test('private and unlinked cards have no link', () => {
  for (const m of html.matchAll(/<article class="card([^"]*)"[^>]*>([\s\S]*?)<\/article>/g)) {
    if (m[2].includes('badge private') || m[1].includes('nolink')) assert.equal(m[2].includes('href='), false);
  }
});

// Expired domains must not be linked or shown as live.
test('no link to the expired scopelock.app domain', () => {
  assert.equal(html.includes('scopelock.app'), false);
});

test('no placeholders left', () => {
  assert.equal(/REPO_URL_TBD/.test(html), false);
});

// Rattle is a preview: the card must not present it as ready for real use.
test('rattle-bench card keeps its caveats', () => {
  const card = [...html.matchAll(/<article class="card[\s\S]*?<\/article>/g)].map((m) => m[0]).find((c) => c.includes('>rattle-bench<'));
  assert.ok(card);
  assert.match(card, /unmaintained research-preview/);
  assert.match(card, /Rust is still the pick for real work/);
});

// The study is a toy model: the card must say so.
test('parallel-universes card keeps its caveats', () => {
  const card = [...html.matchAll(/<article class="card[\s\S]*?<\/article>/g)].map((m) => m[0]).find((c) => c.includes('>parallel-universes<'));
  assert.ok(card);
  assert.match(card, /toy model/);
  assert.match(card, /not peer reviewed/);
});

test('the white paper is a real PDF, linked from its card', () => {
  const card = [...html.matchAll(/<article class="card[\s\S]*?<\/article>/g)].map((m) => m[0]).find((c) => c.includes('>parallel-universes<'));
  assert.match(card, /class="paper" href="papers\/guess-first\.pdf"/);
  assert.equal(readFileSync(join(root, 'papers/guess-first.pdf')).subarray(0, 5).toString(), '%PDF-');
});

test('filter helper', async () => {
  const app = await import(join(root, 'app.js'));
  assert.deepEqual(app.visibleSections('all', ['a', 'b']), ['a', 'b']);
  assert.deepEqual(app.visibleSections('b', ['a', 'b']), ['b']);
});

const productCards = () => [...html.matchAll(/<article class="card[^>]*data-product="([a-z]+)">([\s\S]*?)<\/article>/g)];

test('the four Karemverse products are shown, in the banner order', () => {
  assert.deepEqual(productCards().map((m) => m[1]), ['inviteo', 'stoxx', 'creatorpay', 'ejectpad']);
  const alt = html.match(/class="universe"[^>]*alt="([^"]+)"/)[1];
  for (const name of ['Inviteo', 'Stoxx', 'CreatorPay', 'Ejectpad']) assert.ok(alt.includes(name), name);
});

test('sidebar product count matches the product cards', () => {
  assert.equal(Number(html.match(/<b>(\d+)<\/b> products under/)[1]), productCards().length);
});

// Until ejectpad.com is open to visitors, its card says so and links nowhere.
test('a product is either live with a link, or coming soon without one', () => {
  for (const [, name, body] of productCards()) assert.equal(body.includes('badge live'), body.includes('href='), name);
});

// Search engines and share previews: one canonical address, listed in the sitemap that robots.txt names.
test('canonical address, sitemap and robots agree', () => {
  const canonical = html.match(/<link rel="canonical" href="([^"]+)">/)[1];
  assert.equal(canonical, 'https://karemverse.github.io/');
  assert.equal(html.match(/<meta property="og:url" content="([^"]+)">/)[1], canonical);
  const sitemap = readFileSync(join(root, 'sitemap.xml'), 'utf8');
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.includes(canonical));
  for (const l of locs) assert.ok(existsSync(join(root, l.replace(canonical, '') || 'index.html')), l);
  assert.match(readFileSync(join(root, 'robots.txt'), 'utf8'), /^Sitemap: https:\/\/karemverse\.github\.io\/sitemap\.xml$/m);
});

// ejectpad.com says 16 quests, the first 3 free (checked 2026-12-25). Change both together.
test('Ejectpad card matches the course on ejectpad.com', () => {
  const body = productCards().find((m) => m[1] === 'ejectpad')[2];
  assert.match(body, /16 quests, the first 3 free/);
  assert.equal(/22 quests/.test(html), false);
});

test('rattle-bench card says the proof did not cover overload', () => {
  const card = [...html.matchAll(/<article class="card[\s\S]*?<\/article>/g)].map((m) => m[0]).find((c) => c.includes('>rattle-bench<'));
  assert.match(card, /did not cover overload/);
});

// Product links go straight to the address that answers, not through a redirect.
test('product links use their final address', () => {
  for (const [, name, body] of productCards()) {
    if (name === 'stoxx') assert.match(body, /href="https:\/\/stoxx\.app"/);
  }
  assert.equal(html.includes('www.stoxx.app'), false);
});

// Removed 2026-12-25 at Karem's request: private cards with nothing to open, and the homelab card
// whose template (Docker, n8n) no longer matches the server. Keep them off unless he asks.
test('removed cards stay removed', () => {
  for (const gone of ['badge private', 'Options Lab', 'S&amp;P 500 behavior lab', 'data-section="infra"', 'data-filter="infra"', 'github.com/Karemverse/homelab']) {
    assert.equal(html.includes(gone), false, gone);
  }
});

// The indexed LinkedIn profile is /in/karembenchikha (checked 2026-12-25); both links use it.
test('social links point at the right profiles', () => {
  assert.equal(html.includes('linkedin.com/in/karem-ben-chikha'), false);
  assert.equal((html.match(/href="https:\/\/www\.linkedin\.com\/in\/karembenchikha"/g) || []).length, 2);
  assert.ok(html.includes('href="https://github.com/KaremBenChikha"'));
  assert.ok(html.includes('href="https://x.com/karemverse"'));
});
