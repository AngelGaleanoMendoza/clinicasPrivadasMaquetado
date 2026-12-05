// Revisión del día de Lumi en el Dashboard de una empresa: solo la ve el
// administrador de empresa, muestra lo que pide atención, pregunta si el
// inventario está al día y si hubo ingresos, recuerda las respuestas del día y
// lleva al formulario que corresponde. Se revisa en escritorio, teléfono y oscuro.
// Ejecutar con PLAYWRIGHT_MODULE apuntando a playwright; PLAYWRIGHT_CHROMIUM
// permite usar un Chromium propio en vez del canal msedge.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const raiz=path.join(__dirname,'..');
const salida=process.env.LUMI_DIA_CAPTURAS||'';

function datos() {
  const inv=[
    {id:1,nombre:'Aguja hipodérmica 21G (caja x100)',categoria:'material',unidad:'caja',stock_actual:24,stock_minimo:10,costo_unitario:80.5,precio_unitario:112},
    {id:2,nombre:'Guantes de nitrilo talla M (caja x100)',categoria:'material',unidad:'caja',stock_actual:6,stock_minimo:10,costo_unitario:185,precio_unitario:260},
    {id:3,nombre:'Jeringa 5 ml (caja x100)',categoria:'material',unidad:'caja',stock_actual:0,stock_minimo:5,costo_unitario:210,precio_unitario:295},
    {id:5,nombre:'Alcohol etílico 70% (galón)',categoria:'insumo',unidad:'unidad',stock_actual:14,stock_minimo:6,costo_unitario:240,precio_unitario:330,fecha_vencimiento:'2027-01-15',alerta_meses_antes:2},
    {id:6,nombre:'Suero fisiológico 0.9% 500 ml',categoria:'medicamento',unidad:'frasco',stock_actual:40,stock_minimo:20,costo_unitario:38,precio_unitario:55,fecha_vencimiento:'2026-11-30',alerta_meses_antes:1}];
  const mov=[
    [1,6,'entrada',40,'Excel · Apertura de inventario · Principal','2026-11-01'],
    [2,1,'entrada',30,'Compra a Distribuidora Médica Central · Fact. FC-1180','2026-11-03'],
    [3,2,'entrada',20,'Compra a Insumos del Pacífico · Fact. IP-332','2026-11-06'],
    [4,1,'salida',6,'Venta 4843 · Farmacia Gloria','2026-11-04'],
    // Una anulación devuelve producto, pero no es mercadería nueva.
    [5,1,'entrada',2,'Anulación de venta 4844','2026-12-03']
  ].map(([id,inventario_id,tipo,cantidad,motivo,fecha])=>({id,inventario_id,tipo,cantidad,motivo,fecha}));
  const it=(id,inv,cant,precio,costo)=>({id,inventario_id:inv,descripcion:'',cantidad:cant,precio_unitario:precio,costo_unitario:costo,subtotal:cant*precio,lote_id:null,lote:null,iva_pct:0,iva:0});
  const ventas=[
    {id:101,numero:'4843',cliente_id:21,fecha:'2026-11-04',condicion:'credito',vencimiento:'2026-12-04',subtotal:672,iva:0,total:672,estado:'registrada',iva_pct:0,
      venta_items:[it(1,1,6,112,80.5)],venta_cobros:[]},
    {id:102,numero:'4847',cliente_id:21,fecha:'2026-11-25',condicion:'credito',vencimiento:'2026-12-25',subtotal:1980,iva:0,total:1980,estado:'registrada',iva_pct:0,
      venta_items:[it(2,5,6,330,240)],venta_cobros:[]}];
  return {inv,mov,ventas,cliCom:[{id:21,nombre:'Farmacia Gloria',dias_credito:30}]};
}

(async()=>{
  const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM?{executablePath:process.env.PLAYWRIGHT_CHROMIUM}:{channel:'msedge'});
  const errores=[];
  const origen='http://localhost:38761';
  async function abrir(opciones={}) {
    const ctx=await browser.newContext({locale:'es-NI',timezoneId:'America/Managua',viewport:opciones.viewport||{width:1280,height:900},
      deviceScaleFactor:opciones.dsf||1,isMobile:!!opciones.movil,hasTouch:!!opciones.movil});
    const p=await ctx.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror',e=>errores.push(e.message));
    await p.route('**/*',r=>{
      const u=new URL(r.request().url());
      if(u.origin===origen) return r.fulfill({path:path.join(raiz,u.pathname==='/'?'index.html':u.pathname)});
      if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript',body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
      return r.abort();
    });
    await p.goto(origen);
    await p.waitForTimeout(400);
    await p.evaluate(([d,usuario,dia])=>{
      sb.from=()=>{const b={select(){return b;},eq(){return b;},neq(){return b;},in(){return b;},gte(){return b;},lte(){return b;},order(){return b;},limit(){return b;},
        not(){return b;},range(){return b;},single(){return b;},maybeSingle(){return b;},insert(){return b;},update(){return b;},delete(){return b;},
        then(ok,ko){return Promise.resolve({data:[],error:null}).then(ok,ko);}};return b;};
      hoy=()=>dia; loadAll=async()=>{};
      currentClinicaId=10; currentClinica={id:10,tipo:'empresa_medica',nombre:'Distribuidora Demo'};
      currentUser=usuario;
      C.inv=d.inv.map(fromInv); C.mov=d.mov.map(fromMov); C.lotes=[]; C.prov=[]; C.comp=[];
      C.cliCom=d.cliCom.map(fromCliCom); C.ventas=d.ventas.map(fromVenta); C.fin=[];
      document.getElementById('login-screen').style.display='none';
      document.getElementById('loading-overlay').classList.remove('show','boot');
      document.getElementById('app').classList.add('visible');
      applyRoleMenu();
    },[datos(),opciones.usuario||{id:'u1',name:'Ana López',role:'Admin. Empresa',avatar:'AL',key:'admin_empresa',permisos:['inventario','finanzas','contabilidad','estadisticas','exportar']},opciones.dia||'2026-12-05']);
    if(opciones.oscuro) await p.evaluate(()=>document.body.classList.add('dark'));
    await p.evaluate(async()=>{await navigate('dashboard');window.scrollTo(0,0);});
    await p.waitForTimeout(250);
    return {ctx,p};
  }
  const texto=(p,sel)=>p.$eval(sel,e=>e.textContent.replace(/\s+/g,' ').trim());
  const sinDesborde=async(p,etiqueta)=>{
    const m=await p.evaluate(()=>{
      const el=document.getElementById('lumi-dia'), r=el.getBoundingClientRect();
      const fuera=[...el.querySelectorAll('*')].filter(x=>{const b=x.getBoundingClientRect();return b.width&&(b.right>r.right+1||b.left<r.left-1);}).map(x=>x.className||x.tagName);
      return {doc:document.documentElement.scrollWidth,vista:document.documentElement.clientWidth,fuera};
    });
    assert.ok(m.doc<=m.vista,`${etiqueta}: la página se desborda a lo ancho (${m.doc} > ${m.vista})`);
    assert.deepEqual(m.fuera,[],`${etiqueta}: hay elementos que salen de la tarjeta`);
  };
  const foto=async(p,nombre)=>{ if(salida) await p.locator('#lumi-dia').screenshot({path:path.join(salida,nombre+'.png')}); };

  try {
    if(salida) fs.mkdirSync(salida,{recursive:true});

    // 1. El administrador de empresa ve la revisión con lo que pide atención hoy.
    let {ctx,p}=await abrir();
    assert.ok(await p.$('#lumi-dia'),'El admin de empresa debe ver la revisión del día');
    assert.match(await texto(p,'#lumi-dia .lumi-dia-estado'),/2 preguntas por responder/);
    const veo=await texto(p,'#lumi-dia .lumi-dia-veo');
    assert.match(veo,/2 productos por reponer/);
    assert.match(veo,/1 producto vencido/);
    assert.match(veo,/1 por vencer/);
    assert.match(veo,/Ingresos de hoy: 0/);
    assert.match(veo,/1 cobro vencido · C\$ 672\.00/);
    const sistema=await texto(p,'#lumi-dia [data-pregunta="ingresos"] .lumi-dia-sistema');
    assert.match(sistema,/hoy no hay ingresos/);
    assert.match(sistema,/Fact\. IP-332/,'El último ingreso es la compra, no la anulación de una venta');
    assert.equal(await p.$$eval('#lumi-dia .lumi-dia-op[aria-pressed="true"]',b=>b.length),0);
    await foto(p,'01-escritorio-pendiente');

    // 2. «No, falta registrar» muestra qué hacer y los botones para hacerlo.
    await p.click('#lumi-dia [data-pregunta="alDia"] .lumi-dia-op:nth-child(2)');
    assert.equal(await p.evaluate(()=>document.activeElement?.textContent.trim()),'⚠️ No, falta registrar','El foco queda en la respuesta elegida, no en «Sí»');
    const guia=await texto(p,'#lumi-dia [data-pregunta="alDia"] .lumi-dia-guia');
    assert.match(guia,/Registra lo que falte antes de vender/);
    for(const b of ['🛒 Compra','📥 Entrada','📤 Salida','🧾 Venta','✔ Ya quedó al día']) assert.ok(guia.includes(b),'Falta el botón '+b);
    assert.ok(await p.$eval('#lumi-dia [data-pregunta="alDia"]',e=>e.classList.contains('en-curso')));
    assert.match(await texto(p,'#lumi-dia .lumi-dia-estado'),/2 preguntas/,'«No» deja la pregunta abierta hasta registrar');
    await foto(p,'02-falta-registrar');

    // 3. «Ya quedó al día» la cierra; «No, hoy no» cierra la segunda y la tarjeta se compacta.
    await p.click('#lumi-dia [data-pregunta="alDia"] .lumi-dia-guia .btn-primary');
    assert.match(await texto(p,'#lumi-dia .lumi-dia-estado'),/1 pregunta por responder/);
    assert.match(await texto(p,'#lumi-dia [data-pregunta="alDia"]'),/quedó al día/);
    await p.click('#lumi-dia [data-pregunta="ingresos"] .lumi-dia-op:nth-child(2)');
    assert.match(await texto(p,'#lumi-dia .lumi-dia-estado'),/Lista por hoy/);
    assert.ok(await p.$('#lumi-dia .lumi-dia-compacta'),'Con todo respondido queda la versión corta');
    assert.match(await texto(p,'#lumi-dia .lumi-dia-compacta'),/se registró lo que faltaba\) · sin ingresos nuevos hoy/);
    assert.ok((await p.$$eval('.toast',t=>t.map(x=>x.textContent).join(' '))).includes('Revisión del día lista'));
    const guardado=await p.evaluate(()=>JSON.parse(localStorage.getItem('lm_lumi_dia:u1:10')));
    assert.deepEqual(guardado,{fecha:'2026-12-05',alDia:'corregido',ingresos:'no'});
    await foto(p,'03-lista');

    // 4. Al volver al Dashboard ese día sigue respondida; al día siguiente pregunta otra vez.
    await p.evaluate(async()=>{await navigate('inventario');await navigate('dashboard');});
    assert.ok(await p.$('#lumi-dia .lumi-dia-compacta'),'Las respuestas valen por el día');
    await p.click('#lumi-dia .lumi-dia-compacta .btn');
    assert.ok(await p.$('#lumi-dia .lumi-dia-preguntas'),'«Ver revisión» abre las preguntas');
    assert.equal(await p.$$eval('#lumi-dia .lumi-dia-op[aria-pressed="true"]',b=>b.map(x=>x.textContent.trim()).join('|')),'✅ Sí, está al día|No, hoy no');
    await p.click('#lumi-dia .lumi-dia-pie button');
    assert.ok(await p.$('#lumi-dia .lumi-dia-compacta'),'«Ocultar» vuelve a la versión corta');
    await p.evaluate(async()=>{hoy=()=>'2026-12-06';await navigate('dashboard');});
    assert.match(await texto(p,'#lumi-dia .lumi-dia-estado'),/2 preguntas por responder/,'Al día siguiente vuelve a preguntar');

    // 5. «Sí, llegó mercadería» lleva a registrar la compra.
    await p.click('#lumi-dia [data-pregunta="ingresos"] .lumi-dia-op:nth-child(1)');
    const guiaIng=await texto(p,'#lumi-dia [data-pregunta="ingresos"] .lumi-dia-guia');
    assert.match(guiaIng,/con factura del proveedor/);
    await p.click('#lumi-dia [data-pregunta="ingresos"] .lumi-dia-guia button:has-text("Registrar compra")');
    await p.waitForTimeout(250);
    assert.equal(await p.evaluate(()=>currentView),'inventario');
    assert.equal(await p.evaluate(()=>invTab),'compras');
    assert.ok(await p.$('#modal-compra.open'),'Debe abrirse el formulario de compra');
    await p.evaluate(()=>closeModal('modal-compra'));
    // Registrada la compra, Lumi lo nota y lo dice dentro de la pregunta.
    await p.evaluate(async()=>{C.mov.push(fromMov({id:50,inventario_id:2,tipo:'entrada',cantidad:12,motivo:'Compra a Insumos del Pacífico · Fact. IP-350',fecha:hoy()}));await navigate('dashboard');});
    assert.match(await texto(p,'#lumi-dia [data-pregunta="ingresos"] .lumi-dia-guia'),/Ya veo 1 ingreso registrado hoy/);
    assert.match(await texto(p,'#lumi-dia .lumi-dia-veo'),/Ingresos de hoy: 1/);
    await p.click('#lumi-dia [data-pregunta="ingresos"] .lumi-dia-guia button:has-text("Ya lo registré")');
    assert.match(await texto(p,'#lumi-dia [data-pregunta="ingresos"]'),/quedaron registrados/);
    // Los datos llevan a su pantalla: cobros vencidos → Por cobrar.
    await p.click('#lumi-dia .lumi-dia-dato.alerta:has-text("cobro vencido")');
    await p.waitForTimeout(200);
    assert.equal(await p.evaluate(()=>currentView+'/'+contTab),'contabilidad/cobrar');

    // 6. El panel de Lumi también la ofrece y lleva de vuelta a la revisión.
    await p.evaluate(()=>abrirLumi());
    assert.match(await texto(p,'#lumi .lumi-caso-dia'),/Te falta 1 pregunta/);
    await p.click('#lumi .lumi-caso-dia button');
    await p.waitForTimeout(400);
    assert.equal(await p.evaluate(()=>currentView),'dashboard');
    assert.ok(await p.$('#lumi-dia .lumi-dia-preguntas'));
    await ctx.close();

    // 7. Solo el rol de administrador de empresa: otros usuarios de la empresa no la ven.
    ({ctx,p}=await abrir({usuario:{id:'u2',name:'Luis Bodega',role:'Bodega',avatar:'LB',key:'recepcion',permisos:['inventario','contabilidad']}}));
    assert.equal(await p.$('#lumi-dia'),null,'Un usuario que no es admin de empresa no ve la revisión');
    await p.evaluate(()=>abrirLumi());
    assert.equal(await p.$('#lumi .lumi-caso-dia'),null,'Ni en el panel de Lumi');
    await ctx.close();
    // Un admin de empresa sin permiso de inventario tampoco: no podría registrar nada.
    ({ctx,p}=await abrir({usuario:{id:'u3',name:'Eva',role:'Admin. Empresa',avatar:'EV',key:'admin_empresa',permisos:['finanzas']}}));
    assert.equal(await p.$('#lumi-dia'),null);
    await ctx.close();

    // 7b. Las cifras del inicio caben enteras en pantallas de laptop (antes se cortaban: «C$ 5,250.0»).
    for(const ancho of [1152,1280,1440]) {
      ({ctx,p}=await abrir({viewport:{width:ancho,height:900}}));
      const cortadas=await p.$$eval('.empresa-kpis .stat-card',cs=>cs.map(c=>{
        const h=c.querySelector('.stat-info h3'), rc=c.getBoundingClientRect(), rh=h.getBoundingClientRect();
        return {txt:h.textContent.trim(),cortada:h.scrollWidth>h.clientWidth+1||rh.right>rc.right-4};
      }).filter(x=>x.cortada).map(x=>x.txt));
      assert.deepEqual(cortadas,[],`${ancho} px: cifras cortadas en el inicio`);
      await ctx.close();
    }

    // 8. Cómo se ve: escritorio oscuro y teléfonos de 360 a 430 px, sin desbordes.
    ({ctx,p}=await abrir({oscuro:true,dsf:salida?2:1}));
    await p.click('#lumi-dia [data-pregunta="alDia"] .lumi-dia-op:nth-child(2)');
    await sinDesborde(p,'escritorio oscuro');
    await foto(p,'04-oscuro');
    await ctx.close();
    for(const ancho of [360,390,430]) {
      ({ctx,p}=await abrir({viewport:{width:ancho,height:800},movil:true,dsf:salida?2:1}));
      await sinDesborde(p,ancho+' px pendiente');
      const alto=await p.$eval('#lumi-dia .lumi-dia-op',b=>b.getBoundingClientRect().height);
      assert.ok(alto>=40,`${ancho} px: los botones de respuesta deben medir al menos 40 px (${alto})`);
      await p.click('#lumi-dia [data-pregunta="ingresos"] .lumi-dia-op:nth-child(1)');
      await sinDesborde(p,ancho+' px con guía');
      if(ancho===390) await foto(p,'05-telefono-390');
      await p.click('#lumi-dia [data-pregunta="ingresos"] .lumi-dia-guia .btn-primary');
      await p.click('#lumi-dia [data-pregunta="alDia"] .lumi-dia-op:nth-child(1)');
      await sinDesborde(p,ancho+' px lista');
      if(ancho===360) await foto(p,'06-telefono-360-lista');
      await ctx.close();
    }

    assert.deepEqual(errores,[],'Errores en la página: '+errores.join(' | '));
    console.log('lumi-dia: ok');
  } finally {
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exit(1);});
