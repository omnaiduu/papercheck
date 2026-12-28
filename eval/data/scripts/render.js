// usage: node render.js DATA_DIR  -> one-page PDFs from build/html, plus overflow report
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const data = path.resolve(process.argv[2]);
  const jobs = JSON.parse(fs.readFileSync(path.join(data, 'build/jobs.json')));
  for (const s of ['set_a', 'set_b']) fs.mkdirSync(path.join(data, s, 'pdf'), { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
  await page.route(/^https?:/, r => r.abort());
  const bad = [];
  for (const j of jobs) {
    await page.goto('file://' + path.join(data, 'build/html', j.name + '.html'));
    await page.evaluate(() => document.fonts.ready);
    const over = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('svg') && el.tagName !== 'svg') continue;
        const b = el.getBoundingClientRect();
        if (b.width && (b.right > 794 - 6 || b.bottom > 1123 - 6) && !el.classList.contains('side') && !el.classList.contains('band')
            && !el.closest('.band') && !el.classList.contains('main') && !el.classList.contains('wrap'))
          out.push(el.tagName + '.' + el.className + ' r=' + Math.round(b.right) + ' b=' + Math.round(b.bottom));
      }
      for (const el of document.querySelectorAll('.side div, .meta div, td, th'))
        if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) out.push('clip ' + el.textContent.slice(0, 40));
      return out;
    });
    if (over.length) bad.push([j.set, j.kind, j.name, over.slice(0, 3)]);
    const buf = await page.pdf({ width: '794px', height: '1123px', printBackground: true, pageRanges: '1' });
    // fixed dates so a rebuild gives the same bytes
    const s = buf.toString('latin1').replace(/\/(CreationDate|ModDate) \(D:\d{14}/g, (m, k) => `/${k} (D:20260101000000`);
    fs.writeFileSync(path.join(data, j.split, 'pdf', j.name + '.pdf'), Buffer.from(s, 'latin1'));
  }
  await browser.close();
  fs.writeFileSync(path.join(data, 'build/overflow.json'), JSON.stringify(bad, null, 1));
  console.log('pdfs', jobs.length, 'pages with overflow', bad.length);
  for (const b of bad.slice(0, 12)) console.log(JSON.stringify(b));
})();
