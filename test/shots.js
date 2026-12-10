/* A gallery of every screen, for looking at a layout change and for proving that a change did not alter one.
 *
 *   node test/build.js && node test/shots.js [folder]        writes test/gallery/<folder>/ (default "current")
 *   node test/shots-compare.js before current                lists the screens that differ, pixel by pixel
 *
 * Every main screen, the four Settings tabs, a recipe, NEW RECIPE, History's + ENTRY and the filter sheet, light and dark,
 * at a phone (390), a tablet (1180×820, the household's) and a tall desktop (1440×2000, to see below the fold). A phone shot
 * is the whole page.
 *
 * Written for docs/PLAN-MODERNIST-ONLY.md (10 Dec 2026): the stages that only delete what is no longer drawn must leave
 * every picture as it was, and this is how that is shown. To make two runs comparable, the clock is the fixture's, the
 * caret and every transition and animation are switched off, the fixture's one photo address fails at once instead of
 * waiting on the network, and nothing is taken until the fonts have loaded.
 *
 * The page opens as a device that has chosen nothing would, so it shows the default style. Uses whichever Chromium
 * Playwright installs; set PLAYWRIGHT_CHROMIUM to an executable path if yours lives elsewhere. test/gallery/ is ignored
 * by git: regenerate it, never commit it. */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { FIXTURE_NOW } = require('./fixture-time');

const launchOpts = process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {};
const OUT = path.join(__dirname, 'gallery', process.argv[2] || 'current');
const APP = 'file://' + path.join(__dirname, 'app-under-test.html');

const SIZES = { phone: [390, 844], tablet: [1180, 820], desktop: [1440, 2000] };
const STILL = '*,*::before,*::after{ transition:none !important; animation:none !important; caret-color:transparent !important; }';

/* Each screen: how to reach it from a freshly opened app. */
const SCREENS = [
  ['recipes', async p => show(p, 'recipes')],
  ['planner', async p => show(p, 'planner')],
  ['shopping', async p => show(p, 'shopping')],
  ['history', async p => show(p, 'history')],
  ['settings-ingredients', async p => settingsTab(p, 'ingredients')],
  ['settings-library', async p => settingsTab(p, 'library')],
  ['settings-app', async p => settingsTab(p, 'app')],
  ['settings-help', async p => settingsTab(p, 'help')],
  ['viewer', async p => { await show(p, 'recipes'); await p.locator('.rcard').first().click(); }],
  ['new-recipe', async p => { await show(p, 'recipes'); await p.evaluate(() => openAddModal()); }],
  ['diary-entry', async p => { await show(p, 'history'); await p.getByRole('button', { name: '+ ENTRY' }).click(); }],
  ['filters', async p => { await show(p, 'recipes'); await p.click('#filtersBtn'); }]
];

async function show(p, view){ await p.evaluate(v => showView(v), view); }
async function settingsTab(p, tab){ await show(p, 'settings'); await p.click(`[data-settings-tab-btn="${tab}"]`); }

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch(launchOpts);
  let n = 0;
  for (const theme of ['light', 'dark']) for (const [size, [w, h]] of Object.entries(SIZES)) {
    for (const [name, reach] of SCREENS) {
      /* A fresh page for every screen, so no screen depends on what the last one left open. */
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme });
      await ctx.addInitScript(() => { window.__DEFAULT_STYLE__ = true; });
      await ctx.route('https://cdn.example.com/**', r => r.abort());
      const p = await ctx.newPage();
      await p.clock.setFixedTime(FIXTURE_NOW);
      await p.goto(APP);
      await p.addStyleTag({ content: STILL });
      await p.waitForFunction(() => document.querySelector('.rcard'));
      await p.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
      await reach(p);
      await p.mouse.move(0, 0);
      await p.waitForTimeout(400);
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: path.join(OUT, `${theme}-${size}-${name}.png`), fullPage: size === 'phone' });
      await ctx.close();
      n++;
    }
  }
  await browser.close();
  console.log(`${n} screens written to ${path.relative(process.cwd(), OUT)}`);
})().catch(e => { console.error(e); process.exit(1); });
