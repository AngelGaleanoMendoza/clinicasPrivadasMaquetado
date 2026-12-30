// Edge + aplicación y migraciones reales en memoria, sin consultar ningún servidor.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {preparar,libro,leer}=require('./fixtures/conteo.cjs');
const {vincular}=require('../js/conciliacion-fisica.js');
const modulo=process.env.PGLITE_MODULE||'@electric-sql/pglite';
let disponible=true;
try {require.resolve(modulo);} catch(e) {if (e.code!=='MODULE_NOT_FOUND') throw e; disponible=false;}
const origen='http://localhost:37841';
const raiz=path.resolve(__dirname,'..');
const ejemplo=()=>Buffer.from(libro([
  ['Gasas','General','5 unidad',7.5,37.5,3,null,null,null,null,'<b>Ya hubo una venta</b>'],
  ['Sondas','General','5 unidad',8,40,3,null,null,null,null,'Quitar 2'],
  ['Muestra','General','2 unidad','—','Pendiente',null,null,null,null,null,'Quitar'],
  ['Guantes A','General','4 caja',172.5,690,0,null,null,null,null,'Mandar al Destino'],
  ['Guantes B Destino','General','38 caja',172.5,6555,42,null,null,null,null,'Sumarlos al Destino'],
  ['Ambiguo','General','2 unidad',4,8,1],
  ['Fuera del conteo','General','1 unidad',2,2,0],
  ['Algodón','General','1 unidad',5,5,2,null,null,null,null,'Poner 1']
],['A4','C5','A6','F7','F8','A9','A11'],'Inventario físico al 30/11/2025'));

test('No convertir un traslado sin contraparte en una salida',()=>{
  assert.throws(()=>vincular([{fila:4,nombre:'Artículo A',unidad:'par',nota:'Mandar a destino',existencia:4,conteo:0}]),/traslado/);
});

test('Desde el Excel con resaltado hasta el comprobante de conciliación en Empresa',
  {skip:disponible?false:'Instala @electric-sql/pglite para probar la integración'},async()=>{
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
  const {PGlite}=require(modulo);
  const db=new PGlite();
  const navegador=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM?{executablePath:process.env.PLAYWRIGHT_CHROMIUM}:{channel:'msedge'});
  const errores=[];
  try {
    await preparar(db);
    await db.exec(leer('migracion_conciliacion_fisica.sql'));
    await db.exec("UPDATE inventario SET nombre='Guantes B Destino' WHERE id=4; SET ROLE authenticated;");
    const p=await navegador.newPage({viewport:{width:1280,height:820},timezoneId:'America/Managua'});
    p.setDefaultTimeout(6000);
    p.on('pageerror',e=>errores.push(e.message));
    await p.context().route('**/*',r=>{
      const u=new URL(r.request().url());
      if(u.origin===origen) return r.fulfill({path:path.join(raiz,u.pathname==='/'?'index.html':u.pathname)});
      if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript',
        body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
      return r.abort();
    });
    await p.goto(origen);
    await p.exposeFunction('conciliarLocal',async ({p_clinica,p_fecha,p_filas,p_confirmar,p_revision,p_seleccion})=>{
      const {rows}=await db.query('SELECT public.conciliar_inventario_fisico($1,$2,$3,$4,$5,$6) AS r',
        [p_clinica,p_fecha,JSON.stringify(p_filas),p_confirmar,p_revision,JSON.stringify(p_seleccion)]);
      return {data:rows[0].r};
    });
    await p.exposeFunction('historialLocal',async()=>({data:(await db.query('SELECT id,fecha,filas FROM conciliaciones_fisicas')).rows}));
    await p.evaluate(()=>{
      currentClinicaId=10; currentClinica={id:10,tipo:'clinica',nombre:'Empresa de prueba'};
      currentUser={id:'demo',key:'admin_empresa',permisos:['inventario']};
      document.getElementById('login-screen').style.display='none';
      document.getElementById('loading-overlay').classList.remove('show','boot');
      document.getElementById('app').classList.add('visible');
      sb.rpc=(nombre,args)=>window.conciliarLocal(args);
      sb.from=()=>{const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>window.historialLocal()};return q;};
      loadAll=async()=>{window.recargado=true;};
      renderInventario();
    });
    assert.equal(await p.locator('#btn-conciliar-fisico').isVisible(),false);
    await p.evaluate(async()=>{currentClinica.tipo='empresa_medica'; applyRoleMenu(); await navigate('inventario');});
    await p.click('#btn-conciliar-fisico');
    const fechasDistintas=libro([
      ['Gasas','General','5 unidad',7.5001,37.5005,3],
      ['Sondas','General','5 unidad',8,40,null,null,null,null,0]
    ],['A4','C5'],'Inventario físico al 30/11/2025','29-11-2025');
    await p.setInputFiles('#cf-archivo',{name:'Fechas.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(fechasDistintas)});
    await p.getByText(/La pestaña indica 29.*el título 30/).waitFor();
    assert.equal(await p.inputValue('#cf-fecha'),'');
    assert.equal(await p.isDisabled('#cf-confirmar'),true);
    assert.equal(await p.isDisabled('#cf-revisar'),true);
    await p.fill('#cf-fecha','2025-11-29');
    await p.click('#cf-revisar');
    await p.waitForSelector('#cf-vista tbody tr');
    assert.match(await p.innerText('#cf-mensaje'),/Revisión al 29/);
    assert.match(await p.innerText('#cf-vista .cf-barra'),/1 sin conteo · 1 bloqueada/);
    assert.match(await p.innerText('#cf-vista'),/F5 está vacía/);
    assert.equal(await p.locator('#cf-vista [data-fila="5"]').count(),0);
    assert.equal(await p.isEnabled('#cf-confirmar'),true);
    assert.equal((await db.query('SELECT * FROM conciliaciones_fisicas')).rows.length,0);
    await p.setInputFiles('#cf-archivo',{name:'Conteo.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:ejemplo()});
    await p.waitForSelector('#cf-vista tbody tr');
    assert.equal(await p.locator('#cf-vista tbody tr').count(),7);
    assert.equal(await p.locator('#cf-vista small b').count(),0);
    assert.match(await p.innerText('#cf-vista'),/Corregir solo la ficha/);
    assert.equal(await p.locator('#cf-vista input:checked').count(),3);
    assert.equal(await p.inputValue('#cf-vista select'),'');
    await p.check('[data-fila="7"]');
    assert.equal(await p.isChecked('[data-fila="8"]'),true);
    await p.uncheck('[data-fila="8"]');
    assert.equal(await p.isChecked('[data-fila="7"]'),false);
    await p.setViewportSize({width:375,height:770});
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(()=>{const el=document.querySelector('#modal-conteo .cf-cuerpo');return el.scrollWidth<=el.clientWidth+1;}),true);
    await p.click('#cf-confirmar');
    await p.click('#mc-cancel');
    assert.equal((await db.query('SELECT * FROM conciliaciones_fisicas')).rows.length,0);
    await p.selectOption('#cf-vista select','obsoleto');
    await p.click('#cf-confirmar');
    await p.click('#mc-ok');
    await p.waitForFunction(()=>window.recargado);
    assert.match(await p.innerText('#cf-mensaje'),/4 filas confirmadas, 1 sin movimiento/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM inventario_movimientos WHERE inventario_id=1')).rows[0].n,2);
    assert.equal(await p.isDisabled('#cf-confirmar'),true);
    await p.waitForSelector('#cf-recibos details');
    await p.click('#cf-revisar');
    await p.waitForSelector('#cf-vista tbody tr');
    assert.equal(await p.locator('#cf-vista input:checked').count(),0);
    await p.click('#cf-cerrar');
    await p.click('#inv-action-btns button:has-text("Importar Excel")');
    await p.setInputFiles('#excel-archivos',{name:'Conteo.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:ejemplo()});
    await p.waitForSelector('#cf-vista tbody tr');
    assert.equal(await p.isVisible('#modal-importar-excel'),false);
    assert.equal(await p.locator('#cf-vista input:checked').count(),0);
    assert.deepEqual(errores,[]);
  } finally {await navegador.close(); await db.close();}
});
