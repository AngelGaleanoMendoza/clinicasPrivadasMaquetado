// Contabilidad de la empresa médica: lotes (FIFO), ventas de contado y al
// crédito con IVA manual, cobros, anulación, estado de resultados, balance que
// cuadra, gráfica, reportes y cómo se ve en teléfono. Supabase está simulado:
// se anota cada escritura. Ejecutar con PLAYWRIGHT_MODULE (y PLAYWRIGHT_CHROMIUM).
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'js/app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'css/styles.css'),'utf8');
const sql=fs.readFileSync(path.join(root,'migracion_contabilidad.sql'),'utf8');
// Las pruebas toman trozos de app.js: esto confirma que el archivo entero se puede cargar.
new (require('node:vm').Script)(source,{filename:'app.js'});

function extraer(name) {
  const start=source.search(new RegExp('^(async )?function '+name+'\\(','m'));
  assert(start>=0,'No se encontró '+name);
  const primeraLinea=source.slice(start,source.indexOf('\n',start));
  let abiertas=0;
  for(const ch of primeraLinea) { if(ch==='{') abiertas++; else if(ch==='}') abiertas--; }
  if(abiertas===0 && primeraLinea.includes('{')) return primeraLinea;
  return source.slice(start,source.indexOf('\n}',start)+2);
}
const bloque=(desde,hasta)=>{const a=source.indexOf(desde);assert(a>=0,desde);const b=source.indexOf(hasta,a);assert(b>a,hasta);return source.slice(a,b);};
const lineaConst=name=>{const m=new RegExp('^(const|let) '+name+' = .*$','m').exec(source);assert(m,'No se encontró '+name);return m[0];};

const preambulo=`
  let currentUser={id:'u1',name:'Ana'}, currentClinicaId=9, currentClinica={id:9,tipo:'empresa_medica'}, currentView='contabilidad';
  window.__toasts=[]; window.__llamadas=[]; window.__pdf=[]; let __id=1000; window.__fallar=null;
  const toast=(m,t='success')=>__toasts.push([t,m]);
  const setLoading=()=>{};
  const _exigeClinica=()=>!!currentClinicaId;
  const _faltaColumna=(e,c)=>String(e?.message||'').includes(c);
  const esEmpresaMedica=(c=currentClinica)=>c?.tipo==='empresa_medica';
  const esClinicaLaboratorio=()=>!esEmpresaMedica();
  const hasPermiso=()=>true;
  const loadAll=async()=>{}; const renderInventario=()=>{};
  let __confirmar=true; const customConfirm=async()=>__confirmar;
  const closeModal=id=>{document.getElementById(id).classList.remove('open');};
  const openModalCompra=()=>{}; const switchInvTab=()=>{};
  const _guiaModulo={modulo:null}; const isSuperAdmin=()=>false; const esVeterinaria=()=>false;
  const VISTAS_CLINICAS=[]; const closeSidebar=()=>{};
  const renderView=v=>{if(v==='contabilidad') renderContabilidad();};
  const getClinicaConfig=()=>({});
  const CATEGORIA_PAGO_PROFESIONAL='pago_profesionales';
  let finTab='balance', finPeriodo='mes';
  ${extraer('navigate')}
  ${extraer('puedeAbrirFarmacia')}
  const pdfAbrir=(titulo,body)=>__pdf.push({titulo,body});
  const descargarDocumento=fn=>fn();
  const formatFecha=f=>f;
  const hoy=()=>'2026-11-14';
  const escAttr=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const fmtC=n=>'C$ '+Number(n||0).toFixed(2);
  const _etiquetaCategoria=id=>id;
  let _movItems={}, _movTipo='salida';
  ${extraer('fechaLocal')}
  ${extraer('_lumiNormal')}
  ${extraer('openModalOverlay')}
  // Supabase simulado. insert().select().single() devuelve la fila con id nuevo;
  // insert().select() devuelve todas las filas insertadas con su id.
  window.__cobrosRpc=null;
  const sb={async rpc(nombre,datos) {
    return __cobrosRpc ? __cobrosRpc(nombre,datos) : {error:{code:'PGRST202'}};
  },from(t){
    const q={t,op:'select',datos:null,filtros:[]};
    const b={insert(d){q.op='insert';q.datos=d;return b;},update(d){q.op='update';q.datos=d;return b;},delete(){q.op='delete';return b;},
      select(){q.sel=true;return b;},single(){q.single=true;return b;},eq(c,v){q.filtros.push([c,v]);return b;},in(c,v){q.filtros.push([c,v]);return b;},
      gte(c,v){q.filtros.push([c,v]);return b;},order(){return b;},limit(){return b;},
      then(ok,ko){__llamadas.push(q);
        const f=__fallar&&__fallar(q);
        if(f) return Promise.resolve({data:null,error:typeof f==='object'?f:{message:f}}).then(ok,ko);
        let data=null;
        if(q.single) data={id:++__id,...(Array.isArray(q.datos)?{}:q.datos)};
        else if(q.sel&&q.op==='insert') data=(Array.isArray(q.datos)?q.datos:[q.datos]).map(d=>({id:++__id,...d}));
        return Promise.resolve({data,error:null}).then(ok,ko);}};
    return b;}};
  const C={inv:[],prov:[],comp:[],mov:[],fin:[],lotes:[],ventas:[],cliCom:[]};
  ${bloque('const fromProv','const fromMov')}
  ${bloque('let _comprasDisponibles','// ════════════════════ CATÁLOGO INVENTARIO')}
  ${extraer('_pctMargen')}
  ${['_calProd','_MESES_LARGOS','_netoMovimientos'].map(lineaConst).join('\n')}
  ${['abrirCalendarioProducto','cambiarAnioCalendario','elegirAnioCalendario','_rangoAniosCalendario','_datosCalendarioProducto','_pintarCalendarioProducto',
    'verDiaCalendario','_htmlDiaCalendario'].map(extraer).join('\n')}
  const abrirKardex=()=>{};
  let invCatFiltro='';
  ${['renderProductos','_invVencStatus'].map(extraer).join('\n')}
  ${extraer('confirmarMovMasivo')}
  ${bloque('const TIPOS_SERVICIO_FACTURA', 'async function anularFactura')}
  ${['_etiquetaRol','_contextoEstablecimiento','_textoEstablecimiento','actualizarIdentidadEstablecimiento',
    '_tituloBalanceFinanzas','puedeVerBalance','getFinDateRange','renderFinanzas','switchFinTab',
    'renderResumenFinanzas','imprimirResumenFinanzas'].map(extraer).join('\n')}
  window.__estado=(o)=>{ for(const k of Object.keys(o.C||{})) C[k]=JSON.parse(JSON.stringify(o.C[k]));
    if('tipo' in o) { currentClinica.tipo=o.tipo; currentUser.key=o.tipo==='empresa_medica'?'admin_empresa':'medico_admin'; }
    if('rol' in o) currentUser.key=o.rol;
    if('confirmar' in o) __confirmar=o.confirmar; if('periodo' in o) contPeriodo=o.periodo; if('tab' in o) contTab=o.tab; if('mov' in o) { _movItems=o.mov; _movTipo='salida'; } };
  Object.assign(window,{C,fromVenta,fromLote,fromCompra,fromCliCom,_asignarLotes,_stockSinLote,_valorInventario,_estadoResultados,_balanceGeneral,_rangoCont,
    abrirNuevaVenta,agregarLineaVenta,cambiarLineaVenta,guardarVenta,_lineasV:()=>_lineasVenta,_ajustarCondicionVenta,_ajustarIvaVenta,
    abrirCobroVenta,guardarCobroVenta,_saldoVenta,_estadoCobroVenta,_diasVencida,_tramoCobro,verVenta,anularVenta,
    abrirNuevaCompra,agregarLineaCompra,cambiarLineaCompra,guardarCompra,anularCompra,_lineasC:()=>_lineasCompra,confirmarMovMasivo,_htmlLotesProducto,
    renderContabilidad,switchContTab,renderVentas,renderPorCobrar,
    imprimirEstadoResultados,imprimirBalanceGeneral,imprimirReporteVentas,imprimirCuentasPorCobrar,imprimirEstadoCuenta,imprimirGananciaProductos,
    imprimirReporteIva,imprimirExistenciasLotes,imprimirVenta,abrirClienteCom,guardarClienteCom});
`;
const lanzar=()=>process.env.PLAYWRIGHT_CHROMIUM
  ? chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM,headless:true})
  : chromium.launch({channel:'msedge',headless:true});
const abrir=async p=>{
  await p.route('**/*',r=>{const u=r.request().url();
    if(u.startsWith('http://localhost/css/calendario.css')) return r.fulfill({contentType:'text/css',path:path.join(root,'css/calendario.css')});
    if(u.startsWith('http://localhost/css/styles.css')) return r.fulfill({contentType:'text/css',body:css});
    if(u==='http://localhost/') return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
    return r.abort();});
  await p.goto('http://localhost/');
  await p.addScriptTag({path:path.join(root,'js/calendario.js')});
  await p.addScriptTag({content:preambulo});
  await p.evaluate(()=>{
    document.getElementById('app').classList.add('visible');
    document.querySelectorAll('.loading-overlay,#login-screen').forEach(e=>e.style.display='none');
    document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
    document.getElementById('view-contabilidad').classList.add('active');
  });
};

// Guantes: 30 cajas. 5 sin lote (existencia anterior, a C$ 6), lote L-A con 10
// a C$ 5 (octubre) y lote L-B con 15 a C$ 7 (noviembre).
const INV=[{id:1,nombre:'Guantes de nitrilo M',unidad:'caja',stock:30,stockMin:5,costo:6,precio:10,categoria:'material'},
           {id:2,nombre:'Jeringas 5 ml',unidad:'unidad',stock:0,stockMin:0,costo:null,precio:3,categoria:'material'}];
const LOTES=[{id:11,invId:1,proveedorId:7,compraId:50,lote:'L-A',fecha:'2026-10-01',inicial:10,disponible:10,costo:5},
             {id:12,invId:1,proveedorId:7,compraId:51,lote:'L-B',fecha:'2026-11-01',inicial:15,disponible:15,costo:7}];
const PROV=[{id:7,nombre:'Proveedor A',activo:true}];
const CLIENTES=[{id:21,nombre:'Clínica Norte',identificacion:'J031',contacto:'Luis',telefono:'8888 1111',email:'',direccion:'Managua',diasCredito:45,notas:'',activo:true}];
const de=(ll,t,op)=>ll.filter(q=>q.t===t&&q.op===op);

(async()=>{
  const browser=await lanzar();
  try {
    const page=await browser.newPage();
    await abrir(page);

    // La cuenta administrativa, la empresa y las especialidades usan sus
    // propios términos. El usuario sin permiso de reparto sigue viendo caja bruta.
    for(const [tipo,rol,entidad,verBalance] of [
      ['empresa_medica','admin_empresa','empresa',true],
      ['clinica','medico_admin','clínica',true],
      ['optica','medico_admin','óptica',true],
      ['farmacia','medico_admin','farmacia',true],
      ['clinica','optometrista','óptica',false],
      ['clinica','admin','clínica',false],
      ['dental','medico_admin','clínica dental',true]
    ]) {
      const datos=await page.evaluate(async({tipo,rol})=>{
        __estado({tipo,rol,C:{fin:[{tipo:'ingreso',monto:500,descripcion:'Venta de productos',fecha:getFinDateRange().to},{tipo:'egreso',monto:115,descripcion:'Pago a proveedor',fecha:getFinDateRange().to}],fact:[],factItems:[],reparto:[]}});
        actualizarIdentidadEstablecimiento();
        finTab='resumen'; await navigate('finanzas'); __pdf.length=0; imprimirResumenFinanzas();
        const resumen={texto:document.getElementById('fin-stats').textContent,pdf:__pdf.at(-1).body};
        if(puedeVerBalance()) {renderBalanceFinanzas();imprimirBalanceReparto();}
        return {resumen,balance:document.getElementById('fin-balance').textContent,pdfBalance:__pdf.at(-1).body,
          ingreso:_textoEstablecimiento('Ingresos de la clínica'), permiso:puedeVerBalance()};
      },{tipo,rol});
      assert.equal(datos.ingreso,'Ingresos de la '+entidad);
      assert.equal(datos.permiso,verBalance,'Las etiquetas no conceden acceso al reparto');
      assert.match(datos.resumen.texto,/C\$ 500\.00[\s\S]*C\$ 385\.00/,'Mismos importes después del cambio de etiquetas');
      if(verBalance) {
        for(const texto of [datos.resumen.texto,datos.resumen.pdf,datos.balance,datos.pdfBalance]) {
          assert(texto.includes('Ingresos de la '+entidad));
          if(entidad==='empresa'||entidad==='óptica'||entidad==='farmacia') assert(!/clínica/i.test(texto),'Sin términos clínicos en '+entidad);
        }
      } else assert.match(datos.resumen.texto,/Entradas del período/);
      for(const width of [360,390,430,1280]) for(const dark of [false,true]) {
        await page.setViewportSize({width,height:900});
        await page.evaluate(dark=>{document.body.classList.toggle('dark',dark);document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));document.getElementById('view-finanzas').classList.add('active');},dark);
        const fuera=await page.locator('#fin-stats').evaluate(el=>[...el.querySelectorAll('h3,p')].filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+1||r.left<0;}).map(e=>e.textContent));
        assert.deepEqual(fuera,[],`${rol} ${tipo} ${width}px ${dark?'oscuro':'claro'}: etiquetas sin desbordes`);
        if(width===360||width===1280) await page.screenshot({path:path.join(process.env.TEMP||'/tmp',`roles-${tipo}-${rol}-${width}-${dark?'oscuro':'claro'}.png`),fullPage:true,animations:'disabled'});
      }
    }
    console.log('OK: ingresos, gastos, roles e impresos por empresa/óptica/farmacia/clínica; mismos importes y permisos, móvil y escritorio en ambos temas.');

    // Finanzas solo cambia su nombre en la empresa; Contabilidad conserva el
    // balance de activos/pasivos. Se pulsa el botón con navigate() real.
    for(const tipo of ['empresa_medica','clinica']) {
      const titulo=tipo==='empresa_medica'?'Flujo de caja':'Balance general';
      await page.evaluate(tipo=>{
        __estado({tipo,C:{fin:[],fact:[],factItems:[],reparto:[]}});
        finTab='balance'; navigate('finanzas');
      },tipo);
      assert.equal(await page.locator('#tab-fin-balance').textContent(),tipo==='empresa_medica'?'⚖️ Flujo de caja':'⚖️ Balance');
      assert.equal(await page.locator('#fin-balance .doc-header h3').textContent(),'⚖️ '+titulo);
      assert.equal(await page.locator('.balance-enlace-contable').count(),tipo==='empresa_medica'?1:0);
      const impresos=await page.evaluate(()=>{
        __pdf.length=0; imprimirBalanceReparto(); imprimirResumenFinanzas();
        renderResumenFinanzas(); return {pdf:__pdf,tarjeta:document.querySelector('#fin-stats').textContent};
      });
      assert.match(impresos.tarjeta,new RegExp(titulo));
      assert.match(impresos.pdf[0].body,new RegExp(titulo));
      assert.match(impresos.pdf[1].body,new RegExp(titulo));
      if(tipo==='empresa_medica') assert.match(impresos.pdf[0].titulo,/^Flujo de caja — /);
      else assert.match(impresos.pdf[0].titulo,/^Balance de servicios — /);
      for(const width of [360,390,430,1280]) for(const dark of [false,true]) {
        await page.setViewportSize({width,height:900});
        await page.evaluate(dark=>document.body.classList.toggle('dark',dark),dark);
        const fuera=await page.locator('#fin-panel-balance').evaluate(el=>{
          return [...el.querySelectorAll('.doc-header h3,.doc-acciones .btn,.balance-enlace-contable,.balance-enlace-contable p,.balance-enlace-contable .btn')]
            .filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left<0||r.right>innerWidth+1);}).map(e=>e.outerHTML);
        });
        assert.deepEqual(fuera,[],`${tipo} ${width}px ${dark?'oscuro':'claro'} sin desbordes`);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Sin scroll horizontal');
        await page.evaluate(()=>window.scrollTo(0,0));
        await page.screenshot({path:path.join(process.env.TEMP||'/tmp',`flujo-${tipo}-${width}-${dark?'oscuro':'claro'}.png`),fullPage:true,animations:'disabled'});
      }
      if(tipo==='empresa_medica') {
        assert.match(await page.locator('.balance-enlace-contable p').textContent(),/^El balance general contable está en Contabilidad → Balance$/);
        await page.locator('.balance-enlace-contable button').click();
        await page.waitForSelector('#cont-panel-balance',{state:'visible'});
        assert.equal(await page.evaluate(()=>currentView),'contabilidad');
        assert.equal(await page.evaluate(()=>contTab),'balance');
        assert.equal(await page.locator('#cont-panel-balance h3').first().textContent(),'⚖️ Balance general');
      }
    }
    await page.evaluate(()=>{__estado({tipo:'empresa_medica'});document.body.classList.remove('dark');});
    console.log('OK: Flujo de caja solo en empresa, clínica intacta, tarjetas, PDF y navegación al balance contable; claro/oscuro a 360–430 y 1280 px.');

    // ── Migración: tablas con RLS, en rls_setup, auditoría y respaldo ──
    for(const t of ['clientes_comerciales','inventario_lotes','ventas','venta_items','venta_cobros']) {
      assert.match(sql,new RegExp(`ALTER TABLE public\\.${t}\\s+ENABLE ROW LEVEL SECURITY`),`${t} sin RLS`);
      assert.match(sql,new RegExp(`CREATE POLICY "${t}_clinica"`),`${t} sin política`);
    }
    assert.match(sql,/ADD COLUMN IF NOT EXISTS lote\s+TEXT/);
    assert.doesNotMatch(sql,/vencimiento\s+DATE[^\n]*inventario_lotes|fecha_vencimiento/,'Los lotes no llevan vencimiento por ahora');
    assert.match(fs.readFileSync(path.join(root,'rls_setup.sql'),'utf8'),/'clientes_comerciales','inventario_lotes','ventas','venta_items','venta_cobros'/);
    assert.match(fs.readFileSync(path.join(root,'audit_migraciones.sql'),'utf8'),/contabilidad/);
    assert.match(source,/\{tabla:'ventas', opcional:true, select:'\*,venta_items\(\*\),venta_cobros\(\*\)'\}/,'Las ventas van en el respaldo');
    assert.match(source,/\{tabla:'inventario_lotes', opcional:true\}/);
    assert.match(source,/lotesInventario:t\.inventario_lotes\|\|\[\], clientesComerciales:t\.clientes_comerciales\|\|\[\], ventas:t\.ventas\|\|\[\]/);
    assert.match(extraer('navigate'),/\['contabilidad','libro-contable'\]\.includes\(view\) && !hasPermiso\('contabilidad'\)/,'Ambas vistas requieren permiso de Contabilidad');
    assert.doesNotMatch(extraer('navigate'),/Contabilidad es el módulo de las empresas médicas/,'Una clínica con el permiso también entra');

    // ── Lotes: primero lo más antiguo ──
    const fifo=await page.evaluate(({INV,LOTES})=>{
      __estado({C:{inv:INV,lotes:LOTES}});
      const usado=new Map();
      return {
        auto:_asignarLotes(1,18), corto:_asignarLotes(1,40).falta, elegido:_asignarLotes(1,20,12),
        compartido:[_asignarLotes(1,8,null,usado).partes.map(x=>[x.lote,x.cantidad]),_asignarLotes(1,8,null,usado).partes.map(x=>[x.lote,x.cantidad])],
        sinLote:_stockSinLote(C.inv[0]), valor:_valorInventario(),
      };
    },{INV,LOTES});
    assert.deepEqual(fifo.auto,{partes:[{loteId:null,lote:'',cantidad:5,costo:6},{loteId:11,lote:'L-A',cantidad:10,costo:5},{loteId:12,lote:'L-B',cantidad:3,costo:7}],falta:0},
      'Sale primero lo que no tiene lote, después L-A y lo que falta de L-B');
    assert.equal(fifo.corto,10);
    assert.deepEqual(fifo.elegido,{partes:[{loteId:12,lote:'L-B',cantidad:15,costo:7}],falta:5},'Con un lote elegido no se toma de otro');
    assert.deepEqual(fifo.compartido,[[['',5],['L-A',3]],[['L-A',7],['L-B',1]]],'Dos líneas no cuentan dos veces el mismo lote');
    assert.equal(fifo.sinLote,5);
    assert.deepEqual(fifo.valor,{total:185,lotes:155,sinLote:30});

    const retroactiva=await page.evaluate(async({INV,LOTES})=>{
      const lotes=LOTES.map(l=>l.id===12 ? {...l,fecha:'2026-11-08'} : l);
      __estado({C:{inv:INV,lotes,mov:[
        {invId:1,tipo:'entrada',cantidad:15,fecha:'2026-11-08'},
        {invId:1,tipo:'entrada',cantidad:5,fecha:'2026-11-05'}
      ],ventas:[],cliCom:[]}});
      abrirNuevaVenta();
      document.getElementById('venta-fecha').value='2026-11-01';
      const id=_lineasV()[0].id;
      cambiarLineaVenta(id,'invId','1');
      const opciones=[...document.querySelectorAll('#venta-lineas .compra-campo-lote option')].map(o=>o.value);
      // 11 cajas el día 1: ese día solo estaba L-A (10). Con la existencia de hoy sí alcanza: venta atrasada.
      cambiarLineaVenta(id,'cantidad','11');
      const ui={aviso:!document.getElementById('venta-atrasada').hidden,info:document.getElementById('venta-info-'+id).textContent,
        ganancia:document.getElementById('venta-ganancia').textContent};
      __confirmar=false; __llamadas.length=0; await guardarVenta();
      const cancelada=__llamadas.filter(q=>q.op!=='select').length;
      __confirmar=true; __llamadas.length=0; await guardarVenta();
      const atrasada={notas:__llamadas.find(q=>q.t==='ventas'&&q.op==='insert')?.datos.notas,
        items:__llamadas.find(q=>q.t==='venta_items'&&q.op==='insert')?.datos.map(i=>[i.lote_id,i.cantidad,i.costo_unitario]),
        fecha:__llamadas.find(q=>q.t==='inventario_movimientos'&&q.op==='insert')?.datos.fecha,toast:__toasts.at(-1)};
      // Ni con la existencia de hoy alcanza: no se registra.
      __estado({C:{inv:INV,lotes,mov:[{invId:1,tipo:'entrada',cantidad:15,fecha:'2026-11-08'},{invId:1,tipo:'entrada',cantidad:5,fecha:'2026-11-05'}]}});
      abrirNuevaVenta(); document.getElementById('venta-fecha').value='2026-11-01';
      const id2=_lineasV()[0].id; cambiarLineaVenta(id2,'invId','1'); cambiarLineaVenta(id2,'cantidad','40');
      __llamadas.length=0; await guardarVenta();
      const error=__toasts.at(-1)[1],escrituras=__llamadas.length;
      cambiarLineaVenta(id2,'cantidad','10');
      __llamadas.length=0; await guardarVenta();
      const resultado={opciones,ui,cancelada,atrasada,error,escrituras,detalle:__llamadas.find(q=>q.t==='venta_items'&&q.op==='insert')?.datos,
        notasAlDia:__llamadas.find(q=>q.t==='ventas'&&q.op==='insert')?.datos.notas,fechaCobro:__llamadas.find(q=>q.t==='venta_cobros')?.datos.fecha};
      __estado({C:{mov:[]}});
      return resultado;
    },{INV,LOTES});
    assert.deepEqual(retroactiva.opciones,['','11'],'El lote comprado el 8 no aparece el día 1');
    assert.equal(retroactiva.ui.aviso,true,'Se avisa que es una venta atrasada');
    assert.match(retroactiva.ui.info,/Al 2026-11-01 había 10 caja; se toma la existencia actual \(30 hoy\)/);
    assert.equal(retroactiva.ui.ganancia,'C$ 50.00','11 × 10 − (5 × 6 + 6 × 5)');
    assert.equal(retroactiva.cancelada,0,'Si no se confirma, no se escribe nada');
    assert.match(retroactiva.atrasada.notas,/Venta atrasada: tomó existencias que entraron después de su fecha\./);
    assert.deepEqual(retroactiva.atrasada.items,[[null,5,6],[11,6,5]],'Toma la existencia actual: primero la que no tiene lote');
    assert.equal(retroactiva.atrasada.fecha,'2026-11-01','La venta conserva su fecha');
    assert.equal(retroactiva.atrasada.toast[0],'success');
    assert.equal(retroactiva.escrituras,0,'Sin existencia ni hoy, la venta carece de efectos');
    assert.match(retroactiva.error,/ni con la existencia de hoy\. Faltan 10 caja/);
    assert.deepEqual(retroactiva.detalle.map(i=>[i.lote_id,i.cantidad,i.costo_unitario]),[[11,10,5]]);
    assert.equal(retroactiva.notasAlDia,null,'Una venta con existencias al día no se marca');
    assert.equal(retroactiva.fechaCobro,'2026-11-01');

    const costosApertura=await page.evaluate(async({INV,LOTES})=>{
      __estado({C:{inv:INV,lotes:LOTES,ventas:[],cliCom:[]}});
      C.inv[0].costo=null;
      abrirNuevaVenta();
      const id=_lineasV()[0].id;
      cambiarLineaVenta(id,'invId','1');
      cambiarLineaVenta(id,'cantidad','1');
      __llamadas.length=0; await guardarVenta();
      const pendiente={aviso:__toasts.at(-1)[1],consultas:__llamadas.length,
        ganancia:document.getElementById('venta-ganancia').textContent,info:document.getElementById('venta-info-'+id).textContent};
      cambiarLineaVenta(id,'loteId','11');
      const valorado=document.getElementById('venta-ganancia').textContent;
      C.inv[0].costo=0;
      cambiarLineaVenta(id,'loteId','');
      const gananciaCero=document.getElementById('venta-ganancia').textContent;
      __llamadas.length=0; await guardarVenta();
      return {pendiente,valorado,gananciaCero,guardado:__llamadas.find(q=>q.t==='venta_items'&&q.op==='insert')?.datos[0].costo_unitario};
    },{INV,LOTES});
    assert.equal(costosApertura.pendiente.consultas,0);
    assert.match(costosApertura.pendiente.aviso,/Falta el costo de Guantes/);
    assert.match(costosApertura.pendiente.info,/costo pendiente/);
    assert.equal(costosApertura.pendiente.ganancia,'Pendiente');
    assert.deepEqual([costosApertura.valorado,costosApertura.gananciaCero,costosApertura.guardado],['C$ 5.00','C$ 10.00',0]);

    // ── Venta de contado, sin IVA ──
    const contado=await page.evaluate(async({INV,LOTES})=>{
      localStorage.clear();
      __estado({C:{inv:INV,lotes:LOTES,ventas:[],cliCom:[]}});
      abrirNuevaVenta();
      const l=_lineasV()[0];
      cambiarLineaVenta(l.id,'invId','1');
      const precio=_lineasV()[0].precio;
      cambiarLineaVenta(_lineasV()[0].id,'cantidad','18');
      const buscador=document.querySelector('#venta-lineas .prod-buscador-campo');
      _abrirBuscadorProducto(buscador);
      const ui={numero:document.getElementById('venta-numero').value,total:document.getElementById('venta-total').textContent,
        ganancia:document.getElementById('venta-ganancia').textContent,info:document.querySelector('.compra-linea-margen').textContent,
        ivaOculto:document.getElementById('venta-iva-linea').hidden,lotes:[...document.querySelectorAll('.compra-campo-lote option')].map(o=>o.textContent),
        producto:buscador.value,
        sinStock:document.querySelector('#venta-lineas .prod-buscador-op[data-id="2"]').getAttribute('aria-disabled')==='true'};
      document.getElementById('venta-buscador-lista-'+_lineasV()[0].id).hidden=true;
      // A crédito sin cliente no se puede
      document.getElementById('venta-condicion').value='credito'; _ajustarCondicionVenta(true);
      __llamadas.length=0; await guardarVenta();
      const sinCliente={toast:__toasts.at(-1),llamadas:__llamadas.length};
      document.getElementById('venta-condicion').value='contado'; _ajustarCondicionVenta();
      // Más de lo que hay tampoco
      cambiarLineaVenta(_lineasV()[0].id,'cantidad','40');
      const falta=document.querySelector('.compra-linea-margen').textContent;
      __llamadas.length=0; await guardarVenta();
      const sinStock={toast:__toasts.at(-1),llamadas:__llamadas.length};
      cambiarLineaVenta(_lineasV()[0].id,'cantidad','18');
      __llamadas.length=0; await guardarVenta();
      return {precio,ui,sinCliente,falta,sinStock,llamadas:JSON.parse(JSON.stringify(__llamadas)),toast:__toasts.at(-1),lotes:C.lotes.map(x=>x.disponible)};
    },{INV,LOTES});
    assert.equal(contado.precio,10,'Se propone el precio de venta del producto');
    assert.equal(contado.ui.numero,'V-000001');
    assert.equal(contado.ui.total,'C$ 180.00');
    assert.equal(contado.ui.ganancia,'C$ 79.00','180 − (5×6 + 10×5 + 3×7)');
    assert.match(contado.ui.info,/^Disponible 30 caja · costo C\$ 5\.61 · margen 43[.,]9 % · sale de sin lote \(5\), L-A \(10\), L-B \(3\)$/);
    assert.equal(contado.ui.ivaOculto,true,'El IVA no se cobra si no se marca');
    assert.deepEqual(contado.ui.lotes,['Automático (más antiguo)','L-A · 10 disp.','L-B · 15 disp.']);
    assert.equal(contado.ui.sinStock,true,'Un producto sin stock no se puede elegir');
    assert.equal(contado.ui.producto,'Guantes de nitrilo M','El buscador muestra el producto elegido');
    assert.deepEqual([contado.sinCliente.toast[0],contado.sinCliente.llamadas],['error',0]);
    assert.match(contado.sinCliente.toast[1],/al crédito necesita un cliente/);
    assert.match(contado.falta,/Solo hay 30 caja disponibles/);
    assert.deepEqual([contado.sinStock.toast[0],contado.sinStock.llamadas],['error',0]);
    assert.match(contado.sinStock.toast[1],/Faltan 10 caja/);
    const ll=contado.llamadas;
    const cab=de(ll,'ventas','insert')[0].datos;
    assert.deepEqual([cab.numero,cab.cliente_id,cab.subtotal,cab.iva,cab.total,cab.condicion,cab.vencimiento,cab.estado],['V-000001',null,180,0,180,'contado',null,'registrada']);
    const items=de(ll,'venta_items','insert')[0].datos.map(i=>[i.lote_id,i.lote,i.cantidad,i.costo_unitario,i.precio_unitario,i.subtotal]);
    assert.deepEqual(items,[[null,null,5,6,10,50],[11,'L-A',10,5,10,100],[12,'L-B',3,7,10,30]],'Cada parte de la venta lleva el costo de su lote');
    assert.deepEqual(de(ll,'inventario_lotes','update').map(q=>[q.filtros[0][1],q.datos.cantidad_disponible]),[[11,0],[12,12]]);
    assert.deepEqual(contado.lotes,[0,12]);
    assert.deepEqual(de(ll,'inventario','update').map(q=>q.datos),[{stock_actual:12}]);
    const mov=de(ll,'inventario_movimientos','insert')[0].datos;
    assert.deepEqual([mov.tipo,mov.cantidad,mov.motivo],['salida',18,'Venta V-000001 · Venta de mostrador']);
    const cobro=de(ll,'venta_cobros','insert')[0].datos;
    assert.deepEqual([cobro.monto,cobro.metodo_pago],[180,'efectivo'],'De contado nace cobrada');
    const ingreso=de(ll,'finanzas','insert')[0].datos;
    assert.deepEqual([ingreso.tipo,ingreso.categoria,ingreso.monto,ingreso.descripcion],['ingreso','ventas',180,'Cobro venta V-000001 · Venta de mostrador'],'Finanzas se alimenta sola');
    assert.match(ingreso.referencia,/^VENTA-\d+$/);
    assert(de(ll,'venta_cobros','update').some(q=>q.datos.finanzas_id),'El cobro recuerda su ingreso');
    assert.equal(contado.toast[0],'success');

    // ── Al crédito, con IVA en todos los productos y tasa editable ──
    const credito=await page.evaluate(async({INV,LOTES,CLIENTES})=>{
      __estado({C:{inv:INV,lotes:LOTES,ventas:[],cliCom:CLIENTES}});
      abrirNuevaVenta();
      document.getElementById('venta-cliente').value='21';
      document.getElementById('venta-condicion').value='credito'; _ajustarCondicionVenta(true);
      document.getElementById('venta-con-iva').checked=true; document.getElementById('venta-iva-pct').value='13'; _ajustarIvaVenta();
      cambiarLineaVenta(_lineasV()[0].id,'invId','1'); cambiarLineaVenta(_lineasV()[0].id,'cantidad','2');
      const visto=id=>getComputedStyle(document.getElementById(id)).display!=='none';
      const ui={vence:document.getElementById('venta-vencimiento').value,metodoOculto:!visto('venta-metodo-wrap'),
        iva:document.getElementById('venta-iva').textContent,lbl:document.getElementById('venta-iva-lbl').textContent,total:document.getElementById('venta-total').textContent};
      __llamadas.length=0; await guardarVenta();
      const r={ui,llamadas:JSON.parse(JSON.stringify(__llamadas)),toast:__toasts.at(-1)[1]};
      abrirNuevaVenta();
      r.recuerda={con:document.getElementById('venta-con-iva').checked,pct:document.getElementById('venta-iva-pct').value,visible:!document.getElementById('venta-iva-pct-wrap').hidden};
      return r;
    },{INV,LOTES,CLIENTES});
    assert.deepEqual(credito.ui,{vence:'2026-12-29',metodoOculto:true,iva:'C$ 2.60',lbl:'IVA (13 %)',total:'C$ 22.60'},'45 días de crédito del cliente; IVA al 13 % escrito a mano');
    const cabC=de(credito.llamadas,'ventas','insert')[0].datos;
    assert.deepEqual([cabC.cliente_id,cabC.condicion,cabC.vencimiento,cabC.subtotal,cabC.iva_pct,cabC.iva,cabC.total],[21,'credito','2026-12-29',20,13,2.6,22.6]);
    assert.equal(credito.llamadas.filter(q=>q.t==='venta_cobros'||q.t==='finanzas').length,0,'Al crédito no hay cobro ni ingreso hasta que pague');
    assert.equal(de(credito.llamadas,'inventario','update').length,1,'El stock sale aunque no se haya cobrado');
    assert.match(credito.toast,/queda por cobrar/);
    assert.deepEqual(credito.recuerda,{con:true,pct:'13',visible:true},'La próxima venta propone el mismo IVA');

    // Mezcla de productos gravados y exentos en una venta cuyo primer producto sale de tres lotes.
    const mixta=await page.evaluate(async({INV,LOTES})=>{
      __estado({C:{inv:[INV[0],{...INV[1],stock:4,costo:0.1}],lotes:LOTES,ventas:[],cliCom:[]}});
      abrirNuevaVenta();
      document.getElementById('venta-iva-manual').click();
      const modoManual=document.getElementById('venta-iva-manual').checked&&!document.getElementById('venta-con-iva').checked;
      document.getElementById('venta-iva-pct').value='15';
      const primera=_lineasV()[0].id;
      cambiarLineaVenta(primera,'invId','1');
      cambiarLineaVenta(primera,'cantidad','18');
      cambiarLineaVenta(primera,'precio','0.05');
      agregarLineaVenta();
      const segunda=_lineasV()[1].id;
      cambiarLineaVenta(segunda,'invId','2');
      cambiarLineaVenta(segunda,'cantidad','2');
      cambiarLineaVenta(segunda,'precio','0.33');
      const clasificar=(numero,tipo)=>{
        const control=document.querySelector('#venta-lineas select[aria-label="IVA del producto '+numero+'"]');
        control.value=tipo;
        control.dispatchEvent(new Event('change'));
      };
      clasificar(1,'gravado');
      __llamadas.length=0; await guardarVenta();
      const pendiente={escrituras:__llamadas.length,aviso:__toasts.at(-1)[1],
        importe:document.getElementById('venta-base-pendiente').textContent};
      clasificar(2,'exento');
      window.__fallar=q=>q.t==='venta_items'&&q.op==='select'?{code:'42703',message:'column venta_items.iva_pct does not exist'}:null;
      __llamadas.length=0; await guardarVenta();
      const sinMigracion={escrituras:__llamadas.filter(q=>q.op!=='select').length,aviso:__toasts.at(-1)[1]};
      window.__fallar=null;
      const totales=['base-gravada','base-exenta','subtotal','iva','total'].map(id=>document.getElementById('venta-'+id).textContent);
      __llamadas.length=0; await guardarVenta();
      const cabecera=__llamadas.find(q=>q.t==='ventas'&&q.op==='insert').datos;
      const items=__llamadas.find(q=>q.t==='venta_items'&&q.op==='insert').datos;
      const cobro=__llamadas.find(q=>q.t==='venta_cobros'&&q.op==='insert').datos;
      __estado({C:{ventas:[fromVenta({...cabecera,id:1,venta_items:items})]}});
      verVenta(1);
      const detalle=document.getElementById('venta-detalle-cuerpo').textContent;
      imprimirVenta(1);
      localStorage.removeItem('lumea_iva_venta_9');
      return {modoManual,pendiente,sinMigracion,totales,cabecera,items,cobro,detalle,pdf:__pdf.at(-1).body};
    },{INV,LOTES});
    assert.equal(mixta.modoManual,true,'La selección manual desmarca todos los productos');
    assert.deepEqual(mixta.pendiente,{escrituras:0,aviso:'Elige Con IVA o Exento de IVA en la línea 2.',importe:'C$ 0.66'});
    assert.equal(mixta.sinMigracion.escrituras,0);
    assert.match(mixta.sinMigracion.aviso,/migracion_iva_productos.sql/);
    assert.deepEqual(mixta.totales,['C$ 0.90','C$ 0.66','C$ 1.56','C$ 0.14','C$ 1.70']);
    assert.deepEqual([mixta.cabecera.subtotal,mixta.cabecera.iva_pct,mixta.cabecera.iva,mixta.cabecera.total],[1.56,15,0.14,1.7]);
    assert.deepEqual(mixta.items.map(i=>[i.lote_id,i.subtotal,i.iva_pct]),[[null,.25,15],[11,.50,15],[12,.15,15],[null,.66,0]]);
    assert.equal(mixta.items.reduce((total,i)=>total+Math.round(i.iva*100),0),14,'La suma del IVA de las partes coincide al centavo');
    assert.equal(mixta.items.at(-1).iva,0);
    assert.equal(mixta.cobro.monto,1.7);
    for(const vista of [mixta.detalle,mixta.pdf]) {
      assert.match(vista,/Subtotal gravado sin IVA/);
      assert.match(vista,/Subtotal exento/);
      assert.match(vista,/Total gravado con IVA/);
      assert.match(vista,/Exento/);
      assert.match(vista,/C\$ 1\.70/);
    }

    // ── Número repetido (dos personas a la vez): se toma el siguiente ──
    const numero=await page.evaluate(async({INV,LOTES})=>{
      __estado({C:{inv:INV,lotes:LOTES,cliCom:[],ventas:[fromVenta({id:1,numero:'V-000003',fecha:'2026-11-01',total:1,subtotal:1,estado:'registrada',venta_items:[],venta_cobros:[{id:1,fecha:'2026-11-01',monto:1}]})]}});
      abrirNuevaVenta(); cambiarLineaVenta(_lineasV()[0].id,'invId','1');
      window.__fallar=q=>q.t==='ventas'&&q.op==='insert'&&q.datos.numero==='V-000004'?{code:'23505',message:'duplicate key value violates unique constraint "idx_ventas_numero"'}:null;
      __llamadas.length=0; await guardarVenta(); window.__fallar=null;
      return {numeros:de(__llamadas,'ventas','insert').map(q=>q.datos.numero),toast:__toasts.at(-1)};
      function de(ll,t,op){return ll.filter(q=>q.t===t&&q.op===op);}
    },{INV,LOTES});
    assert.deepEqual(numero.numeros,['V-000004','V-000005']);
    assert.equal(numero.toast[0],'success');

    // ── Cobros: parcial, de más y estados de cuentas por cobrar ──
    const VENTA_CRED={id:300,cliente_id:21,numero:'V-000010',fecha:'2026-10-01',subtotal:100,iva_pct:15,iva:15,total:115,condicion:'credito',vencimiento:'2026-10-31',estado:'registrada',
      venta_items:[{id:1,inventario_id:1,lote_id:11,lote:'L-A',descripcion:'Guantes de nitrilo M',cantidad:10,precio_unitario:10,costo_unitario:5,subtotal:100}],venta_cobros:[]};
    const cobros=await page.evaluate(async({VENTA_CRED,CLIENTES})=>{
      const v=fromVenta(VENTA_CRED);
      __estado({C:{cliCom:CLIENTES,ventas:[v]}});
      const r={estado:_estadoCobroVenta(v),saldo:_saldoVenta(v),dias:_diasVencida(v),tramo:_tramoCobro(v)};
      abrirCobroVenta(300);
      r.propuesto=document.getElementById('cobro-venta-monto').value;
      document.getElementById('cobro-venta-monto').value='200'; __llamadas.length=0; await guardarCobroVenta();
      r.deMas={toast:__toasts.at(-1)[0],llamadas:__llamadas.length};
      abrirCobroVenta(300); document.getElementById('cobro-venta-fecha').value='2026-09-01'; await guardarCobroVenta();
      r.antes=__toasts.at(-1)[0];
      abrirCobroVenta(300); document.getElementById('cobro-venta-monto').value='50'; document.getElementById('cobro-venta-metodo').value='transferencia';
      document.getElementById('cobro-venta-referencia').value='TR-1'; __llamadas.length=0; await guardarCobroVenta();
      r.llamadas=JSON.parse(JSON.stringify(__llamadas)); r.toast=__toasts.at(-1);
      const mk=o=>fromVenta({...VENTA_CRED,...o});
      r.estados=[_estadoCobroVenta(mk({vencimiento:'2026-12-31',venta_cobros:[{id:1,fecha:'2026-11-14',monto:50}]})),
        _estadoCobroVenta(mk({venta_cobros:[{id:1,fecha:'2026-11-14',monto:50},{id:2,fecha:'2026-11-15',monto:65}]})),
        _saldoVenta(mk({estado:'anulada'})),
        _estadoCobroVenta(mk({condicion:'contado',vencimiento:null,fecha:'2026-11-14'})),
        _estadoCobroVenta(mk({condicion:'contado',vencimiento:null,fecha:'2026-11-10'})),
        _tramoCobro(mk({vencimiento:'2026-08-01'}))];
      return r;
    },{VENTA_CRED,CLIENTES});
    assert.deepEqual([cobros.estado,cobros.saldo,cobros.dias,cobros.tramo,cobros.propuesto],['vencida',115,14,'d30','115']);
    assert.deepEqual(cobros.deMas,{toast:'error',llamadas:0},'No se cobra más de lo que se debe');
    assert.equal(cobros.antes,'error','Un cobro no puede ser antes de la venta');
    const cc=de(cobros.llamadas,'venta_cobros','insert')[0].datos;
    assert.deepEqual([cc.venta_id,cc.monto,cc.metodo_pago,cc.referencia],[300,50,'transferencia','TR-1']);
    const ing=de(cobros.llamadas,'finanzas','insert')[0].datos;
    assert.deepEqual([ing.tipo,ing.categoria,ing.monto],['ingreso','ventas',50],'Cada cobro es un ingreso en Finanzas');
    assert.match(cobros.toast[1],/falta C\$ 65\.00/);
    assert.deepEqual(cobros.estados,['parcial','cobrada',0,'por_cobrar','vencida','mas90'],'Contado sin cobro vence el mismo día');

    // ── Anular una venta: vuelve a sus lotes y se borran sus ingresos ──
    const anular=await page.evaluate(async({VENTA_CRED,INV,LOTES})=>{
      const v=fromVenta({...VENTA_CRED,venta_items:[...VENTA_CRED.venta_items,{id:2,inventario_id:1,lote_id:null,lote:null,descripcion:'Guantes de nitrilo M',cantidad:2,precio_unitario:10,costo_unitario:6,subtotal:20}],
        venta_cobros:[{id:1,fecha:'2026-11-01',monto:30,finanzas_id:777},{id:2,fecha:'2026-11-02',monto:20,finanzas_id:778}]});
      __estado({confirmar:true,C:{inv:[{...INV[0],stock:20}],lotes:[{...LOTES[0],disponible:0}],ventas:[v]}});
      verVenta(300);
      const detalle={filas:document.querySelectorAll('#venta-detalle-cuerpo tbody tr').length,botones:[...document.querySelectorAll('#venta-detalle-acciones .btn')].map(b=>b.textContent),
        ganancia:document.querySelector('.venta-ganancia-det').textContent};
      __llamadas.length=0; await anularVenta(300);
      return {detalle,llamadas:JSON.parse(JSON.stringify(__llamadas))};
    },{VENTA_CRED,INV,LOTES});
    assert.deepEqual(anular.detalle.botones,['Cerrar','🖨️ Imprimir','✏️ Editar','❌ Anular','💵 Registrar cobro']);
    assert.equal(anular.detalle.filas,2);
    assert.match(anular.detalle.ganancia,/Costo de lo vendido C\$ 62\.00 · ganancia C\$ 38\.00 \(38 %\)/);
    assert.deepEqual(de(anular.llamadas,'inventario_lotes','update').map(q=>[q.filtros[0][1],q.datos.cantidad_disponible]),[[11,10]],'Las 10 vuelven a L-A');
    assert.deepEqual(de(anular.llamadas,'inventario','update').map(q=>q.datos),[{stock_actual:32}]);
    const movA=de(anular.llamadas,'inventario_movimientos','insert')[0].datos;
    assert.deepEqual([movA.tipo,movA.cantidad,movA.motivo],['entrada',12,'Anulación de venta V-000010']);
    assert.deepEqual(de(anular.llamadas,'finanzas','delete').map(q=>q.filtros[0][1]),[777,778]);
    assert(anular.llamadas.some(q=>q.t==='ventas'&&q.op==='update'&&q.datos.estado==='anulada'));

    // ── Compra de la empresa: cada línea crea su lote con proveedor y costo ──
    const compra=await page.evaluate(async({INV,PROV})=>{
      __estado({C:{inv:INV,prov:PROV,comp:[],lotes:[]}});
      C.inv[1].stock=3;  // La apertura de estas tres unidades aún carece de costo.
      abrirNuevaCompra(); document.getElementById('compra-proveedor').value='7';
      document.getElementById('compra-con-iva').click();
      const r={conLote:document.querySelector('#compra-lineas .compra-linea').classList.contains('con-lote'),
        gastoOculto:getComputedStyle(document.getElementById('compra-gasto-wrap')).display==='none'};
      document.getElementById('compra-gasto').checked=false;
      cambiarLineaCompra(_lineasC()[0].id,'invId','1'); cambiarLineaCompra(_lineasC()[0].id,'cantidad','10'); cambiarLineaCompra(_lineasC()[0].id,'costo','7'); cambiarLineaCompra(_lineasC()[0].id,'lote','LOT-99');
      agregarLineaCompra(); const l2=_lineasC()[1];
      cambiarLineaCompra(l2.id,'invId','2'); cambiarLineaCompra(_lineasC()[1].id,'cantidad','100'); cambiarLineaCompra(_lineasC()[1].id,'costo','1.5');
      r.loteEnPantalla=document.querySelector('.compra-campo-lote input').value;
      __llamadas.length=0; await guardarCompra();
      r.llamadas=JSON.parse(JSON.stringify(__llamadas)); r.toast=__toasts.at(-1);
      return r;
    },{INV,PROV});
    assert.deepEqual([compra.conLote,compra.gastoOculto,compra.loteEnPantalla],[true,true,'LOT-99']);
    const compraId=compra.llamadas.find(q=>q.t==='compras'&&q.op==='insert');
    const lotesIns=de(compra.llamadas,'inventario_lotes','insert')[0].datos;
    assert.equal(lotesIns.length,2);
    assert.deepEqual(lotesIns.map(l=>[l.inventario_id,l.proveedor_id,l.cantidad_inicial,l.cantidad_disponible,l.costo_unitario]),[[1,7,10,10,7],[2,7,100,100,1.5]]);
    assert.deepEqual(de(compra.llamadas,'inventario','update')[1].datos,{stock_actual:103,costo_unitario:null});
    assert.equal(lotesIns[0].lote,'LOT-99');
    assert.match(lotesIns[1].lote,/^C\d+-2$/,'Sin número, el lote se nombra por la compra');
    const itemsC=de(compra.llamadas,'compra_items','insert')[0].datos;
    assert.deepEqual(itemsC.map(i=>i.lote),['LOT-99',lotesIns[1].lote]);
    assert(itemsC.every(i=>i.lote_id>0),'Cada línea apunta a su lote');
    assert.deepEqual(itemsC.map(i=>[i.costo_unitario,i.iva_pct,i.iva]),[[7,15,10.5],[1.5,15,22.5]]);
    assert.equal(de(compra.llamadas,'finanzas','insert')[0].datos.categoria,'compras','En la empresa el pago siempre va a Finanzas');
    assert.equal(compra.toast[0],'success');
    assert(compraId);

    // Anular una compra: no si ya se vendió de sus lotes; si no, se borran sus lotes
    const anularCompraR=await page.evaluate(async({INV})=>{
      const c=fromCompra({id:50,proveedor_id:7,fecha:'2026-10-01',total:50,subtotal:50,condicion:'contado',estado:'registrada',compra_items:[{id:1,inventario_id:1,descripcion:'Guantes',cantidad:10,costo_unitario:5,subtotal:50,lote:'L-A',lote_id:11}],compra_pagos:[]});
      __estado({confirmar:true,C:{inv:INV,comp:[c],lotes:[{id:11,invId:1,compraId:50,lote:'L-A',inicial:10,disponible:4,costo:5}]}});
      __llamadas.length=0; await anularCompra(50);
      const r={usado:{toast:__toasts.at(-1),llamadas:__llamadas.length}};
      __estado({C:{lotes:[{id:11,invId:1,compraId:50,lote:'L-A',inicial:10,disponible:10,costo:5}]}});
      __llamadas.length=0; await anularCompra(50);
      r.borrado=__llamadas.filter(q=>q.t==='inventario_lotes'&&q.op==='delete').map(q=>q.filtros);
      return r;
    },{INV});
    assert.equal(anularCompraR.usado.toast[0],'error');
    assert.match(anularCompraR.usado.toast[1],/ya salieron unidades del lote L-A/);
    assert.equal(anularCompraR.usado.llamadas,0);
    assert.deepEqual(anularCompraR.borrado,[[['compra_id',50]]]);

    // ── Editar una venta de contado: lotes, stock, movimiento y cobro por diferencia ──
    const VENTA_EDIT={id:400,cliente_id:null,numero:'V-000020',fecha:'2026-11-05',subtotal:100,iva_pct:0,iva:0,total:100,condicion:'contado',estado:'registrada',
      venta_items:[{id:41,inventario_id:1,lote_id:11,lote:'L-A',descripcion:'Guantes de nitrilo M',cantidad:10,precio_unitario:10,costo_unitario:5,subtotal:100,iva_pct:0,iva:0}],
      venta_cobros:[{id:5,fecha:'2026-11-05',monto:100,metodo_pago:'efectivo',finanzas_id:900}]};
    const editarV=await page.evaluate(async({VENTA_EDIT,INV,LOTES})=>{
      __estado({confirmar:true,C:{inv:[{...INV[0],stock:20},INV[1]],lotes:[{...LOTES[0],disponible:0},LOTES[1]],cliCom:[],
        mov:[{id:70,invId:1,tipo:'salida',cantidad:10,fecha:'2026-11-05',motivo:'Venta V-000020 · Venta de mostrador'}],
        ventas:[fromVenta(VENTA_EDIT),fromVenta({...VENTA_EDIT,id:401,numero:'F-0001',venta_items:[],venta_cobros:[]})]}});
      await abrirEditarVenta(400);
      const l=_lineasV()[0];
      const r={titulo:document.getElementById('venta-titulo').textContent,numero:document.getElementById('venta-numero').value,boton:document.getElementById('btn-guardar-venta').textContent,
        linea:[l.invId,l.cantidad,l.loteId,l.precio],lotes:[...document.querySelectorAll('#venta-lineas .compra-campo-lote option')].map(o=>o.textContent),
        aviso:!document.getElementById('venta-editando').hidden,ganancia:document.getElementById('venta-ganancia').textContent,
        sinFuga:[C.lotes[0].disponible,C.inv[0].stock,C.mov.length]};
      // Número que ya tiene otra venta: se comparan las dos; al cancelar no se escribe nada.
      document.getElementById('venta-numero').value='f-0001';
      __llamadas.length=0; const pendiente=guardarVenta(); await new Promise(x=>setTimeout(x,0));
      const md=document.getElementById('modal-comparar-ventas');
      r.repetido={abierto:md.classList.contains('open'),titulo:document.getElementById('comparar-titulo').textContent,
        botones:[...document.querySelectorAll('#comparar-acciones .btn')].map(b=>b.textContent),
        diferentes:[...document.querySelectorAll('#comparar-tabla tr.comparar-diferente th')].map(x=>x.textContent)};
      document.querySelector('#comparar-acciones .btn').click(); await pendiente;
      r.repetido.llamadas=__llamadas.filter(q=>q.op!=='select').length; r.repetido.cerrado=!md.classList.contains('open');
      document.getElementById('venta-numero').value='F-0002';
      cambiarLineaVenta(l.id,'cantidad','8'); cambiarLineaVenta(l.id,'precio','12');
      __llamadas.length=0; await guardarVenta();
      r.llamadas=JSON.parse(JSON.stringify(__llamadas)); r.toast=__toasts.at(-1);
      r.modal=document.getElementById('modal-venta').classList.contains('open');
      return r;
    },{VENTA_EDIT,INV,LOTES});
    assert.deepEqual([editarV.titulo,editarV.numero,editarV.boton,editarV.aviso],['✏️ Editar venta V-000020','V-000020','💾 Guardar cambios',true]);
    assert.deepEqual(editarV.linea,[1,10,11,10],'La venta vuelve a abrirse con su producto, cantidad, lote y precio');
    assert.deepEqual(editarV.lotes,['Automático (más antiguo)','L-A · 10 disp.','L-B · 15 disp.'],'Lo que ya vendió esta venta cuenta como disponible');
    assert.equal(editarV.ganancia,'C$ 50.00');
    assert.deepEqual(editarV.sinFuga,[0,20,1],'La devolución es solo para calcular: los datos reales no cambian');
    assert.equal(editarV.repetido.abierto,true,'En vez de un error se comparan las dos ventas');
    assert.equal(editarV.repetido.titulo,'🧾 El número F-0001 ya lo tiene otra venta');
    assert.deepEqual(editarV.repetido.botones,['Cancelar','Ver la registrada','🔁 Intercambiar números','Usar el F-0002','⚠️ Guardar con número repetido']);
    assert.deepEqual(editarV.repetido.diferentes,['N.º de factura','Productos'],'Se marcan las diferencias');
    assert.deepEqual([editarV.repetido.llamadas,editarV.repetido.cerrado],[0,true],'Cancelar no escribe nada');
    const lv=editarV.llamadas;
    assert.deepEqual(de(lv,'ventas','update')[0].datos,{numero:'F-0002',cliente_id:null,fecha:'2026-11-05',subtotal:96,iva_pct:0,iva:0,total:96,condicion:'contado',vencimiento:null,notas:null});
    assert.deepEqual(de(lv,'venta_items','insert')[0].datos.map(i=>[i.venta_id,i.lote_id,i.cantidad,i.precio_unitario,i.costo_unitario,i.subtotal]),[[400,11,8,12,5,96]]);
    assert.deepEqual(de(lv,'venta_items','delete').map(q=>q.filtros),[[['id',[41]]]],'Las líneas anteriores se borran después de guardar las nuevas');
    assert.deepEqual(de(lv,'inventario_lotes','update').map(q=>[q.filtros[0][1],q.datos.cantidad_disponible]),[[11,2]],'Vuelven 2 al lote');
    assert.deepEqual(de(lv,'inventario','update').map(q=>q.datos),[{stock_actual:22}]);
    assert.deepEqual(de(lv,'inventario_movimientos','delete').map(q=>q.filtros[0][1]),[70],'La salida anterior se reemplaza');
    assert.deepEqual(de(lv,'inventario_movimientos','insert').map(q=>[q.datos.tipo,q.datos.cantidad,q.datos.motivo]),[['salida',8,'Venta F-0002 · Venta de mostrador']]);
    assert.deepEqual(de(lv,'venta_cobros','update')[0].datos,{fecha:'2026-11-05',monto:96,metodo_pago:'efectivo'});
    assert.deepEqual(de(lv,'finanzas','update')[0].datos,{fecha:'2026-11-05',monto:96,metodo_pago:'efectivo',descripcion:'Cobro venta F-0002 · Venta de mostrador'});
    assert.equal(de(lv,'finanzas','insert').length+de(lv,'venta_cobros','insert').length,0,'No se duplica el cobro');
    assert.equal(editarV.toast[0],'success');
    assert.equal(editarV.modal,false);

    // Al crédito: lo cobrado se conserva y el total no puede quedar por debajo; de contado a crédito se quita el cobro.
    const editarV2=await page.evaluate(async({VENTA_EDIT,INV,LOTES,CLIENTES})=>{
      const credito={...VENTA_EDIT,cliente_id:21,condicion:'credito',vencimiento:'2026-12-05',venta_cobros:[{id:6,fecha:'2026-11-10',monto:60,metodo_pago:'efectivo',finanzas_id:901}]};
      __estado({confirmar:true,C:{inv:[{...INV[0],stock:20}],lotes:[{...LOTES[0],disponible:0}],cliCom:CLIENTES,mov:[],ventas:[fromVenta(credito)]}});
      await abrirEditarVenta(400);
      cambiarLineaVenta(_lineasV()[0].id,'cantidad','5');
      __llamadas.length=0; await guardarVenta();
      const r={bajo:{toast:__toasts.at(-1),llamadas:__llamadas.filter(q=>q.op!=='select').length}};
      cambiarLineaVenta(_lineasV()[0].id,'cantidad','10'); document.getElementById('venta-fecha').value='2026-11-12';
      __llamadas.length=0; await guardarVenta();
      r.fecha={toast:__toasts.at(-1),llamadas:__llamadas.filter(q=>q.op!=='select').length};
      __estado({C:{ventas:[fromVenta(VENTA_EDIT)],mov:[]}});
      await abrirEditarVenta(400);
      document.getElementById('venta-cliente').value='21'; document.getElementById('venta-condicion').value='credito'; _ajustarCondicionVenta(true);
      __llamadas.length=0; await guardarVenta();
      r.aCredito=JSON.parse(JSON.stringify(__llamadas)); r.toastCredito=__toasts.at(-1);
      return r;
    },{VENTA_EDIT,INV,LOTES,CLIENTES});
    assert.match(editarV2.bajo.toast[1],/C\$ 60\.00 ya aplicados/);
    assert.equal(editarV2.bajo.llamadas,0);
    assert.match(editarV2.fecha.toast[1],/cobro del 2026-11-10/);
    assert.equal(editarV2.fecha.llamadas,0);
    assert.deepEqual(de(editarV2.aCredito,'finanzas','delete').map(q=>q.filtros[0][1]),[900],'El ingreso del contado sale de Finanzas');
    assert.deepEqual(de(editarV2.aCredito,'venta_cobros','delete').map(q=>q.filtros[0][1]),[5]);
    assert.equal(de(editarV2.aCredito,'ventas','update')[0].datos.condicion,'credito');
    assert.equal(de(editarV2.aCredito,'inventario_movimientos','insert').filter(q=>q.datos.tipo==='entrada').length,1,'Sin la salida anterior se compensa con una entrada');
    assert.equal(editarV2.toastCredito[0],'success');

    // ── Número que ya tiene otra venta: aviso al escribir e intercambio 4843 ↔ 4844 ──
    const cruce=await page.evaluate(async({VENTA_EDIT,INV,LOTES,CLIENTES})=>{
      const de=(t,op)=>__llamadas.filter(q=>q.t===t&&q.op===op);
      const a={...VENTA_EDIT,id:600,numero:'4844',fecha:'2026-11-04',venta_cobros:[{id:70,fecha:'2026-11-04',monto:100,metodo_pago:'efectivo',finanzas_id:950}]};
      const b={...VENTA_EDIT,id:601,numero:'4843',fecha:'2026-11-04',cliente_id:21,condicion:'credito',vencimiento:'2026-12-04',
        venta_items:[{id:61,inventario_id:1,lote_id:11,lote:'L-A',descripcion:'Guantes de nitrilo M',cantidad:3,precio_unitario:10,costo_unitario:5,subtotal:30,iva_pct:0,iva:0}],
        total:30,subtotal:30,venta_cobros:[{id:71,fecha:'2026-11-10',monto:10,metodo_pago:'efectivo',finanzas_id:951,numero_recibo:'R-9'}]};
      const estado=()=>__estado({confirmar:true,C:{inv:[{...INV[0],stock:17}],lotes:[{...LOTES[0],disponible:0},LOTES[1]],cliCom:CLIENTES,
        mov:[{id:90,invId:1,tipo:'salida',cantidad:10,fecha:'2026-11-04',motivo:'Venta 4844 · Venta de mostrador'},
             {id:91,invId:1,tipo:'salida',cantidad:3,fecha:'2026-11-04',motivo:'Venta 4843 · Clínica Norte'}],
        ventas:[fromVenta(a),fromVenta(b)]}});
      estado();
      await abrirEditarVenta(600);
      const campo=document.getElementById('venta-numero'), caja=document.getElementById('venta-numero-conflicto');
      const r={inicial:caja.hidden};
      campo.value='4843'; campo.dispatchEvent(new Event('input'));
      r.aviso={visible:!caja.hidden,texto:caja.textContent.replace(/\s+/g,' ').trim(),botones:[...caja.querySelectorAll('button')].map(x=>x.textContent)};
      // Al guardar se comparan las dos; en la comparación se elige intercambiar.
      __llamadas.length=0; const pendiente=guardarVenta(); await new Promise(x=>setTimeout(x,0));
      r.comparar=[...document.querySelectorAll('#comparar-acciones .btn')].map(b=>b.textContent);
      [...document.querySelectorAll('#comparar-acciones .btn')].find(b=>b.textContent.includes('Intercambiar')).click(); await pendiente;
      r.ventas=de('ventas','update').map(q=>[q.filtros[0][1],q.datos.numero]);
      r.motivos=de('inventario_movimientos','update').map(q=>[q.filtros[0][1],q.datos.motivo]);
      r.finanzas=de('finanzas','update').map(q=>[q.filtros[0][1],q.datos.descripcion]);
      r.toast=__toasts.at(-1);
      // Si las líneas no se pueden guardar, las dos ventas vuelven a su número.
      estado();
      await abrirEditarVenta(600);
      campo.value='4843'; revisarNumeroVenta(); caja.querySelector('.btn-primary').click();
      r.acordado=caja.textContent.replace(/\s+/g,' ').trim();
      __fallar=q=>q.t==='venta_items'&&q.op==='insert'?'sin conexión':null;
      __llamadas.length=0; await guardarVenta(); __fallar=null;
      r.revertido=de('ventas','update').map(q=>[q.filtros[0][1],q.datos.numero]);
      r.toastFallo=__toasts.at(-1);
      // Cambiar el número a otro libre quita el intercambio acordado.
      campo.value='4999'; campo.dispatchEvent(new Event('input'));
      r.libre=[caja.hidden,_intercambioNumero];
      closeModal('modal-venta');
      return r;
    },{VENTA_EDIT,INV,LOTES,CLIENTES});
    assert.equal(cruce.inicial,true,'Sin conflicto no hay aviso');
    assert.equal(cruce.aviso.visible,true);
    assert.match(cruce.aviso.texto,/El número 4843 ya lo tiene otra venta: 2026-11-04 · Clínica Norte · C\$ 30\.00\. Al guardar verás las dos ventas comparadas y podrás intercambiar los números, usar el siguiente número libre o guardarla con el número repetido\./);
    assert.deepEqual(cruce.aviso.botones,['Ver esa venta','🔁 Intercambiar números']);
    assert.deepEqual(cruce.comparar,['Cancelar','Ver la registrada','🔁 Intercambiar números','Usar el 4844','⚠️ Guardar con número repetido']);
    assert.match(cruce.acordado,/Al guardar, esta venta queda con el 4843 y la otra venta \(2026-11-04 · Clínica Norte · C\$ 30\.00\) pasa al 4844/);
    assert.deepEqual(cruce.ventas,[[601,'4843~601'],[600,'4843'],[601,'4844']],'Número provisional, esta venta toma el 4843 y la otra queda con el 4844');
    assert.deepEqual(cruce.motivos,[[91,'Venta 4844 · Clínica Norte']],'La salida de la otra venta pasa a nombrarla con su nuevo número');
    assert.deepEqual(cruce.finanzas.find(f=>f[0]===951),[951,'Cobro venta 4844 · Recibo R-9 · Clínica Norte']);
    assert.equal(cruce.toast[0],'success');
    assert.match(cruce.toast[1],/la otra venta \(Clínica Norte\) quedó con el número 4844/);
    assert.deepEqual(cruce.revertido,[[601,'4843~601'],[600,'4843'],[600,'4844'],[601,'4843']],'Si algo falla, las dos vuelven a su número');
    assert.match(cruce.toastFallo[1],/La venta quedó como estaba/);
    assert.deepEqual(cruce.libre,[true,null]);

    // ── Guardar con número repetido, usar el siguiente libre y venta repetida con otro número ──
    const repetidas=await page.evaluate(async({VENTA_EDIT,INV,LOTES,CLIENTES})=>{
      const de=(t,op)=>__llamadas.filter(q=>q.t===t&&q.op===op);
      const existente={...VENTA_EDIT,id:700,numero:'5000',fecha:'2026-11-14',cliente_id:21,condicion:'credito',vencimiento:'2026-12-14',total:30,subtotal:30,
        venta_items:[{id:71,inventario_id:1,lote_id:null,lote:null,descripcion:'Guantes de nitrilo M',cantidad:3,precio_unitario:10,costo_unitario:6,subtotal:30,iva_pct:0,iva:0}],venta_cobros:[]};
      __estado({confirmar:true,C:{inv:INV,lotes:LOTES,cliCom:CLIENTES,mov:[],ventas:[fromVenta(existente)]}});
      const nueva=(numero,cantidad='3')=>{abrirNuevaVenta(21);document.getElementById('venta-condicion').value='credito';_ajustarCondicionVenta(true);
        document.getElementById('venta-numero').value=numero;const l=_lineasV()[0];cambiarLineaVenta(l.id,'invId','1');cambiarLineaVenta(l.id,'cantidad',cantidad);};
      const elegir=async texto=>{__llamadas.length=0;const p=guardarVenta();await new Promise(x=>setTimeout(x,0));
        const titulo=document.getElementById('comparar-titulo').textContent,abierto=document.getElementById('modal-comparar-ventas').classList.contains('open');
        const texto2=document.getElementById('comparar-texto').textContent;
        const b=[...document.querySelectorAll('#comparar-acciones .btn')];
        if(abierto) b.find(x=>x.textContent.includes(texto)).click();
        await p;return {abierto,titulo,texto:texto2,botones:b.map(x=>x.textContent),insertado:de('ventas','insert')[0]?.datos.numero};};
      const r={};
      // Mismo número, mismo contenido: parece la misma factura.
      nueva('5000'); r.igual=await elegir('Cancelar');
      // Mismo número, otra cantidad: se puede usar el siguiente libre…
      nueva('5000','2'); r.siguiente=await elegir('Usar el');
      // …o guardar con el número repetido.
      nueva('5000','2'); r.guardada=await elegir('Guardar con número repetido');
      // Otro número pero el mismo contenido: ¿ya la registraste?
      nueva('5100'); r.contenido=await elegir('Registrar de todos modos');
      // Ver la registrada abre su detalle y no guarda.
      nueva('5000','2'); r.ver=await elegir('Ver la registrada'); r.ver.detalle=document.getElementById('modal-venta-detalle').classList.contains('open');
      closeModal('modal-venta-detalle'); closeModal('modal-venta');
      // Marca, filtro y aviso en el detalle de las ventas con el mismo número.
      __estado({tab:'ventas',periodo:'todo',C:{ventas:[fromVenta(existente),fromVenta({...existente,id:701,venta_cobros:[]}),fromVenta({...existente,id:702,numero:'5001'})]}});
      ventasFiltro='todas'; document.getElementById('ventas-buscar').value=''; renderContabilidad();
      r.chips=[...document.querySelectorAll('#ventas-filtro .chip')].map(c=>c.textContent);
      r.tags=[...document.querySelectorAll('#tabla-ventas .compra-item-titulo')].map(x=>x.textContent.includes('Número repetido'));
      setVentasFiltro('repetidos');
      r.filtradas=[...document.querySelectorAll('#tabla-ventas .compra-item-titulo')].length;
      verVenta(700);
      r.detalle=document.querySelector('#venta-detalle-cuerpo .venta-repetida-aviso')?.textContent.replace(/\s+/g,' ').trim();
      closeModal('modal-venta-detalle'); ventasFiltro='todas';
      return r;
    },{VENTA_EDIT,INV,LOTES,CLIENTES});
    assert.equal(repetidas.igual.titulo,'🧾 La factura 5000 parece repetida');
    assert.match(repetidas.igual.texto,/el inventario se descuenta dos veces/);
    assert.equal(repetidas.igual.botones[1],'Ver la registrada');
    assert.equal(repetidas.igual.insertado,undefined,'Cancelar no guarda');
    assert.deepEqual([repetidas.siguiente.titulo,repetidas.siguiente.insertado],['🧾 El número 5000 ya lo tiene otra venta','5001'],'Usa el siguiente número libre');
    assert.equal(repetidas.guardada.insertado,'5000','Se puede guardar con el número repetido');
    assert.deepEqual([repetidas.contenido.titulo,repetidas.contenido.insertado],['🧾 ¿Ya registraste esta venta como 5000?','5100']);
    assert.deepEqual(repetidas.contenido.botones,['Cancelar','Ver la registrada','Registrar de todos modos'],'Sin el mismo número no hay intercambio ni siguiente libre');
    assert.deepEqual([repetidas.ver.insertado,repetidas.ver.detalle],[undefined,true]);
    assert.ok(repetidas.chips.includes('⚠️ Números repetidos (2)'));
    assert.deepEqual(repetidas.tags.filter(Boolean).length,2,'Las dos ventas con el 5000 quedan marcadas; la 5001 no');
    assert.equal(repetidas.filtradas,2);
    assert.match(repetidas.detalle,/Número repetido: la venta del 2026-11-14 · Clínica Norte · C\$ 30\.00 también tiene el número 5000/);

    // ── Número de una venta anulada: se puede volver a usar ──
    const reuso=await page.evaluate(async({VENTA_EDIT,INV,LOTES})=>{
      const anulada={...VENTA_EDIT,id:410,numero:'F-0100',estado:'anulada',condicion:'contado',
        venta_items:[{id:51,inventario_id:1,lote_id:11,lote:'L-A',descripcion:'Guantes de nitrilo M',cantidad:3,precio_unitario:11,costo_unitario:5,subtotal:33,iva_pct:0,iva:0},
                     {id:52,inventario_id:1,lote_id:12,lote:'L-B',descripcion:'Guantes de nitrilo M',cantidad:2,precio_unitario:11,costo_unitario:7,subtotal:22,iva_pct:0,iva:0}],
        venta_cobros:[{id:7,fecha:'2026-11-05',monto:55,metodo_pago:'transferencia'}]};
      __estado({C:{inv:INV,lotes:LOTES,cliCom:[],mov:[],ventas:[fromVenta(anulada)]}});
      verVenta(410);
      const r={botones:[...document.querySelectorAll('#venta-detalle-acciones .btn')].map(b=>b.textContent)};
      registrarDeNuevoVenta(410);
      const l=_lineasV();
      r.form={titulo:document.getElementById('venta-titulo').textContent,numero:document.getElementById('venta-numero').value,fecha:document.getElementById('venta-fecha').value,
        metodo:document.getElementById('venta-metodo').value,lineas:l.map(x=>[x.invId,x.cantidad,x.precio,x.loteId])};
      __llamadas.length=0; await guardarVenta();
      r.numero=__llamadas.find(q=>q.t==='ventas'&&q.op==='insert')?.datos.numero; r.toast=__toasts.at(-1);
      // Sin la migración, la base todavía rechaza el número: se explica qué ejecutar.
      registrarDeNuevoVenta(410);
      window.__fallar=q=>q.t==='ventas'&&q.op==='insert'?{code:'23505',message:'duplicate key value violates unique constraint "idx_ventas_numero"'}:null;
      __llamadas.length=0; await guardarVenta(); window.__fallar=null;
      r.sinMigracion={toast:__toasts.at(-1),inserts:__llamadas.filter(q=>q.op==='insert').length};
      closeModal('modal-venta');
      // La salida de cada venta: la de igual cantidad y la más reciente, aunque una anulada tenga el mismo número y fecha.
      const nueva=fromVenta({...anulada,id:411,estado:'registrada',venta_items:[{id:60,inventario_id:1,lote_id:null,lote:null,descripcion:'Guantes',cantidad:4,precio_unitario:11,costo_unitario:6,subtotal:44}]});
      r.movimiento=_movimientosVenta(nueva,[{id:80,invId:1,tipo:'salida',cantidad:5,fecha:'2026-11-05',motivo:'Venta F-0100 · Venta de mostrador'},
        {id:81,invId:1,tipo:'entrada',cantidad:5,fecha:'2026-11-06',motivo:'Anulación de venta F-0100'},
        {id:82,invId:1,tipo:'salida',cantidad:4,fecha:'2026-11-05',motivo:'Venta F-0100 · Venta de mostrador'}]).map(m=>m.id);
      return r;
    },{VENTA_EDIT,INV,LOTES});
    assert.deepEqual(reuso.botones,['Cerrar','🖨️ Imprimir','🔁 Registrar de nuevo'],'Una venta anulada se puede volver a registrar');
    assert.deepEqual(reuso.form,{titulo:'🔁 Registrar de nuevo la venta F-0100',numero:'F-0100',fecha:'2026-11-05',metodo:'transferencia',lineas:[[1,5,11,null]]},
      'Mismo número, fecha y productos; los lotes vuelven a automático');
    assert.equal(reuso.numero,'F-0100','El número de la anulada queda libre');
    assert.equal(reuso.toast[0],'success');
    assert.match(reuso.sinMigracion.toast[1],/era de una venta anulada.*migracion_numero_venta_anulada\.sql/);
    assert.equal(reuso.sinMigracion.inserts,1,'Un número escrito no se cambia por otro');
    assert.deepEqual(reuso.movimiento,[82]);

    // ── Buscador de ventas: en todas las fechas, por número, cliente, RUC, producto, recibo o monto ──
    const buscaV=await page.evaluate(({VENTA_CRED,VENTA_EDIT,CLIENTES})=>{
      __estado({tab:'ventas',periodo:'mes',C:{cliCom:CLIENTES,ventas:[
        fromVenta({...VENTA_CRED,venta_cobros:[{id:9,fecha:'2026-11-01',monto:10,numero_recibo:'R-777',referencia:'CHQ 55'}]}),
        fromVenta({...VENTA_EDIT,id:420,numero:'F-0200',fecha:'2026-11-12',total:37700,subtotal:37700}),
        fromVenta({...VENTA_EDIT,id:421,numero:'F-0201',fecha:'2026-11-13',estado:'anulada'})]}});
      ventasFiltro='todas'; renderContabilidad();
      const campo=document.getElementById('ventas-buscar');
      const ver=t=>{campo.value=t;renderVentas();return [...document.querySelectorAll('#tabla-ventas .compra-item-titulo')].map(x=>x.textContent.split(' · ')[0].trim());};
      const r={sinBuscar:ver(''),info:document.getElementById('ventas-busqueda-info').hidden};
      r.numero=ver('f-020'); r.texto=document.getElementById('ventas-busqueda-info').textContent;
      r.cliente=ver('norte'); r.ruc=ver('J031'); r.producto=ver('nitrilo'); r.recibo=ver('r-777'); r.referencia=ver('chq 55');
      r.monto=ver('37,700'); r.ninguna=ver('zzz'); r.vacio=document.getElementById('tabla-ventas').textContent;
      ventasFiltro='por_cobrar'; r.porCobrar=ver('norte'); ventasFiltro='todas';
      campo.value='f-020'; renderVentas(); imprimirReporteVentas(); r.reporte=__pdf.at(-1).body;
      limpiarBusquedaVentas(); r.limpio=[campo.value,document.getElementById('ventas-busqueda-info').hidden];
      return r;
    },{VENTA_CRED,VENTA_EDIT,CLIENTES});
    assert.deepEqual(buscaV.sinBuscar,['F-0200','F-0201'],'Sin búsqueda, solo el período (noviembre)');
    assert.equal(buscaV.info,true);
    assert.deepEqual(buscaV.numero,['F-0201','F-0200'],'Por número, también las anuladas, de la más reciente a la más antigua');
    assert.match(buscaV.texto,/2 ventas con «f-020» en todas las fechas/);
    assert.deepEqual([buscaV.cliente,buscaV.ruc,buscaV.recibo,buscaV.referencia],[['V-000010'],['V-000010'],['V-000010'],['V-000010']],'Busca en todas las fechas (octubre incluido)');
    assert.deepEqual(buscaV.producto,['F-0201','F-0200','V-000010']);
    assert.deepEqual(buscaV.monto,['F-0200'],'37,700 encuentra la venta de C$ 37,700.00');
    assert.deepEqual(buscaV.ninguna,[]);
    assert.match(buscaV.vacio,/Ninguna venta coincide con «zzz»/);
    assert.deepEqual(buscaV.porCobrar,['V-000010']);
    assert.match(buscaV.reporte,/Todas las fechas · búsqueda «f-020»/);
    assert.deepEqual(buscaV.limpio,['',true]);

    // ── Recibo en el cobro: va en su columna y en Finanzas; sin la columna se guarda igual y se avisa ──
    const recibo=await page.evaluate(async({VENTA_CRED,CLIENTES})=>{
      const v=fromVenta({...VENTA_CRED,venta_cobros:[{id:9,fecha:'2026-11-01',monto:10,numero_recibo:'000124'}]});
      __estado({C:{cliCom:CLIENTES,ventas:[v]}});
      abrirCobroVenta(300);
      const r={sugerido:document.getElementById('cobro-venta-recibo').placeholder};
      document.getElementById('cobro-venta-monto').value='20'; document.getElementById('cobro-venta-recibo').value='000125';
      __llamadas.length=0; await guardarCobroVenta();
      r.llamadas=JSON.parse(JSON.stringify(__llamadas)); r.toast=__toasts.at(-1);
      abrirCobroVenta(300); document.getElementById('cobro-venta-monto').value='5'; document.getElementById('cobro-venta-recibo').value='000126';
      __fallar=q=>q.t==='venta_cobros'&&q.op==='insert'&&q.datos.numero_recibo?'column "numero_recibo" does not exist':null;
      __llamadas.length=0; await guardarCobroVenta(); __fallar=null;
      const de=(t,op)=>__llamadas.filter(q=>q.t===t&&q.op===op);
      r.sinColumna={insertos:de('venta_cobros','insert').length,finanzas:de('finanzas','insert')[0]?.datos.descripcion,toast:__toasts.at(-1)};
      verVenta(300);
      r.detalle=document.getElementById('venta-detalle-cuerpo').textContent;
      return r;
    },{VENTA_CRED,CLIENTES});
    assert.equal(recibo.sugerido,'Siguiente: 000125');
    assert.equal(de(recibo.llamadas,'venta_cobros','insert')[0].datos.numero_recibo,'000125');
    assert.equal(de(recibo.llamadas,'finanzas','insert')[0].datos.descripcion,'Cobro venta V-000010 · Recibo 000125 · Clínica Norte');
    assert.equal(recibo.toast[0],'success');
    assert.equal(recibo.sinColumna.insertos,2,'Se reintenta sin la columna');
    assert.equal(recibo.sinColumna.finanzas,'Cobro venta V-000010 · Recibo 000126 · Clínica Norte');
    assert.equal(recibo.sinColumna.toast[0],'warning');
    assert.match(recibo.sinColumna.toast[1],/migracion_recibo_cobros\.sql/);
    assert.match(recibo.detalle,/Recibo 000124/);

    const retencionesCobro=await page.evaluate(async({VENTA_CRED,CLIENTES})=>{
      const v=fromVenta({...VENTA_CRED,total:500,subtotal:500,iva:0,venta_cobros:[{id:90,fecha:'2026-11-01',monto:490}]});
      __estado({C:{cliCom:CLIENTES,ventas:[v],fin:[],comp:[],inv:[],lotes:[]}});
      const escribir=(id,valor)=>{
        const campo=document.getElementById('cobro-venta-'+id);
        campo.value=valor;
        campo.dispatchEvent(new Event('input'));
      };
      abrirCobroVenta(v.id);
      escribir('retencion-2','10');
      const r={montoPropuesto:document.getElementById('cobro-venta-monto').value,
        resumen:document.getElementById('cobro-venta-resumen').textContent};
      __llamadas.length=0; await guardarCobroVenta();
      r.faltaMigracion=__toasts.at(-1);
      r.sinEscrituras=__llamadas.length;
      const solicitudes=[];
      __cobrosRpc=(nombre,datos)=>{
        solicitudes.push({nombre,...datos});
        return solicitudes.length===1 ? {error:{code:'NETWORK'}} : {data:91,error:null};
      };
      escribir('retencion-1','1'); await guardarCobroVenta();
      r.rechazo=__toasts.at(-1);
      escribir('retencion-1','0');
      await guardarCobroVenta();
      await guardarCobroVenta();
      r.solicitudes=solicitudes;
      r.toast=__toasts.at(-1);
      __cobrosRpc=null;
      const cobro=solicitudes.at(-1).p_cobro;
      __estado({C:{ventas:[fromVenta({...VENTA_CRED,total:500,subtotal:500,iva:0,
        venta_cobros:[{id:90,fecha:'2026-11-01',monto:490},{id:91,...cobro}]})]}});
      const saldada=C.ventas[0];
      r.saldo=_saldoVenta(saldada); r.estado=_estadoCobroVenta(saldada);
      r.retencionesBalance=_balanceGeneral().retencionesClientes;
      verVenta(v.id);
      r.detalle=document.getElementById('venta-detalle-cuerpo').textContent;
      imprimirEstadoCuenta(saldada.clienteId);
      r.estadoCuenta=__pdf.at(-1).body;
      __llamadas.length=0; await quitarCobroVenta(v.id,91);
      r.quitado=__llamadas.filter(q=>q.op==='delete').map(q=>q.t);
      return r;
    },{VENTA_CRED,CLIENTES});
    assert.equal(retencionesCobro.montoPropuesto,'0');
    assert.match(retencionesCobro.resumen,/Aplicado al saldo C\$ 10\.00 · Quedará por cobrar C\$ 0\.00/);
    assert.match(retencionesCobro.faltaMigracion[1],/migracion_retenciones_cobros\.sql/);
    assert.equal(retencionesCobro.sinEscrituras,0);
    assert.match(retencionesCobro.rechazo[1],/no puede pasar/);
    const [intento,reintento]=retencionesCobro.solicitudes;
    assert.equal(intento.nombre,'registrar_cobro_cliente');
    assert.equal(intento.p_cobro.monto,0);
    assert.equal(intento.p_cobro.retencion_ir_2,10);
    assert.deepEqual(intento,reintento,'El reintento conserva la misma solicitud');
    assert.match(retencionesCobro.toast[1],/venta saldada/);
    assert.equal(retencionesCobro.saldo,0);
    assert.equal(retencionesCobro.estado,'cobrada');
    assert.equal(retencionesCobro.retencionesBalance,10);
    assert.match(retencionesCobro.detalle,/Retención 2 % C\$ 10\.00/);
    assert.match(retencionesCobro.estadoCuenta,/Retención 2 % C\$ 10\.00/);
    assert.deepEqual(retencionesCobro.quitado,['venta_cobros']);

    const constancias=await page.evaluate(async({VENTA_CRED,CLIENTES})=>{
      const venta=fromVenta(VENTA_CRED);
      __estado({C:{cliCom:CLIENTES,ventas:[venta]}});
      abrirCobroVenta(venta.id);
      const campo=id=>document.getElementById('cobro-venta-'+id);
      const escribir=(id,valor)=>{
        campo(id).value=valor;
        campo(id).dispatchEvent(new Event('input'));
      };
      escribir('retencion-1','1');
      escribir('retencion-2','2');
      const numeros=[campo('numero-retencion-1'),campo('numero-retencion-2')];
      const r={campos:numeros.map(n=>[n.type,n.maxLength,n.required])};
      escribir('numero-retencion-1','000007');
      escribir('numero-retencion-2','B-000042');
      escribir('recibo','FAC-91');
      const solicitudes=[];
      let disponible=false;
      __cobrosRpc=(nombre,datos)=>{
        solicitudes.push({nombre,...datos});
        return disponible ? {data:92,error:null} : {data:null,error:{code:'PGRST202'}};
      };
      __llamadas.length=0;
      escribir('retencion-1','0');
      await guardarCobroVenta();
      r.numeroSinMonto=[__toasts.at(-1)[0],solicitudes.length];
      escribir('retencion-1','1');
      escribir('numero-retencion-1','RET<01');
      await guardarCobroVenta();
      r.numeroInvalido=[__toasts.at(-1)[0],solicitudes.length];
      escribir('numero-retencion-1','000007');
      await guardarCobroVenta();
      r.sinMigracion={funciones:solicitudes.map(s=>s.nombre),escrituras:__llamadas.filter(q=>q.op!=='select').length,
        toast:__toasts.at(-1)[0],numeros:numeros.map(n=>n.value)};
      disponible=true;
      await guardarCobroVenta();
      __cobrosRpc=null;
      r.solicitud=solicitudes.at(-1);
      abrirCobroVenta(venta.id);
      r.alReabrir=numeros.map(n=>n.value);
      closeModal('modal-cobro-venta');
      __estado({C:{ventas:[fromVenta({...VENTA_CRED,venta_cobros:[{id:92,...r.solicitud.p_cobro}]})]}});
      verVenta(venta.id);
      r.detalle=document.getElementById('venta-detalle-cuerpo').textContent;
      const textoImpreso=()=>new DOMParser().parseFromString(__pdf.at(-1).body,'text/html').body.textContent;
      imprimirVenta(venta.id);
      r.factura=textoImpreso();
      imprimirEstadoCuenta(venta.clienteId);
      r.estadoCuenta=textoImpreso();
      return r;
    },{VENTA_CRED,CLIENTES});
    assert.deepEqual(constancias.campos,[['text',40,false],['text',40,false]]);
    assert.deepEqual(constancias.numeroSinMonto,['error',0]);
    assert.deepEqual(constancias.numeroInvalido,['error',0]);
    assert.deepEqual(constancias.sinMigracion,{
      funciones:['registrar_cobro_cliente_con_constancias'],escrituras:0,toast:'error',numeros:['000007','B-000042']
    });
    assert.deepEqual(constancias.alReabrir,['','']);
    const solicitudNumerada=constancias.solicitud;
    assert.equal(solicitudNumerada.nombre,'registrar_cobro_cliente_con_constancias');
    assert.deepEqual([solicitudNumerada.p_cobro.numero_retencion_1,solicitudNumerada.p_cobro.numero_retencion_2,solicitudNumerada.p_cobro.numero_recibo],
      ['000007','B-000042','FAC-91']);
    for(const texto of [constancias.detalle,constancias.factura,constancias.estadoCuenta]) {
      assert.match(texto,/N\.º\s*000007/);
      assert.match(texto,/N\.º\s*B-000042/);
      assert.match(texto,/FAC-91/);
    }

    // ── Estado del cobro: marcar como cobrada, quitar un cobro, volver a por cobrar ──
    const estadoCobro=await page.evaluate(async({VENTA_CRED,CLIENTES})=>{
      const de=(t,op)=>__llamadas.filter(q=>q.t===t&&q.op===op);
      const parcial=fromVenta({...VENTA_CRED,venta_cobros:[{id:31,fecha:'2026-11-01',monto:15,finanzas_id:801,numero_recibo:'R-1'},{id:32,fecha:'2026-11-02',monto:20,finanzas_id:802}]});
      __estado({confirmar:true,C:{cliCom:CLIENTES,ventas:[parcial]}});
      verVenta(300);
      const bar=document.querySelector('#venta-detalle-cuerpo .venta-estado-cobro');
      const r={estado:bar.textContent.replace(/\s+/g,' ').trim(),quitar:document.querySelectorAll('#venta-detalle-cuerpo .cobro-quitar').length};
      abrirCobroVenta(300,true);
      r.saldar={titulo:document.getElementById('cobro-venta-titulo').textContent,monto:document.getElementById('cobro-venta-monto').value,
        soloLectura:document.getElementById('cobro-venta-monto').readOnly,boton:document.getElementById('btn-guardar-cobro-venta').textContent};
      document.getElementById('cobro-venta-recibo').value='R-3';
      __llamadas.length=0; await guardarCobroVenta();
      r.saldado={monto:de('venta_cobros','insert')[0]?.datos.monto,recibo:de('venta_cobros','insert')[0]?.datos.numero_recibo,toast:__toasts.at(-1)[1]};
      abrirCobroVenta(300);
      r.normal=[document.getElementById('cobro-venta-titulo').textContent,document.getElementById('cobro-venta-monto').readOnly];
      closeModal('modal-cobro-venta');
      __llamadas.length=0; await quitarCobroVenta(300,31);
      r.quitado={finanzas:de('finanzas','delete').map(q=>q.filtros[0][1]),cobros:de('venta_cobros','delete').map(q=>q.filtros[0][1]),toast:__toasts.at(-1)[1]};
      __llamadas.length=0; await volverVentaPorCobrar(300);
      r.credito={finanzas:de('finanzas','delete').map(q=>q.filtros[0][1]),cobros:de('venta_cobros','delete').map(q=>q.filtros[0][1]),ventas:de('ventas','update').length};
      // De contado con cliente: pasa a crédito con los días del cliente.
      const contado=fromVenta({...VENTA_CRED,id:302,condicion:'contado',vencimiento:null,venta_cobros:[{id:40,fecha:'2026-10-01',monto:115,finanzas_id:900}]});
      __estado({C:{ventas:[contado]}});
      verVenta(302);
      r.contadoQuitar=document.querySelectorAll('#venta-detalle-cuerpo .cobro-quitar').length;
      r.contadoBar=document.querySelector('#venta-detalle-cuerpo .venta-estado-cobro').textContent.replace(/\s+/g,' ').trim();
      __llamadas.length=0; await volverVentaPorCobrar(302);
      r.contado={venta:de('ventas','update')[0]?.datos,finanzas:de('finanzas','delete').map(q=>q.filtros[0][1]),cobros:de('venta_cobros','delete').map(q=>q.filtros[0][1])};
      // De mostrador no puede quedar por cobrar.
      __estado({C:{ventas:[fromVenta({...VENTA_CRED,id:303,cliente_id:null,condicion:'contado',vencimiento:null,venta_cobros:[{id:41,fecha:'2026-10-01',monto:115}]})]}});
      __llamadas.length=0; await volverVentaPorCobrar(303);
      r.mostrador={toast:__toasts.at(-1),llamadas:__llamadas.length};
      // Cancelar no cambia nada.
      __estado({confirmar:false,C:{ventas:[parcial]}}); __llamadas.length=0; await volverVentaPorCobrar(300);
      r.cancelar=__llamadas.length; __estado({confirmar:true});
      return r;
    },{VENTA_CRED,CLIENTES});
    assert.match(estadoCobro.estado,/^Estado del cobro\s*Vencida\s*falta C\$ 80\.00 ✅ Marcar como cobrada ↩️ Volver a por cobrar$/);
    assert.equal(estadoCobro.quitar,2,'Cada cobro de una venta al crédito se puede quitar');
    assert.deepEqual(estadoCobro.saldar,{titulo:'✅ Marcar como cobrada',monto:'80',soloLectura:true,boton:'✅ Marcar como cobrada'});
    assert.deepEqual([estadoCobro.saldado.monto,estadoCobro.saldado.recibo],[80,'R-3']);
    assert.match(estadoCobro.saldado.toast,/venta saldada/);
    assert.deepEqual(estadoCobro.normal,['💵 Cobro al cliente',false],'El cobro normal vuelve a ser editable');
    assert.deepEqual([estadoCobro.quitado.finanzas,estadoCobro.quitado.cobros],[[801],[31]]);
    assert.match(estadoCobro.quitado.toast,/Cobro quitado · V-000010 debe C\$ 95\.00/);
    assert.deepEqual(estadoCobro.credito,{finanzas:[801,802],cobros:[31,32],ventas:0},'Al crédito: se quitan los cobros, la venta no cambia');
    assert.equal(estadoCobro.contadoQuitar,0,'En contado se usa «Volver a por cobrar»');
    assert.match(estadoCobro.contadoBar,/^Estado del cobro\s*Cobrada ↩️ Volver a por cobrar$/);
    assert.deepEqual(estadoCobro.contado,{venta:{condicion:'credito',vencimiento:'2026-11-15'},finanzas:[900],cobros:[40]},'Contado → crédito a 45 días');
    assert.deepEqual([estadoCobro.mostrador.toast[0],estadoCobro.mostrador.llamadas],['warning',0]);
    assert.match(estadoCobro.mostrador.toast[1],/mostrador no puede quedar por cobrar/);
    assert.equal(estadoCobro.cancelar,0);

    // ── Buscador de productos ──
    const busca=await page.evaluate(async({INV})=>{
      __estado({C:{inv:[...INV,{id:3,nombre:'Jeringa 10 ml',sku:'JER-10',unidad:'unidad',stock:5,stockMin:0,costo:2,precio:4,categoria:'material'}],lotes:[],ventas:[],cliCom:[],mov:[]}});
      abrirNuevaVenta();
      const campo=document.querySelector('#venta-lineas .prod-buscador-campo');
      const lista=document.getElementById(campo.getAttribute('aria-controls'));
      campo.value='jer'; _abrirBuscadorProducto(campo);
      const r={jer:[...lista.querySelectorAll('.prod-buscador-op')].map(o=>[o.dataset.id,o.classList.contains('agotado')]),activo:lista.querySelector('.activo')?.dataset.id};
      campo.value='jer-10'; _abrirBuscadorProducto(campo);
      r.porCodigo=[...lista.querySelectorAll('.prod-buscador-op')].map(o=>o.dataset.id);
      campo.value='zzz'; _abrirBuscadorProducto(campo);
      r.vacio=lista.textContent.trim();
      campo.value='jer'; _abrirBuscadorProducto(campo);
      campo.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      const l=_lineasV()[0];
      r.elegido=[l.invId,l.precio,document.querySelector('#venta-lineas .prod-buscador-campo').value,document.activeElement?.dataset.cantidad===String(l.id)];
      _elegirProductoBuscador('venta',l.id,2);
      r.agotado=[_lineasV()[0].invId,__toasts.at(-1)[0]];
      return r;
    },{INV});
    assert.deepEqual(busca.jer,[['3',false],['2',true]],'Primero lo que tiene existencia; lo agotado se ve pero no se elige');
    assert.equal(busca.activo,'3');
    assert.deepEqual(busca.porCodigo,['3'],'Busca también por código');
    assert.match(busca.vacio,/Ningún producto coincide/);
    assert.deepEqual(busca.elegido,[3,4,'Jeringa 10 ml',true],'Enter elige y pasa a la cantidad');
    assert.deepEqual(busca.agotado,[3,'warning']);

    // ── Calendario anual de un producto ──
    const MOVS_CAL=[{id:1,invId:1,tipo:'entrada',cantidad:6,fecha:'2025-12-20',motivo:'Compra a Proveedor A'},
      {id:2,invId:1,tipo:'entrada',cantidad:10,fecha:'2026-03-10',motivo:'Compra a Proveedor A · Fact. F-1'},
      {id:3,invId:1,tipo:'salida',cantidad:4,fecha:'2026-03-12',motivo:'Venta V-000003 · Clínica Norte'},
      {id:4,invId:1,tipo:'entrada',cantidad:5,fecha:'2026-11-05',motivo:'Compra a Proveedor A'},
      {id:5,invId:1,tipo:'salida',cantidad:2,fecha:'2026-11-05',motivo:'Venta V-000009 · Venta de mostrador'},
      {id:6,invId:2,tipo:'salida',cantidad:1,fecha:'2026-03-10',motivo:'Otro producto'}];
    const calendario=await page.evaluate(({INV,MOVS_CAL})=>{
      __estado({C:{inv:INV,mov:MOVS_CAL,cliCom:[],ventas:[fromVenta({id:500,numero:'V-000009',fecha:'2026-11-05',subtotal:20,total:20,estado:'registrada',
        venta_items:[{id:1,inventario_id:1,descripcion:'Guantes',cantidad:2,precio_unitario:10,costo_unitario:6,subtotal:20}],venta_cobros:[]})]}});
      abrirCalendarioProducto(1);
      const clase=f=>document.querySelector(`#cal-prod-meses .cal-dia[onclick="verDiaCalendario('${f}')"]`)?.className.replace(/\s+/g,' ').trim();
      const mes=i=>[...document.querySelectorAll('#cal-prod-meses .cal-mes')[i].querySelector('header').children].map(x=>x.textContent.replace(/\s+/g,' ').trim()).join(' ');
      const r={titulo:document.getElementById('cal-prod-titulo').textContent,anio:document.getElementById('cal-prod-anio').value,
        resumen:document.getElementById('cal-prod-resumen').textContent.replace(/\s+/g,' ').trim(),meses:document.querySelectorAll('#cal-prod-meses .cal-mes').length,
        marzo:mes(2),noviembre:mes(10),enero:mes(0),ventasNov:document.querySelectorAll('#cal-prod-meses .cal-mes')[10].querySelector('footer')?.textContent,
        clases:['2026-03-10','2026-03-12','2026-11-05','2026-11-14','2026-12-01','2026-03-11'].map(clase),
        primerDiaMarzo:[...document.querySelectorAll('#cal-prod-meses .cal-mes')[2].querySelector('.cal-grid').children].findIndex(x=>x.tagName==='BUTTON'),
        siguiente:document.getElementById('cal-prod-siguiente').disabled,anterior:document.getElementById('cal-prod-anterior').disabled};
      verDiaCalendario('2026-03-12');
      const panel=document.getElementById('cal-prod-dia');
      r.dia={texto:panel.textContent.replace(/\s+/g,' ').trim(),despuesDe:panel.previousElementSibling.getAttribute('aria-label'),
        elegido:clase('2026-03-12')};
      verDiaCalendario('2026-11-05');
      r.diaVenta=document.getElementById('cal-prod-dia').textContent.replace(/\s+/g,' ').trim();
      verDiaCalendario('2026-11-05'); r.cerrado=!document.getElementById('cal-prod-dia');
      cambiarAnioCalendario(1); r.siguienteAnio=document.getElementById('cal-prod-anio').value;
      elegirAnioCalendario(2028); r.bisiesto=Boolean(clase('2028-02-29'));
      elegirAnioCalendario(2025);
      r.anterior2025={anio:document.getElementById('cal-prod-anio').value,resumen:document.getElementById('cal-prod-resumen').textContent.replace(/\s+/g,' ').trim(),
        dic:clase('2025-12-20'),hoyMarcado:!!document.querySelector('#cal-prod-meses .cal-hoy'),anterior:document.getElementById('cal-prod-anterior').disabled};
      closeModal('modal-cal-prod');
      return r;
    },{INV,MOVS_CAL});
    assert.deepEqual([calendario.titulo,calendario.anio,calendario.meses],['📅 Guantes de nitrilo M','2026',12]);
    assert.match(calendario.resumen,/Saldo al 1 ene\s*21 caja.*Entradas del año\s*\+15.*Salidas del año\s*−6.*Saldo hoy\s*30 caja.*Vendido sin IVA\s*C\$ 20\.00\s*2 caja/);
    assert.equal(calendario.marzo,'Marzo +10 −4');
    assert.equal(calendario.noviembre,'Noviembre +5 −2');
    assert.equal(calendario.enero,'Enero —');
    assert.equal(calendario.ventasNov,'Ventas C$ 20.00');
    assert.deepEqual(calendario.clases,['cal-dia cal-ent','cal-dia cal-sal','cal-dia cal-ambos','cal-dia cal-hoy','cal-dia cal-futuro','cal-dia'],
      'Entrada, salida, ambos, hoy, futuro y día sin movimientos (otro producto no cuenta)');
    assert.equal(calendario.primerDiaMarzo,6,'1 de marzo de 2026 es domingo: la semana empieza el lunes');
    assert.deepEqual([calendario.siguiente,calendario.anterior],[false,false]);
    assert.match(calendario.dia.texto,/^Jueves, 12 de marzo de 2026 Saldo al cierre: 27 caja ✕ 📤 Salida −4 Venta V-000003 · Clínica Norte$/i);
    assert.equal(calendario.dia.despuesDe,'Marzo 2026','El detalle aparece después de su mes');
    assert.match(calendario.dia.elegido,/cal-elegido/);
    assert.match(calendario.diaVenta,/Saldo al cierre: 30 caja.*📥 Entrada \+5.*📤 Salida −2.*Ventas del día V-000009 Venta de mostrador · 2 × C\$ 10\.00\s*C\$ 20\.00/);
    assert.equal(calendario.cerrado,true,'Tocar otra vez el día lo cierra');
    assert.equal(calendario.siguienteAnio,'2027');
    assert.equal(calendario.bisiesto,true,'El calendario del producto permite elegir un año bisiesto posterior');
    assert.match(calendario.anterior2025.resumen,/Saldo al 1 ene\s*15 caja.*Entradas del año\s*\+6.*Saldo al 31 dic\s*21 caja/);
    assert.deepEqual([calendario.anterior2025.anio,calendario.anterior2025.dic,calendario.anterior2025.hoyMarcado,calendario.anterior2025.anterior],
      ['2025','cal-dia cal-ent',false,true],'2025 es el primer año con movimientos');

    // ── Editar una compra: lote conservado, costo promedio, movimiento y pago ──
    const editarC=await page.evaluate(async({INV,PROV})=>{
      const compra={id:50,proveedor_id:7,fecha:'2026-10-01',numero_factura:'F-9',metodo_pago:'efectivo',total:50,subtotal:50,iva:0,iva_pct:0,condicion:'contado',estado:'registrada',
        compra_items:[{id:1,inventario_id:1,descripcion:'Guantes',cantidad:10,costo_unitario:5,subtotal:50,lote:'L-A',lote_id:11,iva_pct:0,iva:0}],
        compra_pagos:[{id:3,fecha:'2026-10-01',monto:50,metodo_pago:'efectivo',finanzas_id:902}]};
      __estado({confirmar:true,C:{inv:[{...INV[0],stock:30,costo:6}],prov:PROV,comp:[fromCompra(compra)],ventas:[],
        lotes:[{id:11,invId:1,compraId:50,lote:'L-A',fecha:'2026-10-01',inicial:10,disponible:4,costo:5}],
        mov:[{id:71,invId:1,tipo:'entrada',cantidad:10,fecha:'2026-10-01',motivo:'Compra a Proveedor A · Fact. F-9'}]}});
      await abrirEditarCompra(50);
      const l=_lineasC()[0];
      const r={titulo:document.getElementById('compra-titulo').textContent,linea:[l.invId,l.cantidad,l.costo,l.loteId,l.conIva],
        manual:document.getElementById('compra-iva-manual').checked,aviso:document.querySelector('.compra-linea-aviso')?.textContent||''};
      cambiarLineaCompra(l.id,'cantidad','5');
      __llamadas.length=0; await guardarCompra();
      r.bajo={toast:__toasts.at(-1),llamadas:__llamadas.filter(q=>q.op!=='select').length};
      cambiarLineaCompra(l.id,'cantidad','12'); cambiarLineaCompra(l.id,'costo','5.5');
      __llamadas.length=0; await guardarCompra();
      r.llamadas=JSON.parse(JSON.stringify(__llamadas)); r.toast=__toasts.at(-1);
      return r;
    },{INV,PROV});
    assert.match(editarC.titulo,/Editar compra a Proveedor A/);
    assert.deepEqual(editarC.linea,[1,10,5,11,false],'Sin IVA guardado vuelve como exento');
    assert.equal(editarC.manual,true);
    assert.match(editarC.aviso,/Del lote L-A ya salieron 6/);
    assert.match(editarC.bajo.toast[1],/no puede bajar de 6/);
    assert.equal(editarC.bajo.llamadas,0);
    const lc=editarC.llamadas;
    const cabEd=de(lc,'compras','update')[0].datos;
    assert.deepEqual([cabEd.total,cabEd.subtotal,cabEd.numero_factura,cabEd.condicion],[66,66,'F-9','contado']);
    assert.deepEqual(de(lc,'inventario_lotes','insert').length,0,'El lote se conserva');
    assert.deepEqual(de(lc,'compra_items','insert')[0].datos.map(i=>[i.lote_id,i.lote,i.cantidad,i.costo_unitario]),[[11,'L-A',12,5.5]]);
    assert.deepEqual(de(lc,'compra_items','delete').map(q=>q.filtros),[[['id',[1]]]]);
    const lu=de(lc,'inventario_lotes','update')[0];
    assert.deepEqual([lu.filtros[0][1],lu.datos.cantidad_inicial,lu.datos.cantidad_disponible,lu.datos.costo_unitario],[11,12,6,5.5],'Lo ya vendido (6) sigue fuera del lote');
    assert.deepEqual(de(lc,'inventario','update').map(q=>q.datos),[{stock_actual:32,costo_unitario:6.125}],'(20 × 6.50 + 12 × 5.50) / 32');
    assert.deepEqual(de(lc,'inventario_movimientos','delete').map(q=>q.filtros[0][1]),[71]);
    assert.deepEqual(de(lc,'inventario_movimientos','insert')[0].datos.map(m=>[m.tipo,m.cantidad,m.motivo]),[['entrada',12,'Compra a Proveedor A · Fact. F-9']]);
    assert.deepEqual(de(lc,'compra_pagos','update')[0].datos,{fecha:'2026-10-01',monto:66,metodo_pago:'efectivo'});
    assert.deepEqual([de(lc,'finanzas','update')[0].filtros[0][1],de(lc,'finanzas','update')[0].datos.monto],[902,66]);
    assert.equal(editarC.toast[0],'success');

    // Salida manual en la empresa: saca de los lotes y no es una venta
    const salida=await page.evaluate(async({INV,LOTES})=>{
      __estado({C:{inv:INV,lotes:LOTES},mov:{1:8}});
      document.getElementById('mov-fecha').value='2026-11-14'; document.getElementById('mov-motivo').value='Merma';
      __llamadas.length=0; await confirmarMovMasivo();
      return JSON.parse(JSON.stringify(__llamadas));
    },{INV,LOTES});
    assert.deepEqual(de(salida,'inventario_lotes','update').map(q=>[q.filtros[0][1],q.datos.cantidad_disponible]),[[11,7]],'5 sin lote y 3 de L-A');
    assert.equal(de(salida,'inventario_movimientos','insert')[0].datos.motivo,'Merma · lote L-A (3)');
    const merma=de(salida,'inventario_movimientos','insert')[0].datos;
    assert.deepEqual([merma.valor_costo,merma.costo_unitario],[45,5.625]);
    assert.equal(de(salida,'finanzas','insert').length,0,'Una salida manual no se anota como ingreso');

    // Kardex: lotes con proveedor
    const kardex=await page.evaluate(({INV,LOTES,PROV})=>{
      __estado({C:{inv:INV,lotes:[...LOTES,{id:13,invId:1,proveedorId:7,lote:'L-0',fecha:'2026-09-01',inicial:4,disponible:0,costo:4}],prov:PROV}});
      const d=document.createElement('div'); d.innerHTML=_htmlLotesProducto(C.inv[0]);
      return [...d.querySelectorAll('tbody tr')].map(tr=>[...tr.children].map(td=>td.textContent));
    },{INV,LOTES,PROV});
    assert.deepEqual(kardex,[['L-B','Proveedor A','2026-11-01','15 / 15','C$ 7.00'],['L-A','Proveedor A','2026-10-01','10 / 10','C$ 5.00'],
      ['L-0','Proveedor A','2026-09-01','0 / 4','C$ 4.00'],['Sin lote','—','—','5','C$ 6.00']]);

    // ── Estado de resultados ──
    const mkV=(o,costo)=>({cliente_id:21,condicion:'contado',estado:'registrada',iva_pct:15,venta_cobros:[],
      venta_items:[{id:1,inventario_id:1,lote_id:null,descripcion:'Guantes de nitrilo M',cantidad:10,precio_unitario:o.subtotal/10,costo_unitario:costo/10,subtotal:o.subtotal}],...o});
    const VENTAS=[mkV({id:1,numero:'V-000001',fecha:'2026-11-05',subtotal:100,iva:15,total:115,venta_cobros:[{id:1,fecha:'2026-11-05',monto:115}]},60),
      mkV({id:2,numero:'V-000002',fecha:'2026-10-10',subtotal:200,iva:0,total:200,venta_cobros:[{id:2,fecha:'2026-10-10',monto:200}]},150),
      mkV({id:3,numero:'V-000003',fecha:'2026-11-06',subtotal:999,iva:0,total:999,estado:'anulada'},500)];
    const FIN=[{id:1,tipo:'ingreso',categoria:'ventas',monto:115,fecha:'2026-11-05'},{id:2,tipo:'ingreso',categoria:'general',monto:20,fecha:'2026-11-08'},
      {id:3,tipo:'egreso',categoria:'compras',monto:500,fecha:'2026-11-02'},{id:4,tipo:'egreso',categoria:'alquiler',monto:30,fecha:'2026-11-01'},
      {id:5,tipo:'egreso',categoria:'pago_iva',monto:10,fecha:'2026-11-10'},{id:6,tipo:'egreso',categoria:'alquiler',monto:40,fecha:'2026-10-01'}];
    const er=await page.evaluate(({VENTAS,FIN})=>{
      __estado({C:{ventas:VENTAS.map(fromVenta),fin:FIN}});
      const res=p=>{const e=_estadoResultados(_rangoCont(p));return [e.ingresosVentas,e.costoVentas,e.bruta,e.totOtros,e.totGastos,e.neta];};
      return {mes:res('mes'),anterior:res('mes_anterior'),todo:res('todo'),margen:_estadoResultados(_rangoCont('mes')).margen,rangoAnt:_rangoCont('mes_anterior'),anioAnt:_rangoCont('anio_anterior')};
    },{VENTAS,FIN});
    assert.deepEqual(er.mes,[100,60,40,20,30,30],'Sin el cobro de ventas, el pago de compras, el pago de IVA ni la anulada');
    assert.deepEqual(er.anterior,[200,150,50,0,40,10]);
    assert.deepEqual(er.todo,[300,210,90,20,70,40]);
    assert.equal(er.margen,40);
    assert.deepEqual(er.rangoAnt,{desde:'2026-10-01',hasta:'2026-10-31'});
    assert.deepEqual(er.anioAnt,{desde:'2025-01-01',hasta:'2025-12-31'});

    // ── Balance general: cuadra y el capital es el inventario con que se empezó ──
    // Inicio: 10 cajas sin lote a C$ 5 (C$ 50). Compra a crédito de 10 a C$ 7 + 15 % IVA
    // (80,50), se abonan 40. Venta a crédito de 12 a C$ 10 + 15 % (138): sale 10 sin
    // lote y 2 de L1 (costo 64); se cobran 100. Alquiler 10.
    const balance=await page.evaluate(()=>{
      __estado({C:{inv:[{id:1,nombre:'Guantes de nitrilo M',unidad:'caja',stock:8,costo:6,precio:10}],
        lotes:[{id:31,invId:1,compraId:60,proveedorId:7,lote:'L1',fecha:'2026-11-02',inicial:10,disponible:8,costo:7}],
        comp:[fromCompra({id:60,proveedor_id:7,fecha:'2026-11-02',subtotal:70,iva:10.5,iva_pct:15,total:80.5,condicion:'credito',vencimiento:'2026-12-02',estado:'registrada',
          compra_items:[{id:1,inventario_id:1,descripcion:'Guantes',cantidad:10,costo_unitario:7,subtotal:70}],compra_pagos:[{id:1,fecha:'2026-11-03',monto:40,finanzas_id:901}]})],
        ventas:[fromVenta({id:70,cliente_id:21,numero:'V-000001',fecha:'2026-11-05',subtotal:120,iva_pct:15,iva:18,total:138,condicion:'credito',vencimiento:'2026-12-05',estado:'registrada',
          venta_items:[{id:1,inventario_id:1,lote_id:null,lote:null,descripcion:'Guantes',cantidad:10,precio_unitario:10,costo_unitario:5,subtotal:100},
                       {id:2,inventario_id:1,lote_id:31,lote:'L1',descripcion:'Guantes',cantidad:2,precio_unitario:10,costo_unitario:7,subtotal:20}],
          venta_cobros:[{id:1,fecha:'2026-11-06',monto:100,finanzas_id:902}]})],
        fin:[{id:901,tipo:'egreso',categoria:'compras',monto:40,fecha:'2026-11-03'},{id:902,tipo:'ingreso',categoria:'ventas',monto:100,fecha:'2026-11-06'},
             {id:903,tipo:'egreso',categoria:'alquiler',monto:10,fecha:'2026-11-07'}]},tab:'balance'});
      const b=_balanceGeneral();
      renderContabilidad();
      return {b:{efectivo:b.efectivo,cxc:b.cxc,inventario:b.inventario.total,ivaPorPagar:b.ivaPorPagar,ivaFavor:b.ivaFavor,cxp:b.cxp,activos:b.activos,pasivos:b.pasivos,resultados:b.resultados,capital:b.capital,patrimonio:b.patrimonio},
        cuadre:document.querySelector('.bg-cuadre').textContent,periodoOculto:document.getElementById('cont-periodo-fila').hidden};
    });
    assert.deepEqual(balance.b,{efectivo:50,cxc:38,inventario:56,ivaPorPagar:7.5,ivaFavor:0,cxp:40.5,activos:144,pasivos:48,resultados:46,capital:50,patrimonio:96});
    assert.equal(balance.cuadre,'✅ Activos = Pasivos + Patrimonio');
    assert.equal(balance.periodoOculto,true,'El balance es a hoy: no se elige período');
    const retenciones=await page.evaluate(()=>{
      const compra=fromCompra({id:61,subtotal:140,total:155,iva:15,condicion:'credito',retencion_ir_2:'2.80',retencion_ir_1:'1.40'});
      __estado({C:{inv:[],lotes:[],comp:[compra],ventas:[],fin:[]}});
      const antes=_balanceGeneral();
      __estado({C:{fin:[{tipo:'egreso',categoria:'pago_retenciones_compras',monto:4.2,fecha:'2026-11-20'}]}});
      const despues=_balanceGeneral();
      return [antes.cxp,antes.retencionesPorPagar,antes.pasivos,despues.cxp,despues.retencionesPorPagar,despues.pasivos,despues.resultados];
    });
    assert.deepEqual(retenciones,[150.8,4.2,155,150.8,0,150.8,0],'El pago de la retención liquida su pasivo sin cambiar el saldo del proveedor ni el resultado');

    // ── Resumen y gráfica (12 meses, 2 series, tabla, tooltip, modo oscuro) ──
    await page.setViewportSize({width:1280,height:900});
    const grafica=await page.evaluate(({VENTAS,FIN,CLIENTES})=>{
      __estado({C:{ventas:[...VENTAS,{...VENTAS[1],id:4,numero:'V-000004',fecha:'2026-06-15'}].map(fromVenta),fin:FIN,cliCom:CLIENTES,comp:[],inv:[],lotes:[]},tab:'resumen',periodo:'mes'});
      renderContabilidad();
      const el=document.getElementById('cont-grafica');
      const r={lineas:el.querySelectorAll('path.cg-linea').length,puntos:el.querySelectorAll('circle.cg-punto').length,
        leyenda:[...document.querySelectorAll('.cg-leyenda span')].map(s=>s.textContent),etiquetas:[...el.querySelectorAll('.cg-etiqueta')].map(t=>t.textContent),
        meses:[...el.querySelectorAll('.cg-eje text[text-anchor="middle"]')].map(t=>t.textContent),filasTabla:document.querySelectorAll('.cg-tabla tbody tr').length,
        kpis:[...document.querySelectorAll('.cont-kpis h3')].map(h=>h.textContent),
        periodos:[...document.querySelectorAll('#cont-periodos .chip')].map(c=>c.textContent)};
      el.querySelectorAll('.cg-zona')[11].dispatchEvent(new PointerEvent('pointerenter'));
      const tip=el.querySelector('.cg-tooltip');
      r.tooltip=tip.hidden?null:tip.textContent.replace(/\s+/g,' ').trim();
      r.cruz=el.querySelector('.cg-cruz').getAttribute('visibility');
      el.querySelector('svg').dispatchEvent(new PointerEvent('pointerleave'));
      r.oculto=tip.hidden;
      r.claro=getComputedStyle(el.querySelector('path.cg-ventas')).stroke;
      document.body.classList.add('dark');
      r.oscuro=getComputedStyle(el.querySelector('path.cg-ventas')).stroke;
      document.body.classList.remove('dark');
      return r;
    },{VENTAS,FIN,CLIENTES});
    assert.equal(grafica.lineas,2);
    assert.equal(grafica.puntos,24);
    assert.deepEqual(grafica.leyenda,['Ventas','Utilidad bruta']);
    assert.deepEqual(grafica.etiquetas,['Ventas','Utilidad'],'Cada línea tiene su nombre al final');
    assert.deepEqual(grafica.meses,['dic','ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov']);
    assert.equal(grafica.filasTabla,12);
    assert.deepEqual(grafica.kpis.slice(0,4),['C$ 100.00','C$ 60.00','C$ 40.00','C$ 30.00']);
    assert.deepEqual(grafica.periodos,['Este mes','Mes anterior','Este año','Año anterior','Todo']);
    assert.match(grafica.tooltip,/^Noviembre de 2026 Ventas C\$ 100\.00 Utilidad bruta C\$ 40\.00 1 venta$/);
    assert.equal(grafica.cruz,'visible');
    assert.equal(grafica.oculto,true);
    assert.equal(grafica.claro,'rgb(37, 99, 235)');
    assert.equal(grafica.oscuro,'rgb(59, 130, 246)');

    // ── Reportes (PDF) ──
    const rep=await page.evaluate(({VENTA_CRED,CLIENTES,INV,LOTES,PROV})=>{
      const v1=fromVenta({...VENTA_CRED,venta_cobros:[{id:1,fecha:'2026-11-01',monto:15,metodo_pago:'efectivo'}]});
      const v2=fromVenta({...VENTA_CRED,id:301,numero:'V-000011',fecha:'2026-11-10',vencimiento:'2026-12-10',subtotal:200,iva:30,total:230});
      const v3=fromVenta({...VENTA_CRED,id:302,numero:'V-000012',cliente_id:null,condicion:'contado',vencimiento:null,fecha:'2026-11-12',subtotal:50,iva:0,total:50,venta_cobros:[{id:3,fecha:'2026-11-12',monto:50}]});
      __estado({periodo:'mes',tab:'reportes',C:{ventas:[v1,v2,v3],cliCom:CLIENTES,inv:INV,lotes:LOTES,prov:PROV,
        comp:[fromCompra({id:60,proveedor_id:7,fecha:'2026-11-02',subtotal:70,iva:10.5,iva_pct:15,total:80.5,condicion:'contado',estado:'registrada',compra_items:[],compra_pagos:[]})],
        fin:[{id:1,tipo:'egreso',categoria:'pago_iva',monto:5,fecha:'2026-11-12'}]}});
      renderContabilidad();
      const tarjetas=[...document.querySelectorAll('.cont-reporte strong')].map(s=>s.textContent);
      __pdf.length=0;
      imprimirEstadoResultados(); imprimirBalanceGeneral(); imprimirReporteVentas(); imprimirCuentasPorCobrar(); imprimirEstadoCuenta(21);
      imprimirGananciaProductos(); imprimirReporteIva(); imprimirExistenciasLotes(); imprimirVenta(300);
      const texto=b=>{const d=document.createElement('div');d.innerHTML=b;return d.textContent.replace(/\s+/g,' ');};
      return {tarjetas,pdf:__pdf.map(p=>({titulo:p.titulo,texto:texto(p.body)}))};
    },{VENTA_CRED,CLIENTES,INV,LOTES,PROV});
    assert.equal(rep.tarjetas.length,9);
    const P=Object.fromEntries(rep.pdf.map(p=>[p.titulo.split(' — ')[0],p.texto]));
    assert.deepEqual(rep.pdf.map(p=>p.titulo),['Estado de resultados','Balance general','Reporte de ventas','Cuentas por cobrar','Estado de cuenta — Clínica Norte',
      'Ganancia por producto','Reporte de IVA','Existencias por lote','Venta V-000010 — Clínica Norte']);
    assert.match(P['Estado de resultados'],/Ventas netas \(2\)C\$ 250\.00/,'Solo noviembre: V-000011 y V-000012');
    assert.match(P['Reporte de ventas'],/Total \(sin anuladas\)C\$ 250\.00C\$ 30\.00C\$ 280\.00C\$ 50\.00C\$ 0\.00C\$ 230\.00/);
    assert.match(P['Cuentas por cobrar'],/C\$ 330\.00Total por cobrar/);
    assert.match(P['Cuentas por cobrar'],/Clínica Norte(C\$ 230\.00)C\$ 100\.00—(—)+C\$ 330\.00/,'230 por vencer y 100 vencidos 1–30 días');
    assert.match(P['Estado de cuenta'],/2026-10-01Venta V-000010.*C\$ 115\.00C\$ 115\.00.*2026-11-01Cobro V-000010.*C\$ 15\.00C\$ 100\.00.*2026-11-10Venta V-000011.*C\$ 230\.00C\$ 330\.00/,'Cargo, abono y saldo corrido');
    assert.match(P['Estado de cuenta'],/TotalesC\$ 345\.00C\$ 15\.00C\$ 330\.00/);
    assert.match(P['Reporte de IVA'],/C\$ 30\.00IVA cobrado \(ventas\) ?C\$ 10\.50IVA pagado \(compras\) ?C\$ 19\.50IVA a pagar ?C\$ 5\.00Pagado a la DGI/);
    assert.match(P['Existencias por lote'],/Guantes de nitrilo ML-BProveedor A.*15 caja.*Sin lote/);
    const valoracion=await page.evaluate(({INV,LOTES})=>{
      __estado({C:{inv:[{...INV[0],costo:null}],lotes:LOTES}});
      function leer() {
        imprimirExistenciasLotes();
        const doc=new DOMParser().parseFromString(__pdf.at(-1).body,'text/html');
        return {importe:doc.querySelectorAll('.kpi-val')[2].textContent, pie:doc.querySelector('tbody tr:last-child').textContent,
          sinLote:[...doc.querySelectorAll('tbody tr')].find(tr=>tr.children[1]?.textContent==='Sin lote').lastElementChild.textContent};
      }
      const mixto=leer(); C.lotes=[];
      const pendiente=leer(); C.inv[0].costo=0;
      return [mixto,pendiente,leer()];
    },{INV,LOTES});
    assert.deepEqual(valoracion,[{importe:'C$ 155.00',pie:'Subtotal conocidoC$ 155.00',sinLote:'Pendiente'},
      {importe:'Pendiente',pie:'Subtotal conocidoPendiente',sinLote:'Pendiente'},
      {importe:'C$ 0.00',pie:'TotalC$ 0.00',sinLote:'C$ 0.00'}]);
    assert.match(P['Venta V-000010'],/Comprobante de venta V-000010/);
    assert.match(P['Venta V-000010'],/RUC J031/);
    assert.match(P['Venta V-000010'],/L-A/);
    assert.match(P['Venta V-000010'],/Saldo pendiente: C\$ 100\.00/);
    assert.match(P['Balance general'],/Capital y saldos iniciales/);

    // ── Clínica con el módulo marcado: versión reducida con Finanzas e Inventario ──
    await page.setViewportSize({width:360,height:800});
    const clinica=await page.evaluate(()=>{
      document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
      document.getElementById('view-contabilidad').classList.add('active'); currentView='contabilidad';
      currentClinica={id:3,nombre:'Clínica Norte',tipo:'clinica'}; currentClinicaId=3;
      __estado({periodo:'mes',tab:'ventas',C:{ventas:[],cliCom:[],lotes:[],prov:[{id:7,nombre:'Proveedor A',activo:true}],
        inv:[{id:1,nombre:'Guantes',unidad:'caja',stock:30,costo:6,precio:10}],
        mov:[{id:1,invId:1,tipo:'salida',cantidad:10,fecha:'2026-11-03',motivo:'Uso en consulta'},
             {id:2,invId:1,tipo:'salida',cantidad:5,fecha:'2026-11-04',motivo:'Anulación de compra a Proveedor A'},
             {id:3,invId:1,tipo:'entrada',cantidad:40,fecha:'2026-11-02',motivo:'Compra a Proveedor A'},
             {id:4,invId:1,tipo:'salida',cantidad:2,fecha:'2026-10-20',motivo:'Uso en consulta'}],
        fin:[{id:1,tipo:'ingreso',categoria:'consulta',monto:1000,fecha:'2026-11-05'},{id:2,tipo:'ingreso',categoria:'factura',monto:500,fecha:'2026-11-06'},
             {id:3,tipo:'egreso',categoria:'alquiler',monto:300,fecha:'2026-11-01'},{id:4,tipo:'egreso',categoria:'compras',monto:200,fecha:'2026-11-02'},
             {id:5,tipo:'egreso',categoria:'pago_profesional',monto:200,fecha:'2026-11-07'}],
        comp:[fromCompra({id:80,proveedor_id:7,fecha:'2026-11-02',subtotal:400,iva:0,total:400,condicion:'credito',vencimiento:'2026-12-02',estado:'registrada',
          compra_items:[],compra_pagos:[{id:1,fecha:'2026-11-02',monto:200}]})]}});
      renderContabilidad();
      const ver=id=>getComputedStyle(document.getElementById(id)).display!=='none';
      const er=_estadoResultados();
      const r={tab:contTab,tabs:['resumen','ventas','cobrar','clientes','resultados','balance','reportes'].filter(t=>ver('tab-cont-'+t)),
        botones:[ver('btn-cont-cliente'),ver('btn-cont-venta')],nota:document.querySelector('#cont-aviso .cont-modo-nota')?.textContent||'',
        er:[er.ingresosVentas,er.costoVentas,er.totOtros,er.totGastos,er.bruta,er.neta],
        kpis:[...document.querySelectorAll('.cont-kpis h3')].map(h=>h.textContent),
        leyenda:[...document.querySelectorAll('.cg-leyenda span')].map(s=>s.textContent),
        etiquetas:[...document.querySelectorAll('#cont-grafica .cg-etiqueta')].map(t=>t.textContent),
        serie:_serieMensual(12).slice(-2)};
      switchContTab('cobrar'); r.cobrar=contTab;
      switchContTab('resultados'); r.resultados=document.getElementById('cont-panel-resultados').textContent.replace(/\s+/g,' ');
      switchContTab('balance'); r.balance=document.getElementById('cont-panel-balance').textContent.replace(/\s+/g,' ');
      switchContTab('reportes'); r.reportes=[...document.querySelectorAll('#cont-panel-reportes .cont-reporte strong')].map(s=>s.textContent);
      const fuera=[];
      for(const t of ['resumen','resultados','balance','reportes']) {
        switchContTab(t);
        fuera.push(...[...document.querySelectorAll('#view-contabilidad *')].filter(e=>{const b=e.getBoundingClientRect();return b.width&&b.right>innerWidth+1&&!e.closest('.tabs,.cg-tooltip');})
          .map(e=>t+': '+((e.className?.baseVal??e.className)||e.tagName)));
      }
      r.fuera=fuera.slice(0,4);
      r.visibles=document.getElementById('cont-panel-reportes').getBoundingClientRect().width>0;
      __pdf.length=0; imprimirEstadoResultados();
      const d=document.createElement('div'); d.innerHTML=__pdf[0].body; r.pdf=d.textContent.replace(/\s+/g,' ');
      currentClinica={id:9,nombre:'Distribuidora Demo',tipo:'empresa_medica'}; currentClinicaId=9; contTab='resumen'; renderContabilidad();
      r.vuelve={tabs:['ventas','cobrar','clientes'].every(t=>ver('tab-cont-'+t)),boton:ver('btn-cont-venta'),nota:!!document.querySelector('#cont-aviso .cont-modo-nota')};
      return r;
    });
    assert.equal(clinica.tab,'resumen','Ventas no existe en una clínica: se abre el resumen');
    assert.deepEqual(clinica.tabs,['resumen','resultados','balance','reportes']);
    assert.deepEqual(clinica.botones,[false,false],'Sin «+ Cliente» ni «+ Nueva venta»');
    assert.match(clinica.nota,/^Versión para clínicas/);
    assert.deepEqual(clinica.er,[0,60,1500,500,1440,940],'Ingresos de Finanzas; costo = 10 usadas a C$ 6 (la anulación no cuenta); sin el pago de compras');
    assert.deepEqual(clinica.kpis,['C$ 1500.00','C$ 60.00','C$ 500.00','C$ 940.00','C$ 200.00','C$ 180.00']);
    assert.deepEqual(clinica.leyenda,['Ingresos','Utilidad neta']);
    assert.deepEqual(clinica.etiquetas,['Ingresos','Utilidad']);
    assert.deepEqual(clinica.serie,[{mes:'2026-10',ventas:0,utilidad:-12,n:null},{mes:'2026-11',ventas:1500,utilidad:940,n:null}]);
    assert.equal(clinica.cobrar,'resumen','Por cobrar no existe en una clínica');
    assert.match(clinica.resultados,/Total ingresosC\$ 1500\.00/);
    assert.match(clinica.resultados,/\(−\) Costo de lo usado del inventario/);
    assert.doesNotMatch(clinica.resultados,/Ventas netas/);
    assert.doesNotMatch(clinica.balance,/Cuentas por cobrar/);
    assert.match(clinica.balance,/a costo promedio/);
    assert.deepEqual(clinica.reportes,['Estado de resultados','Balance general','Cuentas por pagar']);
    assert.equal(clinica.visibles,true,'La vista medida está en pantalla');
    assert.deepEqual(clinica.fuera,[],'La versión reducida cabe en 360px');
    assert.match(clinica.pdf,/Total ingresosC\$ 1500\.00/);
    assert.match(clinica.pdf,/Utilidad neta del períodoC\$ 940\.00/);
    assert.deepEqual(clinica.vuelve,{tabs:true,boton:true,nota:false},'En la empresa vuelve completo');
    await page.evaluate(()=>{currentClinica={id:3,nombre:'Clínica Norte',tipo:'clinica'};currentClinicaId=3;contTab='resumen';renderContabilidad();window.scrollTo(0,0);});
    await page.screenshot({path:path.join(process.env.TEMP||'/tmp','cont-clinica-360.png'),fullPage:true,animations:'disabled'});
    await page.evaluate(()=>{switchContTab('resultados');window.scrollTo(0,0);});
    await page.screenshot({path:path.join(process.env.TEMP||'/tmp','cont-clinica-resultados-360.png'),fullPage:true,animations:'disabled'});
    await page.evaluate(()=>{currentClinica={id:9,nombre:'Distribuidora Demo',tipo:'empresa_medica'};currentClinicaId=9;contTab='resumen';renderContabilidad();});
    await page.setViewportSize({width:1280,height:900});

    // ── Clientes: sin repetir y con sus días de crédito ──
    const cli=await page.evaluate(async({CLIENTES})=>{
      __estado({C:{cliCom:CLIENTES,ventas:[]}});
      abrirClienteCom(); document.getElementById('cli-com-nombre').value=' clínica norte ';
      await guardarClienteCom(); const repetido=__toasts.at(-1)[0];
      document.getElementById('cli-com-nombre').value='Farmacia Sur'; document.getElementById('cli-com-dias').value='15';
      __llamadas.length=0; await guardarClienteCom();
      return {repetido,insert:__llamadas.find(q=>q.t==='clientes_comerciales')?.datos};
    },{CLIENTES});
    assert.equal(cli.repetido,'error');
    assert.deepEqual([cli.insert.nombre,cli.insert.dias_credito,cli.insert.clinica_id,cli.insert.activo],['Farmacia Sur',15,9,true]);

    // ── Cómo se ve: cada pestaña y el formulario, en teléfono y escritorio ──
    for(const w of [360,390,430,1280]) {
      await page.setViewportSize({width:w,height:900});
      const m=await page.evaluate(({VENTA_CRED,CLIENTES,INV,LOTES,VENTAS,FIN})=>{
        document.querySelectorAll('.modal-overlay.open').forEach(x=>x.classList.remove('open'));
        const v1=fromVenta(VENTA_CRED), v2=fromVenta({...VENTA_CRED,id:301,numero:'V-000011',fecha:'2026-11-10',vencimiento:'2026-12-10'});
        __estado({periodo:'mes',C:{ventas:[v1,v2,...VENTAS.map(fromVenta)],cliCom:CLIENTES,inv:INV,lotes:LOTES,fin:FIN,comp:[]}});
        const fuera=el=>[...el.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.right>Math.min(innerWidth,el.getBoundingClientRect().right)+1&&!e.closest('.tabs,.cg-tooltip');}).map(e=>(e.className?.baseVal??e.className)||e.tagName).slice(0,4);
        const r={};
        for(const t of ['resumen','ventas','cobrar','clientes','resultados','balance','reportes']) {
          contTab=t; renderContabilidad();
          r[t]=fuera(document.getElementById('view-contabilidad'));
          r['activa-'+t]=[...document.querySelectorAll('#view-contabilidad .tab.active')].map(x=>x.id).filter(id=>id!=='tab-cont-'+t);
        }
        abrirNuevaVenta(); document.getElementById('venta-cliente').value='21';
        document.getElementById('venta-condicion').value='credito'; _ajustarCondicionVenta(true);
        document.getElementById('venta-con-iva').checked=true; _ajustarIvaVenta();
        cambiarLineaVenta(_lineasV()[0].id,'invId','1'); cambiarLineaVenta(_lineasV()[0].id,'cantidad','12'); agregarLineaVenta();
        r.venta=fuera(document.querySelector('#modal-venta .modal'));
        document.getElementById('modal-venta').classList.remove('open');
        abrirCobroVenta(300);
        r.cobro=fuera(document.querySelector('#modal-cobro-venta .modal'));
        document.getElementById('modal-cobro-venta').classList.remove('open');
        r.scroll=document.documentElement.scrollWidth-innerWidth;
        return r;
      },{VENTA_CRED,CLIENTES,INV,LOTES,VENTAS,FIN});
      for(const [k,v] of Object.entries(m)) if(k!=='scroll') assert.deepEqual(v,[],`${k} cabe en ${w}px`);
      assert.ok(m.scroll<=0,`Sin scroll horizontal a ${w}px`);
      const tmp=process.env.TEMP||'/tmp';
      for(const t of ['resumen','cobrar','resultados','balance']) {
        await page.evaluate(t=>{contTab=t;renderContabilidad();window.scrollTo(0,0);},t);
        await page.screenshot({path:path.join(tmp,`cont-${t}-${w}.png`),fullPage:true});
      }
      await page.evaluate(()=>{abrirNuevaVenta();document.getElementById('venta-cliente').value='21';document.getElementById('venta-condicion').value='credito';_ajustarCondicionVenta(true);
        document.getElementById('venta-con-iva').checked=true;_ajustarIvaVenta();cambiarLineaVenta(_lineasV()[0].id,'invId','1');const qi=document.querySelector('#venta-lineas [data-cantidad]');qi.value='12';qi.dispatchEvent(new Event('input'));
        const md=document.querySelector('#modal-venta .modal'); md.scrollTop=document.getElementById('venta-lineas').offsetTop-120;});
      await page.waitForTimeout(450);   // el formulario entra con una animación
      await page.evaluate(()=>{const md=document.querySelector('#modal-venta .modal'); md.scrollTop=document.getElementById('venta-lineas').offsetTop-160;});
      await page.screenshot({path:path.join(tmp,`cont-venta-${w}.png`),fullPage:false});
      // Buscador abierto: la lista cabe en el formulario, sin desbordar a lo ancho.
      await page.evaluate(()=>{const md=document.querySelector('#modal-venta .modal'); md.scrollTop=document.getElementById('venta-lineas').offsetTop-260;
        const campo=document.querySelector('#venta-lineas .prod-buscador-campo'); campo.focus(); campo.value='gu'; _abrirBuscadorProducto(campo);});
      const buscador=await page.evaluate(()=>{const md=document.querySelector('#modal-venta .modal'),lista=document.querySelector('#venta-lineas .prod-buscador-lista');
        const a=md.getBoundingClientRect(),b=lista.getBoundingClientRect();return {visible:!lista.hidden,dentro:b.left>=a.left-1&&b.right<=a.right+1,desborde:md.scrollWidth-md.clientWidth};});
      assert.deepEqual(buscador,{visible:true,dentro:true,desborde:0},`Buscador dentro del formulario a ${w}px`);
      await page.screenshot({path:path.join(tmp,`cont-buscador-${w}.png`),fullPage:false});
      await page.evaluate(()=>document.getElementById('modal-venta').classList.remove('open'));
      // Editar una venta: aviso, número y botón.
      await page.evaluate(async({VENTA_CRED,CLIENTES,INV,LOTES})=>{__estado({C:{inv:INV,lotes:LOTES,cliCom:CLIENTES,mov:[],ventas:[fromVenta(VENTA_CRED)]}});
        await abrirEditarVenta(300); document.querySelector('#modal-venta .modal').scrollTop=0;},{VENTA_CRED,CLIENTES,INV,LOTES});
      await page.waitForTimeout(450);
      const edicion=await page.evaluate(()=>{const md=document.querySelector('#modal-venta .modal');return md.scrollWidth-md.clientWidth;});
      assert.equal(edicion,0,`Edición sin scroll horizontal a ${w}px`);
      await page.screenshot({path:path.join(tmp,`cont-editar-venta-${w}.png`),fullPage:false});
      // Número que ya tiene otra venta: el aviso cabe bajo el campo.
      await page.evaluate(({VENTA_CRED})=>{C.ventas.push(fromVenta({...VENTA_CRED,id:302,numero:'V-000011',venta_cobros:[]}));
        const campo=document.getElementById('venta-numero');campo.value='V-000011';campo.dispatchEvent(new Event('input'));
        document.querySelector('#modal-venta .modal').scrollTop=0;},{VENTA_CRED});
      const conflicto=await page.evaluate(()=>{const md=document.querySelector('#modal-venta .modal'),caja=document.getElementById('venta-numero-conflicto');
        return {desborde:md.scrollWidth-md.clientWidth,visible:!caja.hidden,dentro:caja.getBoundingClientRect().right<=md.getBoundingClientRect().right};});
      assert.deepEqual(conflicto,{desborde:0,visible:true,dentro:true},`Aviso de número repetido a ${w}px`);
      await page.screenshot({path:path.join(tmp,`cont-numero-repetido-${w}.png`),fullPage:false});
      // Comparación de las dos ventas al guardar.
      await page.evaluate(()=>{window.__pendiente=guardarVenta();});
      await page.waitForTimeout(450);
      const comparar=await page.evaluate(()=>{const md=document.querySelector('#modal-comparar-ventas .modal');
        return {abierto:document.getElementById('modal-comparar-ventas').classList.contains('open'),desborde:md.scrollWidth-md.clientWidth,
          botonesDentro:[...md.querySelectorAll('#comparar-acciones .btn')].every(b=>b.getBoundingClientRect().right<=md.getBoundingClientRect().right+1)};});
      assert.deepEqual(comparar,{abierto:true,desborde:0,botonesDentro:true},`Comparación de ventas a ${w}px`);
      await page.screenshot({path:path.join(tmp,`cont-comparar-${w}.png`),fullPage:false});
      await page.evaluate(async()=>{document.querySelector('#comparar-acciones .btn').click();await window.__pendiente;});
      await page.evaluate(()=>{document.getElementById('modal-venta').classList.remove('open');_ventaEditando=null;C.ventas.pop();});
      await page.evaluate(()=>{abrirCobroVenta(300);});
      await page.waitForTimeout(450);
      await page.screenshot({path:path.join(tmp,`cont-cobro-${w}.png`),fullPage:false});
      await page.evaluate(()=>document.getElementById('modal-cobro-venta').classList.remove('open'));
      // Detalle con el estado del cobro y venta atrasada.
      await page.evaluate(({VENTA_CRED,CLIENTES})=>{__estado({C:{cliCom:CLIENTES,ventas:[fromVenta({...VENTA_CRED,venta_cobros:[{id:31,fecha:'2026-11-01',monto:15,numero_recibo:'R-1'}]})]}});verVenta(300);},{VENTA_CRED,CLIENTES});
      await page.waitForTimeout(450);
      const detalleAncho=await page.evaluate(()=>{const md=document.querySelector('#modal-venta-detalle .modal');return md.scrollWidth-md.clientWidth;});
      assert.equal(detalleAncho,0,`Detalle de venta sin scroll horizontal a ${w}px`);
      await page.screenshot({path:path.join(tmp,`cont-detalle-venta-${w}.png`),fullPage:false});
      await page.evaluate(()=>document.getElementById('modal-venta-detalle').classList.remove('open'));
      // Calendario anual del producto, con un día abierto, y la fila del producto con su botón 📅.
      await page.evaluate(({INV,MOVS_CAL})=>{__estado({C:{inv:INV,mov:MOVS_CAL,ventas:[]}});abrirCalendarioProducto(1);verDiaCalendario('2026-03-12');
        document.querySelector('#modal-cal-prod .modal').scrollTop=0;},{INV,MOVS_CAL});
      await page.waitForTimeout(450);
      const cal=await page.evaluate(()=>{const md=document.querySelector('#modal-cal-prod .modal'),dia=document.querySelector('.cal-dia');
        return {desborde:md.scrollWidth-md.clientWidth,celda:Math.round(dia.getBoundingClientRect().width)};});
      assert.equal(cal.desborde,0,`Calendario sin scroll horizontal a ${w}px`);
      assert(cal.celda>=18,`Los días se pueden tocar a ${w}px (${cal.celda}px)`);
      await page.screenshot({path:path.join(tmp,`cont-calendario-${w}.png`),fullPage:false});
      await page.evaluate(()=>{const md=document.querySelector('#modal-cal-prod .modal');md.scrollTop=document.getElementById('cal-prod-dia').offsetTop-260;});
      await page.screenshot({path:path.join(tmp,`cont-calendario-dia-${w}.png`),fullPage:false});
      await page.evaluate(()=>document.getElementById('modal-cal-prod').classList.remove('open'));
      await page.evaluate(()=>{document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));document.getElementById('view-inventario').classList.add('active');
        document.querySelectorAll('[id^="inv-panel-"]').forEach(x=>x.style.display='none');document.getElementById('inv-panel-productos').style.display='block';renderProductos('');window.scrollTo(0,0);});
      const fila=await page.evaluate(()=>{const f=document.querySelector('#tabla-inventario .inv-item');return {desborde:document.documentElement.scrollWidth-document.documentElement.clientWidth,
        botones:f.querySelectorAll('.inv-item-actions .btn').length,dentro:[...f.querySelectorAll('.inv-item-actions .btn')].every(b=>b.getBoundingClientRect().right<=f.getBoundingClientRect().right+1)};});
      assert.deepEqual(fila,{desborde:0,botones:6,dentro:true},`Fila del producto con 📅 a ${w}px`);
      await page.waitForTimeout(500);   // la vista entra con un fundido
      await page.screenshot({path:path.join(tmp,`cont-inventario-${w}.png`),fullPage:false});
      await page.evaluate(()=>{document.getElementById('view-inventario').classList.remove('active');document.getElementById('view-contabilidad').classList.add('active');});
      await page.evaluate(({INV,LOTES})=>{__estado({C:{inv:INV,lotes:LOTES.map(l=>l.id===12?{...l,fecha:'2026-11-08'}:l),mov:[{invId:1,tipo:'entrada',cantidad:15,fecha:'2026-11-08'}],ventas:[]}});
        abrirNuevaVenta();document.getElementById('venta-fecha').value='2026-11-01';const id=_lineasV()[0].id;cambiarLineaVenta(id,'invId','1');cambiarLineaVenta(id,'cantidad','20');
        const md=document.querySelector('#modal-venta .modal');md.scrollTop=document.getElementById('venta-atrasada').offsetTop-120;},{INV,LOTES});
      await page.waitForTimeout(450);
      await page.evaluate(()=>{const md=document.querySelector('#modal-venta .modal');md.scrollTop=document.getElementById('venta-atrasada').offsetTop-140;});
      await page.screenshot({path:path.join(tmp,`cont-atrasada-${w}.png`),fullPage:false});
      await page.evaluate(()=>document.getElementById('modal-venta').classList.remove('open'));
      // Buscador de ventas con resultados.
      await page.evaluate(({VENTA_CRED,CLIENTES})=>{__estado({C:{cliCom:CLIENTES,ventas:[fromVenta(VENTA_CRED),fromVenta({...VENTA_CRED,id:301,numero:'V-000011',fecha:'2026-11-10'})]}});
        contTab='ventas';ventasFiltro='todas';renderContabilidad();document.getElementById('ventas-buscar').value='clínica norte';renderVentas();window.scrollTo(0,0);},{VENTA_CRED,CLIENTES});
      const ventasAncho=await page.evaluate(()=>({doc:document.documentElement.scrollWidth-document.documentElement.clientWidth,info:!document.getElementById('ventas-busqueda-info').hidden}));
      assert.deepEqual(ventasAncho,{doc:0,info:true},`Ventas con búsqueda sin scroll horizontal a ${w}px`);
      await page.screenshot({path:path.join(tmp,`cont-ventas-buscar-${w}.png`),fullPage:false});
      await page.evaluate(()=>{document.getElementById('ventas-buscar').value='';contTab='resumen';});
      console.log(`Contabilidad ${w}px: ${tmp}/cont-*-${w}.png`);
    }
    console.log('OK: migración, lotes FIFO, venta de contado y al crédito, IVA manual, número de factura, edición de ventas y compras, recibo en el cobro, buscador de productos, cobros, anulación, compra con lotes, salida, kardex, resultados, balance, gráfica, reportes, clientes y layout.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
