const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const path = require('path');
(async () => {
  const [entrada, salida] = process.argv.slice(2);
  const b = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {});
  const p = await b.newPage();
  await p.goto('file://' + path.resolve(entrada), {waitUntil: 'networkidle'});
  await p.emulateMedia({media: 'print'});
  await p.evaluate(() => Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))));
  const rotas = await p.evaluate(() => [...document.images].filter(i => !i.naturalWidth).map(i => i.getAttribute('src')));
  if (rotas.length) console.log('Imágenes rotas:', rotas);
  await p.pdf({path: salida, format: 'Letter', printBackground: true, displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: '<div style="width:100%;font-family:Inter,Arial,sans-serif;font-size:8px;color:#94A3B8;padding:0 15mm;display:flex;justify-content:space-between"><span>Lumea Med · Guía paso a paso de los módulos clínicos</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
    margin: {top: '16mm', bottom: '18mm', left: '15mm', right: '15mm'}});
  await b.close();
})();
