// usage: node render.js DIR  -> one-page PDFs from build/html, element boxes, overflow report
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const dir = path.resolve(process.argv[2]);
  const jobs = JSON.parse(fs.readFileSync(path.join(dir, 'build/jobs.json')));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
  await page.route(/^https?:/, r => r.abort());
  const bad = [], boxes = {}, placed = {};
  for (const j of jobs) {
    fs.mkdirSync(path.join(dir, j.split, 'pdf'), { recursive: true });
    await page.goto('file://' + path.join(dir, 'build/html', (j.html || j.name) + '.html'));
    await page.evaluate(() => document.fonts.ready);
    const info = await page.evaluate((overlay) => {
      const over = [];
      let bottom = 0;
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('svg') && el.tagName !== 'svg') continue;
        const b = el.getBoundingClientRect();
        const full = el.matches('.hd,.side,.wrap,.main,.band') || el.closest('.hd,.band');
        if (b.width && !full) {
          bottom = Math.max(bottom, b.bottom);
          if (b.right > 794 - 6 || b.bottom > 1123 - 6) over.push(el.tagName + '.' + el.className + ' ' + Math.round(b.right) + ',' + Math.round(b.bottom));
        }
      }
      for (const el of document.querySelectorAll('td, th, .c')) if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) over.push('clip ' + el.textContent.slice(0, 40));
      const boxes = {};
      for (const el of document.querySelectorAll('[data-f]')) {
        const b = el.getBoundingClientRect();
        boxes[el.getAttribute('data-f')] = [b.left, b.top, b.right, b.bottom].map(x => Math.round(x * 10) / 10);
      }
      // overlays (second set only): placed after measuring, absolutely, so nothing else moves
      let where = null;
      if (overlay) {
        const d = document.createElement('div');
        d.setAttribute('style', 'position:absolute;z-index:9;' + overlay.style);
        if (overlay.below) d.style.top = Math.min(1040, Math.max(bottom + overlay.below, overlay.minTop || 0)) + 'px';
        d.innerHTML = overlay.html;
        document.body.appendChild(d);
        let b = d.getBoundingClientRect();
        if (overlay.below && b.bottom > 1114) { d.style.top = (parseFloat(d.style.top) - (b.bottom - 1114)) + 'px'; b = d.getBoundingClientRect(); }
        // rotated children stick out of their wrapper: take the union
        for (const el of d.querySelectorAll('*')) { const c = el.getBoundingClientRect(); if (c.width) b = { left: Math.min(b.left, c.left), top: Math.min(b.top, c.top), right: Math.max(b.right, c.right), bottom: Math.max(b.bottom, c.bottom) }; }
        where = { box: [b.left, b.top, b.right, b.bottom].map(x => Math.round(x * 10) / 10), content_bottom: Math.round(bottom) };
        for (const el of d.querySelectorAll('[data-fit]')) if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) over.push('overlay text does not fit ' + el.textContent.slice(0, 50));
        if (b.bottom > 1121 || b.right > 793 || b.left < 0 || b.top < 0) over.push('overlay off page ' + Math.round(b.bottom));
      }
      return { over, boxes, where, bottom };
    }, j.overlay || null);
    if (j.overlay) {
      await page.evaluate(() => document.fonts.ready);
      placed[j.name] = info.where;
      if (info.where.box[1] < info.where.content_bottom - 1 && j.overlay.below) info.over.push('overlay covers content ' + j.name);
    }
    if (info.over.length) bad.push([j.case, j.paper, j.name, info.over.slice(0, 3)]);
    boxes[j.name] = info.boxes;
    const buf = await page.pdf({ width: '794px', height: '1123px', printBackground: true, pageRanges: '1' });
    const s = buf.toString('latin1').replace(/\/(CreationDate|ModDate) \(D:\d{14}/g, (m, k) => `/${k} (D:20260101000000`);
    fs.writeFileSync(path.join(dir, j.split, 'pdf', j.name + '.pdf'), Buffer.from(s, 'latin1'));
  }
  await browser.close();
  fs.writeFileSync(path.join(dir, 'build/boxes.json'), JSON.stringify(boxes));
  fs.writeFileSync(path.join(dir, 'build/placed.json'), JSON.stringify(placed));
  fs.writeFileSync(path.join(dir, 'build/overflow.json'), JSON.stringify(bad, null, 1));
  console.log('pdfs', jobs.length, 'pages with overflow', bad.length);
  for (const b of bad.slice(0, 15)) console.log(JSON.stringify(b));
})();
