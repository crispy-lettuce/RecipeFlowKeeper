/* Compares two galleries from test/shots.js, pixel by pixel.
 *
 *   node test/shots-compare.js before current
 *
 * Lists each screen that differs, with how many pixels and where, writes a picture of the difference (the changed pixels in
 * red over a faint copy of the new screen) to test/gallery/diff-<before>-<current>/, and exits 1 if any screen differs or is
 * missing from either side. A screen that only changed size counts as different.
 *
 * The comparison runs in the browser on canvas pixels, so it needs nothing beyond Playwright (docs/PLAN-MODERNIST-ONLY.md,
 * 10 Dec 2026). */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const launchOpts = process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {};
const [A, B] = process.argv.slice(2);
if (!A || !B) { console.error('usage: node test/shots-compare.js <before> <current>'); process.exit(2); }
const dirA = path.join(__dirname, 'gallery', A), dirB = path.join(__dirname, 'gallery', B);
const DIFF = path.join(__dirname, 'gallery', `diff-${A}-${B}`);

(async () => {
  const names = [...new Set([...fs.readdirSync(dirA), ...fs.readdirSync(dirB)])].filter(f => f.endsWith('.png')).sort();
  const browser = await chromium.launch(launchOpts);
  const page = await browser.newPage();
  let bad = 0;
  for (const f of names) {
    const pa = path.join(dirA, f), pb = path.join(dirB, f);
    if (!fs.existsSync(pa) || !fs.existsSync(pb)) { console.log(`MISSING  ${f}  (only in ${fs.existsSync(pa) ? A : B})`); bad++; continue; }
    const a = fs.readFileSync(pa).toString('base64'), b = fs.readFileSync(pb).toString('base64');
    if (a === b) continue;
    const r = await page.evaluate(async ([a, b]) => {
      const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/png;base64,' + src; });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      if (ia.width !== ib.width || ia.height !== ib.height) return { size: `${ia.width}×${ia.height} → ${ib.width}×${ib.height}` };
      const w = ia.width, h = ia.height;
      const px = img => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h); };
      const da = px(ia), db = px(ib);
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
      x.globalAlpha = 0.25; x.drawImage(ib, 0, 0); x.globalAlpha = 1;
      const out = x.getImageData(0, 0, w, h);
      let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (let i = 0; i < da.data.length; i += 4) {
        if (da.data[i] === db.data[i] && da.data[i + 1] === db.data[i + 1] && da.data[i + 2] === db.data[i + 2]) continue;
        n++; const p = i / 4, px_ = p % w, py = (p - px_) / w;
        x0 = Math.min(x0, px_); y0 = Math.min(y0, py); x1 = Math.max(x1, px_); y1 = Math.max(y1, py);
        out.data[i] = 236; out.data[i + 1] = 48; out.data[i + 2] = 19; out.data[i + 3] = 255;
      }
      if (!n) return { n };
      x.putImageData(out, 0, 0);
      return { n, box: `${x0},${y0} to ${x1},${y1}`, png: c.toDataURL('image/png').split(',')[1] };
    }, [a, b]);
    if (r.size) { console.log(`SIZE     ${f}  ${r.size}`); bad++; continue; }
    if (!r.n) continue;
    fs.mkdirSync(DIFF, { recursive: true });
    fs.writeFileSync(path.join(DIFF, f), Buffer.from(r.png, 'base64'));
    console.log(`DIFFERS  ${f}  ${r.n} px, ${r.box}`);
    bad++;
  }
  await browser.close();
  console.log(bad ? `${bad} of ${names.length} screens differ` : `all ${names.length} screens are the same`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
