// Sala de espera: interruptor por clínica, módulo de recepción y pantalla aparte
// (sala-espera.html) en televisor y teléfono. Arranca la app real con datos
// simulados. Ejecutar con PLAYWRIGHT_MODULE apuntando a playwright;
// PLAYWRIGHT_CHROMIUM permite un Chromium propio. SALA_CAPTURAS=<carpeta> guarda capturas.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const raiz = path.join(__dirname, '..');
const salida = process.env.SALA_CAPTURAS || '';
const origen = 'http://localhost:38771';
const CLAVE = 'K7QM4XTP9RWD', CODIGO = 'K7QM-4XTP-9RWD', LARGA = 'f'.repeat(48);   // LARGA: enlaces de la primera versión
const LOGO = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="220" height="120"><rect width="220" height="120" rx="18" fill="#0B7A55"/><path d="M98 30h24v18h18v24h-18v18H98V72H80V48h18z" fill="#fff"/></svg>');

(async () => {
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  const errores = [];
  const foto = async (p, nombre) => { if(!salida) return; fs.mkdirSync(salida, {recursive:true}); await p.waitForTimeout(500); await p.screenshot({path:path.join(salida, nombre + '.png')}); };
  const sinDesborde = async (p, que) => {
    const m = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(m[0] <= m[1], `${que}: se desborda a lo ancho (${m})`);
  };
  const pagina = async (viewport, rutas = {}) => {
    const ctx = await browser.newContext({locale:'es-NI', timezoneId:'America/Managua', viewport});
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror', e => errores.push(e.message));
    await p.route('**/*', r => {
      const u = new URL(r.request().url());
      if(rutas.archivo && u.origin === origen && rutas.archivo(r, u)) return;
      if(u.origin === origen) return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
      if(u.pathname.endsWith('/rpc/sala_espera_publica') && rutas.rpc) return rutas.rpc(r);
      if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript', body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
      return r.abort();
    });
    return {ctx, p};
  };

  // ── Módulo dentro del sistema ──
  async function abrirApp(viewport, op = {}) {
    const {ctx, p} = await pagina(viewport);
    if(op.reloj) await p.clock.install({time:new Date()});
    await p.goto(origen);
    await p.waitForTimeout(400);
    await p.evaluate(([op, CLAVE]) => {
      const clinica = {id:7, tipo:op.tipo || 'clinica', nombre:'Clínica Demo', ...(op.clinica || {sala_espera:true, sala_espera_token:CLAVE})};
      const norte = {id:8, tipo:'clinica', nombre:'Clínica Norte', sala_espera:false, sala_espera_token:null};
      const hace = min => new Date(Date.now() - min * 60000).toISOString();
      const cita = (id, pac, med, hora, extra) => ({id, clinica_id:7, paciente_id:pac, medico_id:med, fecha:hoy(), hora, estado:'pendiente', tipo:'consulta', motivo:'x', ...extra});
      const visita = (cita_id, llego, consulta, fecha = hoy()) => ({cita_id, clinica_id:7, fecha, llegada_at:hace(llego), consulta_at:consulta == null ? null : hace(consulta)});
      window.__t = {clinicas:[clinica, norte], pacientes:[{id:6, clinica_id:7, nombre:'Marta', apellidos:'Nueva'}],
        citas:[cita(1, 1, 'u2', '09:00:00'), cita(2, 2, 'u3', '09:30:00'), cita(3, 3, null, '10:00:00'), cita(4, 4, 'u2', '10:30:00'), cita(5, 1, 'u3', '11:00:00', {estado:'cancelada'})],
        // La cita 4 se reprogramó: su llegada es de otro día y no cuenta.
        sala_espera_visitas:[visita(1, 52, 5), visita(2, 38), visita(3, 4), visita(4, 900, null, '2020-01-01')]};
      window.__pasos = []; window.__consultas = []; window.__op = op;
      const falta = que => ({data:null, error:{code:'PGRST205', message:`Could not find ${que} in the schema cache`}});
      sb.from = nombre => {
        const q = {op:'select', filtros:[], datos:null, single:false}, b = {};
        ['select','order','limit','neq','in','gte','lte','not','range'].forEach(m => { b[m] = () => b; });
        b.eq = (c, v) => { q.filtros.push([c, v]); return b; };
        b.in = (c, v) => { q.en = [c, v]; return b; };
        b.single = b.maybeSingle = () => { q.single = true; return b; };
        b.update = d => { q.op = 'update'; q.datos = d; return b; };
        b.then = (ok, ko) => {
          window.__consultas.push(nombre);
          if(window.__cuelga) return new Promise(() => {});
          if(window.__red) return Promise.resolve({data:null, error:{message:'Failed to fetch'}}).then(ok, ko);
          if(op.sinSQL && nombre === 'sala_espera_visitas') return Promise.resolve(falta("the table 'public.sala_espera_visitas'")).then(ok, ko);
          const filas = (window.__t[nombre] || []).filter(f => q.filtros.every(([c, v]) => String(f[c]) === String(v)) && (!q.en || q.en[1].includes(f[q.en[0]])));
          if(q.op === 'update' && window.__sinSesion) return Promise.resolve({data:[], error:null}).then(ok, ko);   // RLS: 0 filas, sin error
          if(q.op === 'update') {
            const col = op.sinSQL && Object.keys(q.datos).find(k => /sala_espera/.test(k));
            if(col) return Promise.resolve(falta(`the '${col}' column of '${nombre}'`)).then(ok, ko);
            filas.forEach(f => Object.assign(f, q.datos));
          }
          const data = JSON.parse(JSON.stringify(q.single ? filas[0] || null : filas));
          return Promise.resolve({data, error:null}).then(ok, ko);
        };
        return b;
      };
      // Lo mismo que hace sala_espera_mover() (probada en sala-espera-sql.cjs).
      sb.rpc = async (fn, {p_cita, p_paso} = {}) => {
        // La versión anterior del SQL solo aceptaba claves de 32 caracteres o más.
        if(fn === 'sala_espera_publica') return {data:op.sqlViejo ? null : {clinica:{}}, error:null};
        if(fn !== 'sala_espera_mover') return {data:null, error:null};
        if(op.sinSQL) return {data:null, error:{code:'PGRST202', message:'Could not find the function public.sala_espera_mover in the schema cache'}};
        const c = window.__t.citas.find(x => x.id === p_cita), t = window.__t.sala_espera_visitas;
        if(!c || !['pendiente', 'confirmada'].includes(c.estado)) return {data:null, error:{code:'P0001', message:'La cita ya no está abierta.'}};
        window.__pasos.push([p_cita, p_paso]);
        if(window.__cuelga) await new Promise(() => {});
        await new Promise(r => setTimeout(r, window.__demora || 0));
        let v = t.find(x => x.cita_id === p_cita);
        if(['consulta', 'espera'].includes(p_paso) && v?.fecha !== c.fecha) return {data:null, error:{code:'P0001', message:'El paciente ya no está en la sala de espera.'}};
        if(p_paso === 'llego') { if(v && v.fecha !== c.fecha) { t.splice(t.indexOf(v), 1); v = null; } if(!v) t.push(v = {cita_id:p_cita, clinica_id:7, fecha:c.fecha, llegada_at:new Date().toISOString(), consulta_at:null}); }
        if(p_paso === 'consulta') v.consulta_at = new Date().toISOString();
        if(p_paso === 'espera') v.consulta_at = null;
        if(p_paso === 'quitar') { t.splice(t.indexOf(v), 1); v = null; }
        return {data:v ? {...v} : null, error:null};
      };
      loadAll = async () => { C.c = window.__t.citas.map(fromC); };
      // Los avisos se van solos a los pocos segundos: se guardan para no depender de la prisa.
      window.__avisos = []; const avisar = toast; toast = (m, t) => { window.__avisos.push(m); avisar(m, t); };
      currentClinicaId = 7; currentClinica = {...clinica}; currentUser = op.usuario || {id:'u9', name:'Ana', role:'Recepción', key:'recepcion', permisos:['citas']};
      C.p = [[1,'Ana María','De la Cruz'],[2,'Luis Alberto','Mora Centeno'],[3,'<b>Eva</b>','Paz'],[4,'Rosa','Téllez']].map(([id, nombre, apellidos]) => fromP({id, nombre, apellidos}));
      C.prof = [{id:'u2', nombre:'Dra. Laura Rivas', rol:'medico', especialidad:'Pediatría'}, {id:'u3', nombre:'Dr. Pablo Soto', rol:'medico', especialidad:'Medicina interna'}];
      document.getElementById('login-screen').style.display = 'none';
      document.getElementById('loading-overlay').classList.remove('show', 'boot');
      document.getElementById('app').classList.add('visible');
      applyRoleMenu();
    }, [op, CLAVE]);
    return {ctx, p};
  }
  const avisos = p => p.evaluate(() => __avisos.join(' | '));
  const nombres = (p, col) => p.$$eval(`.sala-col-${col} .sala-item strong`, l => l.map(e => e.textContent));
  const menu = p => p.$eval('#menu-sala-espera', e => e.style.display !== 'none');
  const confirmar = (p, si) => p.click(`#modal-confirm button[onclick="${si ? '_confirmOk()' : '_confirmCancel()'}"]`);

  // 1. El módulo solo existe donde está activado y para quien ve citas.
  async function dondeExiste() {
    const {ctx, p} = await abrirApp({width:1366, height:800});
    assert.equal(await menu(p), true);
    assert.equal(await p.evaluate(() => { currentUser.permisos = []; applyRoleMenu(); return SalaEspera.puede(); }), false, 'Sin permisos guardados no entra');
    assert.equal(await menu(p), false);
    await ctx.close();
    for(const op of [{clinica:{sala_espera:false}}, {clinica:{}}, {tipo:'farmacia'}, {tipo:'veterinaria'}, {tipo:'empresa_medica'}]) {
      const {ctx, p} = await abrirApp({width:1366, height:800}, op);
      assert.equal(await menu(p), false, 'Sin módulo: ' + JSON.stringify(op));
      if(!op.tipo) {
        await p.evaluate(() => navigate('sala-espera')); assert.equal(await p.evaluate(() => currentView), 'dashboard');
        assert.equal(await p.evaluate(() => __consultas.includes('sala_espera_visitas')), false, 'La clínica que no la usa ni la consulta');
      }
      await ctx.close();
    }
  }

  // 2. Recorrido del paciente: por llegar → en espera → en consulta.
  async function recorrido() {
    const {ctx, p} = await abrirApp({width:1366, height:800});
    await p.click('#menu-sala-espera');
    await p.waitForSelector('.sala-item');
    assert.deepEqual([await nombres(p, 'llegar'), await nombres(p, 'espera'), await nombres(p, 'consulta')],
      [['Rosa Téllez'], ['Luis Alberto Mora Centeno', '<b>Eva</b> Paz'], ['Ana María De la Cruz']]);
    assert.match(await p.textContent('.sala-col-espera [data-cita="2"]'), /38 min[\s\S]*Dr\. Pablo Soto · Medicina interna/);
    assert.match(await p.textContent('.sala-col-consulta [data-cita="1"]'), /Esperó 47 min/);
    await foto(p, '01-modulo');
    await p.click('[data-cita="4"] .btn-primary');
    await p.waitForSelector('.sala-col-espera [data-cita="4"]');
    await p.click('[data-cita="2"] .btn-primary');
    await p.waitForSelector('.sala-col-consulta [data-cita="2"]');
    await p.click('[data-cita="2"] .btn-secondary');
    await p.waitForSelector('.sala-col-espera [data-cita="2"]');
    // «Quitar» borra la hora de llegada: pide confirmación.
    await p.click('[data-cita="4"] .btn-secondary');
    assert.match(await p.textContent('#modal-confirm'), /Rosa Téllez[\s\S]*se borra su hora de llegada/);
    await confirmar(p, false);
    assert.equal(await p.locator('.sala-col-espera [data-cita="4"]').count(), 1);
    await p.click('[data-cita="4"] .btn-secondary'); await confirmar(p, true);
    await p.waitForSelector('.sala-col-llegar [data-cita="4"]');
    assert.deepEqual(await p.evaluate(() => __pasos), [[4, 'llego'], [2, 'consulta'], [2, 'espera'], [4, 'quitar']]);
    // Otro equipo agenda y marca a un paciente recién registrado: aparece al ponerse al día.
    await p.evaluate(() => {
      __t.citas.push({...__t.citas[0], id:9, paciente_id:6, hora:'12:00:00'});
      __t.sala_espera_visitas.push({cita_id:9, clinica_id:7, fecha:hoy(), llegada_at:new Date().toISOString(), consulta_at:null});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await p.waitForSelector('.sala-col-espera [data-cita="9"]');
    assert.ok((await nombres(p, 'espera')).includes('Marta Nueva'));
    assert.match(await avisos(p), /Rosa Téllez está en espera[\s\S]*Luis Alberto Mora Centeno pasó a consulta/, 'El aviso dice de quién se trata');
    // Un corte de red no vacía la vista, pero se dice; y se quita solo al volver.
    await p.evaluate(() => { __red = true; document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForSelector('.sala-sin-red');
    assert.match(await p.textContent('.sala-sin-red'), /Sin conexión: datos de las \d+:\d\d/);
    assert.equal((await nombres(p, 'espera')).length, 3);
    await p.evaluate(() => { __red = false; document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForSelector('.sala-sin-red', {state:'detached'});
    // La cita se cerró en otro equipo: se dice y se actualiza.
    await p.evaluate(async () => { __t.citas.find(c => c.id === 2).estado = 'completada'; await SalaEspera.pasar(2); });
    assert.match(await avisos(p), /ya no está abierta/);
    assert.equal(await p.locator('[data-cita="2"]').count(), 0);
    await ctx.close();
  }
  // Lo que solo se nota con varios equipos, clínicas o manos rápidas.
  async function variosEquipos() {
    const {ctx, p} = await abrirApp({width:1366, height:800}, {usuario:superA});
    await p.evaluate(() => { isSuperAdmin = () => true; applyRoleMenu(); });
    await p.evaluate(() => navigate('sala-espera')); await p.waitForSelector('.sala-item');
    assert.match(await p.textContent('.sala-tv'), /sala-espera\.html y escribe el código K7QM-4XTP-9RWD/);
    // Doble clic en «Pasar a consulta»: el segundo clic caería en el botón del siguiente paciente.
    const b = await p.locator('.sala-col-espera [data-cita="2"] .btn-primary').boundingBox();
    await p.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2, {delay:20}); await p.waitForTimeout(80);
    await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(80);
    assert.deepEqual(await p.evaluate(() => __pasos), [[2, 'consulta']], 'Solo se mueve el paciente que se quiso mover');
    await p.waitForTimeout(650);
    await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await p.waitForSelector('.sala-col-consulta [data-cita="3"]');
    // Otro equipo lo quitó: no se anuncia un cambio que no ocurrió.
    await p.evaluate(async () => { __t.sala_espera_visitas = __t.sala_espera_visitas.filter(v => v.cita_id !== 3); await SalaEspera.regresar(3); });
    assert.match(await avisos(p), /ya no está en la sala de espera/);
    assert.deepEqual(await nombres(p, 'llegar'), ['<b>Eva</b> Paz', 'Rosa Téllez']);
    // La cita se reprogramó en otro equipo: no queda marcada para ese otro día.
    await p.evaluate(async () => { __t.citas.find(c => c.id === 4).fecha = '2099-05-04'; await SalaEspera.llego(4); });
    assert.match(await avisos(p), /No se marcó: la cita se cambió/);
    assert.deepEqual(await p.evaluate(() => __t.sala_espera_visitas.filter(v => v.cita_id === 4)), []);
    assert.equal(await p.locator('[data-cita="4"]').count(), 0);
    // El Super Admin cambió el código en otro equipo: recepción no abre un enlace muerto.
    await p.evaluate(() => { __t.clinicas[0].sala_espera_token = 'NUEV0C0D1G0X'; document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForFunction(() => /NUEV-0C0D-1G0X/.test(document.querySelector('.sala-tv').textContent));
    assert.equal(await p.evaluate(() => { let u; window.open = x => { u = x; }; SalaEspera.abrir(); return u.split('#')[1]; }), 'NUEV-0C0D-1G0X');
    // Cambiar a una clínica que no la usa no deja a la vista a los pacientes de la anterior.
    await p.evaluate(() => cambiarClinicaTrabajo(8));
    const vista = await p.textContent('#view-sala-espera');
    assert.doesNotMatch(vista, /Mora|Cruz|Paz/); assert.match(vista, /no tiene activada la sala de espera/);
    assert.equal(await menu(p), false);
    await ctx.close();
  }
  // Con la red lenta el segundo toque cae cuando la lista acaba de moverse: tampoco mueve a otro.
  async function toqueLento() {
    const {ctx, p} = await abrirApp({width:1366, height:800});
    await p.evaluate(() => navigate('sala-espera')); await p.waitForSelector('.sala-item');
    const b = await p.locator('.sala-col-espera [data-cita="2"] .btn-primary').boundingBox(), punto = [b.x + b.width / 2, b.y + b.height / 2];
    // Los dos toques salen dentro de la página: así el segundo cae justo al moverse la lista aunque el equipo vaya lento.
    await p.evaluate(async ([x, y]) => {
      const tocar = () => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true, detail:1, clientX:x, clientY:y}));
      __demora = 900; tocar();
      while(!document.querySelector('.sala-col-consulta [data-cita="2"]')) await new Promise(r => setTimeout(r, 5));
      tocar();
    }, punto);
    assert.deepEqual(await p.evaluate(() => __pasos), [[2, 'consulta']], 'El toque repetido no pasa al siguiente');
    await p.waitForTimeout(650); await p.mouse.click(...punto);
    assert.deepEqual(await p.evaluate(() => __pasos.at(-1)), [3, 'consulta'], 'Un toque aparte sí cuenta');
    await ctx.close();
  }
  // El servidor no contesta (no es lo mismo que fallar): se dice, y los minutos siguen.
  async function sinRespuesta() {
    const {ctx, p} = await abrirApp({width:1366, height:800}, {reloj:true});
    await p.evaluate(() => navigate('sala-espera')); await p.waitForSelector('.sala-item');
    await p.evaluate(() => { __cuelga = true; });
    await p.clock.runFor(36000); await p.waitForSelector('.sala-sin-red');
    await p.clock.runFor(120000);
    assert.match(await p.textContent('.sala-col-espera [data-cita="2"]'), /4[01] min/);
    await p.evaluate(() => { __avisos.length = 0; void SalaEspera.llego(4); });
    await p.clock.runFor(15500); await esperar(p, () => /No se pudo cambiar: El servidor no respondió en 15 s/.test(__avisos.join()));
    await p.evaluate(() => { __cuelga = false; });
    await p.clock.runFor(40000); await p.waitForSelector('.sala-sin-red', {state:'detached'});
    await ctx.close();
  }
  // Con recepción ocupada (un cambio cada 15 s) lo de los otros equipos llega igual.
  async function ritmo() {
    const {ctx, p} = await abrirApp({width:1366, height:800}, {reloj:true});
    await p.evaluate(() => navigate('sala-espera')); await p.waitForSelector('.sala-item');
    await p.evaluate(() => { __consultas.length = 0; });
    for(let i = 0; i < 8; i++) { await p.clock.runFor(15000); await p.evaluate(i => i % 2 ? SalaEspera.regresar(2) : SalaEspera.pasar(2), i); }
    const veces = await p.evaluate(() => __consultas.filter(x => x === 'sala_espera_visitas').length);
    assert.ok(veces >= 4 && veces <= 8, 'Refrescos en 2 minutos: ' + veces);
    assert.equal(await p.locator('.sala-col').count(), 3, 'Sin volver a «Cargando…»');
    await ctx.close();
  }
  // Si el archivo del módulo no llega a descargarse, el resto del sistema funciona igual.
  async function sinArchivo() {
    const {ctx, p} = await pagina({width:1366, height:800}, {archivo:(r, u) => { if(u.pathname !== '/js/sala-espera.js') return false; r.abort(); return true; }});
    await p.goto(origen); await p.waitForTimeout(400);
    const fallas = await p.evaluate(async () => {
      currentClinicaId = 7; currentClinica = {id:7, tipo:'clinica', nombre:'X', sala_espera:true}; currentUser = {id:'u', name:'Ana', key:'recepcion', permisos:null};
      loadAll = async () => {}; const malas = [];
      for(const [n, f] of Object.entries({menu:applyRoleMenu, accesos:() => renderNavQuickGrid('dashboard'), salir:_vaciarCache, volver:() => { currentClinica = {id:7, tipo:'clinica', nombre:'X'}; }, ir:() => navigate('sala-espera')}))
        try { await f(); } catch(e) { malas.push(n + ': ' + e.message); }
      return malas;
    });
    assert.deepEqual(fallas, []);
    await ctx.close();
  }
  async function moduloMovil(width) {
    const {ctx, p} = await abrirApp({width, height:800});
    await p.evaluate(() => navigate('sala-espera')); await p.waitForSelector('.sala-item');
    await sinDesborde(p, 'Módulo ' + width);
    if(width === 390) await foto(p, '02-modulo-movil');
    await ctx.close();
  }
  // Sin la migración se dice qué falta, y el resto del sistema sigue igual.
  async function sinMigracion() {
    // Con la versión anterior del SQL, el código corto no abriría: se avisa al activarla.
    { const {ctx, p} = await abrirApp({width:1366, height:900}, {usuario:superA, clinica:{sala_espera:false, sala_espera_token:null}, sqlViejo:true});
      await p.evaluate(async () => { isSuperAdmin = () => true; await navigate('configuracion'); });
      await p.waitForSelector('#config-sala-card:not([hidden])'); await p.click('.sala-activar'); await p.evaluate(() => guardarConfigClinica());
      await p.waitForSelector('#config-sala-enlace .sala-sin-red'); assert.match(await p.textContent('#config-sala-enlace .sala-sin-red'), /no acepta este código[\s\S]*migracion_sala_espera\.sql/);
      await ctx.close(); }
    let {ctx, p} = await abrirApp({width:1366, height:800}, {sinSQL:true});
    await p.evaluate(() => navigate('sala-espera'));
    await p.waitForFunction(() => /migracion_sala_espera\.sql/.test(document.getElementById('view-sala-espera').textContent));
    await p.evaluate(() => SalaEspera.llego(4));
    assert.match(await avisos(p), /migracion_sala_espera\.sql/);
    await ctx.close();
    ({ctx, p} = await abrirApp({width:1366, height:900}, {usuario:superA, clinica:{}, sinSQL:true}));
    await p.evaluate(async () => { isSuperAdmin = () => true; await navigate('configuracion'); });
    await p.waitForSelector('#config-sala-card:not([hidden])');
    await p.evaluate(() => guardarConfigClinica());
    assert.doesNotMatch(await avisos(p), /sala_espera/, 'Quien no la usa guarda sin avisos');
    await p.click('.sala-activar'); await p.evaluate(() => guardarConfigClinica());
    assert.match(await avisos(p), /faltan columnas[\s\S]*sala_espera/, 'Quien la activa sí se entera');
    await ctx.close();
  }

  // 3. Configuración: activar, enlace, enlace nuevo y desactivar.
  const superA = {id:'s', name:'Super', key:'superadmin', role:'Super Admin', permisos:null};
  async function configuracion() {
    const {ctx, p} = await abrirApp({width:1366, height:900}, {usuario:superA, clinica:{sala_espera:false, sala_espera_token:null}});
    await p.evaluate(async () => { isSuperAdmin = () => true; applyRoleMenu(); await navigate('configuracion'); });
    await p.waitForSelector('#config-sala-card:not([hidden])');
    await p.click('.sala-activar');
    assert.match(await p.textContent('#config-sala-enlace'), /después de guardar/);
    await p.evaluate(() => guardarConfigClinica());
    const url = await p.inputValue('#config-sala-url');
    assert.match(url, /\/sala-espera\.html#[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){2}$/);
    assert.match(await p.textContent('#config-sala-enlace .sala-codigo'), new RegExp('^' + url.split('#')[1] + '$'));
    assert.equal(await menu(p), true, 'Aparece en el menú al activarla');
    await p.waitForTimeout(100); assert.equal(await p.locator('#config-sala-enlace .sala-sin-red').count(), 0);
    await p.locator('#config-sala-card').scrollIntoViewIfNeeded();
    await foto(p, '03-configuracion');
    await p.evaluate(() => guardarConfigClinica());
    assert.equal(await p.inputValue('#config-sala-url'), url, 'Guardar otra vez conserva el enlace');
    await p.click('#config-sala-enlace .btn-secondary'); await confirmar(p, true);
    await p.waitForFunction(u => document.getElementById('config-sala-url').value !== u, url);
    // Con la sesión vencida la base no cambia nada: no se dice que el anterior dejó de servir.
    const vigente = await p.inputValue('#config-sala-url');
    await p.evaluate(() => { __sinSesion = true; __avisos.length = 0; });
    await p.click('#config-sala-enlace .btn-secondary'); await confirmar(p, true);
    await p.waitForFunction(() => /El anterior sigue funcionando/.test(__avisos.join()));
    assert.equal(await p.inputValue('#config-sala-url'), vigente);
    await p.evaluate(() => guardarConfigClinica());
    assert.match(await avisos(p), /no se cambió nada/);
    assert.doesNotMatch(await avisos(p), /Configuración guardada/);
    await p.evaluate(() => { __sinSesion = false; });
    await p.setViewportSize({width:360, height:740}); await sinDesborde(p, 'Configuración 360');
    await p.setViewportSize({width:1366, height:900});
    await p.click('.sala-activar'); await p.evaluate(() => guardarConfigClinica());
    assert.equal(await menu(p), false);
    // Otro equipo la activó después de que este cargara la pantalla: guardar otro dato no
    // la apaga, y activarla también aquí respeta su código.
    const enBase = () => p.evaluate(() => [__t.clinicas[0].sala_espera, __t.clinicas[0].sala_espera_token, __t.clinicas[0].telefono]);
    await p.evaluate(() => { Object.assign(__t.clinicas[0], {sala_espera:true, sala_espera_token:'DE0TR0EQV1P0'}); });
    await p.fill('#config-telefono', '2222-0000'); await p.evaluate(() => guardarConfigClinica());
    assert.deepEqual(await enBase(), [true, 'DE0TR0EQV1P0', '2222-0000']);
    await p.evaluate(() => { const c = configClinicas.find(x => x.id === 7); Object.assign(c, {sala_espera:false, sala_espera_token:null}); SalaEspera.cargarConfig(c); });
    await p.click('.sala-activar'); await p.evaluate(() => guardarConfigClinica());
    assert.deepEqual(await enBase(), [true, 'DE0TR0EQV1P0', '2222-0000']);
    await ctx.close();
  }

  // ── Pantalla del televisor ──
  const PAC = [['Ana María De la Cruz', 'Dra. Laura Rivas', 'Pediatría', 52, 5], ['Luis Alberto Mora Centeno', 'Dr. Pablo Soto', 'Medicina interna', 38], ['Eva Paz', null, null, 0],
    ['Rosa Téllez', 'Dra. Laura Rivas', 'Pediatría', 71], ['Guadalupe Concepción Altamirano Bustamante', 'Dr. Maximiliano Fernández-Montealegre', 'Cirugía cardiovascular y torácica', 12]];
  const respuesta = (lista, base = Date.now()) => ({clinica:{nombre:'Clínica San Gabriel', logo:'huella1', logo_url:null}, ahora:new Date(base).toISOString(), atendidos:14, promedio_seg:1320,
    pacientes:lista.map(([paciente, medico, especialidad, llego, consulta], i) => ({id:i + 1, paciente, medico, especialidad, hora:'09:30',
      llegada_at:new Date(base - llego * 60000 - 5000).toISOString(), consulta_at:consulta == null ? null : new Date(base - consulta * 60000).toISOString()}))});
  // El logo solo viaja cuando se pide, como en sala_espera_publica().
  const json = d => r => {
    const pide = JSON.parse(r.request().postData()).p_logo === 'pedir';
    return r.fulfill({json:d?.clinica ? {...d, clinica:{...d.clinica, logo_url:pide ? LOGO : null}} : d});
  };
  async function abrirPantalla(viewport, rpc, op = {}) {
    const {ctx, p} = await pagina(viewport, {rpc, archivo:op.archivo});
    if(op.reloj) await p.clock.install({time:new Date()});
    await p.goto(origen + '/sala-espera.html' + (op.hash ?? '#' + CLAVE));
    await esperar(p, () => document.getElementById('msj-titulo').textContent !== 'Cargando…' || !document.getElementById('tablero').hidden);
    return {ctx, p};
  }
  const esperar = async (p, fn, arg) => { for(let i = 0; i < 40; i++) { if(await p.evaluate(fn, arg)) return; await p.waitForTimeout(25); } throw new Error('No ocurrió: ' + fn); };

  async function televisor() {
    const pedidos = [];
    const {ctx, p} = await abrirPantalla({width:1920, height:1080}, r => {
      const cuerpo = JSON.parse(r.request().postData()); pedidos.push(cuerpo);
      return json(respuesta(PAC.map((x, i) => i === 2 ? ['<img src=x onerror=alert(1)>', ...x.slice(1)] : x)))(r);
    }, {reloj:true, hash:'#' + CODIGO});
    assert.equal(await p.textContent('h1'), 'Pacientes en espera');
    assert.equal(await p.textContent('#clinica'), 'Clínica San Gabriel');
    const filas = await p.$$eval('#filas .fila', l => l.map(f => [...f.children].map(c => c.textContent)));
    assert.equal(filas.length, 5);
    assert.deepEqual([filas[0][0], filas[0][3], filas[0][4]], ['Ana María De la Cruz', 'En consulta', '47 min'], 'En consulta va primero y el tiempo se detiene');
    assert.deepEqual([filas[1][1], filas[1][2], filas[1][3], filas[1][4]], ['Dr. Pablo SotoMedicina interna', '9:30 a.m.', 'En espera', '38 min']);
    assert.equal(filas[2][0], '<img src=x onerror=alert(1)>', 'El nombre se muestra como texto');
    assert.equal(filas[3][4], '1 h 11 min');
    assert.deepEqual(await p.$$eval('.cifras dd', l => l.map(e => e.textContent)), ['4', '1', '14', '22 min']);
    // El logo se pide aparte, una sola vez, y sigue en pantalla.
    await esperar(p, () => { const l = document.getElementById('logo'); return !l.hidden && l.naturalWidth > 0; });
    for(let i = 0; i < 3; i++) { const n = pedidos.length; await p.clock.runFor(10000); for(let j = 0; j < 40 && pedidos.length === n; j++) await p.waitForTimeout(25); }
    assert.deepEqual(pedidos.map(x => x.p_logo), [null, 'pedir', 'huella1', 'huella1', 'huella1']);
    assert.ok(pedidos.every(x => x.p_token === CLAVE && Object.keys(x).sort().join() === 'p_fecha,p_logo,p_token'));
    assert.equal(await p.isVisible('#logo'), true);
    await ctx.close();
  }
  // El código: escrito a mano, guardado, fuera de la barra de direcciones y con error claro.
  async function codigos() {
    let vale = CLAVE; const pedidos = [];
    const {ctx, p} = await abrirPantalla({width:1366, height:768}, r => {
      const t = JSON.parse(r.request().postData()).p_token; pedidos.push(t);
      return t === vale ? json(respuesta(PAC))(r) : r.fulfill({json:null});
    }, {hash:''});
    assert.equal(await p.isVisible('#f-codigo'), true); assert.equal(pedidos.length, 0);
    await foto(p, '07-codigo');
    await p.fill('#codigo', 'k7qm 4x'); await p.press('#codigo', 'Enter');
    assert.match(await p.textContent('#codigo-error'), /12 letras y números/); assert.equal(pedidos.length, 0);
    await p.fill('#codigo', 'AAAA-BBBB-CCCC'); await p.press('#codigo', 'Enter');
    await esperar(p, () => /no está disponible/.test(document.getElementById('msj-titulo').textContent) && !document.getElementById('f-codigo').hidden);
    await p.fill('#codigo', ' k7qm 4xtp-9rwd '); await p.click('#f-codigo button');
    await esperar(p, () => !document.getElementById('tablero').hidden);
    // Al apagar y encender se abre sola, sin la clave en la dirección.
    await p.goto(origen + '/sala-espera.html'); await esperar(p, () => !document.getElementById('tablero').hidden);
    assert.equal(p.url(), origen + '/sala-espera.html');
    // Un enlace pegado manda sobre lo guardado y tampoco queda a la vista. Los largos de antes siguen valiendo.
    vale = LARGA;
    await p.goto('about:blank'); await p.goto(origen + '/sala-espera.html#' + LARGA);
    await esperar(p, () => !document.getElementById('tablero').hidden);
    assert.equal(p.url(), origen + '/sala-espera.html'); assert.equal(pedidos[pedidos.length - 1], LARGA);
    // O por 0, I y L por 1: quien lo lee de lejos no se equivoca.
    vale = '0101ABCD2345';
    await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await p.goto(origen + '/sala-espera.html');
    await p.fill('#codigo', 'oiol-abcd-2345'); await p.press('#codigo', 'Enter');
    await esperar(p, () => !document.getElementById('tablero').hidden);
    await ctx.close();
  }
  // El logo lento no detiene a los pacientes. Y sirve con la versión anterior del SQL, que lo manda en la primera respuesta.
  async function logos() {
    let soltar; const espera = new Promise(r => { soltar = r; });
    let {ctx, p} = await abrirPantalla({width:1366, height:768}, async r => {
      if(JSON.parse(r.request().postData()).p_logo === 'pedir') await espera;
      return json(respuesta(PAC))(r);
    });
    assert.equal(await p.locator('#filas .fila').count(), 5); assert.equal(await p.isVisible('#logo'), false);
    soltar(); await esperar(p, () => document.getElementById('logo').naturalWidth > 0);
    await ctx.close();
    const pedidos = [];
    ({ctx, p} = await abrirPantalla({width:1366, height:768}, r => {
      const l = JSON.parse(r.request().postData()).p_logo; pedidos.push(l);
      const d = respuesta(PAC); if(l !== 'huella1') d.clinica.logo_url = LOGO; return r.fulfill({json:d});
    }, {reloj:true}));
    await esperar(p, () => document.getElementById('logo').naturalWidth > 0);
    await p.clock.runFor(10000); await p.waitForTimeout(200);
    assert.deepEqual(pedidos, [null, 'huella1']);
    await ctx.close();
  }
  // Reloj del televisor atrasado cinco días: se corrige con la hora del servidor.
  async function relojMalo() {
    const real = new Date(), fechas = [];
    const iso = d => new Date(d.getTime() - 6 * 3600000).toISOString().slice(0, 10);   // Managua
    const {ctx, p} = await pagina({width:1366, height:768}, {rpc:r => {
      const f = JSON.parse(r.request().postData()).p_fecha; fechas.push(f);
      return f === iso(real) ? json(respuesta(PAC, real.getTime()))(r) : r.fulfill({json:{error:'fecha', ahora:real.toISOString()}});
    }});
    await p.clock.install({time:new Date(real.getTime() - 5 * 86400000)});
    await p.goto(origen + '/sala-espera.html#' + CLAVE);
    await esperar(p, () => document.querySelectorAll('#filas .fila').length === 5);
    assert.deepEqual(fechas.slice(0, 2), [iso(new Date(real.getTime() - 5 * 86400000)), iso(real)]);
    assert.equal(await p.$eval('#filas .fila:nth-child(2) .tiempo', e => e.textContent), '38 min', 'El tiempo de espera tampoco usa el reloj malo');
    await ctx.close();
  }
  // Se cae la red de noche: por la mañana no siguen a la vista los pacientes de ayer.
  async function otroDia() {
    let red = true;
    const {ctx, p} = await abrirPantalla({width:1366, height:768}, r => red ? json(respuesta(PAC))(r) : r.abort(), {reloj:true});
    red = false; await p.clock.runFor(10000);
    await esperar(p, () => /Sin conexión · datos de las/.test(document.getElementById('aviso').textContent));
    assert.equal(await p.isVisible('#tablero'), true, 'El mismo día se conserva');
    await p.clock.fastForward(26 * 3600000); await p.clock.runFor(10000);
    await esperar(p, () => document.getElementById('tablero').hidden && document.getElementById('msj-titulo').textContent === 'Sin conexión');
    assert.equal(await p.textContent('#aviso'), 'Sin conexión');
    await ctx.close();
  }
  async function tamano([w, h]) {
    const {ctx, p} = await abrirPantalla({width:w, height:h}, json(respuesta(PAC.concat([['María Auxiliadora del Socorro Rodríguez Espinoza de los Monteros', 'Dra. Laura Rivas', 'Pediatría', 9]]))));
    await sinDesborde(p, `Pantalla ${w}x${h}`);
    const cortes = await p.$$eval('.cab-nombre,.tit h1,.cifras,.est,.tiempo,.hora', l => l.filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.className + ':' + e.textContent));
    assert.deepEqual(cortes, [], `Texto cortado en ${w}x${h}`);
    const incompletos = await p.$$eval('.pac,.med b', l => l.filter(e => e.scrollHeight - e.clientHeight > parseFloat(getComputedStyle(e).lineHeight) * .1).map(e => e.textContent));
    assert.deepEqual(incompletos, [], `Nombre o apellido cortado en ${w}x${h}`);
    const encimados = await p.$$eval('#filas .fila', l => l.filter(f => [...f.children].some(c => c.getBoundingClientRect().bottom > f.getBoundingClientRect().bottom + 1)).length);
    assert.equal(encimados, 0, `Contenido más alto que su fila en ${w}x${h}`);
    // Las cifras no se pegan entre sí ni al título.
    const cifras = await p.$$eval('.cifras div', l => l.map(e => { const b = e.getBoundingClientRect(); return [b.left, b.right, b.top]; }));
    cifras.forEach((a, i) => cifras.slice(i + 1).forEach(b => { if(Math.abs(a[2] - b[2]) < 2) assert.ok(b[0] - a[1] >= 8, `Cifras pegadas en ${w}x${h}`); }));
    if(['1920x1080', '1366x768', '1080x1920', '768x1024', '540x960', '390x844'].includes(`${w}x${h}`)) await foto(p, `05-pantalla-${w}`);
    await ctx.close();
  }
  // Al encender sin internet fallan los archivos: se vuelven a pedir solo esos, sin recargar la página.
  async function reintentos() {
    const intentos = {}; let cargas = 0;
    const {ctx, p} = await pagina({width:1366, height:768}, {rpc:json(respuesta(PAC)), archivo:(r, u) => {
      if(r.request().isNavigationRequest()) cargas++;
      if(!/\/sala-espera(-pantalla)?\.(js|css)$/.test(u.pathname)) return false;
      intentos[u.pathname] = (intentos[u.pathname] || 0) + 1;
      if(intentos[u.pathname] > 2) return false;
      r.abort(); return true;
    }});
    await p.clock.install({time:new Date()});
    await p.goto(origen + '/sala-espera.html#' + CLAVE);
    for(let i = 0; i < 2; i++) { await p.clock.runFor(15000); await p.waitForTimeout(150); }
    await esperar(p, () => document.querySelectorAll('#filas .fila').length === 5 && getComputedStyle(document.querySelector('.cab')).display === 'flex');
    assert.deepEqual([intentos, cargas], [{'/css/sala-espera.css':3, '/js/sala-espera-pantalla.js':3}, 1]);
    await ctx.close();
  }
  // Más pacientes de los que caben: se turnan por páginas y nadie queda fuera. También en
  // un televisor vertical con escala, que mide como un teléfono pero nadie lo desliza.
  async function paginas([width, height]) {
    const {ctx, p} = await abrirPantalla({width, height}, json(respuesta(Array.from({length:40}, (_, i) => [`Paciente ${i + 1}`, 'Dra. Rivas', 'Pediatría', 60 - i]))), {reloj:true});
    const visibles = () => p.$$eval('#filas .fila:not([hidden]) .pac', l => l.map(e => e.textContent));
    const vistos = new Set(await visibles());
    const total = Number(/de (\d+)/.exec(await p.textContent('#paginas'))[1]);
    assert.ok(total > 1);
    for(let i = 1; i <= total; i++) {
      const dentro = await p.$$eval('#filas .fila:not([hidden])', l => { const c = document.getElementById('filas').getBoundingClientRect(); return l.every(f => f.getBoundingClientRect().bottom <= c.bottom + 1); });
      assert.ok(dentro, 'Ninguna fila queda cortada abajo');
      (await visibles()).forEach(x => vistos.add(x));
      await p.clock.runFor(9000);
    }
    assert.equal(vistos.size, 40);
    await ctx.close();
  }
  // Al pasar a consulta se resalta; luego se cae la red y se conserva lo último.
  async function llamado() {
    let modo = 'espera', p;
    const cola = Array.from({length:12}, (_, i) => [`En cola ${i + 1}`, null, null, 5]);
    const {ctx, p:pag} = await pagina({width:1366, height:768}, {rpc:async r => {
      if(modo === 'corte') return r.abort();
      const base = await p.evaluate(() => Date.now());
      return r.fulfill({json:respuesta({espera:[PAC[1]].concat(cola), llamado:[[...PAC[1].slice(0, 4), 0]].concat(cola), viejo:[[...PAC[1].slice(0, 4), 9]].concat(cola)}[modo], base)});
    }});
    p = pag;
    await p.clock.install({time:new Date()});
    await p.goto(origen + '/sala-espera.html#' + CLAVE);
    await esperar(p, () => document.querySelectorAll('#filas .fila').length === 13);
    modo = 'llamado'; await p.clock.runFor(10000);
    await esperar(p, () => !!document.querySelector('.recien.en-consulta'));
    // Mientras se resalta no se cambia de página, aunque toque turno.
    await p.clock.runFor(9000); assert.equal(await p.locator('.recien:not([hidden])').count(), 1);
    modo = 'corte'; await p.clock.runFor(10000);
    await esperar(p, () => /Sin conexión · datos de las/.test(document.getElementById('aviso').textContent));
    assert.equal(await p.isVisible('#tablero'), true, 'Sin red se conserva lo último');
    modo = 'espera'; await p.clock.runFor(10000);
    await esperar(p, () => !document.getElementById('aviso').textContent && !document.querySelector('.en-consulta'));
    modo = 'viejo'; await p.clock.runFor(10000);
    await esperar(p, () => !!document.querySelector('.en-consulta'));
    assert.equal(await p.locator('.recien').count(), 0, 'Quien pasó hace rato no parpadea como recién llamado');
    await ctx.close();
  }
  // En el teléfono, un logo apaisado no parte el nombre de la clínica letra por letra.
  async function encabezadoMovil() {
    const ancho = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="120"><rect width="600" height="120" fill="#0B7A55"/></svg>');
    const {ctx, p} = await abrirPantalla({width:360, height:740}, r => { const d = respuesta(PAC); d.clinica.nombre = 'Centro Médico Especializado San Gabriel'; if(JSON.parse(r.request().postData()).p_logo === 'pedir') d.clinica.logo_url = ancho; return r.fulfill({json:d}); });
    await esperar(p, () => document.getElementById('logo').naturalWidth > 0);
    await sinDesborde(p, 'Encabezado 360');
    const alto = await p.$eval('#clinica', e => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
    assert.ok(alto <= 4.1, 'El nombre ocupa ' + alto.toFixed(1) + ' renglones');
    await foto(p, '08-encabezado-360');
    await ctx.close();
  }
  // Mensajes: vacío, enlace vencido, fecha mala, sin instalar y sin enlace.
  async function mensajes([contestar, esperado, hash]) {
    const {ctx, p} = await abrirPantalla({width:1366, height:768}, contestar, {hash});
    assert.match(await p.innerText('body'), esperado);
    if(String(esperado).includes('No hay')) await foto(p, '06-vacia');
    await ctx.close();
  }
  // Se recarga sola solo cuando se publicó otra versión.
  async function versiones() {
    let nueva = false, cargas = 0;
    const html = fs.readFileSync(path.join(raiz, 'sala-espera.html'), 'utf8');
    const {ctx, p} = await abrirPantalla({width:1366, height:768}, json(respuesta(PAC)), {reloj:true, archivo:(r, u) => {
      if(u.pathname !== '/sala-espera.html') return false;
      if(r.request().isNavigationRequest()) cargas++;
      r.fulfill({contentType:'text/html', body:nueva ? html.replace(/\?v=[\w.-]+/g, '?v=otra') : html});
      return true;
    }});
    await p.clock.fastForward(3 * 3600000 + 1000); await p.waitForTimeout(300);
    assert.equal(cargas, 1, 'Sin versión nueva no se recarga (saldría de pantalla completa)');
    nueva = true;
    await p.clock.fastForward(3 * 3600000 + 1000);
    for(let i = 0; i < 80 && cargas < 2; i++) await p.waitForTimeout(25);
    assert.equal(cargas, 2);
    await ctx.close();
  }

  // De a pocas a la vez para no ahogar equipos modestos.
  const tareas = [dondeExiste, recorrido, variosEquipos, toqueLento, sinRespuesta, reintentos, ritmo, sinArchivo, sinMigracion, configuracion, televisor, codigos, logos, relojMalo, otroDia, encabezadoMovil, llamado, versiones,
    ...[[1366, 768], [540, 960], [720, 1280]].map(t => () => paginas(t)),
    ...[360, 390, 430].map(w => () => moduloMovil(w)),
    ...[[1920, 1080], [3840, 2160], [1366, 768], [1280, 720], [1080, 1920], [1024, 768], [768, 1024], [744, 1133], [540, 960], [740, 360], [430, 932], [390, 844], [360, 740]].map(t => () => tamano(t)),
    ...[[json(respuesta([])), /No hay pacientes en espera/], [json(null), /no está disponible/], [json({error:'fecha'}), /Revisa la fecha/],
      [r => r.fulfill({status:404, json:{}}), /todavía no está instalada/], [json(null), /Escribe el código/, '']].map(m => () => mensajes(m))];
  try {
    const fallas = [];
    await Promise.all(Array.from({length:4}, async () => {
      while(tareas.length) { const t = tareas.shift(); try { await t(); } catch(e) { fallas.push(e); } }
    }));
    if(fallas.length) { fallas.forEach(e => console.error(e)); throw new Error(fallas.length + ' comprobaciones fallaron'); }
    assert.deepEqual(errores, []);
    console.log('OK: sala de espera — por clínica, recorrido del paciente, enlace, televisor, teléfono, fallos de red y versiones.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
