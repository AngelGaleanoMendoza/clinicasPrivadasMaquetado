// Capturas reales de la app (index.html + app.js completos) con datos de ejemplo
// de una distribuidora, para la guía de inventario. Uso: node capturar.cjs <raiz-repo> <carpeta-img>
const {chromium} = require(process.env.PLAYWRIGHT_MODULE);
const path = require('path');
const fs = require('fs');
const raiz = process.argv[2], salida = process.argv[3];
fs.mkdirSync(salida, {recursive:true});
const origen = 'http://guia.test';

function datosEjemplo() {
  const inv = [
    {id:1,nombre:'Aguja hipodérmica 21G x 1.5" (caja x100)',sku:'AGU-21G',categoria:'material',unidad:'caja',stock_actual:24,stock_minimo:10,costo_unitario:80.5,precio_unitario:112},
    {id:2,nombre:'Guantes de nitrilo talla M (caja x100)',sku:'GUA-NM',categoria:'material',unidad:'caja',stock_actual:6,stock_minimo:10,costo_unitario:185,precio_unitario:260},
    {id:3,nombre:'Jeringa 5 ml con aguja (caja x100)',sku:'JER-5',categoria:'material',unidad:'caja',stock_actual:0,stock_minimo:5,costo_unitario:210,precio_unitario:295},
    {id:4,nombre:'Tensiómetro digital de brazo',sku:'TEN-DIG',categoria:'equipo',unidad:'unidad',stock_actual:8,stock_minimo:2,costo_unitario:1790.21,precio_unitario:2700},
    {id:5,nombre:'Alcohol etílico 70% (galón)',sku:'ALC-70',categoria:'insumo',unidad:'unidad',stock_actual:14,stock_minimo:6,costo_unitario:240,precio_unitario:330,fecha_vencimiento:'2027-01-15',alerta_meses_antes:2},
    {id:6,nombre:'Suero fisiológico 0.9% 500 ml',sku:'SUE-500',categoria:'medicamento',unidad:'frasco',stock_actual:40,stock_minimo:20,costo_unitario:38,precio_unitario:55,fecha_vencimiento:'2026-11-30',alerta_meses_antes:1},
    {id:7,nombre:'Gasas estériles 4x4 (paquete x10)',sku:'GAS-44',categoria:'material',unidad:'paquete',stock_actual:120,stock_minimo:30,costo_unitario:35,precio_unitario:52,fecha_vencimiento:'2028-06-30',alerta_meses_antes:3},
    {id:8,nombre:'Silla ejecutiva de oficina',sku:'SIL-EJ',categoria:'general',unidad:'unidad',stock_actual:5,stock_minimo:1,costo_unitario:4200,precio_unitario:7000}
  ];
  const mov = [
    [1,7,'entrada',120,'Excel · Apertura de inventario · Principal','2026-11-01'],
    [2,6,'entrada',40,'Excel · Apertura de inventario · Principal','2026-11-01'],
    [3,5,'entrada',20,'Excel · Apertura de inventario · Principal','2026-11-01'],
    [4,8,'entrada',6,'Excel · Apertura de inventario · Principal','2026-11-01'],
    [5,1,'entrada',30,'Compra a Distribuidora Médica Central · Fact. FC-1180','2026-11-03'],
    [6,4,'entrada',10,'Compra a Distribuidora Médica Central · Fact. FC-1180','2026-11-03'],
    [7,2,'entrada',20,'Compra a Insumos del Pacífico · Fact. IP-332','2026-11-06'],
    [8,1,'salida',6,'Venta 4843 · Farmacia Gloria','2026-11-04'],
    [9,4,'salida',2,'Venta 4843 · Farmacia Gloria','2026-11-04'],
    [10,8,'salida',1,'Venta 4844 · Hospital San Rafael','2026-11-04'],
    [11,2,'salida',14,'Venta 4846 · Clínica Norte','2026-11-18'],
    [12,5,'salida',6,'Venta 4847 · Farmacia Gloria','2026-11-25'],
    [13,3,'entrada',10,'Compra a Insumos del Pacífico · Fact. IP-301','2026-10-20'],
    [14,3,'salida',10,'Merma · cajas dañadas en bodega','2026-11-12']
  ].map(([id,inventario_id,tipo,cantidad,motivo,fecha]) => ({id,inventario_id,tipo,cantidad,motivo,fecha}));
  const lotes = [
    {id:11,inventario_id:1,proveedor_id:7,compra_id:45,lote:'C45-1',fecha_ingreso:'2026-11-03',cantidad_inicial:30,cantidad_disponible:24,costo_unitario:80.5},
    {id:12,inventario_id:4,proveedor_id:7,compra_id:45,lote:'C45-2',fecha_ingreso:'2026-11-03',cantidad_inicial:10,cantidad_disponible:8,costo_unitario:1790.21},
    {id:13,inventario_id:2,proveedor_id:8,compra_id:46,lote:'L-2611',fecha_ingreso:'2026-11-06',cantidad_inicial:20,cantidad_disponible:6,costo_unitario:185},
    {id:14,inventario_id:7,proveedor_id:null,compra_id:null,lote:'Apertura · Principal',fecha_ingreso:'2026-11-01',cantidad_inicial:120,cantidad_disponible:120,costo_unitario:35}
  ];
  const prov = [
    {id:7,nombre:'Distribuidora Médica Central',identificacion:'J0310000012345',contacto:'Carlos Ruiz',telefono:'2255 0000',activo:true},
    {id:8,nombre:'Insumos del Pacífico',identificacion:'J0310000067890',contacto:'María Pérez',telefono:'2266 1111',activo:true}
  ];
  const cliCom = [
    {id:21,nombre:'Farmacia Gloria',identificacion:'J0310000099001',contacto:'Gloria Martínez',telefono:'8888 1111',dias_credito:30,activo:true},
    {id:22,nombre:'Hospital San Rafael',identificacion:'J0310000099002',contacto:'Compras',telefono:'2270 2222',dias_credito:45,activo:true},
    {id:23,nombre:'Clínica Norte',identificacion:'J0310000099003',contacto:'Luis',telefono:'8888 3333',dias_credito:30,activo:true}
  ];
  const comp = [
    {id:45,proveedor_id:7,fecha:'2026-11-03',numero_factura:'FC-1180',metodo_pago:'transferencia',subtotal:20317.1,iva:0,iva_pct:0,total:20317.1,condicion:'contado',estado:'registrada',
      compra_items:[{id:1,inventario_id:1,descripcion:'Aguja hipodérmica 21G x 1.5" (caja x100)',cantidad:30,costo_unitario:80.5,subtotal:2415,lote:'C45-1',lote_id:11,iva_pct:0,iva:0},
                    {id:2,inventario_id:4,descripcion:'Tensiómetro digital de brazo',cantidad:10,costo_unitario:1790.21,subtotal:17902.1,lote:'C45-2',lote_id:12,iva_pct:0,iva:0}],
      compra_pagos:[{id:1,fecha:'2026-11-03',monto:20317.1,metodo_pago:'transferencia',finanzas_id:500}]},
    {id:46,proveedor_id:8,fecha:'2026-11-06',numero_factura:'IP-332',metodo_pago:'credito',subtotal:3700,iva:555,iva_pct:15,total:4255,condicion:'credito',vencimiento:'2026-12-06',estado:'registrada',
      compra_items:[{id:3,inventario_id:2,descripcion:'Guantes de nitrilo talla M (caja x100)',cantidad:20,costo_unitario:185,subtotal:3700,lote:'L-2611',lote_id:13,iva_pct:15,iva:555}],
      compra_pagos:[{id:2,fecha:'2026-11-20',monto:2000,metodo_pago:'cheque',referencia:'CHQ 1022',finanzas_id:501}]}
  ];
  const venta = (id,numero,fecha,cliente,condicion,items,cobros=[],extra={}) => {
    const subtotal = items.reduce((s,i)=>s+i.subtotal,0);
    return {id,numero,fecha,cliente_id:cliente,subtotal,iva_pct:0,iva:0,total:subtotal,condicion,
      vencimiento:condicion==='credito'?extra.vencimiento:null,estado:extra.estado||'registrada',notas:extra.notas||null,
      venta_items:items,venta_cobros:cobros};
  };
  const it = (id,inv,desc,cant,precio,costo,lote_id=null,lote=null) => ({id,inventario_id:inv,descripcion:desc,cantidad:cant,precio_unitario:precio,costo_unitario:costo,subtotal:cant*precio,lote_id,lote,iva_pct:0,iva:0});
  const ventas = [
    venta(101,'4843','2026-11-04',21,'credito',[it(1,1,'Aguja hipodérmica 21G x 1.5" (caja x100)',6,112,80.5,11,'C45-1'),it(2,4,'Tensiómetro digital de brazo',2,2700,1790.21,12,'C45-2')],
      [{id:1,fecha:'2026-11-20',monto:3000,metodo_pago:'transferencia',referencia:'TR-5581',numero_recibo:'000124',finanzas_id:601}],{vencimiento:'2026-12-04'}),
    venta(102,'4844','2026-11-04',22,'contado',[it(3,8,'Silla ejecutiva de oficina',1,7000,4200)],[{id:2,fecha:'2026-11-04',monto:7000,metodo_pago:'efectivo',finanzas_id:602}]),
    venta(103,'4846','2026-11-18',23,'credito',[it(4,2,'Guantes de nitrilo talla M (caja x100)',14,260,185,13,'L-2611')],[],{vencimiento:'2026-12-18'}),
    venta(104,'4847','2026-11-25',21,'credito',[it(5,5,'Alcohol etílico 70% (galón)',6,330,240)],[],{vencimiento:'2026-12-25'}),
    venta(105,'4845','2026-11-10',23,'contado',[it(6,7,'Gasas estériles 4x4 (paquete x10)',10,52,35)],[],{estado:'anulada'})
  ];
  const fin = [
    {id:601,tipo:'ingreso',categoria:'ventas',descripcion:'Cobro venta 4843 · Recibo 000124 · Farmacia Gloria',monto:3000,fecha:'2026-11-20',metodo_pago:'transferencia'},
    {id:602,tipo:'ingreso',categoria:'ventas',descripcion:'Cobro venta 4844 · Hospital San Rafael',monto:7000,fecha:'2026-11-04',metodo_pago:'efectivo'},
    {id:500,tipo:'egreso',categoria:'compras',descripcion:'Pago a Distribuidora Médica Central (fact. FC-1180)',monto:20317.1,fecha:'2026-11-03',metodo_pago:'transferencia'},
    {id:501,tipo:'egreso',categoria:'compras',descripcion:'Pago a Insumos del Pacífico (fact. IP-332)',monto:2000,fecha:'2026-11-20',metodo_pago:'cheque'},
    {id:700,tipo:'ingreso',categoria:'ventas',descripcion:'Cobro venta 4840 · Clínica Norte',monto:5250,fecha:'2026-12-02',metodo_pago:'efectivo'},
    {id:701,tipo:'egreso',categoria:'servicios',descripcion:'Energía eléctrica bodega',monto:1850,fecha:'2026-12-03',metodo_pago:'transferencia'}
  ];
  const controles = [
    {id:'c-1',creado_en:'2026-11-30T15:20:00Z',fecha:'2026-11-30',bodega:'Principal',modo:'apertura',vigente:true,anulado_en:null,motivo_anulacion:null,cambios_fecha:[]}
  ];
  return {inv,mov,lotes,prov,cliCom,comp,ventas,fin,controles};
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM,args:['--lang=es-419'],env:{...process.env,LANGUAGE:'es',LANG:'es_NI.UTF-8'}});
  const ctx = await browser.newContext({locale:'es-419', timezoneId:'America/Managua', viewport:{width:1280,height:860}, deviceScaleFactor:2});
  const p = await ctx.newPage();
  const errores = [];
  p.on('pageerror', e => errores.push(e.message));
  await p.route('**/*', r => {
    const u = new URL(r.request().url());
    if(u.origin === origen) return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
    if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript',
      body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
    return r.abort();
  });
  await p.goto(origen);
  await p.waitForTimeout(600);
  const d = datosEjemplo();
  await p.evaluate(d => {
    // Supabase simulado: lee de las tablas de ejemplo y acepta cualquier escritura.
    const tablas = {controles_inventario:d.controles};
    sb.from = tabla => {
      const q = {op:'select'};
      const b = {select(){return b;},eq(){return b;},neq(){return b;},in(){return b;},gte(){return b;},lte(){return b;},order(){return b;},limit(){return b;},
        not(){return b;},range(){return b;},single(){q.single=true;return b;},maybeSingle(){q.single=true;return b;},
        insert(){q.op='insert';return b;},update(){q.op='update';return b;},delete(){q.op='delete';return b;},upsert(){q.op='upsert';return b;},
        then(ok,ko){ const data = q.op==='select' ? (q.single ? null : (tablas[tabla]||[])) : (q.single?{id:9999}:[]);
          return Promise.resolve({data,error:null}).then(ok,ko); }};
      return b;
    };
    sb.rpc = async () => ({data:null,error:null});
    hoy = () => '2026-12-05';
    loadAll = async () => {};
    currentClinicaId = 10;
    currentClinica = {id:10,tipo:'empresa_medica',nombre:'Distribuidora Demo'};
    currentUser = {id:'u1',name:'Ana López',role:'Admin. Empresa',avatar:'AL',key:'admin_empresa',permisos:['inventario','finanzas','contabilidad','estadisticas','exportar']};
    C.inv = d.inv.map(fromInv); C.mov = d.mov.map(fromMov); C.lotes = d.lotes.map(fromLote);
    C.prov = d.prov.map(fromProv); C.cliCom = d.cliCom.map(fromCliCom); C.comp = d.comp.map(fromCompra);
    C.ventas = d.ventas.map(fromVenta); C.fin = d.fin.map(fromFin);
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('loading-overlay').classList.remove('show','boot');
    document.getElementById('app').classList.add('visible');
    document.getElementById('sf-name').textContent = currentUser.name;
    document.getElementById('sf-role').textContent = currentUser.role;
    document.getElementById('sf-avatar').textContent = currentUser.avatar;
    applyRoleMenu();
    document.querySelectorAll('.toast,#toast-container > *').forEach(t => t.remove());
  }, d);

  const limpiarToasts = () => p.evaluate(() => document.querySelectorAll('#toast-container > *, .toast').forEach(t => t.remove()));
  const espera = ms => p.waitForTimeout(ms);
  const foto = async (nombre, opciones = {}) => {
    await espera(opciones.espera ?? 500);
    if(!opciones.conToast) await limpiarToasts();
    if(!opciones.conFoco) await p.evaluate(() => document.activeElement?.blur?.());
    const archivo = path.join(salida, nombre + '.jpg');
    if(opciones.elemento) await p.locator(opciones.elemento).first().screenshot({path:archivo, type:'jpeg', quality:88});
    else await p.screenshot({path:archivo, type:'jpeg', quality:88, fullPage:!!opciones.completa});
    console.log('📸', nombre);
  };
  const cerrarModales = () => p.evaluate(() => document.querySelectorAll('.modal-overlay.open').forEach(m => { m.classList.remove('open'); m.style.zIndex=''; }));
  const ir = async (vista, extra) => { await cerrarModales(); await p.evaluate(async ([v, e]) => { await navigate(v); if(e) eval(e); window.scrollTo(0,0); }, [vista, extra || '']); };

  // 1. Inicio de la empresa
  await ir('dashboard');
  await foto('01-inicio');

  // 2. Inventario: productos, alertas en la lista
  await ir('inventario', "switchInvTab('productos')");
  await foto('02-inventario-productos');
  await p.setViewportSize({width:1280, height:1500});
  await p.evaluate(() => window.scrollTo(0,0));
  await foto('02b-inventario-lista-completa', {elemento:'#inv-panel-productos'});
  await p.setViewportSize({width:1280, height:860});

  // 3. Nuevo producto
  await p.setViewportSize({width:1280, height:1350});
  await p.evaluate(() => {
    openModalProducto();
    const v = (id, x) => { const e = document.getElementById(id); e.value = x; };
    v('prod-nombre', 'Mascarilla quirúrgica 3 pliegues (caja x50)');
    seleccionarOpcionProducto('prod-categoria', 'material'); seleccionarOpcionProducto('prod-unidad', 'caja');
    v('prod-stock', '0'); v('prod-stock-min', '15'); v('prod-costo', '95'); v('prod-precio', '140');
    v('prod-descripcion', 'Proveedor habitual: Insumos del Pacífico');
    v('prod-vencimiento', '2027-09-30'); v('prod-alerta-meses', '3');
    _onProdVencChange(); _margenProducto();
  });
  await foto('03-producto-nuevo', {elemento:'#modal-producto .modal'});
  await cerrarModales();

  // 4. Entrada manual
  await p.evaluate(() => {
    openModalEntrada();
    document.querySelector('#mov-lbl-7 input[type=checkbox]').checked=true; toggleMovItem(7, true); _movItems[7] = 20; document.getElementById('mov-qty-7').value = 20;
    document.querySelector('#mov-lbl-6 input[type=checkbox]').checked=true; toggleMovItem(6, true); _movItems[6] = 12; document.getElementById('mov-qty-6').value = 12;
    document.getElementById('mov-motivo').value = 'Donación de muestra / ajuste de conteo';
    _actualizarConteoMov();
  });
  await foto('04-entrada-manual', {elemento:'#modal-mov-masivo .modal'});
  await cerrarModales();

  // 5. Salida manual
  await p.evaluate(() => {
    openModalSalida();
    document.querySelector('#mov-lbl-6 input[type=checkbox]').checked=true; toggleMovItem(6, true); _movItems[6] = 5; document.getElementById('mov-qty-6').value = 5;
    document.getElementById('mov-motivo').value = 'Merma: producto vencido';
    _actualizarConteoMov();
  });
  await foto('05-salida-manual', {elemento:'#modal-mov-masivo .modal'});
  await cerrarModales();

  // 6. Compra a proveedor (con buscador, lote, IVA manual)
  await p.evaluate(() => {
    abrirNuevaCompra();
    document.getElementById('compra-proveedor').value = '8';
    document.getElementById('compra-numero').value = 'IP-347';
    document.getElementById('compra-condicion').value = 'credito'; _ajustarCondicionCompra();
    const l = _lineasCompra[0];
    cambiarLineaCompra(l.id, 'invId', '3'); cambiarLineaCompra(_lineasCompra[0].id, 'cantidad', '15'); cambiarLineaCompra(_lineasCompra[0].id, 'costo', '205');
    cambiarLineaCompra(_lineasCompra[0].id, 'lote', 'JER-2612'); cambiarLineaCompra(_lineasCompra[0].id, 'conIva', 'gravado');
    agregarLineaCompra(); const l2 = _lineasCompra[1];
    cambiarLineaCompra(l2.id, 'invId', '2'); cambiarLineaCompra(_lineasCompra[1].id, 'cantidad', '10'); cambiarLineaCompra(_lineasCompra[1].id, 'costo', '182');
    cambiarLineaCompra(_lineasCompra[1].id, 'conIva', 'gravado');
    _pintarLineasCompra();
    document.querySelector('#modal-compra .modal').scrollTop = 0;
  });
  await foto('06-compra-nueva', {elemento:'#modal-compra .modal'});
  await p.evaluate(() => { const m = document.querySelector('#modal-compra .modal'); m.scrollTop = m.scrollHeight; });
  await foto('06b-compra-totales', {elemento:'#modal-compra .modal'});
  // Buscador de productos abierto en la línea
  await p.evaluate(() => { document.querySelector('#modal-compra .modal').scrollTop = 0;
    const c = document.querySelector('#compra-lineas .prod-buscador-campo'); c.focus(); c.value = 'gu'; _abrirBuscadorProducto(c);
    const m = document.querySelector('#modal-compra .modal'); m.scrollTop = document.getElementById('compra-lineas').offsetTop - 200; });
  await foto('06c-buscador-producto', {elemento:'#modal-compra .modal', conFoco:true});
  await cerrarModales();
  await p.setViewportSize({width:1280, height:860});

  // 7. Compras, detalle y pago
  await ir('inventario', "comprasPeriodo='todo';switchInvTab('compras')");
  await foto('07-compras-lista', {elemento:'#inv-panel-compras'});
  await p.setViewportSize({width:1280, height:1200});
  await p.evaluate(() => verCompra(46));
  await foto('08-compra-detalle', {elemento:'#modal-compra-detalle .modal'});
  await cerrarModales();
  await p.evaluate(() => { abrirPagoCompra(46); document.getElementById('pago-compra-referencia').value = 'TR-90021'; document.getElementById('pago-compra-metodo').value = 'transferencia'; });
  await foto('09-pago-proveedor', {elemento:'#modal-pago-compra .modal'});
  await cerrarModales();
  await p.setViewportSize({width:1280, height:860});
  await ir('inventario', "switchInvTab('proveedores')");
  await foto('10-proveedores', {elemento:'#inv-panel-proveedores'});

  // 8. Movimientos, kardex y calendario
  await p.setViewportSize({width:1280, height:2000});
  await ir('inventario', "switchInvTab('movimientos')");
  await foto('11-movimientos', {elemento:'#inv-panel-movimientos'});
  await p.setViewportSize({width:1280, height:1200});
  await p.evaluate(() => abrirKardex(1));
  await foto('12-kardex', {elemento:'#modal-kardex .modal'});
  await cerrarModales();
  await p.setViewportSize({width:1280, height:1500});
  await p.evaluate(() => { abrirCalendarioProducto(2); verDiaCalendario('2026-11-18'); document.querySelector('#modal-cal-prod .modal').scrollTop = 0; });
  await foto('13-calendario', {elemento:'#modal-cal-prod .modal'});
  await cerrarModales();
  await p.setViewportSize({width:1280, height:860});

  // 9. Reportes e inventario en Excel
  await ir('inventario', "switchInvTab('reportes')");
  await foto('14-reportes');

  // 10. Ventas (Contabilidad)
  await ir('contabilidad', "contTab='ventas';contPeriodo='todo';renderContabilidad()");
  await foto('15-ventas-lista', {elemento:'#cont-panel-ventas'});
  await p.setViewportSize({width:1280, height:1400});
  await p.evaluate(() => {
    abrirNuevaVenta(21);
    document.getElementById('venta-condicion').value = 'credito'; _ajustarCondicionVenta(true);
    const l = _lineasVenta[0];
    cambiarLineaVenta(l.id, 'invId', '1'); cambiarLineaVenta(_lineasVenta[0].id, 'cantidad', '4');
    agregarLineaVenta(); const l2 = _lineasVenta[1];
    cambiarLineaVenta(l2.id, 'invId', '7'); cambiarLineaVenta(_lineasVenta[1].id, 'cantidad', '20');
    _pintarLineasVenta();
    document.querySelectorAll('#venta-lineas [data-cantidad]').forEach((e, i) => e.value = _lineasVenta[i].cantidad);
    document.querySelector('#modal-venta .modal').scrollTop = 0;
  });
  await foto('16-venta-nueva', {elemento:'#modal-venta .modal'});
  await p.evaluate(() => { const m = document.querySelector('#modal-venta .modal'); m.scrollTop = m.scrollHeight; });
  // Venta con fecha anterior (atrasada)
  await p.evaluate(() => {
    document.getElementById('venta-fecha').value = '2026-11-02'; _ajustarCondicionVenta(true);
    cambiarLineaVenta(_lineasVenta[0].id, 'cantidad', '10');
    _pintarLineasVenta();
    document.querySelectorAll('#venta-lineas [data-cantidad]').forEach((e, i) => e.value = _lineasVenta[i].cantidad);
    const m = document.querySelector('#modal-venta .modal'); m.scrollTop = document.getElementById('venta-atrasada').offsetTop - 260;
  });
  await foto('17-venta-atrasada', {elemento:'#modal-venta .modal'});
  await cerrarModales();
  // Número de factura repetido → comparación
  await p.evaluate(async () => {
    await abrirEditarVenta(102);
    const c = document.getElementById('venta-numero'); c.value = '4843'; c.dispatchEvent(new Event('input'));
    document.querySelector('#modal-venta .modal').scrollTop = 0;
  });
  await foto('18-numero-repetido-aviso', {elemento:'#modal-venta .modal'});
  await p.evaluate(() => { window.__pend = guardarVenta(); });
  await foto('19-comparar-ventas', {elemento:'#modal-comparar-ventas .modal', espera:700});
  await p.evaluate(async () => { document.querySelector('#comparar-acciones .btn').click(); await window.__pend; });
  await cerrarModales();
  // Detalle, estado del cobro y cobro con recibo
  await p.evaluate(() => verVenta(101));
  await foto('20-venta-detalle', {elemento:'#modal-venta-detalle .modal'});
  await cerrarModales();
  await p.evaluate(() => { abrirCobroVenta(101); document.getElementById('cobro-venta-recibo').value = '000125'; document.getElementById('cobro-venta-metodo').value = 'cheque'; document.getElementById('cobro-venta-referencia').value = 'CHQ 5521'; });
  await foto('21-cobro', {elemento:'#modal-cobro-venta .modal'});
  await cerrarModales();
  await p.evaluate(() => abrirCobroVenta(103, true));
  await foto('22-marcar-cobrada', {elemento:'#modal-cobro-venta .modal'});
  await cerrarModales();
  await p.setViewportSize({width:1280, height:860});
  await ir('contabilidad', "contTab='cobrar';renderContabilidad()");
  await foto('23-por-cobrar', {elemento:'#cont-panel-cobrar'});

  // 11. Alerta de vencimientos al entrar
  await ir('inventario', "switchInvTab('productos')");
  await p.evaluate(() => toast('⚠️ Inventario: 1 producto vencido · 1 próximo a vencer', 'warning'));
  await foto('24-aviso-vencimientos', {conToast:true, espera:900});

  // 12. Carga de inventario por Excel: historial y cambio de fecha
  await p.setViewportSize({width:1280, height:1200});
  await p.evaluate(() => ExcelImportacion.abrir('inventario'));
  await espera(500);
  await p.evaluate(() => { const t = document.getElementById('excel-historial-toggle'); t.open = true; t.dispatchEvent(new Event('toggle')); });
  await espera(600);
  await foto('25-carga-inventario', {elemento:'#modal-importar-excel .modal'});
  await p.evaluate(() => { document.querySelector('#excel-historial button[onclick*="prepararCambioFecha"]')?.click();
    document.getElementById('excel-fecha-carga-motivo').value = 'La apertura es del 1 de noviembre'; document.activeElement?.blur(); });
  await p.evaluate(() => { const m = document.querySelector('#modal-importar-excel .modal'); m.scrollTop = m.scrollHeight; });
  await foto('26-cambiar-fecha-carga', {elemento:'#modal-importar-excel .modal'});
  await p.evaluate(() => ExcelImportacion.cerrar());
  await cerrarModales();

  // 12b. Informe maestro mensual (cierre del mes)
  await p.setViewportSize({width:1280, height:1700});
  await p.evaluate(() => {
    const fila = (codigo, nombre, categoria, unidad, inicial, entradas, salidas, conteo, costo, precio) => {
      const calc = inicial + entradas - salidas;
      return {codigo, nombre, categoria, unidad, inicial, entradas, salidas, finalCalculado:calc, finalReportado:conteo,
        diferenciaUnidades:conteo - calc, costoUnitario:costo, valorFinal:conteo * costo, costoVentas:salidas * costo,
        ventas:salidas * precio, utilidad:salidas * (precio - costo), pendientes:conteo === calc ? '' : 'Diferencia en conteo'};
    };
    const filas = [
      fila('AGU-21G','Aguja hipodérmica 21G x 1.5" (caja x100)','Material médico','caja',0,30,6,24,80.5,112),
      fila('GUA-NM','Guantes de nitrilo talla M (caja x100)','Material médico','caja',0,20,14,6,185,260),
      fila('JER-5','Jeringa 5 ml con aguja (caja x100)','Material médico','caja',10,0,10,0,210,295),
      fila('TEN-DIG','Tensiómetro digital de brazo','Equipos','unidad',0,10,2,8,1790.21,2700),
      fila('ALC-70','Alcohol etílico 70% (galón)','Insumos','unidad',20,0,6,14,240,330),
      fila('SUE-09','Suero fisiológico 0.9% 500 ml','Medicamentos','frasco',40,0,0,40,35,52),
      fila('GAS-44','Gasas estériles 4×4 (paquete x10)','Material médico','paquete',120,0,0,120,22,32)];
    const suma = k => filas.reduce((s, f) => s + (f[k] || 0), 0);
    const valorInicial = 10*210 + 20*240 + 40*35 + 120*22, compras = 30*80.5 + 20*185 + 10*1790.21;
    const valorFinal = suma('valorFinal'), costoVentas = suma('costoVentas');
    MaestroInventario.cargar = async () => ({mes:'2026-11', desde:'2026-11-01', hasta:'2026-11-30', aprobado:false, aprobable:true, revision:1,
      totales:{valorInicial, compras, valorFinal, valorFinalConocido:valorFinal, costoPeriodico:valorInicial + compras - valorFinal, costoVentas,
        ajusteNeto:0, diferenciaSinExplicar:Math.round((valorInicial + compras - valorFinal - costoVentas) * 100) / 100 || 0, ventas:suma('ventas'), utilidad:suma('utilidad')},
      cobertura:{bodegasCierre:['Principal']}, pendientes:[], filas, fuentes:[], libro:{cuentas:[]}, diario:[]});
  });
  await ir('libro-contable');
  await espera(500);
  // La página de prueba no es un contexto seguro: randomUUID no existe sin HTTPS.
  await p.evaluate(async () => { if(!crypto.randomUUID) crypto.randomUUID = () => '00000000-0000-4000-8000-' + String(Math.random()).slice(2, 14).padEnd(12, '0');
    await LibroContable.abrir(); });
  await espera(400);
  await p.evaluate(() => document.querySelector('#lc-tabs [data-panel="maestro"]').click());
  await espera(300);
  await p.evaluate(() => { const m = document.querySelector('#lc-panel input[name=mes]'); m.value = '2026-11'; m.dispatchEvent(new Event('change')); });
  await espera(600);
  await foto('27-informe-maestro', {elemento:'.lc-modulo'});
  await p.setViewportSize({width:1280, height:860});

  // 12b'. Revisión del día de Lumi (admin de empresa), con «No, falta registrar» abierto
  await p.setViewportSize({width:1280, height:1100});
  await p.evaluate(() => { try { localStorage.removeItem(_lumiDiaClave()); } catch(e) {} });
  await ir('dashboard');
  await p.evaluate(() => responderLumiDia('alDia', 'no'));
  await foto('28-lumi-dia', {elemento:'#lumi-dia'});

  // 12c. Caso del chat: agregar 3 cajas a un producto que ya existe y ver el kardex después
  await p.setViewportSize({width:1280, height:900});
  await ir('inventario', "switchInvTab('productos')");
  await p.evaluate(() => {
    openModalEntrada(2);
    const b = document.getElementById('mov-search'); b.value = 'guantes'; filtrarInventarioMov('guantes');
    const c = document.querySelector('#mov-lbl-2 input[type=checkbox]'); if(c && !c.checked) { c.checked = true; toggleMovItem(2, true); }
    _movItems[2] = 3; document.getElementById('mov-qty-2').value = 3;
    document.getElementById('mov-motivo').value = 'Conteo físico 05/12/2026: había 9 cajas y el sistema decía 6';
    _actualizarConteoMov();
  });
  await foto('33-agregar-cajas', {elemento:'#modal-mov-masivo .modal'});
  await cerrarModales();
  await p.setViewportSize({width:1280, height:1200});
  await p.evaluate(() => {
    C.mov.push(fromMov({id:99, inventario_id:2, tipo:'entrada', cantidad:3, motivo:'Conteo físico 05/12/2026: había 9 cajas y el sistema decía 6', fecha:'2026-12-05'}));
    C.inv.find(x => x.id === 2).stock = 9;
    abrirKardex(2);
  });
  await foto('34-kardex-despues', {elemento:'#modal-kardex .modal'});
  await cerrarModales();
  await p.setViewportSize({width:1280, height:860});

  // 13. Teléfono
  await ctx.close();
  const tel = await browser.newContext({locale:'es-419', timezoneId:'America/Managua', viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true});
  const m = await tel.newPage();
  await m.route('**/*', r => {
    const u = new URL(r.request().url());
    if(u.origin === origen) return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
    if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript',
      body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
    return r.abort();
  });
  await m.goto(origen); await m.waitForTimeout(600);
  await m.evaluate(d => {
    sb.from = () => { const b = {select(){return b;},eq(){return b;},in(){return b;},gte(){return b;},order(){return b;},limit(){return b;},range(){return b;},single(){return b;},maybeSingle(){return b;},
      then(ok,ko){return Promise.resolve({data:[],error:null}).then(ok,ko);}}; return b; };
    hoy = () => '2026-12-05'; loadAll = async () => {};
    currentClinicaId = 10; currentClinica = {id:10,tipo:'empresa_medica',nombre:'Distribuidora Demo'};
    currentUser = {id:'u1',name:'Ana López',role:'Admin. Empresa',avatar:'AL',key:'admin_empresa',permisos:['inventario','finanzas','contabilidad','estadisticas','exportar']};
    C.inv = d.inv.map(fromInv); C.mov = d.mov.map(fromMov); C.lotes = d.lotes.map(fromLote); C.prov = d.prov.map(fromProv);
    C.cliCom = d.cliCom.map(fromCliCom); C.comp = d.comp.map(fromCompra); C.ventas = d.ventas.map(fromVenta); C.fin = d.fin.map(fromFin);
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('loading-overlay').classList.remove('show','boot');
    document.getElementById('app').classList.add('visible');
    applyRoleMenu();
  }, d);
  const fotoTel = async (nombre, fn) => { await m.evaluate(fn); await m.waitForTimeout(600);
    await m.evaluate(() => document.querySelectorAll('#toast-container > *, .toast').forEach(t => t.remove()));
    await m.screenshot({path:path.join(salida, nombre + '.jpg'), type:'jpeg', quality:88}); console.log('📱', nombre); };
  await fotoTel('30-tel-inventario', async () => { await navigate('inventario'); switchInvTab('productos'); window.scrollTo(0, 330); });
  await fotoTel('31-tel-venta', () => { abrirNuevaVenta(21); const l = _lineasVenta[0]; cambiarLineaVenta(l.id, 'invId', '1'); cambiarLineaVenta(_lineasVenta[0].id, 'cantidad', '4');
    document.querySelector('#venta-lineas [data-cantidad]').value = 4;
    const md = document.querySelector('#modal-venta .modal'); md.scrollTop = document.getElementById('venta-lineas').offsetTop - 150; });
  await m.evaluate(() => document.querySelectorAll('.modal-overlay.open').forEach(x => x.classList.remove('open')));
  await fotoTel('32-tel-salida', () => { openModalSalida(); document.querySelector('#mov-lbl-6 input[type=checkbox]').checked=true; toggleMovItem(6, true); _movItems[6] = 5; document.getElementById('mov-qty-6').value = 5;
    document.getElementById('mov-motivo').value = 'Merma: producto vencido'; _actualizarConteoMov(); });
  await browser.close();
  if(errores.length) console.log('Errores de la página:', [...new Set(errores)].slice(0, 10));
})().catch(e => { console.error(e); process.exit(1); });
