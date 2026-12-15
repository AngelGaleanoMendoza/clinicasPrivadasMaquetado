// Registrar un paciente crea su expediente vacío sin depender de una restricción
// única (paciente_id, clinica_id) que la tabla `expediente` no tiene en todas las
// instalaciones: antes un upsert con onConflict fallaba con «there is no unique or
// exclusion constraint matching the ON CONFLICT specification».
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const raiz = path.join(__dirname, '..');
const origen = 'http://localhost:38765';

(async () => {
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  const errores = [];
  try {
    const p = await browser.newPage();
    p.on('pageerror', e => errores.push(e.message));
    await p.route('**/*', r => {
      const u = new URL(r.request().url());
      if(u.origin === origen) return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
      if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript', body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
      return r.abort();
    });
    await p.goto(origen);
    await p.waitForTimeout(400);
    const r = await p.evaluate(async () => {
      const hechos = [];
      sb.from = tabla => {
        const q = {op:'select'};
        const b = {};
        ['select','eq','in','order','range','limit','single','maybeSingle','neq','ilike','not'].forEach(m => { b[m] = () => b; });
        ['insert','update','delete'].forEach(m => { b[m] = d => { q.op = m; q.d = d; return b; }; });
        // Como en la base real: sin restricción única, el upsert con onConflict falla.
        b.upsert = () => { q.op = 'upsert'; return b; };
        b.then = (ok, ko) => {
          let res = {data:null, error:null};
          if(q.op === 'upsert') res.error = {code:'42P10', message:'there is no unique or exclusion constraint matching the ON CONFLICT specification'};
          else if(q.op === 'insert' && tabla === 'pacientes') res.data = {id:501};
          else if(q.op === 'select') res.data = [];
          if(q.op !== 'select') hechos.push(`${q.op}:${tabla}${q.d && !Array.isArray(q.d) ? '' : q.d ? ':' + JSON.stringify(q.d[0]) : ''}`);
          return Promise.resolve(res).then(ok, ko);
        };
        return b;
      };
      currentClinicaId = 7; currentClinica = {id:7, tipo:'clinica', nombre:'Clínica Demo'};
      currentUser = {id:'u1', name:'Recepción', key:'recepcion', permisos:null};
      C.p = [];
      loadAll = async () => {}; renderPacientes = () => {}; updateBadges = () => {};
      const avisos = [];
      toast = (m, t) => avisos.push(`${t}: ${m}`);
      openModalPaciente();
      document.getElementById('p-nombre').value = 'Ana';
      document.getElementById('p-apellidos').value = 'López';
      await guardarPaciente();
      return {hechos, avisos};
    });
    assert.ok(r.hechos.some(h => h.startsWith('insert:expediente') && h.includes('"paciente_id":501') && h.includes('"clinica_id":7')),
      'Se crea el expediente del paciente nuevo: ' + r.hechos.join(' | '));
    assert.ok(!r.hechos.some(h => h.startsWith('upsert:expediente')), 'Ya no se usa un upsert que exige una restricción única');
    assert.ok(!r.avisos.some(a => /no se pudo crear su expediente/.test(a)), 'Sin aviso de error: ' + r.avisos.join(' | '));
    assert.deepEqual(errores, []);
    console.log('paciente-expediente: ok');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
