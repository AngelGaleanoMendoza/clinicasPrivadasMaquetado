// Borrar una clínica: el historial de importaciones de Excel es de solo lectura
// para la app (sus filas se van en cascada con la clínica), así que un
// «permission denied» ahí no debe frenar el borrado. En cualquier otra tabla sí.
// Ejecutar con PLAYWRIGHT_MODULE apuntando a playwright; PLAYWRIGHT_CHROMIUM
// permite usar un Chromium propio.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const raiz = path.join(__dirname, '..');
const origen = 'http://localhost:38764';

(async () => {
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  const errores = [];
  async function borrar(tablasSinPermiso) {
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
    return p.evaluate(async sinPermiso => {
      const hechos = [];
      sb.from = tabla => {
        const q = {op:'select'};
        const b = {};
        ['select','eq','in','order','range','limit'].forEach(m => { b[m] = () => b; });
        b.delete = () => { q.op = 'delete'; return b; };
        b.update = () => { q.op = 'update'; return b; };
        b.then = (ok, ko) => {
          let res = {data:[], error:null};
          if(q.op === 'delete' && sinPermiso.includes(tabla)) res = {data:null, error:{code:'42501', message:`permission denied for table ${tabla}`}};
          else if(q.op !== 'select') hechos.push(`${q.op}:${tabla}`);
          return Promise.resolve(res).then(ok, ko);
        };
        return b;
      };
      adminClinicas = [{id:30, nombre:'Clínica de prueba'}]; adminUsuarios = [];
      customConfirm = async () => true;
      window.prompt = () => 'Clínica de prueba';
      loadAdminData = async () => {}; renderAdminClinicas = () => {}; renderAdminStats = () => {};
      let aviso = '';
      toast = (m, t) => { aviso = `${t}: ${m}`; };
      await eliminarClinica(30);
      return {hechos, aviso};
    }, tablasSinPermiso);
  }
  try {
    // El historial de Excel no deja borrar: se salta y la clínica se elimina igual.
    const r = await borrar(['importaciones_excel_filas', 'importaciones_excel']);
    assert.match(r.aviso, /^success: Clínica eliminada/, r.aviso);
    assert.ok(r.hechos.includes('delete:clinicas'), 'Se borra la fila de la clínica (y con ella, en cascada, su historial de Excel)');
    assert.ok(!r.hechos.includes('delete:importaciones_excel_filas'));
    assert.ok(r.hechos.indexOf('delete:ordenes_medicas') < r.hechos.indexOf('delete:pacientes'), 'Las órdenes se borran antes que los pacientes');
    // En una tabla clínica, un permiso denegado sí detiene todo y lo dice.
    const f = await borrar(['pacientes']);
    assert.match(f.aviso, /^error: No se terminó de eliminar la clínica: falló «pacientes»/);
    assert.ok(!f.hechos.includes('delete:clinicas'), 'Sin borrar los pacientes no se borra la clínica');
    assert.deepEqual(errores, []);
    console.log('eliminar-clinica: ok');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
