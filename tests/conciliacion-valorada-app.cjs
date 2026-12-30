const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const XLSX=require('../js/vendor/xlsx-0.20.3.full.min.js');
const {vincular}=require('../js/conciliacion-fisica.js');
const playwright=process.env.PLAYWRIGHT_MODULE||'playwright';
let instalado=true;
try {require.resolve(playwright);} catch(e) {if (e.code!=='MODULE_NOT_FOUND') throw e; instalado=false;}

const libro=()=>{
  const wb=XLSX.utils.book_new();
  const hoja=XLSX.utils.aoa_to_sheet([
    ['Inventario físico al 30/11/2025'],
    ['Producto','Categoría','Existencia','Costo unitario base','Valor conocido','Conteo físico','Diferencia','Saldo final','Costo unitario base','Valor total','Nota','Costo a conciliar'],
    ['Sin saldo','Material','0 unidad',0,0,null,null,null,0,0,'',0],
    ['Hilo','Material','14 unidad',18.9824,265.7536,14,null,14,18.9824,265.7536,'<b>Ver</b>',18.9824],
    ['Sonda','Material','6 unidad',9.0143,54.0858,6,null,6,9.0143,54.0858,'',9.0143],
    ['Jeringa','Material','1 caja',431.25,431.25,0,null,0,431.25,0,'',431.25],
    ['Otro','Material','1 caja',21,21,0,null,0,21,0,'',21],
    [null,null,null,null,null,null,null,null,null,319.8394]
  ]);
  XLSX.utils.book_append_sheet(wb,hoja,'30-11-2025');
  return {name:'Prueba.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:Buffer.from(XLSX.write(wb,{bookType:'xlsx',type:'buffer'}))};
};

test('El formato anterior no envía una orden de valoración',()=>{
  const sinCosto={fila:2,nombre:'Prueba',unidad:'unidad',nota:'',existencia:1,conteo:0,pendiente:true};
  assert.deepEqual(vincular([sinCosto]),[{...sinCosto,par:null}]);
  const actual={...sinCosto,costo_excel:null,valor_excel:0,solo_referencia:false,marcada:true};
  assert.deepEqual(vincular([actual]),[{...actual,par:null}]);
});

test('Costos y rectificaciones requieren selección explícita en la vista de inventario completo',
  {skip:instalado?false:'La integración requiere Playwright'},async()=>{
    const {chromium}=require(playwright);
    const navegador=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM?{executablePath:process.env.PLAYWRIGHT_CHROMIUM}:{channel:'msedge'});
    const errores=[];
    try {
      const p=await navegador.newPage({viewport:{width:1260,height:850},timezoneId:'America/Managua'});
      p.setDefaultTimeout(6500);
      p.on('pageerror',e=>errores.push(e.message));
      const origen='http://localhost:37946';
      await p.context().route('**/*',r=>{
        const u=new URL(r.request().url());
        if (u.origin===origen) return r.fulfill({path:path.join(__dirname,'..',u.pathname==='/'?'index.html':u.pathname)});
        if (u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript',
          body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
        return r.abort();
      });
      await p.goto(origen);
      await p.evaluate(async()=>{
        currentClinicaId=10;
        currentClinica={id:10,tipo:'empresa_medica',nombre:'Empresa de prueba'};
        currentUser={id:'demo',key:'admin_empresa',permisos:['inventario']};
        document.getElementById('login-screen').style.display='none';
        document.getElementById('loading-overlay').classList.remove('show','boot');
        document.getElementById('app').classList.add('visible');
        const historial=[];
        sb.from=()=>{const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>({data:historial})};return q;};
        let antiguo=true;
        sb.rpc=async(_,args)=>{
          if (antiguo) {antiguo=false;return {data:{filas:[]}};}
          const filas=args.p_filas.map((f,i)=>({...f,stock:f.existencia,actual:f.existencia,kardex:f.existencia,
            estado:['referencia','costo','costo','ajuste','bloqueado'][i],costo_anterior:[0,21,7.82,431.25,21][i],
            valor_anterior:[0,294,46.92,431.25,21][i],objetivo:f.conteo,delta:f.conteo-f.existencia,
            ajustar_costo:i===1||i===2,rectifica:i===1,importe:431.25,aviso:'Revisa la ficha'}));
          if (historial.length && !args.p_confirmar) for (const {fila} of window.seleccion) {
            Object.assign(filas.find(f=>f.fila===fila),{estado:'igual',ajustar_costo:false,rectifica:false});
          }
          if (!args.p_confirmar) return {data:{valoracion:true,valor_excel:319.84,valor_sistema:793.17,sin_costo:0,
            posteriores:true,fuera_excel:[{nombre:'<b>Otro</b>',stock:1,unidad:'caja'}],revision:'demo',filas}};
          window.seleccion=args.p_seleccion;
          const recibo={id:'12345678',fecha:args.p_fecha,filas:filas.filter(f=>window.seleccion.some(s=>s.fila===f.fila))};
          historial.push(recibo);
          return {data:recibo};
        };
        loadAll=async()=>{};
        renderInventario();
        applyRoleMenu();
        await navigate('inventario');
      });
      await p.click('#btn-conciliar-fisico');
      await p.setInputFiles('#cf-archivo',libro());
      await p.getByText(/ejecuta migracion_conciliacion_fisica/).waitFor();
      assert.equal(await p.isDisabled('#cf-confirmar'),true);
      await p.click('#cf-revisar');
      await p.waitForSelector('#cf-vista .cf-totales');
      assert.match(await p.innerText('.cf-totales'),/319.84[\s\S]*793.17[\s\S]*-473.33/);
      assert.match(await p.innerText('#cf-vista'),/18.9824/);
      assert.match(await p.innerText('#cf-vista'),/9.0143/);
      assert.equal(await p.locator('#cf-vista small b,#cf-vista details p b').count(),0);
      assert.equal(await p.locator('[data-fila="3"],[data-fila="7"]').count(),0);
      assert.equal(await p.locator('.cf-valorada tbody tr:visible').count(),4);
      await p.click('#cf-vista details:not(.cf-nota) summary');
      assert.equal(await p.locator('.cf-valorada tbody tr:visible').count(),5);
      await p.click('#cf-desmarcar');
      await p.click('#cf-cantidades');
      assert.equal(await p.locator('#cf-vista input:checked').count(),1);
      assert.equal(await p.isChecked('[data-fila="6"]'),true);
      await p.click('#cf-desmarcar');
      await p.check('[data-fila="4"]');
      await p.check('[data-fila="5"]');
      await p.setViewportSize({width:375,height:770});
      assert.equal(await p.evaluate(()=>{const c=document.querySelector('#modal-conteo .cf-cuerpo');return c.scrollWidth<=c.clientWidth+1;}),true);
      await p.click('#cf-confirmar');
      assert.match(await p.innerText('#mc-msg'),/Cambios de costo \(2\).*lotes disponibles/);
      assert.match(await p.innerText('#mc-msg'),/Rectificaciones \(1\)/);
      await p.click('#mc-ok');
      await p.waitForSelector('#cf-recibos details');
      await p.getByText(/2 filas por revisar/).waitFor();
      assert.equal(await p.locator('#cf-vista input:checked').count(),0);
      assert.equal(await p.isDisabled('#cf-confirmar'),true);
      assert.deepEqual(await p.evaluate(()=>window.seleccion),[
        {fila:4,motivo:'conteo',acepta_costo:true,acepta_rectificacion:true},
        {fila:5,motivo:'conteo',acepta_costo:true}
      ]);
      await p.click('#cf-recibos summary');
      assert.match(await p.innerText('#cf-recibos'),/Costo base .*21.00.*18.9824/);
      assert.match(await p.innerText('#cf-recibos'),/Rectificación del corte/);
      assert.deepEqual(errores,[]);
    } finally {await navegador.close();}
  });
