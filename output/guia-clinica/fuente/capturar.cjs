// Capturas reales de la app con datos de una clínica de ejemplo, para el manual
// de los módulos clínicos. Uso: node capturar.cjs <raiz-repo> <carpeta-img> [solo=a,b]
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const path = require('path');
const fs = require('fs');
const {rutas, iniciarSesion} = require('./arranque.cjs');
const raiz = process.argv[2], salida = process.argv[3];
const SOLO = (process.argv[4] || '').split(',').filter(Boolean);
fs.mkdirSync(salida, {recursive:true});
const origen = 'http://manual.test';
const errores = [];
const ejecutar = c => (0, eval)('(async () => { ' + c + ' })()');

async function pagina(browser, movil) {
  const ctx = await browser.newContext(movil
    ? {locale:'es-419', timezoneId:'America/Managua', viewport:{width:390, height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true}
    : {locale:'es-419', timezoneId:'America/Managua', viewport:{width:1280, height:860}, deviceScaleFactor:2});
  const p = await ctx.newPage();
  p.on('pageerror', e => errores.push(e.message));
  await rutas(p, raiz, origen);
  await p.clock.setFixedTime(new Date('2026-12-15T09:10:00-06:00'));
  await p.goto(origen);
  await p.waitForTimeout(700);
  await iniciarSesion(p);
  await p.waitForTimeout(300);
  const limpiar = () => p.evaluate(() => {
    document.querySelectorAll('#toasts > *, .toast').forEach(t => t.remove());
    document.activeElement?.blur?.();
  });
  const cerrar = () => p.evaluate(() => document.querySelectorAll('.modal-overlay.open').forEach(m => { m.classList.remove('open'); m.style.zIndex = ''; }));
  const hacer = async codigo => { await p.evaluate(c => (0, eval)('(async () => { ' + c + ' })()'), codigo); await p.waitForTimeout(350); };
  const ir = async (vista, codigo) => {
    await cerrar();
    if(vista) await hacer(`await navigate(${JSON.stringify(vista)})`);
    if(codigo) await hacer(codigo);
    await p.evaluate(() => window.scrollTo(0, 0));
  };
  const foto = async (nombre, o = {}) => {
    await p.waitForTimeout(o.espera ?? 400);
    if(!o.conToast) await limpiar();
    const archivo = path.join(salida, nombre + '.jpg');
    if(o.elemento) await p.locator(o.elemento).first().screenshot({path:archivo, type:'jpeg', quality:88});
    else await p.screenshot({path:archivo, type:'jpeg', quality:88, fullPage:!!o.completa});
    console.log('📸', nombre);
  };
  return {p, ctx, ir, hacer, foto, cerrar};
}

// Un impreso (pdfAbrir) se captura como página aparte, igual que se imprime.
async function capturarImpreso(s, nombre, codigo) {
  const html = await s.p.evaluate(async c => {
    let doc = null;
    const antes = window.pdfAbrir;
    window.pdfAbrir = (t, b, cfg) => { doc = _armarDocumentoPdf(t, b, cfg).html; };
    try { await (0, eval)('(async () => { ' + c + ' })()'); } finally { window.pdfAbrir = antes; }
    return doc;
  }, codigo);
  if(!html) throw new Error('No se generó el impreso ' + nombre);
  const hoja = await s.ctx.newPage();
  await hoja.setViewportSize({width:880, height:1100});
  await hoja.setContent(html);
  await hoja.waitForTimeout(400);
  await hoja.screenshot({path:path.join(salida, nombre + '.jpg'), type:'jpeg', quality:88, fullPage:true});
  await hoja.close();
  console.log('📸', nombre);
}

const tabFicha = t => `switchTab('${t}', document.querySelector('[onclick*="switchTab(\\'${t}\\'"]'))`;

const ESCRITORIO = {
  async inicio(s) {
    await s.ir('dashboard');
    await s.foto('01-dashboard');
    await s.foto('02-menu', {elemento:'#sidebar'});
  },
  async pacientes(s) {
    await s.ir('pacientes');
    await s.foto('10-pacientes');
    await s.hacer("openModalPaciente(); document.getElementById('p-nombre').value='Jorge Luis'; document.getElementById('p-apellidos').value='Pérez Castillo'; document.getElementById('p-id').value='041-100798-0001B'; _setFechaNacInput('1998-07-10'); actualizarEdadCalculada(); document.getElementById('p-sexo').value='M'; document.getElementById('p-telefono').value='8555 1122';");
    await s.foto('11-paciente-nuevo', {elemento:'#modal-paciente .modal'});
    await s.ir(null, 'await navigate("paciente-detalle", 1)');
    await s.foto('12-ficha');
    await s.hacer(tabFicha('tab-expediente'));
    await s.foto('13-expediente');
    await s.hacer(tabFicha('tab-notas-p'));
    await s.foto('14-ficha-notas');
    await s.ir('expedientes');
    await s.foto('15-expedientes');
  },
  async citas(s) {
    await s.ir('citas', "switchCitasTab('dia')");
    await s.foto('20-citas-dia');
    await s.ir('citas', "switchCitasTab('calendario')");
    await s.foto('21-citas-calendario');
    await s.hacer("openModalCita(); setPacienteSelect('c-paciente', 5);");
    await s.foto('22-cita-nueva', {elemento:'#modal-cita .modal'});
    await s.ir('agendas', "selectDoctorAgenda('u1')");
    await s.foto('23-agendas');
  },
  async notas(s) {
    await s.ir('notas');
    await s.foto('30-notas');
    await s.hacer("openModalNota(); setPacienteSelect('n-paciente', 1); document.getElementById('n-titulo').value='Control de hipertensión'; document.getElementById('n-contenido').value='Paciente acude a control. Refiere cefalea ocasional matutina. PA 138/88 mmHg. Se ajusta tratamiento y se solicitan exámenes de laboratorio de control.';");
    await s.foto('31-nota-nueva');
    await s.foto('32-nota-botonera', {elemento:'#nota-botonera'});
    await s.hacer("notaAbrirOrden('laboratorio')");
    await s.foto('33-nota-orden');
  },
  async recetas(s) {
    await s.ir('medicaciones');
    await s.foto('40-medicaciones');
    await s.hacer("openModalMedicacion(); setPacienteSelect('m-paciente', 1);");
    await s.foto('41-receta-nueva', {elemento:'#modal-medicacion .modal'});
  },
  async ordenes(s) {
    await s.ir('ordenes', "OM.filtro('estado','todas')");
    await s.foto('50-ordenes');
    await s.hacer("OM.nueva('laboratorio', 4); document.getElementById('om-diagnostico').value='Chequeo de primera consulta';");
    await s.hacer("for(const n of ['Glucosa','Biometría hemática completa (BHC)','Colesterol total']) { const i = CATALOGO_EXAMENES_BASE.laboratorio.findIndex(x => x.nombre === n); OM.alternarExamen('base-laboratorio-' + i); }");
    await s.foto('51-orden-nueva', {elemento:'#modal-orden .modal'});
    await s.cerrar();
    await s.hacer("OM.abrirResultados(603)");
    await s.hacer("document.getElementById('omr-0').value='128'; OM.marcar(0,null); const f=[...document.querySelectorAll('#omr-cuerpo .om-tr-param')]; const pon=(n,v)=>{const r=f.find(x=>x.querySelector('.om-td-n').textContent.trim()===n); const e=r.querySelector('.om-res-input'); e.value=v; e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));}; pon('Leucocitos','7,800'); pon('Linfocitos','30'); pon('Segmentados','62'); pon('Hemoglobina','13.4'); pon('Hematocrito','40');");
    await s.foto('52-resultados', {elemento:'#modal-orden-resultados .modal'});
    await s.hacer("document.querySelector('#modal-orden-resultados .modal').scrollTop = 99999");
    await s.foto('53-resultados-ego', {elemento:'#modal-orden-resultados .modal'});
    await s.cerrar();
    await capturarImpreso(s, '54-informe-laboratorio', 'OM.imprimirResultados(601)');
    await s.hacer("OM.historial(3)");
    await s.foto('55-historial', {elemento:'#modal-orden-historial .modal'});
    await s.cerrar();
    await s.hacer("OM.abrirResultados(604); document.getElementById('omr-0').value='Disminución leve del espacio articular femorotibial medial. Osteofitos marginales. No se observan fracturas.'; document.getElementById('omc-0').value='Cambios degenerativos leves de rodilla derecha (gonartrosis grado II).';");
    await s.foto('56-resultados-imagen', {elemento:'#modal-orden-resultados .modal'});
    await s.hacer("await OM.guardarResultados(false)");
    await capturarImpreso(s, '57-informe-imagen', 'OM.imprimirResultados(604)');
    await capturarImpreso(s, '58-orden-impresa', 'OM.imprimirOrden(603)');
    await s.ir('ordenes', "OM.abrirCatalogo('laboratorio')");
    await s.foto('59-listado', {elemento:'#modal-catalogo-examenes .modal'});
  },
  async otros(s) {
    await s.ir('examenes-digitalizados', 'await seleccionarPacienteModuloExamenes(3)');
    await s.foto('60-examenes');
    await s.hacer("openModalExamen(1)");
    await s.foto('61-examen-subir', {elemento:'#modal-examen .modal'});
    await s.ir('procedimientos');
    await s.foto('62-procedimientos');
    await s.ir('atendidos');
    await s.foto('63-atendidos');
  },
};
const MOVIL = {
  async movil(s) {
    await s.ir('dashboard');
    await s.foto('70-tel-dashboard');
    await s.hacer("openModalNota(); setPacienteSelect('n-paciente', 1); document.getElementById('n-contenido').value='Paciente acude a control. PA 138/88 mmHg.';");
    await s.foto('71-tel-nota');
    await s.cerrar();
    await s.hacer("OM.abrirResultados(603)");
    await s.foto('72-tel-resultados');
    await s.cerrar();
    await s.ir('ordenes', "OM.filtro('estado','todas')");
    await s.foto('73-tel-ordenes');
  },
};

(async () => {
  const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM, args:['--lang=es-419'], env:{...process.env, LANGUAGE:'es', LANG:'es_NI.UTF-8'}});
  try {
    const s = await pagina(browser, false);
    for(const [n, fn] of Object.entries(ESCRITORIO)) if(!SOLO.length || SOLO.includes(n)) await fn(s);
    if(!SOLO.length || SOLO.includes('movil')) {
      const m = await pagina(browser, true);
      for(const fn of Object.values(MOVIL)) await fn(m);
    }
  } finally {
    await browser.close();
    if(errores.length) console.log('Errores de la página:', [...new Set(errores)]);
  }
})().catch(e => { console.error(e); process.exit(1); });
