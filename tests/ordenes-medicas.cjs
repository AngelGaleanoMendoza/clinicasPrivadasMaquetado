// Órdenes médicas: listado de pruebas (con importación desde Excel), órdenes de
// laboratorio y radiología con resultados por campos, impresos, permiso de
// recepción, botonera dentro de la nota clínica y diseño en escritorio y teléfono.
// Arranca la app real con una base de datos simulada en memoria.
// Ejecutar con PLAYWRIGHT_MODULE apuntando a playwright; PLAYWRIGHT_CHROMIUM
// permite usar un Chromium propio. ORDENES_CAPTURAS=<carpeta> guarda capturas.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const raiz = path.join(__dirname, '..');
const salida = process.env.ORDENES_CAPTURAS || '';
const origen = 'http://localhost:38763';

// Listado con la forma de los que mandan los laboratorios (el de HPSR tiene esta estructura).
const FILAS = [
  ['Pruebas de laboratorio'],
  ['Quimica', 'Metodo', 'valores de referencia ', 'unidad de medida', 'reactivo'],
  ['glucosa', 'god-pap', '74-106', 'mg/dl', 'Cromatest linear'],
  ['creatinina ', 'jaffe colorimetrico-cinetico', 'mujeres 0.6-1.1/varones 0.7-1.4', 'mg/dl', 'spin react'],
  ['sodio', '-', '-', '-'],
  ['uroanalisis'],
  ['Ego', '', 'agregar todos los parametros'],
  ['urogravindex', '', 'positivo/negativo'],
  ['serologia'],
  ['vih', '', 'positivo/negativo'],
  ['hematologia'],
  ['vsg', '', '0-20', 'mm/h'],
  ['                     BHC'],
  ['Hematocrito', '', ' 40 -52 Hombres/36-48 Mujeres', 'x mm3'],
  ['Leucocitos', '', '5,000-10,000', 'x mm3'],
  ['Segmentados', '', '55-70', '%']
];

(async () => {
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM} : {channel:'msedge'});
  const errores = [];
  async function abrir(op = {}) {
    const ctx = await browser.newContext({locale:'es-NI', timezoneId:'America/Managua', viewport:op.viewport || {width:1280, height:900},
      deviceScaleFactor:op.dsf || 1, isMobile:!!op.movil, hasTouch:!!op.movil});
    const p = await ctx.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror', e => errores.push(e.message));
    await p.route('**/*', r => {
      const u = new URL(r.request().url());
      if(u.origin === origen) return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
      if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript', body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
      return r.abort();
    });
    await p.goto(origen);
    await p.waitForTimeout(500);
    await p.evaluate(([usuario, tipoClinica]) => {
      // Base de datos simulada en memoria: select/eq/order/limit/insert/update/delete.
      const tablas = {catalogo_examenes:[], ordenes_medicas:[]};
      let seq = 100;
      window.__tablas = tablas; window.__escrituras = [];
      sb.from = nombre => {
        const q = {op:'select', filtros:[], datos:null, single:false};
        const b = {};
        ['select','order','limit','neq','in','gte','lte','not','range','ilike'].forEach(m => { b[m] = () => b; });
        b.eq = (c, v) => { q.filtros.push([c, v]); return b; };
        b.single = () => { q.single = true; return b; };
        b.maybeSingle = () => { q.single = true; return b; };
        ['insert','update','delete'].forEach(m => { b[m] = d => { q.op = m; q.datos = d; return b; }; });
        b.then = (ok, ko) => {
          const filas = tablas[nombre];
          if(!filas) return Promise.resolve({data:[], error:null}).then(ok, ko);
          const coincide = f => q.filtros.every(([c, v]) => String(f[c]) === String(v));
          let data = null;
          if(q.op === 'select') { data = filas.filter(coincide); if(q.single) data = data[0] ?? null; }
          else if(q.op === 'insert') {
            const nuevas = (Array.isArray(q.datos) ? q.datos : [q.datos]).map(d => ({id:++seq, creado_en:new Date().toISOString(), activo:true, ...JSON.parse(JSON.stringify(d))}));
            filas.push(...nuevas); window.__escrituras.push({nombre, op:'insert', n:nuevas.length});
            data = q.single ? nuevas[0] : nuevas;
          } else if(q.op === 'update') {
            filas.filter(coincide).forEach(f => Object.assign(f, JSON.parse(JSON.stringify(q.datos)))); window.__escrituras.push({nombre, op:'update'});
            data = q.single ? (filas.find(coincide) || null) : [];
          } else if(q.op === 'delete') {
            for(let i = filas.length - 1; i >= 0; i--) if(coincide(filas[i])) filas.splice(i, 1);
            window.__escrituras.push({nombre, op:'delete'});
          }
          return Promise.resolve({data, error:null}).then(ok, ko);
        };
        return b;
      };
      sb.rpc = async () => ({data:null, error:null});
      hoy = () => '2026-12-13'; loadAll = async () => {};
      currentClinicaId = 7; currentClinica = {id:7, tipo:tipoClinica, nombre:'Hospital Demo'};
      currentUser = usuario;
      C.p = [
        {id:1, nombre:'María', apellidos:'González Pérez', identificacion:'001-150390-0004K', fecha_nac:'1990-03-15', sexo:'F', telefono:'8888 1234', estado:'activo'},
        {id:2, nombre:'Carlos', apellidos:'Ruiz Mejía', identificacion:'001-020185-0012A', fecha_nac:'1985-01-02', sexo:'M', telefono:'8777 5555', estado:'activo'}].map(fromP);
      C.prof = [{id:'u2', nombre:'Dra. Laura Mendoza', rol:'medico'}, {id:'u3', nombre:'Dr. Pablo Soto', rol:'medico_admin'}];
      C.m = []; C.n = []; C.c = [];
      document.getElementById('login-screen').style.display = 'none';
      document.getElementById('loading-overlay').classList.remove('show', 'boot');
      document.getElementById('app').classList.add('visible');
      window.__pdf = null;
      pdfAbrir = (titulo, body) => { window.__pdf = {titulo, body}; };
      applyRoleMenu();
    }, [op.usuario || {id:'u3', name:'Dr. Pablo Soto', role:'Médico Admin.', avatar:'PS', key:'medico_admin', permisos:null}, op.tipo || 'clinica']);
    return {ctx, p};
  }
  const texto = (p, sel) => p.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim());
  const sinDesborde = async (p, etiqueta) => {
    const m = await p.evaluate(() => ({doc:document.documentElement.scrollWidth, vista:document.documentElement.clientWidth}));
    assert.ok(m.doc <= m.vista, `${etiqueta}: la página se desborda a lo ancho (${m.doc} > ${m.vista})`);
  };
  const modalDentro = async (p, id, etiqueta) => {
    const r = await p.$eval(`#${id} .modal`, e => { const b = e.getBoundingClientRect(); return {l:b.left, r:b.right, an:innerWidth}; });
    assert.ok(r.l >= -1 && r.r <= r.an + 1, `${etiqueta}: la ventana se sale de la pantalla (${Math.round(r.l)}–${Math.round(r.r)} de ${r.an})`);
  };
  const foto = async (p, nombre, sel) => { if(!salida) return; fs.mkdirSync(salida, {recursive:true}); await (sel ? p.locator(sel).first() : p).screenshot({path:path.join(salida, nombre + '.png')}); };

  try {
    // 1. Permisos: recepción y los médicos las tienen; óptica, empresa y veterinaria no.
    let {ctx, p} = await abrir({usuario:{id:'u9', name:'Ana Recepción', role:'Recepcionista', key:'recepcion', permisos:null}});
    const rec = await p.evaluate(() => ({
      defecto:['recepcion','medico','medico_admin','admin','enfermeria','odontologo','oftalmologo','dermatologo'].map(r => [r, PERMISOS_DEFECTO[r].includes('ordenes')]),
      optometrista:PERMISOS_DEFECTO.optometrista.includes('ordenes'), farmaceutico:PERMISOS_DEFECTO.farmaceutico.includes('ordenes'),
      recepcionUsa:puedeUsarOrdenes(), recepcionCatalogo:puedeGestionarCatalogoExamenes(),
      menu:document.getElementById('menu-ordenes').style.display, citas:hasPermiso('citas'),
      lista:ALL_PERMISOS.some(x => x.id === 'ordenes' && x.label === 'Órdenes médicas')}));
    assert.ok(rec.defecto.every(([, v]) => v), 'Recepción y los roles clínicos traen el permiso por defecto: ' + JSON.stringify(rec.defecto));
    assert.equal(rec.optometrista || rec.farmaceutico, false);
    assert.equal(rec.recepcionUsa, true);
    assert.equal(rec.recepcionCatalogo, false, 'Recepción usa el listado pero no lo edita');
    assert.equal(rec.menu, 'flex'); assert.equal(rec.citas, true); assert.ok(rec.lista);
    // Los permisos guardados mandan sobre el rol: una lista sin «ordenes» no la tiene.
    const guardados = await p.evaluate(() => { currentUser.permisos = ['pacientes', 'citas']; return hasPermiso('ordenes'); });
    assert.equal(guardados, false, 'Una lista guardada sin «ordenes» significa sin permiso');
    // Permiso general: un médico que escribe notas pide órdenes y teclea resultados aunque su lista no diga «Órdenes».
    const medico = await p.evaluate(() => { currentUser = {id:'u7', name:'Dra. Ruth', key:'medico', permisos:['pacientes', 'notas']}; return [puedeUsarOrdenes(), puedeGestionarCatalogoExamenes()]; });
    assert.deepEqual(medico, [true, true]);
    assert.equal(await p.evaluate(() => { currentUser.permisos = ['pacientes']; return puedeUsarOrdenes(); }), false, 'Sin notas ni órdenes, tampoco');
    await ctx.close();
    for(const [tipo, usuario] of [['empresa_medica', {id:'u1', name:'Admin', key:'admin_empresa', permisos:null}], ['veterinaria', {id:'u1', name:'Vet', key:'medico', permisos:null}]]) {
      ({ctx, p} = await abrir({tipo, usuario}));
      assert.equal(await p.evaluate(() => puedeUsarOrdenes()), false, tipo + ' no usa órdenes médicas');
      await ctx.close();
    }

    // 2. Lectura del listado (función pura) con la estructura de un listado real.
    ({ctx, p} = await abrir());
    const r = await p.evaluate(f => parsearListadoExamenes(f, 'laboratorio'), FILAS);
    assert.deepEqual(r.categorias, ['Química', 'Uroanálisis', 'Serología', 'Hematología']);
    assert.deepEqual(r.pruebas.map(x => x.nombre), ['Glucosa', 'Creatinina', 'Sodio', 'EGO', 'Urogravindex', 'VIH', 'VSG', 'BHC']);
    const glu = r.pruebas[0];
    assert.deepEqual([glu.categoria, glu.metodo, glu.referencia, glu.unidad, glu.reactivo], ['Química', 'god-pap', '74-106', 'mg/dl', 'Cromatest linear']);
    assert.deepEqual([r.pruebas[2].metodo, r.pruebas[2].referencia, r.pruebas[2].unidad], ['', '', ''], 'Los guiones sueltos quedan vacíos');
    assert.equal(r.pruebas[3].referencia, 'Parámetros por definir');
    assert.equal(r.pendientes, 1);
    assert.deepEqual(r.pruebas[7].parametros.map(x => [x.nombre, x.referencia, x.unidad]),
      [['Hematocrito', '40 -52 Hombres/36-48 Mujeres', 'x mm3'], ['Leucocitos', '5,000-10,000', 'x mm3'], ['Segmentados', '55-70', '%']], 'BHC trae sus parámetros');
    assert.equal(r.pruebas[7].categoria, 'Hematología');
    const radio = await p.evaluate(() => parsearListadoExamenes([['Rayos X'], ['Tórax PA', 'Proyección PA'], ['Columna lumbar', 'AP y lateral'], ['Ultrasonido'], ['Abdominal', 'Convexo']], 'radiologia'));
    assert.deepEqual(radio.pruebas.map(x => [x.categoria, x.nombre]), [['Rayos X', 'Tórax PA'], ['Rayos X', 'Columna lumbar'], ['Ultrasonido', 'Abdominal']]);
    const rangos = await p.evaluate(() => [_omFueraDeRango('120', '74-106'), _omFueraDeRango('90', '74-106'), _omFueraDeRango('3', '74-106'),
      _omFueraDeRango('600,000', '150,000-450,000'), _omFueraDeRango('1.5', 'mujeres 0.6-1.1/varones 0.7-1.4'), _omFueraDeRango('abc', '1-2'), _omFueraDeRango('12', '10-15 segundos')]);
    assert.deepEqual(rangos, ['alto', null, 'bajo', 'alto', null, null, null]);

    // 3. Importar el listado desde un Excel de verdad (lo lee el worker).
    await p.evaluate(() => navigate('ordenes'));
    await p.addScriptTag({path:path.join(raiz, 'js/vendor/xlsx-0.20.3.full.min.js')});
    assert.match(await texto(p, '#view-ordenes'), /Aún no hay órdenes/);
    await p.evaluate(() => OM.abrirCatalogo('laboratorio'));
    await p.evaluate(async filas => {
      const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), 'Hoja1');
      const bytes = XLSX.write(libro, {type:'array', bookType:'xlsx'});
      const archivo = new File([bytes], 'HPSR_EXAMENES.xlsx');
      await OM.importar({files:[archivo], value:''});
    }, FILAS);
    assert.match(await texto(p, '#omc-importacion'), /8 pruebas en 4 categorías/);
    assert.match(await texto(p, '#omc-importacion'), /1 prueba dicen «agregar todos los parámetros»/);
    await foto(p, '01-importacion', '#modal-catalogo-examenes .modal');
    await p.evaluate(() => OM.confirmarImportacion());
    await p.waitForTimeout(200);
    const cat = await p.evaluate(() => ({n:C.catExamenes.length, bd:__tablas.catalogo_examenes.map(x => [x.clinica_id, x.tipo, x.nombre]), bhc:C.catExamenes.find(x => x.nombre === 'BHC').parametros.length}));
    assert.equal(cat.n, 8); assert.equal(cat.bhc, 3);
    assert.ok(cat.bd.every(([c, t]) => c === 7 && t === 'laboratorio'), 'Cada prueba se guarda con su clínica');
    assert.match(await texto(p, '#omc-lista'), /Faltan sus parámetros/);
    await foto(p, '02-catalogo', '#modal-catalogo-examenes .modal');
    // Importar otra vez no duplica.
    await p.evaluate(async filas => {
      const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), 'Hoja1');
      await OM.importar({files:[new File([XLSX.write(libro, {type:'array', bookType:'xlsx'})], 'otra.xlsx')], value:''});
      await OM.confirmarImportacion();
    }, FILAS);
    await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => C.catExamenes.length), 8, 'Importar el mismo listado dos veces no duplica las pruebas');
    // Definir los parámetros del EGO desde el listado.
    await p.evaluate(() => { OM.editarExamen(C.catExamenes.find(x => x.nombre === 'EGO').id); });
    await p.evaluate(() => { document.getElementById('ome-parametros').value = 'Color | amarillo\nDensidad | 1.005-1.030\nProteínas | negativo | mg/dl'; });
    await p.evaluate(() => OM.guardarExamen());
    await p.waitForTimeout(200);
    const ego = await p.evaluate(() => C.catExamenes.find(x => x.nombre === 'EGO'));
    assert.deepEqual(ego.parametros.map(x => x.nombre), ['Color', 'Densidad', 'Proteínas']);
    // Estudios de radiología a mano.
    await p.evaluate(() => OM.catTipo('radiologia'));
    await p.evaluate(() => OM.editarExamen(null));
    await p.evaluate(() => { document.getElementById('ome-categoria').value = 'Rayos X'; document.getElementById('ome-nombre').value = 'Tórax PA'; document.getElementById('ome-metodo').value = 'Proyección PA'; });
    await p.evaluate(() => OM.guardarExamen());
    await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => C.catExamenes.filter(x => x.tipo === 'radiologia').length), 1);
    await p.evaluate(() => closeModal('modal-catalogo-examenes'));

    // 4. Pedir una orden de laboratorio: recepción lo hace con el listado de la clínica.
    await p.evaluate(() => OM.nueva('laboratorio'));
    assert.equal(await p.$eval('#om-solicitante', e => e.value), 'Dr. Pablo Soto', 'El médico que solicita se propone solo si quien pide es prescriptor');
    await p.evaluate(() => { OM.agregarLibre(); });
    assert.match(await p.$$eval('.toast', n => n[n.length-1].textContent), /Escribe el nombre de la prueba/, '«+ Agregar» vacío avisa en vez de quedarse callado');
    // Lo escrito en el buscador también sirve, y si existe en el listado se usa esa prueba con su referencia.
    await p.fill('#om-buscar-examen', 'vsg');
    await p.click('#modal-orden .om-libre .btn');
    const vsg = await p.evaluate(() => [document.getElementById('om-contador').textContent, document.getElementById('om-buscar-examen').value]);
    assert.deepEqual(vsg, ['1 elegida', ''], 'Agregar con el buscador elige la prueba del listado');
    await p.evaluate(() => OM.alternarExamen(C.catExamenes.find(x => x.nombre === 'VSG').id));
    await p.evaluate(() => OM.guardar(false));
    assert.match(await p.$$eval('.toast', n => n[n.length-1].textContent), /Selecciona un paciente/);
    await p.evaluate(() => { setPacienteSelect('o-paciente', 1); });
    for(const nombre of ['Glucosa', 'BHC', 'EGO', 'VIH']) await p.evaluate(n => OM.alternarExamen(C.catExamenes.find(x => x.nombre === n).id), nombre);
    await p.evaluate(() => { document.getElementById('om-libre-nombre').value = 'Hormona tiroidea'; OM.agregarLibre(); document.getElementById('om-diagnostico').value = 'Control de diabetes'; });
    assert.equal(await texto(p, '#om-contador'), '5 elegidas');
    await p.fill('#om-buscar-examen', 'gluc');
    assert.equal(await p.$$eval('#om-picker-lista .om-ex', n => n.length), 1, 'El buscador filtra el listado');
    await p.fill('#om-buscar-examen', '');
    await foto(p, '03-nueva-orden', '#modal-orden .modal');
    await modalDentro(p, 'modal-orden', 'escritorio');
    await p.evaluate(() => OM.guardar(false));
    await p.waitForTimeout(300);
    const orden = await p.evaluate(() => ({n:C.ordenes.length, o:C.ordenes[0], bd:__tablas.ordenes_medicas[0]}));
    assert.equal(orden.n, 1);
    assert.equal(orden.o.estado, 'solicitada'); assert.equal(orden.bd.clinica_id, 7); assert.equal(orden.bd.paciente_id, 1);
    assert.equal(orden.o.solicitanteNombre, 'Dr. Pablo Soto'); assert.equal(orden.o.items.length, 5);
    assert.deepEqual(orden.o.items.find(i => i.nombre === 'Glucosa'), {examenId:orden.o.items[0].examenId, nombre:'Glucosa', categoria:'Química', metodo:'god-pap', referencia:'74-106', unidad:'mg/dl', reactivo:'Cromatest linear', parametros:[], resultado:'', observacion:''});
    assert.equal(orden.o.items.find(i => i.nombre === 'Hormona tiroidea').examenId, null, 'Una prueba fuera del listado se pide igual');
    const lista = await texto(p, '#om-lista');
    assert.match(lista, /María González Pérez/); assert.match(lista, /OL-\d{4}/); assert.match(lista, /Solicitada/); assert.match(lista, /0 de 5 con resultado/);
    await foto(p, '04-lista', '#view-ordenes');

    // 5. Llenar resultados campo por campo; el estado avanza solo.
    await p.evaluate(() => OM.abrirResultados(C.ordenes[0].id));
    const campos = await p.$$eval('#omr-cuerpo .om-res-input', n => n.length);
    assert.ok(campos >= 8, 'Hay un campo por prueba y por parámetro: ' + campos);
    await p.fill('#omr-0', '120');
    assert.match(await texto(p, '#omf-0'), /↑ Alto/, 'Un valor fuera del rango simple se marca');
    await p.fill('#omr-0', '90');
    assert.equal(await texto(p, '#omf-0'), '');
    await p.fill('#omr-0', '120');
    assert.equal(await p.$eval('#omr-3', e => e.tagName), 'SELECT', 'Positivo/negativo es una lista');
    await foto(p, '05-resultados', '#modal-orden-resultados .modal');
    await modalDentro(p, 'modal-orden-resultados', 'resultados');
    await p.focus('#omr-0'); await p.keyboard.press('Enter');
    assert.notEqual(await p.evaluate(() => document.activeElement.id), 'omr-0', 'Enter pasa al campo siguiente');
    await p.evaluate(() => OM.guardarResultados(false));
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => C.ordenes[0].estado), 'en_proceso', 'Con algunos campos llenos queda «En proceso»');
    await p.evaluate(() => OM.abrirResultados(C.ordenes[0].id));
    const ids = await p.$$eval('#omr-cuerpo .om-res-input', n => n.map(e => e.id));
    for(const id of ids) {
      const v = await p.$eval('#' + id, e => e.tagName === 'SELECT' ? 'Negativo' : (e.tagName === 'TEXTAREA' ? 'Normal' : (e.value || '5')));
      await p.evaluate(([i, val]) => { const e = document.getElementById(i); e.value = val; e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', {bubbles:true})); }, [id, v]);
    }
    await p.evaluate(() => OM.guardarResultados(false));
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => C.ordenes[0].estado), 'completada', 'Con todo lleno queda «Completada»');
    assert.equal(await p.evaluate(() => C.ordenes[0].resultadoFecha), '2026-12-13');
    await p.evaluate(() => OM.filtro('estado', 'todas')); assert.match(await texto(p, '#om-lista'), /Completada/);

    // 6. Impresos: orden y resultados, con el nombre del paciente y de quien solicita.
    await p.evaluate(() => OM.imprimirOrden(C.ordenes[0].id));
    let imp = await p.evaluate(() => window.__pdf);
    assert.match(imp.titulo, /Orden OL-\d{4}/);
    for(const t of ['María González Pérez', 'Glucosa', 'Química', 'Hormona tiroidea', 'Dr. Pablo Soto', 'Control de diabetes', 'ORDEN DE LABORATORIO']) assert.ok(imp.body.includes(t), 'La orden impresa debe decir ' + t);
    await p.evaluate(() => OM.imprimirResultados(C.ordenes[0].id));
    imp = await p.evaluate(() => window.__pdf);
    assert.match(imp.body, /RESULTADOS DE LABORATORIO/); assert.match(imp.body, /HEMATOCRITO/); assert.match(imp.body, /Valores de referencia/);

    // 7. Estudio radiológico: solicitud y luego hallazgos.
    await p.evaluate(() => OM.nueva('radiologia', 2));
    assert.equal(await p.$eval('#o-pac-txt', e => e.value), 'Carlos Ruiz Mejía', 'Con el paciente ya elegido');
    await p.evaluate(() => { OM.alternarExamen(C.catExamenes.find(x => x.tipo === 'radiologia').id); document.getElementById('om-prioridad').value = 'urgente'; });
    await p.evaluate(() => OM.guardar(false));
    await p.waitForTimeout(300);
    await p.evaluate(() => OM.filtro('estado', 'pendientes'));
    assert.match(await texto(p, '#om-lista'), /Carlos Ruiz Mejía.*Urgente/);
    await p.evaluate(() => OM.filtro('tipo', 'radiologia'));
    assert.equal(await p.$$eval('#om-lista .om-item', n => n.length), 1, 'El filtro de tipo funciona');
    const idRad = await p.evaluate(() => C.ordenes.find(o => o.tipo === 'radiologia').id);
    await p.evaluate(id => OM.abrirResultados(id), idRad);
    assert.equal(await p.$eval('#omr-0', e => e.tagName), 'TEXTAREA');
    await p.fill('#omr-0', 'Campos pulmonares claros. Silueta cardíaca normal.');
    await p.fill('#omc-0', 'Sin alteraciones.');
    await foto(p, '06-radiologia', '#modal-orden-resultados .modal');
    await p.evaluate(() => OM.guardarResultados(false));
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(id => C.ordenes.find(o => o.id === id).estado, idRad), 'completada');
    await p.evaluate(id => OM.imprimirResultados(id), idRad);
    imp = await p.evaluate(() => window.__pdf);
    assert.match(imp.body, /INFORME DE ESTUDIO RADIOLÓGICO/); assert.match(imp.body, /Campos pulmonares claros/); assert.match(imp.body, /Sin alteraciones/);
    // Anular.
    await p.evaluate(() => OM.filtro('tipo', 'todas'));
    await p.evaluate(id => { window.__a = OM.anular(id); }, idRad);
    await p.click('#modal-confirm .btn-danger, #modal-confirm .btn-primary');
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(id => C.ordenes.find(o => o.id === id).estado, idRad), 'anulada');
    await ctx.close();

    // 8. Botonera dentro de la nota clínica: receta y órdenes sin salir de ella.
    ({ctx, p} = await abrir());
    await p.evaluate(() => { __tablas.catalogo_examenes.push({id:1, clinica_id:7, tipo:'laboratorio', categoria:'Química', nombre:'Glucosa', metodo:'god-pap', referencia:'74-106', unidad:'mg/dl', reactivo:'', parametros:[], orden:0, activo:true}); });
    await p.evaluate(() => cargarOrdenesMedicas());
    await p.evaluate(() => openModalNota());
    assert.equal(await p.$eval('#nota-botonera', e => e.style.display), '', 'La botonera se ve en la nota');
    const visibles = await p.$$eval('#nota-botonera .btn', b => b.filter(x => x.style.display !== 'none').map(x => x.textContent.trim()));
    assert.deepEqual(visibles, ['💊 Receta', '🧪 Laboratorio', '🩻 Rayos X']);
    await p.click('#nbt-lab');
    assert.match(await p.$$eval('.toast', n => n[n.length-1].textContent), /Selecciona primero el paciente/, 'Sin paciente no abre nada');
    await p.evaluate(() => setPacienteSelect('n-paciente', 1));
    await p.click('#nbt-lab');
    assert.equal(await p.$eval('#modal-orden', e => e.classList.contains('open')), true);
    assert.equal(await p.$eval('#o-pac-txt', e => e.value), 'María González Pérez', 'La orden nace con el paciente de la nota');
    const apilado = await p.evaluate(() => [+getComputedStyle(document.getElementById('modal-nota')).zIndex, +getComputedStyle(document.getElementById('modal-orden')).zIndex]);
    assert.ok(apilado[1] > apilado[0], 'La orden se abre por encima de la nota');
    await p.evaluate(() => { OM.alternarExamen(1); });
    await p.evaluate(() => OM.guardar(false));
    await p.waitForTimeout(300);
    assert.equal(await p.$eval('#modal-nota', e => e.classList.contains('open')), true, 'La nota sigue abierta');
    assert.equal(await p.$eval('#modal-orden', e => e.classList.contains('open')), false);
    assert.match(await texto(p, '#nota-botonera-estado'), /1 orden/, 'La botonera cuenta lo pedido hoy');
    await p.click('#nbt-receta');
    assert.equal(await p.$eval('#modal-medicacion', e => e.classList.contains('open')), true);
    assert.equal(await p.$eval('#m-pac-txt', e => e.value), 'María González Pérez', 'La receta nace con el paciente de la nota');
    await p.evaluate(() => closeModal('modal-medicacion'));
    // La nota es grande: ancho amplio y cuadro de texto alto.
    const medidas = await p.evaluate(() => ({ancho:document.querySelector('#modal-nota .modal').getBoundingClientRect().width, alto:document.getElementById('n-contenido').getBoundingClientRect().height}));
    assert.ok(medidas.ancho >= 1100, 'La nota ocupa casi toda la pantalla en escritorio (' + Math.round(medidas.ancho) + ' px)');
    assert.ok(medidas.alto >= 280, 'El cuadro de la nota es alto (' + Math.round(medidas.alto) + ' px)');
    // Con historial previo del paciente: ocupa todo el ancho bajo Paciente | Tipo | Fecha.
    await p.evaluate(() => { C.n.push({id:70, pacienteId:1, tipo:'evolucion', titulo:'Control previo', contenido:'Paciente estable', fecha:'2026-12-01', estado:'finalizada'}); setPacienteSelect('n-paciente', 1); });
    const rej = await p.evaluate(() => {
      const r = id => document.getElementById(id).getBoundingClientRect();
      const grid = document.querySelector('#modal-nota .form-grid').getBoundingClientRect();
      const fecha = document.getElementById('n-fecha').closest('.form-group').getBoundingClientRect();
      return {visible:!document.getElementById('n-historial').hidden, hist:r('n-historial'), grid, pac:r('n-paciente-wrap'), fecha,
        tipo:document.getElementById('n-tipo').closest('.form-group').getBoundingClientRect()};
    });
    assert.ok(rej.visible, 'El historial del paciente se muestra en la nota');
    assert.ok(rej.hist.width >= rej.grid.width * 0.95, `El historial ocupa todo el ancho (${Math.round(rej.hist.width)} de ${Math.round(rej.grid.width)} px)`);
    assert.ok(Math.abs(rej.pac.top - rej.tipo.top) < 2 && Math.abs(rej.pac.top - rej.fecha.top) < 2, 'Paciente, Tipo y Fecha van en la misma fila');
    assert.ok(rej.hist.top > rej.pac.bottom - 1, 'El historial va debajo de esa fila');
    assert.ok(rej.fecha.width >= 165, 'La fecha cabe completa (' + Math.round(rej.fecha.width) + ' px)');
    await foto(p, '07-nota-grande', '#modal-nota .modal');
    // Al cerrar sesión no queda abierta ninguna ventana de órdenes de la clínica anterior.
    await p.evaluate(() => OM.abrirResultados(C.ordenes[0].id));
    await p.evaluate(() => _vaciarCache());
    assert.equal(await p.$eval('#modal-orden-resultados', e => e.classList.contains('open')), false, 'Cerrar sesión cierra los resultados abiertos');
    assert.equal(await p.$eval('#view-ordenes', e => e.innerHTML), '');
    // El respaldo de la clínica incluye el listado de pruebas y las órdenes.
    assert.deepEqual(await p.evaluate(() => ['catalogo_examenes', 'ordenes_medicas'].filter(t => BACKUP_TABLAS.some(d => d.tabla === t))), ['catalogo_examenes', 'ordenes_medicas']);
    const rest = await p.evaluate(() => {
      const t = _tablasDesdeBackupV2({pacientes:[{paciente:{id:1}, ordenesMedicas:[{id:5, paciente_id:1}]}], datosClinica:{catalogoExamenes:[{id:9}]}});
      return [t.ordenes_medicas?.length, t.catalogo_examenes?.length];
    });
    assert.deepEqual(rest, [1, 1], 'Restaurar un respaldo repone órdenes y listado');
    await ctx.close();
    // Sin permiso de recetas ni de órdenes, la botonera no aparece.
    ({ctx, p} = await abrir({usuario:{id:'u5', name:'Ana', role:'Enfermería', key:'enfermeria', permisos:['pacientes', 'notas']}}));
    await p.evaluate(() => openModalNota());
    assert.equal(await p.$eval('#nota-botonera', e => e.style.display), 'none');
    await ctx.close();

    {
    // 8b. Listado base: una clínica sin listado propio pide de él y el informe sale como el de un laboratorio.
    ({ctx, p} = await abrir());
    await p.evaluate(() => cargarOrdenesMedicas());
    await p.evaluate(() => OM.nueva('laboratorio', 1));
    assert.match(await texto(p, '#om-picker-lista'), /Listado base del sistema/);
    assert.match(await texto(p, '#om-picker-lista'), /Química.*Uroanálisis.*Hematología/);
    const idsBase = await p.evaluate(() => ['Glucosa', 'Examen general de orina (EGO)', 'Biometría hemática completa (BHC)', 'VIH']
      .map(n => CATALOGO_EXAMENES_BASE.laboratorio.findIndex(x => x.nombre === n)).map(i => 'base-laboratorio-' + i));
    for(const id of idsBase) await p.evaluate(i => OM.alternarExamen(i), id);
    assert.equal(await texto(p, '#om-contador'), '4 elegidas');
    await p.evaluate(() => { document.getElementById('om-solicitante').value = 'Dra. Laura Mendoza'; document.getElementById('om-diagnostico').value = 'Chequeo general'; });
    await p.evaluate(() => OM.guardar(false)); await p.waitForTimeout(300);
    const ob = await p.evaluate(() => C.ordenes[0]);
    const ego = ob.items.find(i => /EGO/.test(i.nombre));
    assert.equal(ego.parametros[0].seccion, 'Características físicas', 'La orden copia las secciones del perfil');
    assert.ok(ego.parametros[0].opciones.includes('Amarillo'), 'y sus opciones');
    await p.evaluate(id => OM.abrirResultados(id), ob.id);
    const form = await p.evaluate(() => ({
      secciones:[...document.querySelectorAll('#omr-cuerpo .om-tr-seccion')].map(e => e.textContent.trim()),
      color:(() => { const e = [...document.querySelectorAll('#omr-cuerpo .om-tr-param')].find(r => r.textContent.includes('Color')).querySelector('.om-res-input'); return [e.tagName, [...e.options].map(o => o.textContent)]; })(),
      vih:(() => { const r = [...document.querySelectorAll('#omr-cuerpo .om-tr')].find(x => x.querySelector('.om-td-n')?.textContent.startsWith('VIH')); return [...r.querySelector('select').options].map(o => o.textContent); })()
    }));
    assert.ok(form.secciones.includes('Serie roja') && form.secciones.includes('Examen microscópico'), 'Los perfiles muestran sus secciones: ' + form.secciones.join(', '));
    assert.equal(form.color[0], 'SELECT', 'El color de la orina se elige de una lista');
    assert.ok(form.color[1].includes('Amarillo') && form.color[1].includes('Otro (escribir)…'));
    assert.deepEqual(form.vih.slice(1, 3), ['No reactor', 'Reactor'], 'VIH ofrece No reactor / Reactor');
    // «Otro…» deja escribir un resultado que no está en la lista.
    const idColor = await p.evaluate(() => [...document.querySelectorAll('#omr-cuerpo .om-tr-param')].find(r => r.textContent.includes('Color')).querySelector('.om-res-input').id);
    await p.selectOption('#' + idColor, '__otro');
    assert.equal(await p.$eval('#' + idColor, e => e.tagName), 'INPUT');
    await p.fill('#' + idColor, 'Amarillo verdoso');
    await p.fill('#omr-0', '130');
    await p.evaluate(() => { const r = [...document.querySelectorAll('#omr-cuerpo .om-tr-param')].find(x => x.textContent.includes('Hematocrito')); r.querySelector('.om-res-input').value = '41'; });
    await p.evaluate(() => OM.guardarResultados(false)); await p.waitForTimeout(300);
    const guardada = await p.evaluate(id => C.ordenes.find(o => o.id === id), ob.id);
    assert.equal(guardada.items[0].validadoPor, 'Dr. Pablo Soto', 'Queda quién validó cada prueba');
    assert.ok(guardada.items[0].validadoEn);
    assert.equal(guardada.items.find(i => /EGO/.test(i.nombre)).parametros.find(x => x.nombre === 'Color').resultado, 'Amarillo verdoso');
    assert.equal(guardada.items.find(i => i.nombre === 'VIH').validadoPor, undefined, 'Lo que no se tocó no se marca como validado');
    await p.evaluate(id => OM.imprimirResultados(id), ob.id);
    const inf = await p.evaluate(() => window.__pdf);
    for(const t of ['RESULTADOS DE LABORATORIO', 'N.° de petición', 'Apellidos', 'GONZÁLEZ PÉREZ', 'Cédula', '001-150390-0004K', 'F. Nacimiento', '15/03/1990', 'FEMENINO',
      'DRA. LAURA MENDOZA', 'Chequeo general', 'Química', 'U. medida', 'Observaciones', 'GLUCOSA', '<sup>**</sup>', 'Validado:', 'Dr. Pablo Soto',
      'EXAMEN GENERAL DE ORINA (EGO)', 'Características físicas', 'AMARILLO VERDOSO'.toLowerCase().replace(/^./, c => c.toUpperCase()), 'Serie roja', 'HEMATOCRITO', 'Pendiente', 'Fecha de impresión'])
      assert.ok(inf.body.includes(t), 'El informe debe incluir: ' + t);
    if(salida) {
      const html = await p.evaluate(() => _armarDocumentoPdf(window.__pdf.titulo, window.__pdf.body).html);
      const hoja = await ctx.newPage(); await hoja.setViewportSize({width:880, height:1100});
      await hoja.setContent(html); await hoja.waitForTimeout(300);
      await hoja.screenshot({path:path.join(salida, '12-informe-laboratorio.png'), fullPage:true});
      await hoja.close();
    }
    // Rangos por sexo y edad: María (mujer, 36 años).
    const rangos = await p.evaluate(() => { const m = C.p.find(x => x.id === 1);
      return [_omFueraDeRango('1.3', 'Mujeres 0.6-1.1 mg/dl / Hombres 0.7-1.4 mg/dl', m), _omFueraDeRango('1.3', 'Mujeres 0.6-1.1 mg/dl / Hombres 0.7-1.4 mg/dl'),
        _omFueraDeRango('33', 'Hombres: menor de 37 U/L / Mujeres: menor de 31 U/L', m), _omFueraDeRango('250', 'Menor de 200')]; });
    assert.deepEqual(rangos, ['alto', null, 'alto', 'alto']);
    // Historial: la misma prueba en distintas fechas.
    await p.evaluate(id => { const o = C.ordenes.find(x => x.id === id); C.ordenes.push({...JSON.parse(JSON.stringify(o)), id:999, fecha:'2026-10-01',
      items:[{nombre:'Glucosa', categoria:'Química', referencia:'75-115', unidad:'mg/dl', resultado:'98', parametros:[]}]}); }, ob.id);
    await p.evaluate(() => OM.historial(1));
    const hist = await p.evaluate(() => ({cols:[...document.querySelectorAll('.om-hist thead th')].map(t => t.textContent),
      glucosa:[...document.querySelectorAll('.om-hist tbody tr')].find(r => r.textContent.trim().startsWith('Glucosa'))?.textContent.replace(/\s+/g, ' ').trim()}));
    assert.equal(hist.cols.length, 4, 'Prueba, dos fechas y referencia: ' + hist.cols.join(' | '));
    assert.match(hist.glucosa, /Glucosa 130 ↑ ?98/, 'Glucosa de la más reciente a la más antigua');
    await foto(p, '14-historial', '#modal-orden-historial .modal');
    await p.evaluate(() => { closeModal('modal-orden-historial'); C.ordenes = C.ordenes.filter(o => o.id !== 999); });
    // WhatsApp en computadora: descarga el PDF y abre el chat del paciente con el mensaje.
    const wa = await p.evaluate(async id => {
      const hechos = {};
      _descargarHtmlComoPdf = async () => new Blob(['%PDF-1.4'], {type:'application/pdf'});
      _descargarArchivo = (b, n) => { hechos.archivo = n; };
      customConfirm = async () => true;
      window.open = u => { hechos.url = u; };
      try { Object.defineProperty(navigator, 'canShare', {value:undefined, configurable:true}); } catch(e) {}
      await OM.enviarWhatsApp(id);
      return hechos;
    }, ob.id);
    assert.match(wa.archivo, /^Resultados OL-\d{4} - María González Pérez\.pdf$/);
    assert.match(wa.url, /^https:\/\/wa\.me\/50588881234\?text=Hola%20Mar%C3%ADa/, 'Abre el chat del paciente con el número nacional y el mensaje');
    // Copiar el listado base a la clínica para poder editarlo: guarda secciones y opciones.
    await p.evaluate(() => { OM.abrirCatalogo('laboratorio'); });
    assert.match(await texto(p, '#omc-lista'), /listado base del sistema/);
    await p.evaluate(() => OM.usarBase());
    assert.match(await texto(p, '#omc-importacion'), /55 pruebas/);
    await p.evaluate(() => OM.confirmarImportacion()); await p.waitForTimeout(300);
    const copiado = await p.evaluate(() => ({n:__tablas.catalogo_examenes.length, bhc:__tablas.catalogo_examenes.find(x => /BHC/.test(x.nombre)).parametros.filter(x => x.seccion === 'Serie roja').length}));
    assert.deepEqual(copiado, {n:55, bhc:6});
    assert.equal(await p.evaluate(() => _omParametrosATexto(_omParametrosDesdeTexto('# Serie roja\nHematocrito | 35-45 | %\nColor | Amarillo |  | Amarillo / Ámbar'))),
      '# Serie roja\nHematocrito | 35-45 | %\nColor | Amarillo |  | Amarillo / Ámbar', 'Secciones y opciones se editan como texto y vuelven igual');
    await ctx.close();

    // Informe de imagen con el mismo formato.
    ({ctx, p} = await abrir());
    await p.evaluate(() => cargarOrdenesMedicas());
    await p.evaluate(() => { OM.nueva('radiologia', 2); OM.alternarExamen('base-radiologia-0'); });
    await p.evaluate(() => OM.guardar(false)); await p.waitForTimeout(300);
    await p.evaluate(() => OM.abrirResultados(C.ordenes[0].id));
    await p.fill('#omr-0', 'Campos pulmonares bien ventilados. Silueta cardíaca de tamaño normal. Senos costofrénicos libres.');
    await p.fill('#omc-0', 'Estudio de tórax sin alteraciones.');
    await p.evaluate(() => OM.guardarResultados(false)); await p.waitForTimeout(300);
    await p.evaluate(() => OM.imprimirResultados(C.ordenes[0].id));
    const infRad = await p.evaluate(() => window.__pdf);
    for(const t of ['INFORME DE ESTUDIO RADIOLÓGICO', 'Tórax PA', 'Hallazgos', 'Conclusión', 'RUIZ MEJÍA', 'Validado:']) assert.ok(infRad.body.includes(t), 'El informe de imagen debe incluir: ' + t);
    if(salida) {
      const html = await p.evaluate(() => _armarDocumentoPdf(window.__pdf.titulo, window.__pdf.body).html);
      const hoja = await ctx.newPage(); await hoja.setViewportSize({width:880, height:1100});
      await hoja.setContent(html); await hoja.waitForTimeout(300);
      await hoja.screenshot({path:path.join(salida, '13-informe-imagen.png'), fullPage:true});
      await hoja.close();
    }
    await ctx.close();

    }
    // 9. Teléfono: 360, 390 y 430 px, sin desbordes y con botones tocables.
    for(const ancho of [360, 390, 430]) {
      ({ctx, p} = await abrir({viewport:{width:ancho, height:800}, movil:true, dsf:salida ? 2 : 1}));
      await p.evaluate(() => { __tablas.catalogo_examenes.push(...[['Química', 'Glucosa', '74-106'], ['Química', 'Colesterol', '150-200'], ['Serología', 'VIH', 'positivo/negativo']].map(([c, n, r], i) => ({id:i + 1, clinica_id:7, tipo:'laboratorio', categoria:c, nombre:n, metodo:'', referencia:r, unidad:'mg/dl', reactivo:'', parametros:[], orden:i, activo:true}))); });
      await p.evaluate(async () => { await cargarOrdenesMedicas(); await navigate('ordenes'); });
      await sinDesborde(p, ancho + ' px lista vacía');
      await p.evaluate(() => OM.nueva('laboratorio', 1));
      await p.evaluate(() => { OM.alternarExamen(1); OM.alternarExamen(3); document.getElementById('om-solicitante').value = 'Dra. Laura Mendoza'; });
      await modalDentro(p, 'modal-orden', ancho + ' px nueva orden');
      if(ancho === 390) await foto(p, '08-tel-nueva-orden', '#modal-orden .modal');
      await p.evaluate(() => OM.guardar(false)); await p.waitForTimeout(300);
      await sinDesborde(p, ancho + ' px con orden');
      const btn = await p.$$eval('#om-lista .om-item-botones .btn', bs => bs.map(b => b.getBoundingClientRect().height));
      assert.ok(btn.length >= 3 && btn.every(h => h >= 38), `${ancho} px: botones de la orden demasiado chicos (${btn.join(', ')})`);
      if(ancho === 390) await foto(p, '09-tel-lista');
      await p.evaluate(() => OM.abrirResultados(C.ordenes[0].id));
      await modalDentro(p, 'modal-orden-resultados', ancho + ' px resultados');
      await sinDesborde(p, ancho + ' px resultados');
      const alto = await p.$eval('#omr-0', e => e.getBoundingClientRect().height);
      assert.ok(alto >= 42, `${ancho} px: el campo de resultado debe ser cómodo de tocar (${alto})`);
      if(ancho === 390) await foto(p, '10-tel-resultados', '#modal-orden-resultados .modal');
      await p.evaluate(() => closeModal('modal-orden-resultados'));
      await p.evaluate(() => { OM.abrirCatalogo('laboratorio'); });
      await modalDentro(p, 'modal-catalogo-examenes', ancho + ' px listado');
      await sinDesborde(p, ancho + ' px listado');
      await p.evaluate(() => { closeModal('modal-catalogo-examenes'); openModalNota(); setPacienteSelect('n-paciente', 1); });
      await modalDentro(p, 'modal-nota', ancho + ' px nota');
      await sinDesborde(p, ancho + ' px nota');
      const bot = await p.$$eval('#nota-botonera .btn', bs => bs.map(b => b.getBoundingClientRect().height));
      assert.ok(bot.every(h => h >= 38), `${ancho} px: los botones de la botonera deben medir al menos 38 px (${bot.join(', ')})`);
      if(ancho === 390) await foto(p, '11-tel-nota', '#modal-nota .modal');
      await ctx.close();
    }

    assert.deepEqual(errores, [], 'Errores en la página: ' + errores.join(' | '));
    console.log('ordenes-medicas: ok');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
