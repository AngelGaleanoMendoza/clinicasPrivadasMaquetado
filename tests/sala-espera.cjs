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
const CLAVE = 'f'.repeat(48);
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
    await p.goto(origen);
    await p.waitForTimeout(400);
    await p.evaluate(([op, CLAVE]) => {
      const clinica = {id:7, tipo:op.tipo || 'clinica', nombre:'Clínica Demo', ...(op.clinica || {sala_espera:true, sala_espera_token:CLAVE})};
      const hace = min => new Date(Date.now() - min * 60000).toISOString();
      const cita = (id, pac, med, hora, extra) => ({id, clinica_id:7, paciente_id:pac, medico_id:med, fecha:hoy(), hora, estado:'pendiente', tipo:'consulta', motivo:'x', ...extra});
      const visita = (cita_id, llego, consulta, fecha = hoy()) => ({cita_id, clinica_id:7, fecha, llegada_at:hace(llego), consulta_at:consulta == null ? null : hace(consulta)});
      window.__t = {clinicas:[clinica], pacientes:[{id:6, clinica_id:7, nombre:'Marta', apellidos:'Nueva'}],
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
          if(window.__red) return Promise.resolve({data:null, error:{message:'Failed to fetch'}}).then(ok, ko);
          if(op.sinSQL && nombre === 'sala_espera_visitas') return Promise.resolve(falta("the table 'public.sala_espera_visitas'")).then(ok, ko);
          const filas = (window.__t[nombre] || []).filter(f => q.filtros.every(([c, v]) => String(f[c]) === String(v)) && (!q.en || q.en[1].includes(f[q.en[0]])));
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
        if(fn !== 'sala_espera_mover') return {data:null, error:null};
        if(op.sinSQL) return {data:null, error:{code:'PGRST202', message:'Could not find the function public.sala_espera_mover in the schema cache'}};
        const c = window.__t.citas.find(x => x.id === p_cita), t = window.__t.sala_espera_visitas;
        if(!c || !['pendiente', 'confirmada'].includes(c.estado)) return {data:null, error:{code:'P0001', message:'La cita ya no está abierta.'}};
        window.__pasos.push([p_cita, p_paso]);
        let v = t.find(x => x.cita_id === p_cita);
        if(p_paso === 'llego') { if(v && v.fecha !== c.fecha) { t.splice(t.indexOf(v), 1); v = null; } if(!v) t.push(v = {cita_id:p_cita, clinica_id:7, fecha:c.fecha, llegada_at:new Date().toISOString(), consulta_at:null}); }
        if(p_paso === 'consulta') v.consulta_at = new Date().toISOString();
        if(p_paso === 'espera') v.consulta_at = null;
        if(p_paso === 'quitar') { t.splice(t.indexOf(v), 1); v = null; }
        return {data:v ? {...v} : null, error:null};
      };
      loadAll = async () => { C.c = window.__t.citas.map(fromC); };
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
    // Un corte de red no vacía la vista.
    await p.evaluate(() => { __red = true; document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForTimeout(150);
    assert.equal((await nombres(p, 'espera')).length, 3);
    // La cita se cerró en otro equipo: se dice y se actualiza.
    await p.evaluate(async () => { __red = false; __t.citas.find(c => c.id === 2).estado = 'completada'; await SalaEspera.pasar(2); });
    assert.match(await p.textContent('#toasts'), /ya no está abierta/);
    assert.equal(await p.locator('[data-cita="2"]').count(), 0);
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
    let {ctx, p} = await abrirApp({width:1366, height:800}, {sinSQL:true});
    await p.evaluate(() => navigate('sala-espera'));
    await p.waitForFunction(() => /migracion_sala_espera\.sql/.test(document.getElementById('view-sala-espera').textContent));
    await p.evaluate(() => SalaEspera.llego(4));
    assert.match(await p.textContent('#toasts'), /migracion_sala_espera\.sql/);
    await ctx.close();
    ({ctx, p} = await abrirApp({width:1366, height:900}, {usuario:superA, clinica:{}, sinSQL:true}));
    await p.evaluate(async () => { isSuperAdmin = () => true; await navigate('configuracion'); });
    await p.waitForSelector('#config-sala-card:not([hidden])');
    await p.evaluate(() => guardarConfigClinica());
    assert.doesNotMatch(await p.textContent('#toasts'), /sala_espera/, 'Quien no la usa guarda sin avisos');
    await p.click('.sala-activar'); await p.evaluate(() => guardarConfigClinica());
    assert.match(await p.textContent('#toasts'), /faltan columnas[\s\S]*sala_espera/, 'Quien la activa sí se entera');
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
    assert.match(url, /\/sala-espera\.html#[0-9a-f]{48}$/);
    assert.equal(await menu(p), true, 'Aparece en el menú al activarla');
    await p.locator('#config-sala-card').scrollIntoViewIfNeeded();
    await foto(p, '03-configuracion');
    await p.evaluate(() => guardarConfigClinica());
    assert.equal(await p.inputValue('#config-sala-url'), url, 'Guardar otra vez conserva el enlace');
    await p.click('#config-sala-enlace .btn-secondary'); await confirmar(p, true);
    await p.waitForFunction(u => document.getElementById('config-sala-url').value !== u, url);
    await p.setViewportSize({width:360, height:740}); await sinDesborde(p, 'Configuración 360');
    await p.setViewportSize({width:1366, height:900});
    await p.click('.sala-activar'); await p.evaluate(() => guardarConfigClinica());
    assert.equal(await menu(p), false);
    await ctx.close();
  }

  // ── Pantalla del televisor ──
  const PAC = [['Ana María De la Cruz', 'Dra. Laura Rivas', 'Pediatría', 52, 5], ['Luis Alberto Mora Centeno', 'Dr. Pablo Soto', 'Medicina interna', 38], ['Eva Paz', null, null, 0],
    ['Rosa Téllez', 'Dra. Laura Rivas', 'Pediatría', 71], ['Guadalupe Concepción Altamirano Bustamante', 'Dr. Maximiliano Fernández-Montealegre', 'Cirugía cardiovascular y torácica', 12]];
  const respuesta = (lista, base = Date.now()) => ({clinica:{nombre:'Clínica San Gabriel', logo:'huella1', logo_url:LOGO}, ahora:new Date(base).toISOString(), atendidos:14, promedio_seg:1320,
    pacientes:lista.map(([paciente, medico, especialidad, llego, consulta], i) => ({id:i + 1, paciente, medico, especialidad, hora:'09:30',
      llegada_at:new Date(base - llego * 60000 - 5000).toISOString(), consulta_at:consulta == null ? null : new Date(base - consulta * 60000).toISOString()}))});
  const json = d => r => r.fulfill({json:d});
  async function abrirPantalla(viewport, rpc, op = {}) {
    const {ctx, p} = await pagina(viewport, {rpc, archivo:op.archivo});
    if(op.reloj) await p.clock.install({time:new Date()});
    await p.goto(origen + '/sala-espera.html' + (op.hash ?? '#' + CLAVE));
    await p.waitForFunction(() => document.getElementById('msj-titulo').textContent !== 'Cargando…' || !document.getElementById('tablero').hidden);
    return {ctx, p};
  }
  const esperar = async (p, fn, arg) => { for(let i = 0; i < 40; i++) { if(await p.evaluate(fn, arg)) return; await p.waitForTimeout(25); } throw new Error('No ocurrió: ' + fn); };

  async function televisor() {
    const pedidos = [];
    const {ctx, p} = await abrirPantalla({width:1920, height:1080}, r => {
      const cuerpo = JSON.parse(r.request().postData()); pedidos.push(cuerpo);
      const d = respuesta(PAC.map((x, i) => i === 2 ? ['<img src=x onerror=alert(1)>', ...x.slice(1)] : x));
      if(cuerpo.p_logo === 'huella1') d.clinica.logo_url = null;
      return r.fulfill({json:d});
    }, {reloj:true});
    assert.equal(await p.textContent('h1'), 'Pacientes en espera');
    assert.equal(await p.textContent('#clinica'), 'Clínica San Gabriel');
    const filas = await p.$$eval('#filas .fila', l => l.map(f => [...f.children].map(c => c.textContent)));
    assert.equal(filas.length, 5);
    assert.deepEqual([filas[0][0], filas[0][3], filas[0][4]], ['Ana María De la Cruz', 'En consulta', '47 min'], 'En consulta va primero y el tiempo se detiene');
    assert.deepEqual([filas[1][1], filas[1][2], filas[1][3], filas[1][4]], ['Dr. Pablo SotoMedicina interna', '9:30 a.m.', 'En espera', '38 min']);
    assert.equal(filas[2][0], '<img src=x onerror=alert(1)>', 'El nombre se muestra como texto');
    assert.equal(filas[3][4], '1 h 11 min');
    assert.deepEqual(await p.$$eval('.cifras dd', l => l.map(e => e.textContent)), ['4', '1', '14', '22 min']);
    // El logo se pide una sola vez y sigue en pantalla.
    await p.clock.runFor(10000);
    await esperar(p, () => !document.getElementById('tablero').hidden);
    for(let i = 0; i < 40 && pedidos.length < 2; i++) await p.waitForTimeout(25);
    assert.deepEqual(pedidos.slice(0, 2).map(x => [Object.keys(x).sort().join(), x.p_token, x.p_logo]), [['p_fecha,p_logo,p_token', CLAVE, null], ['p_fecha,p_logo,p_token', CLAVE, 'huella1']]);
    assert.equal(await p.evaluate(() => { const l = document.getElementById('logo'); return !l.hidden && l.naturalWidth > 0; }), true);
    await ctx.close();
  }
  async function tamano([w, h]) {
    const {ctx, p} = await abrirPantalla({width:w, height:h}, json(respuesta(PAC)));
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
    if(['1920x1080', '1366x768', '1080x1920', '768x1024', '390x844'].includes(`${w}x${h}`)) await foto(p, `05-pantalla-${w}`);
    await ctx.close();
  }
  // Más pacientes de los que caben: se turnan por páginas y nadie queda fuera.
  async function paginas() {
    const {ctx, p} = await abrirPantalla({width:1366, height:768}, json(respuesta(Array.from({length:15}, (_, i) => [`Paciente ${i + 1}`, 'Dra. Rivas', 'Pediatría', 60 - i]))), {reloj:true});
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
    assert.equal(vistos.size, 15);
    await ctx.close();
  }
  // Al pasar a consulta se resalta; luego se cae la red y se conserva lo último.
  async function llamado() {
    let modo = 'espera', p;
    const {ctx, p:pag} = await pagina({width:1366, height:768}, {rpc:async r => {
      if(modo === 'corte') return r.abort();
      const base = await p.evaluate(() => Date.now());
      return r.fulfill({json:respuesta({espera:[PAC[1]], llamado:[[...PAC[1].slice(0, 4), 0]], viejo:[[...PAC[1].slice(0, 4), 9]]}[modo], base)});
    }});
    p = pag;
    await p.clock.install({time:new Date()});
    await p.goto(origen + '/sala-espera.html#' + CLAVE);
    await esperar(p, () => document.querySelectorAll('#filas .fila').length === 1);
    modo = 'llamado'; await p.clock.runFor(10000);
    await esperar(p, () => !!document.querySelector('.recien.en-consulta'));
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
    await p.clock.runFor(3 * 3600000 + 1000); await p.waitForTimeout(200);
    assert.equal(cargas, 1, 'Sin versión nueva no se recarga (saldría de pantalla completa)');
    nueva = true;
    await p.clock.runFor(3 * 3600000 + 1000);
    for(let i = 0; i < 80 && cargas < 2; i++) await p.waitForTimeout(25);
    assert.equal(cargas, 2);
    await ctx.close();
  }

  // De a pocas a la vez para no ahogar equipos modestos.
  const tareas = [dondeExiste, recorrido, sinMigracion, configuracion, televisor, paginas, llamado, versiones,
    ...[360, 390, 430].map(w => () => moduloMovil(w)),
    ...[[1920, 1080], [3840, 2160], [1366, 768], [1280, 720], [1080, 1920], [1024, 768], [768, 1024], [430, 932], [390, 844], [360, 740]].map(t => () => tamano(t)),
    ...[[json(respuesta([])), /No hay pacientes en espera/], [json(null), /no está disponible/], [json({error:'fecha'}), /Revisa la fecha/],
      [r => r.fulfill({status:404, json:{}}), /todavía no está instalada/], [json(null), /Falta el enlace/, '']].map(m => () => mensajes(m))];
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
