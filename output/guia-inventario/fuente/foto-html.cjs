const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [archivo, salida, selector = '#lienzo'] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({viewport:{width:1200,height:900}, deviceScaleFactor:2});
  await p.goto('file://' + path.resolve(archivo)); await p.waitForTimeout(300);
  await p.locator(selector).screenshot({path: salida}); await b.close();
})();
