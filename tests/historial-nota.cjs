const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
const inicioModal = html.indexOf('<div class="modal-overlay" id="modal-nota">');
const modal = html.slice(inicioModal, html.indexOf('<div class="modal-overlay"', inicioModal + 1));
const funciones = ['actualizarHistorialNota','abrirExpedienteDeNota','consumirExpedienteDeNota',
  'selectPac','setPacienteSelect','hidePacSug','notaEstadoTag'].map(nombre => {
  const inicio = app.indexOf('function ' + nombre + '(');
  assert(inicio >= 0, nombre);
  return app.slice(inicio, app.indexOf('\n}', inicio) + 2);
}).join('\n');

(async () => {
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM
    ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await context.route('http://lumea.test/**', route => route.fulfill({
      contentType:'text/html; charset=utf-8', body:`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>${css}</style>${modal}
        <script>
        const C={p:[{id:1,nombre:'Ana',apellidos:'Prueba',alergias:'Ejemplo A'},{id:2,nombre:'Bea',apellidos:'Prueba'}],
          n:[{id:7,pacienteId:1,tipo:'evolucion',titulo:'Primer control',fecha:'2026-11-03'},
             {id:8,pacienteId:1,tipo:'evolucion',titulo:'Otro control',contenido:'Texto clínico de prueba',fecha:'2026-12-01',estado:'borrador'},
             {id:9,pacienteId:1,tipo:'examen_visual',titulo:'Solo óptica',fecha:'2026-12-02'}]};
        const currentUser={id:'usuario'}, currentClinicaId=5;
        let editingNotaId=null, permisos=['pacientes','notas'];
        const hasPermiso=k=>permisos.includes(k), esVeterinaria=()=>false, modoAtencionVisual=()=>false;
        const formatFecha=s=>s, notaTipoLabel=()=> 'Evolución', escAttr=s=>String(s).replaceAll('<','&lt;');
        const _signosChipsHTML=()=>'', _dxAutollenarNota=()=>{}, _actualizarBotoneraNota=()=>{}, filterPacSug=()=>{}, toast=()=>{};
        ${funciones}
        document.body.dataset.expediente=consumirExpedienteDeNota()||'';
        document.getElementById('modal-nota').classList.add('open');
        </script>`
    }));
    await page.goto('http://lumea.test/');
    const panel = page.locator('#n-historial');
    assert(await panel.isHidden());
    await page.evaluate(() => selectPac('n',1,'Ana Prueba'));
    const resumenes = panel.locator('.nota-historial-lista summary');
    assert.equal(await resumenes.count(),2);
    assert.match(await resumenes.first().innerText(),/Otro control.*Borrador/);
    await resumenes.first().click();
    await panel.getByText('Texto clínico de prueba').waitFor();
    await page.locator('#n-contenido').fill('Nota en curso');
    for(const width of [360,390,430,1280]) {
      await page.setViewportSize({width,height:800});
      for(const dark of [false,true]) {
        await page.evaluate(valor=>document.body.classList.toggle('dark',valor),dark);
        const rect=await panel.boundingBox();
        assert(rect && rect.x>=0 && rect.x+rect.width<=width+1);
        assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      }
    }
    const [expediente] = await Promise.all([page.waitForEvent('popup'),
      panel.getByRole('button',{name:/Ver expediente completo/}).click()]);
    await expediente.waitForURL('http://lumea.test/');
    await expediente.locator('body[data-expediente="1"]').waitFor({state:'attached'});
    assert.equal(await expediente.evaluate(()=>consumirExpedienteDeNota()),null);
    assert.equal(await page.locator('#n-contenido').inputValue(),'Nota en curso');
    await page.locator('#n-pac-txt').fill('Bea');
    assert(await panel.isHidden());
    assert.equal(await page.locator('#n-paciente').inputValue(),'');
    await page.evaluate(()=>setPacienteSelect('n-paciente',2));
    assert.match(await panel.innerText(),/Sin notas anteriores/);
    assert.doesNotMatch(await panel.innerText(),/Otro control|Ejemplo A/);
    await page.evaluate(()=>{ permisos=['notas']; editingNotaId=8; setPacienteSelect('n-paciente',1); });
    assert.equal(await panel.getByRole('button').count(),0);
    assert.doesNotMatch(await panel.innerText(),/Otro control|Ejemplo A/);
    console.log('OK · Historial por paciente, permisos, expediente en otra pestaña y nota en curso.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
