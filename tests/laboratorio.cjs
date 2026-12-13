// Módulo de laboratorio con app, estilos y navegación reales. Se simula el almacenamiento.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const raiz = path.join(__dirname, '..');

(async () => {
  const navegador = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  try {
    const origen = 'http://localhost:38762';
    const p = await navegador.newPage({viewport:{width:1280,height:900},locale:'es-NI',timezoneId:'America/Managua'});
    await p.route('**/*', ruta => {
      const url = new URL(ruta.request().url());
      if(url.origin === origen) return ruta.fulfill({path:path.join(raiz, url.pathname === '/' ? 'index.html' : url.pathname)});
      if(url.href.includes('@supabase/supabase-js')) return ruta.fulfill({contentType:'text/javascript',
        body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
      return ruta.abort();
    });
    await p.goto(origen);
    const errores = [];
    p.on('pageerror', e => errores.push(e.message));
    await p.evaluate(() => {
      hoy = () => '2026-12-11';
      currentClinicaId = 10; currentClinica = {id:10,tipo:'clinica',nombre:'Clínica de prueba'};
      currentUser = {id:'usuario',key:'medico',name:'Profesional',permisos:['examenes','pacientes','citas']};
      C.p = [fromP({id:5,nombre:'Paciente',apellidos:'Uno'}),fromP({id:6,nombre:'Paciente',apellidos:'Dos'})];
      C.c = [[11,5,'01','completada'],[12,5,'09','completada'],[13,5,'10','cancelada'],
        [14,5,'11','no_asistio'],[15,5,'25','confirmada'],[16,6,'08','completada']]
        .map(([id,paciente_id,dia,estado])=>fromC({id,paciente_id,fecha:'2026-12-'+dia,estado,hora:'09:00',motivo:'Consulta'}));
      window.filas = {laboratorio_solicitudes:[],laboratorio_muestras:[]};
      // La primera escritura llega a la base, pero se pierde la respuesta.
      let perder = true;
      sb.from = tabla => {
        if(!filas[tabla]) {
          const lectura = {select(){return this;},eq(){return this;},order(){return this;},limit(){return this;},
            then(ok,ko){return Promise.resolve({data:[],error:null}).then(ok,ko);}};
          return lectura;
        }
        let nueva = null;
        const filtros = [];
        const consulta = {
          insert(fila) { nueva=fila; return this; }, select() { return this; },
          eq(col,valor) { filtros.push([col,valor]); return this; },
          async single() {
            if(!nueva) return {data:filas[tabla].find(x=>filtros.every(([col,v])=>x[col]===v)),error:null};
            const clave = tabla === 'laboratorio_solicitudes' ? 'solicitud_uid' : 'muestra_uid';
            if(filas[tabla].some(x=>x[clave]===nueva[clave])) return {data:null,error:{code:'23505'}};
            const data = {...nueva,id:filas[tabla].length+1};
            filas[tabla].push(data);
            if(perder) { perder=false; return {data:null,error:{code:'NETWORK'}}; }
            return {data,error:null};
          }
        };
        return consulta;
      };
      document.getElementById('login-screen').style.display='none';
      document.getElementById('loading-overlay').classList.remove('show','boot');
      document.getElementById('app').classList.add('visible');
      applyRoleMenu(); navigate('laboratorio');
    });
    await p.getByRole('button',{name:'Nueva petición',exact:true}).click();
    await p.selectOption('#lab-paciente','5');
    assert.deepEqual(await p.locator('#lab-visita option').evaluateAll(xs=>xs.map(x=>x.value)),['','12','11']);
    assert.match(await p.locator('#lab-visita option[value="11"]').textContent(),/#11/);
    await p.selectOption('#lab-visita','11');
    await p.fill('#lab-fecha','2026-12-01');
    await p.fill('#lab-tipo','Hemograma');
    await p.getByRole('button',{name:'Guardar petición'}).click();
    await p.locator('#lab-error:not([hidden])').waitFor();
    await p.getByRole('button',{name:'Guardar petición'}).click();
    await p.locator('#view-laboratorio .lab-peticion').waitFor();
    assert.equal(await p.evaluate(()=>filas.laboratorio_solicitudes.length),1);
    for(const [dia,tipo] of [['02','Sangre'],['08','Suero']]) {
      await p.getByRole('button',{name:'Registrar muestra'}).click();
      await p.fill('#lab-fecha','2026-12-'+dia);
      await p.fill('#lab-tipo',tipo);
      await p.getByRole('button',{name:'Guardar muestra'}).click();
      await p.locator('#modal-laboratorio').waitFor({state:'hidden'});
    }
    assert.deepEqual(await p.locator('.lab-muestras time').evaluateAll(xs=>xs.map(x=>x.dateTime)),['2026-12-02','2026-12-08']);
    await p.locator('#view-laboratorio .lab-enlace-visita').click();
    await p.locator('#resumen-cita-content [data-lab-cita="11"]').waitFor();
    assert.equal(await p.locator('#resumen-cita-content .lab-enlace-visita').count(),0);
    await p.evaluate(()=>closeModal('modal-resumen-cita'));
    assert.equal(await p.getByRole('button',{name:'Facturar',exact:true}).count(),0);
    await p.selectOption('#lab-filtro-muestra','pendiente');
    assert.equal(await p.locator('#view-laboratorio .lab-peticion').count(),0);
    await p.selectOption('#lab-filtro-muestra','tomada');
    for(const ancho of [360,390,430,1280]) {
      await p.setViewportSize({width:ancho,height:850});
      assert.equal(await p.locator('#view-laboratorio').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      await p.getByRole('button',{name:'Registrar muestra'}).click();
      assert.equal(await p.locator('#modal-laboratorio form').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      await p.locator('#modal-laboratorio').getByRole('button',{name:'Cancelar'}).click();
    }
    const historiales = await p.evaluate(() => {
      function texto(pid,citaId) { const temp=document.createElement('div'); temp.innerHTML=htmlLaboratorioPaciente(pid,citaId); return temp.textContent; }
      return [texto(5,11),texto(5,12),texto(6),texto(5)];
    });
    assert.match(historiales[0],/Sangre/);
    assert.doesNotMatch(historiales[1],/Hemograma/);
    assert.doesNotMatch(historiales[2],/Hemograma/);
    assert.match(historiales[3],/Suero/);
    await p.evaluate(()=>{currentUser.permisos.push('finanzas');refrescarLaboratorio();});
    await p.getByRole('button',{name:'Facturar',exact:true}).click();
    assert.deepEqual(await p.evaluate(()=>[document.getElementById('fact-paciente').value,document.getElementById('fact-cita-id').value,
      facturaItems.map(i=>[i.tipo,i.desc,i.laboratorioSolicitudId])]),['5','11',[['laboratorio','Hemograma',1]]]);
    await p.evaluate(()=>{closeModal('modal-factura');navigate('paciente-detalle',5);});
    await p.locator('#tab-btn-laboratorio-p').click();
    assert.match(await p.locator('#tab-laboratorio-p').textContent(),/Suero/);
    await p.evaluate(()=>verResumenCita(12));
    assert.doesNotMatch(await p.locator('#resumen-cita-content [data-lab-cita="12"]').textContent(),/Hemograma/);
    await p.evaluate(()=>{closeModal('modal-resumen-cita');verResumenCita(11);});
    assert.match(await p.locator('#resumen-cita-content [data-lab-cita="11"]').textContent(),/Hemograma/);
    await p.evaluate(()=>{
      C.labSolicitudes.push({...C.labSolicitudes[0],id:2,tipo_examen:'Serología'});
      refrescarLaboratorio();
      window.documentos = [];
      window.archivosRetirados = [];
      let faltaColumna = true;
      const anterior = sb.from;
      sb.from = tabla => {
        const consulta=anterior(tabla);
        if(tabla === 'examenes') consulta.insert = async fila => {
          if(faltaColumna) { faltaColumna=false; return {error:{message:'column relacion_id does not exist'}}; }
          documentos.push(fila); return {error:null};
        };
        return consulta;
      };
      sb.storage = {from:()=>({upload:async()=>({error:null}), getPublicUrl:ruta=>({data:{publicUrl:'https://ejemplo.invalid/'+ruta}}),
        remove:async rutas => {archivosRetirados.push(...rutas); return {error:null};}})};
    });
    const visita = p.locator('#resumen-cita-content [data-lab-cita="11"]');
    await visita.locator('.lab-peticion').filter({hasText:'Serología'}).getByRole('button',{name:'Adjuntar resultado a la visita'}).click();
    assert.equal(await p.inputValue('#ex-tipo'),'serologia');
    await p.locator('#modal-examen').getByRole('button',{name:'Cancelar'}).click();
    await visita.locator('.lab-peticion').filter({hasText:'Hemograma'}).getByRole('button',{name:'Adjuntar resultado a la visita'}).click();
    assert.deepEqual(await p.evaluate(()=>[_examenPacId,...['ex-categoria','ex-relacion-tipo','ex-relacion-id','ex-tipo','ex-titulo'].map(id=>document.getElementById(id).value)]),
      [5,'laboratorio','consulta','cita:11','otro_laboratorio','Hemograma']);
    assert.equal(await p.isDisabled('#ex-relacion-id'),true);
    await p.fill('#ex-centro','Centro de prueba');
    await p.locator('#ex-archivo').setInputFiles({name:'prueba.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 Documento de prueba')});
    const guardarExamen = p.locator('#modal-examen').getByRole('button',{name:'Guardar examen'});
    await guardarExamen.click();
    await p.waitForFunction(()=>archivosRetirados.length===1);
    assert.equal(await p.evaluate(()=>documentos.length),0);
    await guardarExamen.click();
    await p.locator('#modal-examen').waitFor({state:'hidden'});
    assert.deepEqual(await p.evaluate(()=>documentos.map(d=>[d.paciente_id,d.clinica_id,d.categoria,d.titulo,d.relacion_tipo,d.relacion_id,d.laboratorio_solicitud_id])),
      [[5,10,'laboratorio','Hemograma','consulta','cita:11',undefined]]);
    await p.evaluate(()=>openModalExamen(6));
    assert.equal(await p.isDisabled('#ex-relacion-tipo'),false);
    assert.equal(await p.inputValue('#ex-relacion-id'),'');
    await p.locator('#modal-examen').getByRole('button',{name:'Cancelar'}).click();
    await p.evaluate(()=>{currentUser.key='recepcionista';refrescarLaboratorio();abrirResultadoVisitaLaboratorio(1);});
    assert.equal(await p.locator('#modal-examen').isVisible(),false);
    assert.equal(await visita.getByRole('button',{name:'Adjuntar resultado a la visita'}).count(),0);
    await p.evaluate(()=>{closeModal('modal-resumen-cita');navigate('laboratorio');});
    await p.evaluate(()=>{currentUser.permisos=[]; renderLaboratorio(); abrirPeticionLaboratorio(5,11);});
    assert.equal(await p.locator('#view-laboratorio').textContent(),'');
    assert.equal(await p.locator('#modal-laboratorio').isVisible(),false);
    await p.evaluate(()=>{currentUser.permisos=['examenes']; abrirPeticionLaboratorio(5,11); limpiarLaboratorio();});
    assert.equal(await p.locator('#modal-laboratorio').count(),0);
    assert.deepEqual(errores,[]);
    console.log('OK: visitas del paciente, petición, reintento, dos muestras, fechas, historial, permisos y vistas a 360–1280 px.');
  } finally { await navegador.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
