// Arranca la app real (index.html + js/*.js) con Supabase simulado y los datos
// de ejemplo de la clínica. Lo comparten las capturas del manual y el video.
const path = require('path');
const {HOY, CLINICA, USUARIO, datosClinica} = require('./datos.cjs');

// Responde la app desde el repositorio y simula la librería de Supabase.
async function rutas(p, raiz, origen, extra) {
  await p.route('**/*', r => {
    const u = new URL(r.request().url());
    if(u.origin === origen) {
      if(extra && u.pathname.startsWith(extra.prefijo)) return r.fulfill({path:path.join(extra.carpeta, u.pathname.slice(extra.prefijo.length))});
      return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
    }
    if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript',
      body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}}),signOut:async()=>({error:null})}})}'});
    return r.abort();
  });
}

// Dentro de la página (o del marco de la app): datos, sesión y carga real.
async function iniciarSesion(marco, opciones = {}) {
  const d = datosClinica();
  await marco.evaluate(async ([d, CLINICA, USUARIO, HOY, op]) => {
    if(!crypto.randomUUID) crypto.randomUUID = () => '00000000-0000-4000-8000-' + String(Math.random()).slice(2, 14).padEnd(12, '0');
    const tablas = {pacientes:d.pacientes, citas:d.citas, notas:d.notas, medicaciones:d.medicaciones, expediente:d.expediente,
      profiles:d.profiles, procedimientos_clinicos:d.procedimientos, ordenes_medicas:d.ordenes, examenes:d.examenes, catalogo_examenes:[], clinicas:[CLINICA]};
    window.__tablas = tablas;
    let seq = 9000;
    sb.from = tabla => {
      const q = {op:'select'};
      const b = {};
      ['select','neq','in','gte','lte','gt','lt','order','limit','not','range','ilike','like','is','or','match','filter','contains'].forEach(m => { b[m] = () => b; });
      b.eq = (c, v) => { (q.filtros ||= []).push([c, v]); return b; };
      b.single = () => { q.single = true; return b; };
      b.maybeSingle = () => { q.single = true; return b; };
      ['insert','update','delete','upsert'].forEach(m => { b[m] = datos => { q.op = m; q.datos = datos; return b; }; });
      b.then = (ok, ko) => {
        const filas = tablas[tabla] || [];
        let data;
        if(q.op === 'select') data = q.single ? (filas[0] ?? null) : filas;
        else if(q.op === 'insert') {
          const nuevas = (Array.isArray(q.datos) ? q.datos : [q.datos]).map(x => ({id:++seq, ...x}));
          if(tablas[tabla]) tablas[tabla].push(...nuevas);
          data = q.single ? nuevas[0] : nuevas;
        } else if(q.op === 'update' && q.filtros?.length) {
          filas.filter(f => q.filtros.every(([c, v]) => String(f[c]) === String(v))).forEach(f => Object.assign(f, JSON.parse(JSON.stringify(q.datos))));
          data = q.single ? {id:++seq} : [];
        } else data = q.single ? {id:++seq} : [];
        return Promise.resolve({data, error:null, count:Array.isArray(data) ? data.length : 0}).then(ok, ko);
      };
      return b;
    };
    sb.rpc = async () => ({data:null, error:null});
    sb.storage = {from:() => ({upload:async () => ({error:null}), getPublicUrl:() => ({data:{publicUrl:''}}), createSignedUrl:async () => ({data:{signedUrl:''}})})};
    hoy = () => HOY;
    currentClinicaId = CLINICA.id; currentClinica = {...CLINICA};
    currentUser = {...USUARIO};
    // Las órdenes de hoy traen pruebas del listado base del sistema.
    const base = CATALOGO_EXAMENES_BASE.laboratorio;
    const copia = n => { const x = base.find(e => e.nombre === n); return {examenId:'base-laboratorio-' + base.indexOf(x), nombre:x.nombre, categoria:x.categoria, metodo:x.metodo, referencia:x.referencia,
      unidad:x.unidad, reactivo:x.reactivo, parametros:x.parametros.map(p => ({...p, resultado:''})), resultado:'', observacion:''}; };
    tablas.ordenes_medicas.forEach(o => { if(!o.items.length) o.items = ['Glucosa', 'Biometría hemática completa (BHC)', 'Examen general de orina (EGO)'].map(copia); });
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('loading-overlay').classList.remove('show', 'boot');
    document.getElementById('app').classList.add('visible');
    document.getElementById('sf-name').textContent = currentUser.name;
    document.getElementById('sf-role').textContent = currentUser.role;
    document.getElementById('sf-avatar').textContent = currentUser.avatar;
    await loadAll();
    applyRoleMenu();
    if(typeof actualizarIdentidadEstablecimiento === 'function') actualizarIdentidadEstablecimiento();
    if(op.sinAnimaciones) {
      const st = document.createElement('style');
      st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}' +
        '#toasts,.toast-container{display:none!important}::-webkit-scrollbar{width:0!important;height:0!important}#sidebar,.sidebar{will-change:transform}';
      document.head.appendChild(st);
    }
    document.querySelectorAll('#toasts > *, .toast').forEach(t => t.remove());
    await navigate('dashboard');
  }, [d, CLINICA, USUARIO, HOY, opciones]);
}

module.exports = {rutas, iniciarSesion, HOY};
