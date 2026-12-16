// Códigos de clientes y proveedores en la empresa médica: se ven en las listas
// (ordenadas por código), se buscan por código, salen en los selectores y en
// los impresos, no se repiten y, si la columna aún no existe, se guarda sin
// código avisando que falta la migración.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const raiz = path.join(__dirname, '..');
const origen = 'http://localhost:38766';

(async () => {
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  const errores = [];
  try {
    async function abrir(ancho = 1280) {
      const p = await browser.newPage({viewport:{width:ancho, height:860}});
      p.on('pageerror', e => errores.push(e.message));
      await p.route('**/*', r => {
        const u = new URL(r.request().url());
        if(u.origin === origen) return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
        if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript', body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
        return r.abort();
      });
      await p.goto(origen);
      await p.waitForTimeout(400);
      await p.evaluate(() => {
        window.__escrituras = []; window.__sinColumna = false; window.__avisos = [];
        sb.from = tabla => {
          const q = {op:'select'};
          const b = {};
          ['select','eq','in','order','range','limit','single','maybeSingle','neq'].forEach(m => { b[m] = () => b; });
          ['insert','update'].forEach(m => { b[m] = d => { q.op = m; q.d = d; return b; }; });
          b.then = (ok, ko) => {
            let res = {data:[], error:null};
            if(q.op !== 'select') {
              window.__escrituras.push({tabla, op:q.op, d:JSON.parse(JSON.stringify(q.d))});
              if(window.__sinColumna && 'codigo' in q.d) res = {data:null, error:{code:'PGRST204', message:"Could not find the 'codigo' column of 'clientes_comerciales' in the schema cache"}};
              else res = {data:{id:q.op === 'insert' ? 77 : 2, ...q.d, codigo:q.d.codigo || (q.op === 'insert' ? 'CLI-0004' : 'CLI-0002')}, error:null};
            }
            return Promise.resolve(res).then(ok, ko);
          };
          return b;
        };
        toast = (m, t) => window.__avisos.push(`${t || 'success'}: ${m}`);
        loadAll = async () => {}; if(typeof cargarContabilidad === 'function') cargarContabilidad = async () => {};
        currentClinicaId = 9; currentClinica = {id:9, tipo:'empresa_medica', nombre:'Distribuidora Demo'};
        currentUser = {id:'u1', name:'Ana', key:'admin_empresa', permisos:null};
        _contabilidadDisponible = true; _comprasDisponibles = true;
        C.cliCom = [
          {id:1, codigo:'CLI-0010', nombre:'Farmacia Gloria', activo:true},
          {id:2, codigo:'CLI-0002', nombre:'Hospital San Rafael', identificacion:'J031', activo:true},
          {id:3, codigo:'CLI-0001', nombre:'Clínica Norte', activo:false},
        ].map(fromCliCom);
        C.prov = [{id:7, codigo:'PRV-0002', nombre:'Insumos del Pacífico', activo:true}, {id:8, codigo:'PRV-0001', nombre:'Distribuidora Central', activo:true}].map(fromProv);
        C.ventas = []; C.comp = [];
        document.getElementById('login-screen').style.display = 'none';
        document.getElementById('loading-overlay').classList.remove('show', 'boot');
        document.getElementById('app').classList.add('visible');
        applyRoleMenu();
      });
      return p;
    }
    const p = await abrir();
    await p.evaluate(async () => { await navigate('contabilidad'); switchContTab('clientes'); renderClientesCom(); });
    const lista = await p.$$eval('#tabla-clientes-com .prov-item-nombre', n => n.map(e => e.textContent.trim()));
    assert.deepEqual(lista.map(x => x.slice(0, 8)), ['CLI-0002', 'CLI-0010', 'CLI-0001'], 'Activos primero y en orden de código (0002 antes que 0010): ' + lista.join(' | '));
    assert.equal(await p.$$eval('#tabla-clientes-com .codigo-chip', n => n.length), 3, 'Cada cliente muestra su código');
    await p.fill('#cli-com-buscar', 'cli-0010');
    await p.evaluate(() => renderClientesCom());
    assert.deepEqual(await p.$$eval('#tabla-clientes-com .prov-item-nombre', n => n.map(e => e.textContent.trim())), ['CLI-0010Farmacia Gloria'], 'Se busca por código');
    await p.fill('#cli-com-buscar', '');

    // Selectores de venta y compra con el código delante.
    const opciones = await p.evaluate(() => { const s = document.createElement('select'); _llenarSelectClientes(s, '', ''); return [...s.options].map(o => o.textContent); });
    assert.deepEqual(opciones, ['CLI-0010 · Farmacia Gloria', 'CLI-0002 · Hospital San Rafael']);

    // Cliente nuevo sin código: no se envía, lo asigna la base y se avisa cuál quedó.
    await p.evaluate(() => { abrirClienteCom(); document.getElementById('cli-com-nombre').value = 'Farmacia Nueva'; });
    assert.equal(await p.$eval('#cli-com-codigo', e => e.value), '');
    await p.evaluate(() => guardarClienteCom());
    let w = await p.evaluate(() => window.__escrituras.pop());
    assert.equal(w.op, 'insert'); assert.equal('codigo' in w.d, false, 'Sin código escrito, lo genera la base');
    assert.match(await p.evaluate(() => window.__avisos.pop()), /Cliente agregado con el código CLI-0004/);
    assert.equal(await p.evaluate(() => C.cliCom.find(c => c.id === 77).codigo), 'CLI-0004');

    // Un código repetido no se guarda (sin importar mayúsculas).
    await p.evaluate(() => { abrirClienteCom(); document.getElementById('cli-com-nombre').value = 'Otra'; document.getElementById('cli-com-codigo').value = 'cli-0002'; });
    const antes = await p.evaluate(() => window.__escrituras.length);
    await p.evaluate(() => guardarClienteCom());
    assert.equal(await p.evaluate(() => window.__escrituras.length), antes, 'No se envía un código repetido');
    assert.match(await p.evaluate(() => window.__avisos.pop()), /CLI-0002 ya es de «Hospital San Rafael»/);
    // Un código con caracteres raros tampoco.
    await p.evaluate(() => { document.getElementById('cli-com-codigo').value = 'CLI 01!'; });
    await p.evaluate(() => guardarClienteCom());
    assert.match(await p.evaluate(() => window.__avisos.pop()), /solo admite letras, números/);
    // Un código propio libre se guarda en mayúsculas.
    await p.evaluate(() => { document.getElementById('cli-com-codigo').value = 'vip-01'; });
    await p.evaluate(() => guardarClienteCom());
    w = await p.evaluate(() => window.__escrituras.pop());
    assert.equal(w.d.codigo, 'VIP-01');

    // Editar sin tocar el código no lo envía (se conserva).
    await p.evaluate(() => { abrirClienteCom(2); });
    assert.equal(await p.$eval('#cli-com-codigo', e => e.value), 'CLI-0002', 'Al editar se ve su código');
    await p.evaluate(() => guardarClienteCom());
    w = await p.evaluate(() => window.__escrituras.pop());
    assert.equal(w.op, 'update'); assert.equal('codigo' in w.d, false);

    // Sin la migración: se guarda sin código y se avisa.
    await p.evaluate(() => { window.__sinColumna = true; abrirClienteCom(); document.getElementById('cli-com-nombre').value = 'Sin migración'; document.getElementById('cli-com-codigo').value = 'X-1'; });
    await p.evaluate(() => guardarClienteCom());
    const ult = await p.evaluate(() => window.__escrituras.slice(-2));
    assert.deepEqual(ult.map(x => 'codigo' in x.d), [true, false], 'Reintenta sin la columna');
    assert.ok((await p.evaluate(() => window.__avisos)).some(a => /falta ejecutar migracion_codigos_clientes_proveedores\.sql/.test(a)));
    await p.evaluate(() => { window.__sinColumna = false; });

    // Proveedores: lista por código y código en el formulario.
    await p.evaluate(async () => { await navigate('inventario'); switchInvTab('proveedores'); renderProveedores(); });
    assert.deepEqual(await p.$$eval('#tabla-proveedores .codigo-chip', n => n.map(e => e.textContent)), ['PRV-0001', 'PRV-0002']);
    await p.evaluate(() => { abrirProveedor(); document.getElementById('prov-nombre').value = 'Nuevo'; document.getElementById('prov-codigo').value = 'PRV-0001'; });
    await p.evaluate(() => guardarProveedor());
    assert.match(await p.evaluate(() => window.__avisos.pop()), /PRV-0001 ya es de «Distribuidora Central»/);

    // Impresos con el código del cliente.
    const impresos = await p.evaluate(() => {
      const out = [];
      const antes = window.pdfAbrir;
      window.pdfAbrir = (t, b) => out.push(b);
      C.ventas = [fromVenta({id:5, cliente_id:2, numero:'4850', fecha:'2026-12-10', subtotal:100, total:100, estado:'registrada', condicion:'contado', venta_items:[], venta_cobros:[]})];
      imprimirVenta(5); imprimirEstadoCuenta(2);
      window.pdfAbrir = antes;
      return out;
    });
    assert.ok(impresos.every(b => b.includes('CLI-0002')), 'El comprobante de venta y el estado de cuenta muestran el código');

    // Teléfono: el código no desborda la tarjeta.
    const t = await abrir(360);
    await t.evaluate(async () => { await navigate('contabilidad'); switchContTab('clientes'); renderClientesCom(); });
    const desborde = await t.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(desborde <= 0, 'Sin desborde horizontal a 360 px: ' + desborde);
    await t.evaluate(() => abrirClienteCom(2));
    const modal = await t.$eval('#modal-cliente-com .modal', e => { const r = e.getBoundingClientRect(); return [r.left, r.right, innerWidth]; });
    assert.ok(modal[0] >= -1 && modal[1] <= modal[2] + 1, 'El formulario cabe en el teléfono');

    assert.deepEqual(errores, []);
    console.log('codigos-clientes: ok');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
