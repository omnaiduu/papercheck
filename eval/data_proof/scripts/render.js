// usage: node render.js JOBS.json  — HTML -> one-page PDF, plus the rectangle of every [data-v] element (css px)
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const jobs = JSON.parse(fs.readFileSync(process.argv[2]));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
  await page.route(/^https?:/, r => r.abort());
  await page.emulateMedia({ media: 'print' });
  const out = {};
  for (const j of jobs) {
    await page.goto('file://' + j.html);
    await page.evaluate(() => document.fonts.ready);
    out[j.name] = await page.evaluate(() => {
      const rects = {}, over = [];
      for (const el of document.querySelectorAll('[data-v]')) {
        const t = el.matches('svg') ? el.querySelector('path') : el;
        const b = t.getBoundingClientRect();
        rects[el.dataset.v] = [b.left, b.top, b.right, b.bottom];
      }
      for (const el of document.querySelectorAll('[data-v], td, th, table, .foot > div, .tiny, .stub, .sec, .row > div, .side div, .title')) {
        const b = el.getBoundingClientRect();
        if (b.width && (b.right > 794 - 8 || b.bottom > 1123 - 8)) over.push(el.tagName + '.' + el.className + ' r=' + Math.round(b.right) + ' b=' + Math.round(b.bottom));
      }
      for (const el of document.querySelectorAll('td, th, .side div'))
        if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) over.push('clip ' + el.textContent.slice(0, 40));
      return { rects, over: over.slice(0, 4) };
    });
    const buf = await page.pdf({ width: '794px', height: '1123px', printBackground: true, pageRanges: '1' });
    const s = buf.toString('latin1').replace(/\/(CreationDate|ModDate) \(D:\d{14}/g, (m, k) => `/${k} (D:20260101000000`);
    fs.writeFileSync(j.pdf, Buffer.from(s, 'latin1'));
  }
  await browser.close();
  fs.writeFileSync(process.argv[2] + '.out', JSON.stringify(out));
})();
