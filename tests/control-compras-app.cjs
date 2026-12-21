// Total comprado del mes en el Excel de control: lo que se registra en Inventario ›
// Compras tiene que salir igual en la hoja «Movimientos del mes». Aquí corre la app
// real con una base en memoria: las compras se registran, editan y anulan con sus
// propios formularios y el archivo se descarga con su botón.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const raiz = path.join(__dirname, '..');
const XLSX = require(path.join(raiz, 'js/vendor/xlsx-0.20.3.full.min.js'));
const origen = 'http://localhost:38771';

// Supabase en memoria: lo justo para que loadAll y los formularios de compras funcionen.
function baseEnMemoria(datos) {
  let sec = 1000;
  window.__bd = datos; window.__falla = null; window.__avisos = [];
  const anidadas = {compras:{compra_items:'compra_id', compra_pagos:'compra_id'}, ventas:{venta_items:'venta_id', venta_cobros:'venta_id'}, facturas:{factura_items:'factura_id'}};
  sb.from = tabla => {
    const q = {op:'select', filtros:[], orden:[], desde:0, hasta:Infinity, una:false};
    const b = {};
    const filtro = f => (q.filtros.push(f), b);
    Object.assign(b, {
      select:() => b, insert:d => (q.op = 'insert', q.d = d, b), update:d => (q.op = 'update', q.d = d, b), delete:() => (q.op = 'delete', b),
      eq:(c, v) => filtro(f => f[c] === v), neq:(c, v) => filtro(f => f[c] !== v), in:(c, v) => filtro(f => v.includes(f[c])),
      gte:(c, v) => filtro(f => f[c] >= v), lte:(c, v) => filtro(f => f[c] <= v), gt:(c, v) => filtro(f => f[c] > v), lt:(c, v) => filtro(f => f[c] < v),
      is:(c, v) => filtro(f => (f[c] ?? null) === v), not:() => b, or:() => b,
      order:(c, o) => (q.orden.push([c, o?.ascending === false ? -1 : 1]), b), range:(d, h) => (q.desde = d, q.hasta = h + 1, b), limit:n => (q.hasta = n, b),
      single:() => (q.una = true, b), maybeSingle:() => (q.una = true, b),
      then:(ok, ko) => Promise.resolve().then(() => {
        if(window.__falla?.(tabla, q)) return {data:null, error:{message:'sin conexión'}};
        const filas = window.__bd[tabla] ||= [];
        let r;
        if(q.op === 'insert') { r = [].concat(q.d).map(x => ({id:++sec, estado:'registrada', ...x})); filas.push(...r); }
        else {
          r = filas.filter(f => q.filtros.every(x => x(f)));
          if(q.op === 'update') r.forEach(f => Object.assign(f, q.d));
          if(q.op === 'delete') window.__bd[tabla] = filas.filter(f => !r.includes(f));
        }
        if(q.op === 'select') {
          r = [...r].sort((x, y) => q.orden.reduce((s, [c, d]) => s || (x[c] < y[c] ? -d : x[c] > y[c] ? d : 0), 0)).slice(q.desde, q.hasta)
            .map(f => ({...f, ...Object.fromEntries(Object.entries(anidadas[tabla] || {}).map(([t, k]) => [t, (window.__bd[t] || []).filter(x => x[k] === f.id)]))}));
        }
        return {data:JSON.parse(JSON.stringify(q.una ? r[0] ?? null : r)), error:null};
      }).then(ok, ko)
    });
    return b;
  };
  sb.rpc = async () => ({data:null, error:{message:'no disponible en la prueba'}});
  const avisar = toast;
  toast = (m, t = 'success', ...r) => { window.__avisos.push(`${t}: ${m}`); return avisar(m, t, ...r); };
}

const hoja = async (descarga, nombre = 'Movimientos del mes') => {
  const libro = XLSX.read(fs.readFileSync(await descarga.path()), {cellNF:true});
  return Object.assign(libro.Sheets[nombre], {__libro:libro});
};
const filasDe = ws => XLSX.utils.sheet_to_json(ws, {header:1, raw:true, defval:null, range:XLSX.utils.decode_range(ws['!autofilter'].ref).s.r + 1,
  blankrows:true}).slice(0, XLSX.utils.decode_range(ws['!autofilter'].ref).e.r - XLSX.utils.decode_range(ws['!autofilter'].ref).s.r);
const dosDecimales = n => Math.round(n * 100) / 100;

(async () => {
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  const errores = [];
  try {
    async function abrir(ancho = 1280, tipo = 'empresa_medica') {
      const contexto = await browser.newContext({viewport:{width:ancho, height:860}, timezoneId:'America/Managua', locale:'es-NI', acceptDownloads:true});
      await contexto.route('**/*', r => {
        const u = new URL(r.request().url());
        if(u.origin === origen) return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
        if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript', body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
        return r.abort();
      });
      const p = await contexto.newPage();
      p.on('pageerror', e => errores.push(e.message));
      await p.clock.setFixedTime(new Date('2026-12-21T12:00:00-06:00'));
      await p.goto(origen);
      await p.waitForTimeout(300);
      await p.evaluate(baseEnMemoria, {
        inventario:[
          {id:1, clinica_id:9, nombre:'Guantes de nitrilo M', sku:'MED-1', categoria:'material', unidad:'caja', stock_actual:20, costo_unitario:95},
          {id:2, clinica_id:9, nombre:'Jeringa de 5 ml', sku:'MED-2', categoria:'material', unidad:'unidad', stock_actual:100, costo_unitario:20},
          {id:3, clinica_id:9, nombre:'Vendas elásticas', sku:'', categoria:'material', unidad:'rollo', stock_actual:40, costo_unitario:60}],
        proveedores:[{id:1, clinica_id:9, nombre:'Insumos del Pacífico', activo:true}, {id:2, clinica_id:9, nombre:'Distribuidora Central', activo:true}],
        inventario_movimientos:[
          {id:1, clinica_id:9, inventario_id:1, tipo:'entrada', cantidad:20, motivo:'Excel · Apertura de inventario · General', fecha:'2026-11-01'},
          {id:2, clinica_id:9, inventario_id:2, tipo:'entrada', cantidad:110, motivo:'Existencia inicial', fecha:'2026-11-01'},
          {id:3, clinica_id:9, inventario_id:3, tipo:'entrada', cantidad:40, motivo:null, fecha:'2026-11-02'},
          {id:4, clinica_id:9, inventario_id:2, tipo:'salida', cantidad:10, motivo:'Venta 4801 · Hospital San Rafael', fecha:'2026-11-12'}]
      });
      await p.evaluate(async tipo => {
        currentClinicaId = 9; currentClinica = {id:9, tipo, nombre:'Distribuidora Demo'};
        currentUser = {id:'u1', name:'Ana', key:tipo === 'empresa_medica' ? 'admin_empresa' : 'medico_admin', permisos:['inventario','finanzas']};
        document.getElementById('login-screen').style.display = 'none';
        document.getElementById('loading-overlay').classList.remove('show', 'boot');
        document.getElementById('app').classList.add('visible');
        customConfirm = async () => true;
        applyRoleMenu();
        await loadAll();
        await navigate('inventario');
      }, tipo);
      return p;
    }
    // Registra una compra con el formulario: líneas [producto, cantidad, costo, 'gravado' | 'exento'].
    const comprar = (p, proveedor, numero, fecha, lineas) => p.evaluate(async ([proveedor, numero, fecha, lineas]) => {
      abrirNuevaCompra();
      document.getElementById('compra-proveedor').value = String(proveedor);
      document.getElementById('compra-numero').value = numero;
      document.getElementById('compra-fecha').value = fecha;
      lineas.forEach(([inv, cantidad, costo, iva], i) => {
        if(i) agregarLineaCompra();
        const id = _lineasCompra[i].id;
        for(const [campo, valor] of [['invId', inv], ['cantidad', cantidad], ['costo', costo], ['conIva', iva]]) cambiarLineaCompra(id, campo, String(valor));
      });
      const antes = window.__avisos.length;
      await guardarCompra();
      return window.__avisos.slice(antes);
    }, [proveedor, numero, fecha, lineas]);
    // «Total comprado» tal como lo muestra Inventario › Compras.
    const totalEnPantalla = (p, periodo) => p.evaluate(periodo => {
      switchInvTab('compras'); setComprasPeriodo(periodo);
      const tarjeta = [...document.querySelectorAll('#compras-resumen .stat-info')].find(x => /Total comprado/.test(x.textContent));
      return [Number(tarjeta.querySelector('h3').textContent.replace(/[^\d.-]/g, '')), Number(/\((\d+)\)/.exec(tarjeta.textContent)[1])];
    }, periodo);
    const exportar = async (p, mes) => {
      await p.evaluate(mes => { switchInvTab('reportes'); document.getElementById('ctrl-inv-mes').value = mes; }, mes);
      const [descarga] = await Promise.all([p.waitForEvent('download', {timeout:10000}), p.click('#btn-ctrl-inv-excel', {timeout:5000})])
        .catch(async e => { throw new Error(`No se descargó el control de ${mes}: ${e.message.split('\n')[0]} · Avisos: ${(await p.evaluate(() => window.__avisos.slice(-3))).join(' / ')}`); });
      await p.waitForFunction(() => !document.getElementById('btn-ctrl-inv-excel').disabled);
      return descarga;
    };

    const p = await abrir();
    for(const c of [
      [1, '100', '2026-11-10', [[1, 10, 100, 'gravado'], [2, 4, 25.5, 'exento']]],
      [1, '200', '2026-11-17', [[3, 1, 80, 'exento']]],
      [1, '201', '2026-11-17', [[3, 1, 95, 'exento']]],
      [2, '', '2026-11-18', [[3, 6, 40, 'exento'], [3, 6, 41.35, 'gravado']]],
      [2, '300', '2026-11-20', [[2, 5, 1000, 'exento']]],
      [1, '400', '2026-12-05', [[1, 1, 100, 'gravado']]]
    ]) assert.match((await comprar(p, ...c)).join(), /^success: Compra registrada/, 'Se registra la factura ' + c[1]);

    // Se edita una (más cantidad), se anula otra y a un proveedor se le corrige el nombre.
    const editada = await p.evaluate(async () => {
      await abrirEditarCompra(C.comp.find(c => c.numeroFactura === '100').id);
      cambiarLineaCompra(_lineasCompra[1].id, 'cantidad', '6');
      const antes = window.__avisos.length;
      await guardarCompra();
      const editar = window.__avisos.slice(antes).join();
      await anularCompra(C.comp.find(c => c.numeroFactura === '300').id);
      window.__bd.proveedores.find(x => x.id === 2).nombre = 'DISTRIBUIDORA CENTRAL, S.A.';
      await loadAll();
      return [editar, window.__avisos.at(-1)];
    });
    assert.match(editada[0], /Compra actualizada/); assert.match(editada[1], /Compra anulada/);

    // Noviembre: el Excel dice lo mismo que la pantalla de Compras.
    const [total, cuantas] = await totalEnPantalla(p, 'mes_anterior');
    assert.deepEqual([total, cuantas], [dosDecimales(1150 + 153 + 80 + 95 + 240 + 248.1 * 1.15), 4]);
    await p.evaluate(() => { window.__avisos.length = 0; });
    const nov = await hoja(await exportar(p, '2026-11'));
    assert.deepEqual([nov.B2.v, nov.C2.v], [total, 'con IVA, en 4 compras del mes'], 'Mismo «Total comprado» que en Inventario › Compras');
    assert.equal(dosDecimales(nov.B3.v + nov.B4.v), total, 'Subtotal + IVA');
    assert.equal(nov['!autofilter'].ref.split(':')[0], 'A7', 'Sin avisos de diferencias: el encabezado está en su fila');
    const filas = filasDe(nov);
    assert.equal(dosDecimales(filas.reduce((s, f) => s + (f[5] || 0), 0)), total, 'Los renglones suman lo mismo');
    const por = (producto, cantidad, motivo) => filas.filter(f => f[2] === producto && f[4] === cantidad && f[6] === motivo).map(f => f[5]);
    assert.deepEqual(por('Guantes de nitrilo M', 10, 'Compra a Insumos del Pacífico · Fact. 100'), [1150], 'Con su IVA');
    assert.deepEqual(por('Jeringa de 5 ml', 6, 'Compra a Insumos del Pacífico · Fact. 100'), [153], 'La cantidad editada');
    assert.deepEqual([por('Vendas elásticas', 1, 'Compra a Insumos del Pacífico · Fact. 200'), por('Vendas elásticas', 1, 'Compra a Insumos del Pacífico · Fact. 201')], [[80], [95]]);
    assert.deepEqual(por('Vendas elásticas', 6, 'Compra a Distribuidora Central').sort((a, b) => a - b), [240, 285.32], 'Proveedor renombrado y sin número de factura');
    assert.ok(filas.filter(f => !/^Compra a /.test(f[6] || '')).every(f => f[5] === null), 'Apertura, existencia inicial, ajustes y ventas sin monto');
    assert.ok(!filas.some(f => /Fact\. 300/.test(f[6] || '')), 'La compra anulada no sale');
    const fin = XLSX.utils.decode_range(nov['!ref']).e.r + 1;
    assert.deepEqual([nov['A' + fin].v, nov['F' + fin].v, nov['F' + fin].f], ['Total comprado', total, `SUBTOTAL(109,F8:F${7 + filas.length})`]);
    const avisos = await p.evaluate(() => window.__avisos);
    assert.ok(avisos.some(a => a.startsWith('success: ') && a.includes('Total comprado: C$ 2,003.32')), 'El aviso dice el total: ' + avisos);
    const maestro = nov.__libro.Sheets['Maestro de inventario'];
    assert.ok(Object.values(maestro).some(c => /^Total comprado en el mes: C\$ 2,003\.32 en 4 compras, con IVA/.test(c?.v || '')));

    // Diciembre va aparte, y una factura posfechada cuenta en los dos sitios aunque su día no haya llegado.
    assert.match((await comprar(p, 1, '500', '2026-12-30', [[2, 10, 3, 'exento']])).join(), /Compra registrada/);
    const [totalDic, cuantasDic] = await totalEnPantalla(p, 'mes');
    const dic = await hoja(await exportar(p, '2026-12'));
    assert.deepEqual([totalDic, cuantasDic, dic.B2.v, dic.C2.v], [145, 2, 145, 'con IVA, en 2 compras del mes']);

    // La factura 200 se registra otra vez con la fecha buena y se anula la primera: queda la
    // vigente, con su monto, y no la anulada. Antes la anulación se llevaba la más reciente.
    assert.match((await comprar(p, 1, '200', '2026-12-02', [[3, 1, 80, 'exento']])).join(), /Compra registrada/);
    await p.evaluate(() => anularCompra(C.comp.find(c => c.numeroFactura === '200' && c.fecha === '2026-11-17').id));
    const [novDespues, dicDespues] = [await hoja(await exportar(p, '2026-11')), await hoja(await exportar(p, '2026-12'))];
    const la200 = ws => filasDe(ws).filter(f => /Fact\. 200/.test(f[6] || '')).map(f => [f[3], f[5]]);
    assert.deepEqual([la200(novDespues), la200(dicDespues)], [[], [['Entrada', 80]]]);
    assert.deepEqual([novDespues.B2.v, dicDespues.B2.v], [dosDecimales(total - 80), 225]);
    assert.deepEqual([novDespues, dicDespues].map(ws => ws['!autofilter'].ref.split(':')[0]), ['A7', 'A7'], 'Sin avisos');
    assert.deepEqual([(await totalEnPantalla(p, 'mes_anterior'))[0], (await totalEnPantalla(p, 'mes'))[0]], [novDespues.B2.v, dicDespues.B2.v]);
    // El PDF usa la misma cuenta: en diciembre entran 1 guante, 10 jeringas y 1 venda, y no sale nada.
    const pdf = await p.evaluate(() => { let html = ''; const antes = window.pdfAbrir; window.pdfAbrir = (t, b) => { html = b; }; imprimirReporteInventario(); window.pdfAbrir = antes; return html; });
    const kpi = titulo => Number(new RegExp('kpi-val">([\\d.,]+)</div><div class="kpi-lbl">' + titulo).exec(pdf)[1]);
    assert.deepEqual([kpi('Entradas este mes'), kpi('Salidas este mes')], [12, 0]);

    // Si las compras no se pudieron leer, sale sin el total y lo dice.
    await p.evaluate(async () => { window.__falla = t => t === 'compras'; await loadAll(); window.__avisos.length = 0; });
    const sin = await hoja(await exportar(p, '2026-11'));
    assert.deepEqual(['A1', 'E1', 'F1'].map(r => sin[r].v), ['FECHA', 'CANTIDAD', 'MOTIVO']);
    assert.ok((await p.evaluate(() => window.__avisos)).some(a => a.startsWith('warning: ') && /Falta el total comprado/.test(a)));
    await p.evaluate(async () => { window.__falla = null; await loadAll(); });

    // La tarjeta lo anuncia solo en empresa privada, y cabe en el teléfono.
    const tarjeta = pag => pag.evaluate(() => { switchInvTab('reportes'); return document.querySelector('.ctrl-inv-excel-info span').textContent; });
    assert.match(await tarjeta(p), /venta y utilidad\. Incluye el total comprado del mes\.$/);
    const clinica = await abrir(1280, 'clinica');
    assert.match(await tarjeta(clinica), /venta y utilidad\.$/);
    const deClinica = await hoja(await exportar(clinica, '2026-11'));
    assert.deepEqual(['A1', 'E1', 'F1', 'G1'].map(r => deClinica[r]?.v), ['FECHA', 'CANTIDAD', 'MOTIVO', undefined], 'En una clínica la hoja sigue igual');
    for(const ancho of [360, 430]) {
      const t = await abrir(ancho);
      await tarjeta(t);
      const medidas = await t.evaluate(() => {
        const caja = document.querySelector('.ctrl-inv-excel').getBoundingClientRect();
        const b = document.getElementById('btn-ctrl-inv-excel').getBoundingClientRect();
        return {desborde:document.documentElement.scrollWidth - document.documentElement.clientWidth, dentro:b.left >= caja.left && b.right <= caja.right + 1, alto:b.height};
      });
      assert.ok(medidas.desborde <= 0 && medidas.dentro && medidas.alto >= 40, `Teléfono de ${ancho} px: ${JSON.stringify(medidas)}`);
      if(process.env.CAPTURAS) await t.locator('.ctrl-inv-excel').screenshot({path:path.join(process.env.CAPTURAS, `tarjeta-${ancho}.png`)});
      await t.context().close();
    }
    if(process.env.CAPTURAS) await p.locator('.ctrl-inv-excel').screenshot({path:path.join(process.env.CAPTURAS, 'tarjeta-1280.png')});
    assert.deepEqual(errores, []);
    console.log('OK: el total comprado del Excel de control es el mismo que el de Inventario › Compras (registradas, editadas, anuladas y con proveedor renombrado).');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
