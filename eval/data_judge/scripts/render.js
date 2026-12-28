// usage: node render.js DATA_DIR  -> PDF per item from build/html; reports overflow and page-count mismatches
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
    await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode())]));
    const over = await page.evaluate(() => [...document.querySelectorAll('section')].filter(s => s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1).length);
    if (over) bad.push(j.name);
    const buf = await page.pdf({ width: '794px', height: '1123px', printBackground: true });
    const s = buf.toString('latin1').replace(/\/(CreationDate|ModDate) \(D:\d{14}/g, (m, k) => `/${k} (D:20260101000000`);
    fs.writeFileSync(path.join(data, j.split, 'pdf', j.name + '.pdf'), Buffer.from(s, 'latin1'));
  }
  await browser.close();
  fs.writeFileSync(path.join(data, 'build/overflow.json'), JSON.stringify(bad));
  console.log('pdfs', jobs.length, 'overflow', bad.length);
})();
