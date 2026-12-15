// La aplicación usa su formulario y vídeo reales. La cámara, Storage y los pacientes son locales.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const raiz = path.resolve(__dirname, '..');
const origen = 'http://localhost:39705';

function simularCamaras() {
  const dispositivos = new EventTarget();
  const camaras = [
    {kind:'videoinput',deviceId:'frontal',label:'Cámara frontal',facingMode:'user'},
    {kind:'videoinput',deviceId:'trasera',label:'Cámara trasera',facingMode:'environment'}
  ];
  window.medios = {pistas:[],solicitudes:[],modo:'normal'};
  dispositivos.enumerateDevices = async () => [...camaras,{kind:'audioinput',deviceId:'audio',label:'Micrófono'}];
  dispositivos.getUserMedia = async opciones => {
    medios.solicitudes.push(opciones);
    if (medios.modo === 'denegar') throw new DOMException('Sin permiso','NotAllowedError');
    if (medios.modo === 'ocupada' && !opciones.video.deviceId) throw new DOMException('En uso','NotReadableError');
    if (medios.modo === 'esperar') await new Promise(resolve => { medios.permitir = resolve; });
    const valor = dato => dato?.exact || dato?.ideal || dato;
    const {deviceId,facingMode} = opciones.video;
    const camara = camaras.find(c=>c.deviceId===valor(deviceId)) ||
      camaras.find(c=>c.facingMode===valor(facingMode)) || camaras[0];
    const lienzo = document.createElement('canvas');
    lienzo.width = 640;
    lienzo.height = 480;
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = camara.deviceId==='frontal' ? 'red' : 'blue';
    const flujo = lienzo.captureStream(10);
    const [pista] = flujo.getVideoTracks();
    const ajustes = pista.getSettings();
    pista.getSettings = () => ({...ajustes,deviceId:camara.deviceId,facingMode:camara.facingMode});
    const reloj = setInterval(()=>{
      if (pista.readyState==='ended') clearInterval(reloj);
      else ctx.fillRect(0,0,640,480);
    },80);
    medios.pistas.push(pista);
    return flujo;
  };
  Object.defineProperty(navigator,'mediaDevices',{value:dispositivos,configurable:true});
}

async function entrar() {
  window.subidas = [];
  const pacientes = [];
  sb.from = tabla => {
    const filas = tabla === 'pacientes' ? pacientes : [];
    let cambios;
    let id;
    return {
      select(){return this;}, not(){return this;}, order(){return this;}, range(){return this;},
      eq(campo,valor){if(campo==='id') id=valor; return this;},
      insert(datos){if(tabla==='pacientes') pacientes.push({...datos[0],id:51}); return this;},
      async single(){const {data}=await this;return {data:data[0],error:null};},
      async upsert(){return {error:null};},
      update(datos){cambios=datos;return this;},
      then(ok,fallo){
        if(cambios) Object.assign(filas.find(f=>f.id===id),cambios);
        return Promise.resolve({data:filas,error:null}).then(ok,fallo);
      }
    };
  };
  sb.storage = {from:bucket=>({
    async upload(ruta,archivo){
      const lector = new FileReader();
      lector.readAsDataURL(archivo);
      await new Promise((resolve,reject)=>{lector.onload=resolve;lector.onerror=reject;});
      subidas.push({bucket,ruta,tipo:archivo.type,url:lector.result+'#foto'});
      return {error:null};
    },
    getPublicUrl(){return {data:{publicUrl:subidas.at(-1).url}};}
  })};
  currentClinicaId = 10;
  currentClinica = {id:10,tipo:'clinica',nombre:'Clínica de prueba'};
  currentUser = {id:'medico',key:'medico',name:'Profesional de prueba',permisos:['pacientes']};
  document.getElementById('login-screen').style.display='none';
  document.getElementById('loading-overlay').classList.remove('show','boot');
  document.getElementById('app').classList.add('visible');
  applyRoleMenu();
  await navigate('pacientes');
}

async function probar(pagina) {
  const formulario = pagina.locator('#modal-paciente');
  const foto = formulario.getByRole('button',{name:/Foto$/i});
  const vista = formulario.locator('#foto-img-preview');
  const dialogo = pagina.locator('#camara-paciente');
  const boton = name => dialogo.getByRole('button',{name});
  const selector = dialogo.locator('#camara-dispositivo');
  const guardar = formulario.getByRole('button',{name:/Guardar$/});
  const editar = pagina.locator('#tabla-pacientes button[onclick^="openModalPaciente"]');
  const sinCamara = () => pagina.waitForFunction(()=>medios.pistas.every(p=>p.readyState==='ended'));

  await pagina.locator('#btn-nuevo-paciente').click();
  await pagina.fill('#p-nombre','Prueba');
  await pagina.fill('#p-apellidos','Cámara');
  assert.equal(await pagina.evaluate(()=>medios.solicitudes.length),0);
  await foto.click();
  await dialogo.locator('video').waitFor({state:'visible'});
  await selector.waitFor({state:'visible'});
  await pagina.waitForFunction(()=>document.querySelector('#camara-paciente video').readyState>=2);
  assert.doesNotMatch(await selector.innerText(),/Micrófono/);
  for(const [ancho,alto] of [[1280,850],[740,360],[360,740],[430,740]]){
    await pagina.setViewportSize({width:ancho,height:alto});
    await pagina.evaluate(oscuro=>{
      if(document.body.classList.contains('dark')!==oscuro) toggleTheme();
    },ancho===430);
    assert(await dialogo.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.top>=-1 && r.bottom<=innerHeight+1 && r.left>=-1 && r.right<=innerWidth+1 &&
        el.scrollWidth<=el.clientWidth+1;
    }), 'El diálogo debe caber en '+ancho+' px');
    if(process.env.CAMARA_CAPTURAS) await pagina.screenshot({animations:'disabled',path:path.join(process.env.CAMARA_CAPTURAS,'camara-'+ancho+'.png')});
  }

  const frontal = await pagina.evaluate(()=>medios.pistas.at(-1).getSettings().deviceId==='frontal');
  await selector.selectOption({label:frontal?'Cámara trasera':'Cámara frontal'});
  await pagina.waitForFunction(()=>medios.pistas.length===2 && medios.pistas[0].readyState==='ended');
  await boton('Tomar foto').click();
  await boton('Repetir').click();
  await pagina.waitForFunction(()=>medios.pistas.at(-1).readyState==='live');
  await boton('Tomar foto').click();
  await boton('Usar foto').click();
  await vista.waitFor({state:'visible'});
  await sinCamara();
  const [rojo,,azul] = await vista.evaluate(async img=>{
    await img.decode();
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.drawImage(img,0,0,1,1);
    return Array.from(ctx.getImageData(0,0,1,1).data);
  });
  assert(frontal ? azul>220 && rojo<30 : rojo>220 && azul<30,'La foto viene de la cámara elegida, incluso al repetir');
  assert.equal(await pagina.evaluate(()=>subidas.length),0,'Confirmar la foto todavía no guarda el paciente');
  await guardar.click();
  await editar.waitFor({state:'visible'});
  const [subida]=await pagina.evaluate(()=>subidas);
  assert.equal(subida.bucket,'Pacientes');
  assert.match(subida.ruta,/51\./);
  assert.match(subida.tipo,/^image\//);

  await editar.click();
  const original=await vista.getAttribute('src');
  assert(original.startsWith(subida.url));
  await vista.evaluate(img=>img.decode());
  await formulario.locator('#foto-circle').tap();
  await boton('Tomar foto').click();
  await boton('Cerrar cámara').click();
  await sinCamara();
  assert.equal(await vista.getAttribute('src'),original);
  await foto.click();
  await dialogo.locator('video').waitFor({state:'visible'});
  await pagina.keyboard.press('Escape');
  await dialogo.waitFor({state:'hidden'});
  await sinCamara();
  assert(await formulario.isVisible(),'Escape debe cerrar solo la cámara');
  await pagina.evaluate(()=>{medios.modo='denegar';});
  await foto.click();
  await dialogo.getByText(/permi[st]/i).first().waitFor({state:'visible'});
  const archivo=pagina.waitForEvent('filechooser');
  await boton('Subir imagen').click();
  const carga=await archivo;
  assert.equal(await carga.element().getAttribute('id'),'p-foto');
  const png=await pagina.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  await carga.setFiles({name:'local.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await pagina.waitForFunction(src=>document.querySelector('#foto-img-preview').src!==src,original);
  await guardar.click();
  await formulario.waitFor({state:'hidden'});
  assert.deepEqual(await pagina.evaluate(()=>subidas.map(s=>s.tipo).slice(1)),['image/png']);

  // Si la respuesta al permiso llega tarde, el vídeo no debe reabrirse en otro paciente.
  await pagina.evaluate(()=>{medios.modo='esperar';});
  await editar.click();
  await foto.click();
  await pagina.waitForFunction(()=>medios.permitir);
  await boton('Cancelar').click();
  await formulario.locator('.modal-close-btn').click();
  await pagina.locator('#btn-nuevo-paciente').click();
  const anteriores = await pagina.evaluate(()=>medios.pistas.length);
  await pagina.evaluate(()=>medios.permitir());
  await pagina.waitForFunction(total=>medios.pistas.length>total,anteriores);
  await sinCamara();
  assert(await dialogo.isHidden() && await vista.isHidden());

  // Una webcam ocupada no debe impedir elegir la segunda ni mantenerla encendida al cerrar.
  await pagina.evaluate(()=>{medios.modo='ocupada';});
  await foto.click();
  await dialogo.getByText(/ocupada/).waitFor();
  await selector.selectOption({label:'Cámara frontal'});
  await dialogo.locator('#camara-tomar:enabled').waitFor();
  await dialogo.evaluate(el=>el.close());
  await sinCamara();

  // Algunos móviles solo permiten seleccionar por orientación.
  await pagina.evaluate(()=>{
    medios.modo='normal';
    navigator.mediaDevices.enumerateDevices=async()=>[];
  });
  await foto.click();
  await selector.selectOption({label:'Cámara frontal'});
  await pagina.waitForFunction(()=>medios.pistas.at(-1).getSettings().facingMode==='user');
  await pagina.evaluate(()=>medios.pistas.at(-1).dispatchEvent(new Event('ended')));
  await sinCamara();
  await boton('Reintentar').click();
  await pagina.waitForFunction(()=>medios.pistas.at(-1).readyState==='live');
  await pagina.evaluate(()=>closeModal('modal-paciente'));
  await sinCamara();
  assert(await dialogo.isHidden(),'Al salir del formulario se cierra la cámara');
  assert(await pagina.evaluate(()=>medios.solicitudes.every(o=>o.video && !o.audio)),'Solo se solicita vídeo');

  await pagina.evaluate(()=>{
    Object.defineProperty(navigator,'mediaDevices',{value:undefined});
    const nativa=document.getElementById('p-foto-nativa');
    if(!('capture' in nativa)) Object.defineProperty(nativa,'capture',{value:nativa.getAttribute('capture')});
  });
  await pagina.locator('#btn-nuevo-paciente').click();
  const nativa=pagina.waitForEvent('filechooser');
  await foto.tap();
  const captura=await nativa;
  assert.equal(await captura.element().getAttribute('capture'),'environment');
  await captura.setFiles({name:'camara.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await vista.waitFor({state:'visible'});
}

(async()=>{
  const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  try {
    const pagina=await browser.newPage({locale:'es-NI',hasTouch:true});
    pagina.setDefaultTimeout(6000);
    const errores=[];
    pagina.on('pageerror',e=>errores.push(e.message));
    await pagina.route('**/*',ruta=>{
      const url=new URL(ruta.request().url());
      if(url.origin===origen) return ruta.fulfill({path:path.join(raiz,url.pathname==='/'?'index.html':url.pathname)});
      if(url.href.includes('@supabase/supabase-js')) return ruta.fulfill({contentType:'text/javascript',
        body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
      return ruta.abort();
    });
    await pagina.addInitScript(simularCamaras);
    await pagina.goto(origen);
    await pagina.evaluate(entrar);
    await probar(pagina);
    assert.deepEqual(errores,[]);
    console.log('OK: alta y edición, dos cámaras, captura nativa, permisos, archivo local, desconexión y cierre del vídeo a 360–1280 px.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
