// Edge con la aplicación real. Solo la autenticación y la base de pruebas son locales.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const raiz = path.resolve(__dirname, '..');
const origen = 'http://localhost:39704';
const anio = new Date().getFullYear();
const futuro = anio + 2;
const fechaCita = futuro + '-01-17';
const hoyPrueba = anio + '-12-15';

async function entrar(pagina) {
  await pagina.evaluate(async hoyPrueba => {
    const datos = {
      pacientes:[{id:5,clinica_id:10,nombre:'Paciente',apellidos:'Calendario'}],
      profiles:[{id:'medico',clinica_id:10,rol:'medico',nombre:'Profesional Uno',con_agenda:true}],
      laboratorio_solicitudes:[{id:20,clinica_id:10,paciente_id:5,cita_id:10,fecha_solicitud:hoyPrueba,tipo_examen:'Hemograma'}],
      citas:JSON.parse(localStorage.getItem('prueba-citas') || 'null') ||
        [{id:10,clinica_id:10,paciente_id:5,medico_id:'medico',fecha:hoyPrueba,hora:'09:00',motivo:'Consulta previa',estado:'completada'}],
    };
    sb.from = tabla => {
      const filtros = [];
      let cambios=null;
      const consulta = {
        select(){return this;}, order(){return this;}, limit(){return this;}, range(){return this;},
        eq(campo,valor){filtros.push([campo,valor]);return this;},
        update(valores){cambios=valores;return this;},
        then(ok,fallo){
          const filas = (datos[tabla] || []).filter(f=>filtros.every(([c,v])=>f[c]===v));
          if(cambios) {
            if(tabla!=='citas' || !filtros.some(([campo])=>campo==='id')) throw new Error('Actualización de prueba inesperada');
            for(const fila of filas) Object.assign(fila,cambios);
            localStorage.setItem('prueba-citas',JSON.stringify(datos.citas));
          }
          return Promise.resolve({data:filas,error:null}).then(ok,fallo);
        },
        async insert(filas) {
          if(tabla==='citas') {
            for(const fila of filas) datos.citas.push({...fila,id:Math.max(...datos.citas.map(c=>c.id))+1});
            localStorage.setItem('prueba-citas',JSON.stringify(datos.citas));
          } else if(tabla!=='actividad_usuarios') throw new Error('Escritura inesperada en '+tabla);
          return {error:null};
        }
      };
      return consulta;
    };
    currentClinicaId=10;
    currentClinica={id:10,tipo:'clinica',nombre:'Clínica de prueba'};
    currentUser={id:'medico',key:'medico',name:'Profesional Uno',permisos:['citas','agendas','pacientes','examenes']};
    document.getElementById('login-screen').style.display='none';
    document.getElementById('loading-overlay').classList.remove('show','boot');
    document.getElementById('app').classList.add('visible');
    applyRoleMenu();
    await navigate('citas');
  },hoyPrueba);
}

function dialogo(pagina) { return pagina.locator('#calendario-lumea'); }
async function elegirAnio(pagina,valor) {
  const campo=dialogo(pagina).locator('[data-cal-anio]');
  await campo.fill(String(valor));
  await campo.press('Tab');
}

async function abrirMes(pagina,selector,valor) {
  await pagina.locator(selector).click();
  await elegirAnio(pagina,valor.slice(0,4));
  await dialogo(pagina).locator('[data-cal-periodo="'+valor+'"]').click();
}

async function cabeEnPantalla(ventana) {
  assert.equal(await ventana.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return rect.width>0 && rect.height>0 && rect.left>=-1 && rect.top>=-1 &&
      rect.right<=innerWidth+1 && rect.bottom<=innerHeight+1 && el.scrollWidth<=el.clientWidth+1;
  }),true,'El calendario y sus controles caben en la pantalla');
}

async function comprobarCita(pagina) {
  await pagina.locator('#btn-nueva-cita').click();
  await pagina.locator('#c-fecha').click();
  await elegirAnio(pagina,futuro);
  await dialogo(pagina).locator('[data-cal-mes]').selectOption('1');
  await dialogo(pagina).locator('[data-cal-dia="'+fechaCita+'"]').click();
  assert.equal(await pagina.inputValue('#c-fecha'),fechaCita,'La cita permite cambiar de año en su propio formulario');
  await pagina.locator('#modal-cita').getByRole('button',{name:'Cancelar'}).click();

  await abrirMes(pagina,'#citas-cal input[type=month]',fechaCita.slice(0,7));
  await pagina.locator('#citas-cal [data-fecha="'+fechaCita+'"]').click();
  await pagina.locator('#btn-nueva-cita').click();
  assert.equal(await pagina.inputValue('#c-fecha'),fechaCita);

  await pagina.locator('#c-fecha').press('Alt+ArrowDown');
  await dialogo(pagina).waitFor({state:'visible'});
  await pagina.keyboard.press('Escape');
  assert.equal(await pagina.inputValue('#c-fecha'),fechaCita);
  assert.equal(await pagina.locator('#c-fecha').evaluate(el=>el===document.activeElement),true);
  for(const [ancho,oscuro] of [[360,false],[430,true],[1280,false]]) {
    await pagina.setViewportSize({width:ancho,height:ancho>1000?850:760});
    await pagina.evaluate(oscuro=>{if(document.body.classList.contains('dark')!==oscuro) toggleTheme();},oscuro);
    await pagina.locator('#c-fecha').click();
    await cabeEnPantalla(dialogo(pagina));
    if(process.env.CALENDARIO_CAPTURAS) {
      await pagina.screenshot({path:path.join(process.env.CALENDARIO_CAPTURAS,'lumea-selector-cita-'+ancho+'.png')});
    }
    await pagina.keyboard.press('Escape');
  }

  await pagina.locator('#c-pac-txt').fill('Calendario');
  await pagina.locator('#c-pac-sug').getByText('Paciente Calendario').first().click();
  await pagina.locator('#c-hora').click();
  await dialogo(pagina).locator('[data-cal-opcion="10:30"]').click();
  await pagina.locator('#c-motivo').fill('Control del próximo período');
  await pagina.locator('#c-notas').fill('Traer carné');
  await pagina.getByRole('button',{name:'Guardar Cita'}).click();
  await pagina.locator('#modal-cita').waitFor({state:'hidden'});
  const fila=await pagina.evaluate(()=>JSON.parse(localStorage.getItem('prueba-citas')).find(c=>c.id===11));
  assert.deepEqual([fila.fecha,fila.hora,fila.paciente_id,fila.medico_id],[fechaCita,'10:30',5,'medico']);
  assert.match(await pagina.locator('#cal-day-citas').innerText(),/Control del próximo período/);

  // Recarga completa: el historial del paciente y las agendas deben leer la fecha persistida.
  await pagina.reload();
  await entrar(pagina);
  await pagina.evaluate(()=>navigate('paciente-detalle',5));
  await pagina.locator('#view-paciente-detalle').getByRole('button',{name:'📅 Citas',exact:true}).click();
  const historial=pagina.locator('#tab-citas-p .cita-item').filter({hasText:'Control del próximo período'});
  assert.match(await historial.innerText(),new RegExp(String(futuro)));
  await pagina.evaluate(()=>navigate('agendas'));
  const calendario='#agenda-cal-medico';
  await pagina.locator('#agendas-doctors-list .doc-card').filter({hasText:'Profesional Uno'}).click();
  await abrirMes(pagina,calendario+' input[type=month]',fechaCita.slice(0,7));
  await pagina.locator(calendario+' [data-fecha="'+fechaCita+'"]').click();
  assert.match(await pagina.locator('#agenda-day-medico').innerText(),/Control del próximo período/);
}

async function comprobarReprogramacion(pagina) {
  const nuevaFecha=(futuro+1)+'-01-02';
  await pagina.evaluate(()=>navigate('paciente-detalle',5));
  await pagina.locator('#view-paciente-detalle').getByRole('button',{name:'📅 Citas',exact:true}).click();
  await pagina.locator('#tab-citas-p .cita-item').filter({hasText:'Control del próximo período'}).getByTitle('Reprogramar',{exact:true}).click();
  assert.equal(await pagina.inputValue('#c-fecha'),fechaCita);
  await pagina.locator('#c-fecha').click();
  await elegirAnio(pagina,futuro+1);
  await dialogo(pagina).locator('[data-cal-dia="'+nuevaFecha+'"]').click();
  await pagina.locator('#c-hora').click();
  await dialogo(pagina).locator('[data-cal-opcion="11:30"]').click();
  await pagina.getByRole('button',{name:'Guardar Cita'}).click();
  await pagina.locator('#modal-cita').waitFor({state:'hidden'});
  await pagina.reload();
  await entrar(pagina);
  const cita=await pagina.evaluate(()=>{
    const fila=C.c.find(c=>c.id===11);
    return {
      registros:C.c.filter(c=>c.motivo==='Control del próximo período').length,
      paciente:fila.pacienteId, profesional:fila.medicoId, fecha:fila.fecha, hora:fila.hora,
      notas:fila.notas, motivo:fila.motivo, estado:fila.estado
    };
  });
  assert.deepEqual([cita.registros,cita.paciente,cita.profesional,cita.fecha,cita.hora,cita.motivo,cita.estado],
    [1,5,'medico',nuevaFecha,'11:30','Control del próximo período','pendiente']);
  assert.match(cita.notas,/Traer carné/);
  assert.match(cita.notas,new RegExp('Reprogramada:.*'+futuro+'.*10:30.*→.*'+(futuro+1)+'.*11:30'));
  await abrirMes(pagina,'#citas-cal input[type=month]',fechaCita.slice(0,7));
  await pagina.locator('#citas-cal [data-fecha="'+fechaCita+'"]').click();
  assert.match(await pagina.locator('#cal-day-citas').innerText(),/Sin citas/);
  await abrirMes(pagina,'#citas-cal input[type=month]',nuevaFecha.slice(0,7));
  await pagina.locator('#citas-cal [data-fecha="'+nuevaFecha+'"]').click();
  assert.match(await pagina.locator('#cal-day-citas').innerText(),/11:30/);
  assert.match(await pagina.locator('#cal-day-citas').innerText(),/Control del próximo período/);
}

async function comprobarMuestra(pagina) {
  await pagina.evaluate(()=>navigate('laboratorio'));
  await pagina.getByRole('button',{name:'Registrar muestra',exact:true}).click();
  assert.equal(await pagina.locator('#lab-fecha').getAttribute('max'),hoyPrueba);
  await pagina.locator('#lab-fecha').click();
  assert.equal(await dialogo(pagina).locator('[data-cal-dia="'+anio+'-12-16"]').isDisabled(),true);
  await pagina.keyboard.press('Escape');
  await pagina.locator('#modal-laboratorio').getByRole('button',{name:'Cancelar'}).click();
}

async function comprobarTipos(pagina) {
  // Estos campos se añaden después de iniciar la app, igual que los formularios de informes.
  await pagina.evaluate(()=>{
    const form=document.createElement('form');
    form.id='prueba-fechas';
    form.style='position:fixed;left:6px;bottom:6px;padding:4px;background:var(--card);z-index:205;width:220px';
    form.innerHTML='<label>Día del informe<input type="date" id="prueba-dia"></label>'+
      '<label>Hora<input type="time" id="prueba-hora" min="09:00" max="11:00" step="900" value="09:15"></label>'+
      '<label>Semana<input type="week" id="prueba-semana" value="2020-W52"></label>'+
      '<label>Fecha y hora<input type="datetime-local" id="prueba-instante" value="2026-06-10T08:00"></label>';
    document.body.append(form);
    window.cambiosCalendario=[];
    for(const nombre of ['input','change']) form.addEventListener(nombre,e=>cambiosCalendario.push([e.target.id,nombre]));
  });

  const campoHora=pagina.locator('#prueba-hora');
  await campoHora.click();
  await dialogo(pagina).locator('[data-cal-hora]').selectOption('10');
  const minutoInvalido=dialogo(pagina).locator('[data-cal-minuto] option[value="10"]');
  if(await minutoInvalido.count() && !await minutoInvalido.evaluate(op=>op.matches(':disabled'))) {
    await dialogo(pagina).locator('[data-cal-minuto]').selectOption('10');
    const aplicar=dialogo(pagina).getByRole('button',{name:'Aplicar',exact:true});
    if(await aplicar.isEnabled()) await aplicar.click();
    assert.equal(await campoHora.inputValue(),'09:15','Se respetan los intervalos de 15 minutos');
  }
  await dialogo(pagina).locator('[data-cal-minuto]').selectOption('30');
  await dialogo(pagina).getByRole('button',{name:'Aplicar',exact:true}).click();
  assert.equal(await campoHora.inputValue(),'10:30');
  assert.deepEqual(await pagina.evaluate(()=>cambiosCalendario),[['prueba-hora','input'],['prueba-hora','change']]);

  await pagina.locator('#prueba-semana').click();
  // El viernes 1 de enero de 2021 pertenece a la semana 53 de 2020.
  await elegirAnio(pagina,2021);
  await dialogo(pagina).locator('[data-cal-mes]').selectOption('1');
  await dialogo(pagina).locator('[data-cal-dia="2021-01-01"]').click();
  assert.equal(await pagina.inputValue('#prueba-semana'),'2020-W53');

  await pagina.locator('#prueba-instante').click();
  await elegirAnio(pagina,futuro);
  await dialogo(pagina).locator('[data-cal-mes]').selectOption('1');
  await dialogo(pagina).locator('[data-cal-dia="'+fechaCita+'"]').click();
  await dialogo(pagina).locator('[data-cal-hora]').selectOption('14');
  await dialogo(pagina).locator('[data-cal-minuto]').selectOption('05');
  await dialogo(pagina).getByRole('button',{name:'Aplicar',exact:true}).click();
  assert.equal(await pagina.inputValue('#prueba-instante'),fechaCita+'T14:05');

  for(const [ancho,oscuro] of [[360,false],[430,true],[1280,false],[1280,true]]) {
    await pagina.setViewportSize({width:ancho,height:ancho>1000?850:700});
    await pagina.evaluate(oscuro=>{
      if(document.body.classList.contains('dark')!==oscuro) toggleTheme();
    },oscuro);
    await pagina.locator('#prueba-dia').evaluate((el,fecha)=>{el.value=fecha;},fechaCita);
    await pagina.locator('#prueba-dia').press('Alt+ArrowDown');
    await cabeEnPantalla(dialogo(pagina));
    const seleccionado=dialogo(pagina).locator('[data-cal-dia="'+fechaCita+'"]');
    await seleccionado.focus();
    await pagina.keyboard.press('ArrowRight');
    await pagina.keyboard.press('Enter');
    assert.equal(await pagina.inputValue('#prueba-dia'),futuro+'-01-18','El teclado respeta la fecha asignada al campo');
  }
  await pagina.locator('#prueba-fechas').evaluate(el=>el.remove());
}

async function comprobarAnioCaja(pagina) {
  await pagina.evaluate(async()=>{
    currentClinica={...currentClinica,tipo:'empresa_medica'};
    currentUser={...currentUser,key:'admin_empresa',permisos:['finanzas']};
    await navigate('finanzas');
  });
  await pagina.locator('#tab-fin-caja').click();
  await pagina.locator('#caja-datos').getByText(/Ingresos de caja registrados/).waitFor();
  const valor=String(futuro+7);
  await pagina.locator('#caja-anio').click();
  await elegirAnio(pagina,valor);
  await dialogo(pagina).getByRole('button',{name:'Aplicar',exact:true}).click();
  assert.equal(await pagina.inputValue('#caja-anio'),valor);
  assert.match(await pagina.locator('#caja-datos').innerText(),new RegExp(valor));
  await pagina.evaluate(()=>CajaEmpresa.cargar());
  assert.equal(await pagina.inputValue('#caja-anio'),valor,'Se conserva el año al recargar la caja');
}

(async()=>{
  const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  try {
    const pagina=await browser.newPage({viewport:{width:1280,height:850},locale:'es-NI',timezoneId:'America/Managua'});
    pagina.setDefaultTimeout(7000);
    const errores=[];
    pagina.on('pageerror',e=>errores.push(e.message));
    await pagina.route('**/*',ruta=>{
      const url=new URL(ruta.request().url());
      if(url.origin===origen) return ruta.fulfill({path:path.join(raiz,url.pathname==='/'?'index.html':url.pathname)});
      if(url.href.includes('@supabase/supabase-js')) return ruta.fulfill({contentType:'text/javascript',
        body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
      return ruta.abort();
    });
    await pagina.clock.setFixedTime(new Date(hoyPrueba+'T16:00:00-06:00'));
    await pagina.goto(origen);
    await entrar(pagina);
    await comprobarCita(pagina);
    await comprobarReprogramacion(pagina);
    await comprobarMuestra(pagina);
    await comprobarTipos(pagina);
    await comprobarAnioCaja(pagina);
    assert.deepEqual(errores,[]);
    console.log('OK: cita en '+futuro+' y reprogramación en '+(futuro+1)+', expediente y agenda, muestra, semana ISO, horario, Caja, teclado y vistas a 360–1280 px.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
