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
  const foto = async (p, nombre) => { if(!salida) return; await p.waitForTimeout(500); fs.mkdirSync(salida, {recursive:true}); await p.screenshot({path:path.join(salida, nombre + '.png')}); };
  const sinDesborde = async (p, que) => {
    const m = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(m[0] <= m[1], `${que}: se desborda a lo ancho (${m})`);
  };
  const pagina = async (viewport, rpc) => {
    const ctx = await browser.newContext({locale:'es-NI', timezoneId:'America/Managua', viewport});
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror', e => errores.push(e.message));
    await p.route('**/*', r => {
      const u = new URL(r.request().url());
      if(u.origin === origen) return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
      if(u.pathname.endsWith('/rpc/sala_espera_publica') && rpc) return rpc(r);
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
      const cita = (id, pac, med, hora, extra) => ({id, clinica_id:7, paciente_id:pac, medico_id:med, fecha:hoy(), hora, estado:'pendiente', tipo:'consulta', motivo:'x', llegada_at:null, consulta_at:null, ...extra});
      window.__t = {clinicas:[clinica], pacientes:[], citas:[
        cita(1, 1, 'u2', '09:00:00', {llegada_at:hace(52), consulta_at:hace(5)}), cita(2, 2, 'u3', '09:30:00', {llegada_at:hace(38)}),
        cita(3, 3, null, '10:00:00', {llegada_at:hace(4)}), cita(4, 4, 'u2', '10:30:00'), cita(5, 1, 'u3', '11:00:00', {estado:'cancelada'})]};
      window.__escrituras = []; window.__sinColumnas = !!op.sinColumnas;
      sb.from = nombre => {
        const q = {op:'select', filtros:[], datos:null, single:false}, b = {};
        ['select','order','limit','neq','in','gte','lte','not','range'].forEach(m => { b[m] = () => b; });
        b.eq = (c, v) => { q.filtros.push([c, v]); return b; };
        b.single = b.maybeSingle = () => { q.single = true; return b; };
        b.update = d => { q.op = 'update'; q.datos = d; return b; };
        b.then = (ok, ko) => {
          const filas = (window.__t[nombre] || []).filter(f => q.filtros.every(([c, v]) => String(f[c]) === String(v)));
          if(q.op === 'update') {
            const falta = window.__sinColumnas && Object.keys(q.datos).find(k => /sala_espera|llegada_at|consulta_at/.test(k));
            if(falta) return Promise.resolve({data:null, error:{message:`Could not find the '${falta}' column of '${nombre}' in the schema cache`}}).then(ok, ko);
            window.__escrituras.push({nombre, datos:q.datos}); filas.forEach(f => Object.assign(f, q.datos));
          }
          const data = JSON.parse(JSON.stringify(q.single ? filas[0] || null : filas));
          return Promise.resolve({data, error:null}).then(ok, ko);
        };
        return b;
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

  // ── Pantalla del televisor ──
  const PAC = [['Ana María De la Cruz', 'Dra. Laura Rivas', 'Pediatría', 52, 5], ['Luis Alberto Mora Centeno', 'Dr. Pablo Soto', 'Medicina interna', 38], ['<img src=x onerror=alert(1)>', null, null, 0],
    ['Rosa Téllez', 'Dra. Laura Rivas', 'Pediatría', 71], ['Guadalupe Concepción Altamirano Bustamante', 'Dr. Maximiliano Fernández-Montealegre', 'Cirugía cardiovascular y torácica', 12]];
  const respuesta = lista => ({clinica:{nombre:'Clínica San Gabriel', logo_url:LOGO}, ahora:new Date().toISOString(), atendidos:14, promedio_seg:1320,
    pacientes:lista.map(([paciente, medico, especialidad, llego, consulta], i) => ({id:i + 1, paciente, medico, especialidad, hora:'09:30',
      llegada_at:new Date(Date.now() - llego * 60000 - 5000).toISOString(), consulta_at:consulta == null ? null : new Date(Date.now() - consulta * 60000).toISOString()}))});
  async function abrirPantalla(viewport, contestar, hash = '#' + CLAVE) {
    const {ctx, p} = await pagina(viewport, contestar);
    await p.goto(origen + '/sala-espera.html' + hash);
    await p.waitForTimeout(500);
    return {ctx, p};
  }
  const json = d => r => r.fulfill({json:d});

  try {
    // 1. El módulo solo existe donde está activado y para quien ve citas.
    let {ctx, p} = await abrirApp({width:1366, height:800});
    assert.equal(await menu(p), true);
    assert.equal(await p.evaluate(() => { currentUser.permisos = []; applyRoleMenu(); return SalaEspera.puede(); }), false, 'Sin permisos guardados no entra');
    await ctx.close();
    for(const op of [{clinica:{sala_espera:false}}, {clinica:{}}, {tipo:'farmacia'}, {tipo:'veterinaria'}, {tipo:'empresa_medica'}]) {
      ({ctx, p} = await abrirApp({width:1366, height:800}, op));
      assert.equal(await menu(p), false, 'Sin módulo: ' + JSON.stringify(op));
      if(!op.tipo) { await p.evaluate(() => navigate('sala-espera')); assert.equal(await p.evaluate(() => currentView), 'dashboard'); }
      await ctx.close();
    }

    // 2. Recorrido del paciente: por llegar → en espera → en consulta.
    ({ctx, p} = await abrirApp({width:1366, height:800}));
    await p.click('#menu-sala-espera');
    await p.waitForSelector('.sala-item');
    assert.deepEqual([await nombres(p, 'llegar'), await nombres(p, 'espera'), await nombres(p, 'consulta')],
      [['Rosa Téllez'], ['Luis Alberto Mora Centeno', '<b>Eva</b> Paz'], ['Ana María De la Cruz']]);
    assert.match(await p.textContent('.sala-col-espera [data-cita="2"]'), /38 min[\s\S]*Dr\. Pablo Soto · Medicina interna/);
    await foto(p, '01-modulo');
    await p.click('[data-cita="4"] .btn-primary');
    await p.waitForSelector('.sala-col-espera [data-cita="4"]');
    await p.click('[data-cita="2"] .btn-primary');
    await p.waitForSelector('.sala-col-consulta [data-cita="2"]');
    await p.click('[data-cita="2"] .btn-secondary');
    await p.waitForSelector('.sala-col-espera [data-cita="2"]');
    await p.click('[data-cita="4"] .btn-secondary');
    await p.waitForSelector('.sala-col-llegar [data-cita="4"]');
    assert.deepEqual(await p.evaluate(() => __escrituras.map(e => Object.keys(e.datos).join())), ['llegada_at', 'consulta_at', 'consulta_at', 'llegada_at,consulta_at']);
    assert.ok(await p.evaluate(() => !('llegada_at' in toC(C.c[0]))), 'Editar la cita no toca la llegada');
    await ctx.close();
    for(const width of [360, 390, 430]) {
      ({ctx, p} = await abrirApp({width, height:800}));
      await p.evaluate(() => navigate('sala-espera')); await p.waitForSelector('.sala-item');
      await sinDesborde(p, 'Módulo ' + width);
      if(width === 390) await foto(p, '02-modulo-movil');
      await ctx.close();
    }
    // Sin la migración se dice qué falta.
    ({ctx, p} = await abrirApp({width:1366, height:800}, {sinColumnas:true}));
    await p.evaluate(async () => { await navigate('sala-espera'); await SalaEspera.llego(4); });
    assert.match(await p.textContent('#toasts'), /migracion_sala_espera\.sql/);
    await ctx.close();

    // 3. Configuración: activar, enlace, enlace nuevo y desactivar.
    const superA = {id:'s', name:'Super', key:'superadmin', role:'Super Admin', permisos:null};
    ({ctx, p} = await abrirApp({width:1366, height:900}, {usuario:superA, clinica:{sala_espera:false, sala_espera_token:null}}));
    await p.evaluate(() => { isSuperAdmin = () => true; applyRoleMenu(); });
    await p.evaluate(() => navigate('configuracion'));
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
    await p.evaluate(async () => { customConfirm = async () => true; await SalaEspera.cambiarEnlace(); });
    assert.notEqual(await p.inputValue('#config-sala-url'), url);
    await p.setViewportSize({width:360, height:740}); await sinDesborde(p, 'Configuración 360');
    await p.setViewportSize({width:1366, height:900});
    await p.click('.sala-activar'); await p.evaluate(() => guardarConfigClinica());
    assert.equal(await menu(p), false);
    await ctx.close();
    // Una clínica que no la usa, sin la migración: guardar no avisa de nada.
    ({ctx, p} = await abrirApp({width:1366, height:900}, {usuario:superA, clinica:{}, sinColumnas:true}));
    await p.evaluate(async () => { isSuperAdmin = () => true; await navigate('configuracion'); });
    await p.waitForSelector('#config-sala-card:not([hidden])');
    await p.evaluate(() => guardarConfigClinica());
    assert.doesNotMatch(await p.textContent('#toasts'), /sala_espera/);
    await ctx.close();

    // 4. Pantalla en el televisor.
    let pedido;
    ({ctx, p} = await abrirPantalla({width:1920, height:1080}, r => { pedido = r.request(); return r.fulfill({json:respuesta(PAC)}); }));
    assert.deepEqual(Object.keys(JSON.parse(pedido.postData())).sort(), ['p_fecha', 'p_token']);
    assert.equal(await p.textContent('h1'), 'Pacientes en espera');
    assert.equal(await p.textContent('#clinica'), 'Clínica San Gabriel');
    assert.equal(await p.isVisible('#logo'), true);
    const filas = await p.$$eval('#filas .fila', l => l.map(f => [...f.children].map(c => c.textContent)));
    assert.equal(filas.length, 5);
    assert.deepEqual([filas[0][0], filas[0][3], filas[0][4]], ['Ana María De la Cruz', 'En consulta', '47 min'], 'En consulta va primero y el tiempo se detiene');
    assert.deepEqual([filas[1][1], filas[1][3], filas[1][4]], ['Dr. Pablo SotoMedicina interna', 'En espera', '38 min']);
    assert.equal(filas[2][0], '<img src=x onerror=alert(1)>', 'El nombre se muestra como texto');
    assert.equal(filas[3][4], '1 h 11 min');
    assert.deepEqual(await p.$$eval('.cifras dd', l => l.map(e => e.textContent)), ['4', '1', '14', '22 min']);
    await foto(p, '04-televisor');
    await ctx.close();
    for(const [w, h] of [[1920, 1080], [1366, 768], [1280, 720], [1080, 1920], [1024, 768], [768, 1024], [430, 932], [390, 844], [360, 740]]) {
      ({ctx, p} = await abrirPantalla({width:w, height:h}, json(respuesta(PAC.map((x, i) => i === 2 ? ['Eva Paz', ...x.slice(1)] : x)))));
      await sinDesborde(p, `Pantalla ${w}x${h}`);
      const cortes = await p.$$eval('.cab-nombre,.tit h1,.cifras,.est,.tiempo,.hora', l => l.filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.className + ':' + e.textContent));
      assert.deepEqual(cortes, [], `Texto cortado en ${w}x${h}`);
      const incompletos = await p.$$eval('.pac,.med b', l => l.filter(e => e.scrollHeight > e.clientHeight + 2).map(e => e.textContent));
      assert.deepEqual(incompletos, [], `Nombre o apellido cortado en ${w}x${h}`);
      const encimados = await p.$$eval('#filas .fila', l => l.filter(f => [...f.children].some(c => c.getBoundingClientRect().bottom > f.getBoundingClientRect().bottom + 1)).length);
      assert.equal(encimados, 0, `Contenido más alto que su fila en ${w}x${h}`);
      if(['1366x768', '1080x1920', '768x1024', '390x844'].includes(`${w}x${h}`)) await foto(p, `05-pantalla-${w}`);
      await ctx.close();
    }
    // Más pacientes de los que caben: se turnan por páginas y nadie queda fuera.
    ({ctx, p} = await abrirPantalla({width:1366, height:768}, json(respuesta(Array.from({length:15}, (_, i) => [`Paciente ${i + 1}`, 'Dra. Rivas', 'Pediatría', 60 - i])))));
    const visibles = () => p.$$eval('#filas .fila:not([hidden]) .pac', l => l.map(e => e.textContent));
    const vistos = new Set(await visibles());
    const total = Number(/de (\d+)/.exec(await p.textContent('#paginas'))[1]);
    assert.ok(total > 1);
    const dentro = await p.$$eval('#filas .fila:not([hidden])', l => { const c = document.getElementById('filas').getBoundingClientRect(); return l.every(f => f.getBoundingClientRect().bottom <= c.bottom + 1); });
    assert.ok(dentro, 'Ninguna fila queda cortada abajo');
    for(let i = 1; i < total; i++) { await p.waitForTimeout(9100); (await visibles()).forEach(x => vistos.add(x)); }
    assert.equal(vistos.size, 15);
    await ctx.close();
    // Al pasar a consulta se resalta; luego se cae la red y se conserva lo último.
    let paso = 0;
    ({ctx, p} = await abrirPantalla({width:1366, height:768}, r => { paso++; return paso === 1 ? r.fulfill({json:respuesta([PAC[1]])}) : paso === 2 ? r.fulfill({json:respuesta([[...PAC[1].slice(0, 4), 0]])}) : r.abort(); }));
    await p.waitForSelector('.recien', {timeout:12000});
    await p.waitForSelector('.falla', {timeout:12000});
    assert.match(await p.textContent('#aviso'), /Sin conexión · datos de las/);
    assert.equal(await p.isVisible('#tablero'), true);
    await ctx.close();
    // Mensajes: vacío, enlace vencido, fecha mala, sin instalar y sin enlace.
    for(const [contestar, esperado, hash] of [[json(respuesta([])), /No hay pacientes en espera/], [json(null), /no está disponible/], [json({error:'fecha'}), /Revisa la fecha/],
      [r => r.fulfill({status:404, json:{}}), /todavía no está instalada/], [json(null), /Falta el enlace/, '']]) {
      ({ctx, p} = await abrirPantalla({width:1366, height:768}, contestar, hash));
      assert.match(await p.innerText('body'), esperado);
      if(String(esperado).includes('No hay')) await foto(p, '06-vacia');
      await ctx.close();
    }
    assert.deepEqual(errores, []);
    console.log('OK: sala de espera — por clínica, recorrido del paciente, enlace, televisor, teléfono y fallos de red.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
