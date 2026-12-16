/* Órdenes médicas: laboratorio y estudios radiológicos.
   - Cada clínica tiene su propio listado de pruebas y estudios (catalogo_examenes),
     que se arma a mano o importando un Excel. No hay nada fijo en el código.
   - Una orden (ordenes_medicas) guarda copiadas sus pruebas, con el valor de
     referencia de ese momento; los resultados se llenan campo por campo.
   Se apoya en funciones de app.js (C, sb, toast, openModalOverlay, pdfAbrir…). */

const _OM_REF_PENDIENTE = 'Parámetros por definir';
const OM_TIPOS = {
  laboratorio:{ icono:'🧪', nombre:'Laboratorio', singular:'orden de laboratorio', prefijo:'OL', campoResultado:'Resultado' },
  radiologia:{ icono:'🩻', nombre:'Radiología', singular:'estudio radiológico', prefijo:'OR', campoResultado:'Hallazgos' }
};
const OM_ESTADOS = {
  solicitada:{ texto:'Solicitada', clase:'tag-orange' },
  en_proceso:{ texto:'En proceso', clase:'tag-blue' },
  completada:{ texto:'Completada', clase:'tag-green' },
  anulada:{ texto:'Anulada', clase:'tag-gray' }
};
let _ordenesDisponibles = true;

// ── Mapeo base de datos ↔ pantalla ──
const fromCatExamen = r => ({ id:r.id, tipo:r.tipo || 'laboratorio', categoria:r.categoria || 'General', nombre:r.nombre || '',
  metodo:r.metodo || '', referencia:r.referencia || '', unidad:r.unidad || '', reactivo:r.reactivo || '',
  parametros:Array.isArray(r.parametros) ? r.parametros : [], orden:r.orden || 0, activo:r.activo !== false });
const fromOrden = r => ({ id:r.id, pacienteId:r.paciente_id, citaId:r.cita_id || null, tipo:r.tipo || 'laboratorio', fecha:r.fecha,
  estado:r.estado || 'solicitada', prioridad:r.prioridad || 'normal', solicitanteNombre:r.solicitante_nombre || '',
  solicitanteCodigo:r.solicitante_codigo || '', diagnostico:r.diagnostico || '', notas:r.notas || '',
  items:Array.isArray(r.items) ? r.items : [], resultadoFecha:r.resultado_fecha || null, creadoPor:r.creado_por || '' });

// Solo clínicas con pacientes humanos: la empresa, la veterinaria y la farmacia no piden exámenes.
// Permiso general: quien escribe notas clínicas como médico también pide órdenes y
// teclea o analiza sus resultados, aunque su lista guardada no tenga «Órdenes».
const _OM_ROLES_MEDICOS = ['medico','medico_admin','admin','dr','dra','odontologo','oftalmologo','dermatologo'];
function puedeUsarOrdenes() {
  if(!currentClinicaId || esEmpresaMedica() || esVeterinaria() || currentClinica?.tipo === 'farmacia') return false;
  return hasPermiso('ordenes') || (_OM_ROLES_MEDICOS.includes(currentUser?.key) && hasPermiso('notas'));
}
// El listado de pruebas lo mantiene quien manda en la clínica; recepción solo lo usa.
function puedeGestionarCatalogoExamenes() {
  return puedeUsarOrdenes() && (isSuperAdmin() || _OM_ROLES_MEDICOS.includes(currentUser?.key));
}
async function cargarOrdenesMedicas() {
  if(!puedeUsarOrdenes()) { C.catExamenes = []; C.ordenes = []; return; }
  const clinica = currentClinicaId;
  const [rc, ro] = await Promise.all([
    sb.from('catalogo_examenes').select('*').eq('clinica_id', clinica).order('categoria').order('orden').order('nombre'),
    sb.from('ordenes_medicas').select('*').eq('clinica_id', clinica).order('fecha', {ascending:false}).order('id', {ascending:false}).limit(1000)
  ]);
  if(clinica !== currentClinicaId) return;
  _ordenesDisponibles = !rc.error && !ro.error;
  C.catExamenes = rc.error ? [] : (rc.data || []).map(fromCatExamen);
  C.ordenes = ro.error ? [] : (ro.data || []).map(fromOrden);
}

// ── Lectura del listado de pruebas desde un Excel ──
// Estructura esperada (la de cualquier listado de laboratorio): una fila de
// encabezados (Método, Valores de referencia, Unidad, Reactivo) cuya primera
// celda es la categoría; filas con solo el nombre en la primera columna son
// categorías nuevas, y una sigla en mayúsculas (BHC, EGO) abre un perfil cuyas
// filas siguientes son sus parámetros.
const _OM_ACENTOS = { quimica:'Química', uroanalisis:'Uroanálisis', coprologia:'Coprología', bacteriologia:'Bacteriología',
  serologia:'Serología', hematologia:'Hematología', inmunologia:'Inmunología', microbiologia:'Microbiología',
  parasitologia:'Parasitología', hormonas:'Hormonas', radiologia:'Radiología', ultrasonido:'Ultrasonido', tomografia:'Tomografía' };
function _omTitulo(texto, esCategoria) {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  if(!t) return '';
  if(esCategoria) { const acento = _OM_ACENTOS[_lumiNormal(t)]; if(acento) return acento; }
  if(t.length <= 4 && !/\s/.test(t)) return t.toUpperCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function parsearListadoExamenes(filas, tipo = 'laboratorio') {
  const limpio = s => String(s ?? '').replace(/\s+/g, ' ').trim();
  const dato = s => { const t = limpio(s); return /^[-–—]*$/.test(t) ? '' : t; };
  const esLab = tipo !== 'radiologia';
  let categoria = 'General', cols = { metodo:1, referencia:2, unidad:3, reactivo:4 }, panel = null, primera = true;
  const pruebas = [], categorias = new Set();
  const nuevaCategoria = texto => { categoria = _omTitulo(texto, true) || 'General'; categorias.add(categoria); panel = null; };
  for(const fila of filas) {
    const celdas = (fila || []).map(limpio);
    const llenas = celdas.filter(Boolean);
    if(!llenas.length) continue;
    // Fila de encabezados: reconoce las columnas por su título.
    const cab = {};
    celdas.forEach((c, i) => {
      if(i === 0 || !c) return;
      const n = _lumiNormal(c);
      if(/^(metodo|tecnica|proyeccion)\b/.test(n)) cab.metodo = i;
      else if(/^(valor|referencia|rango)/.test(n)) cab.referencia = i;
      else if(/^unidad/.test(n)) cab.unidad = i;
      else if(/^reactivo/.test(n)) cab.reactivo = i;
    });
    if(Object.keys(cab).length >= 2) {
      cols = { metodo:-1, referencia:-1, unidad:-1, reactivo:-1, ...cab };
      if(celdas[0]) nuevaCategoria(celdas[0]);
      primera = false; continue;
    }
    if(celdas[0] && llenas.length === 1) {
      const texto = celdas[0];
      if(primera && /^(pruebas|listado|examenes|exámenes|estudios|catalogo|catálogo)\b/i.test(texto)) { primera = false; continue; }
      primera = false;
      if(esLab && /^[A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9 ./-]{1,7}$/.test(texto) && texto === texto.toUpperCase()) {
        panel = { tipo, categoria, nombre:texto, metodo:'', referencia:'', unidad:'', reactivo:'', parametros:[] };
        categorias.add(categoria); pruebas.push(panel);
      } else nuevaCategoria(texto);
      continue;
    }
    primera = false;
    const nombre = celdas[0];
    if(!nombre) continue;
    const campo = k => (cols[k] >= 0 && cols[k] != null) ? dato(celdas[cols[k]]) : '';
    let referencia = campo('referencia');
    if(/agregar.*par[aá]metros/i.test(referencia)) referencia = _OM_REF_PENDIENTE;
    if(panel) { panel.parametros.push({ nombre:_omTitulo(nombre), referencia, unidad:campo('unidad') }); continue; }
    categorias.add(categoria);
    pruebas.push({ tipo, categoria, nombre:_omTitulo(nombre), metodo:campo('metodo'),
      referencia:esLab ? referencia : '', unidad:esLab ? campo('unidad') : '', reactivo:esLab ? campo('reactivo') : '', parametros:[] });
  }
  return { pruebas, categorias:[...categorias], pendientes:pruebas.filter(p => p.referencia === _OM_REF_PENDIENTE && !p.parametros.length).length };
}
// «Un parámetro por línea»: nombre | valor de referencia | unidad.
// Una línea «# Serie roja» abre una sección; una cuarta columna con opciones
// separadas por «/» deja elegir el resultado de una lista.
function _omParametrosDesdeTexto(texto) {
  let seccion = '';
  const out = [];
  String(texto || '').split('\n').forEach(l => {
    const t = l.trim();
    if(!t) return;
    if(t.startsWith('#')) { seccion = t.replace(/^#+/, '').trim(); return; }
    const c = t.split('|').map(x => x.trim());
    if(!c[0]) return;
    const opciones = (c[3] || '').split('/').map(x => x.trim()).filter(Boolean);
    out.push({ nombre:c[0], referencia:c[1] || '', unidad:c[2] || '', ...(seccion ? { seccion } : {}), ...(opciones.length > 1 ? { opciones } : {}) });
  });
  return out;
}
function _omParametrosATexto(ps) {
  let seccion = '';
  return (ps || []).flatMap(p => {
    const lineas = [];
    if((p.seccion || '') !== seccion) { seccion = p.seccion || ''; if(seccion) lineas.push('# ' + seccion); }
    lineas.push([p.nombre, p.referencia || '', p.unidad || '', (p.opciones || []).join(' / ')].join(' | ').replace(/( \| )+$/, ''));
    return lineas;
  }).join('\n');
}

// Un resultado numérico frente a un rango simple («74-106», «150,000-450,000»).
// Los rangos por sexo o edad no se evalúan: se deja a criterio de quien lee.
// ── Valores de referencia ──
// Lee rangos simples («75-115», «Menor de 200», «Hasta 1.2») y también los que
// dependen del sexo o la edad («Mujeres 0.6-1.1 / Hombres 0.7-1.4», «Adultos
// 8.5-10.5 / Niños 10-12», «Hombres menores de 50: 0-15 / …»). Con el paciente
// elige el tramo que le corresponde; sin él, esos rangos no se evalúan.
const _omNum = t => { const x = String(t).trim(); return Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(x) ? x.replace(/,/g, '') : x.replace(',', '.')); };
function _omEdadAnios(fechaNac) {
  const m = String(fechaNac || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(!m) return null;
  const n = new Date(+m[1], +m[2] - 1, +m[3]), h = new Date();
  return (h - n) / (365.25 * 864e5);
}
// ¿El tramo aplica a este paciente? null = el tramo no pone condiciones.
function _omTramoAplica(t, pac) {
  const sexo = pac?.sexo === 'M' ? 'M' : pac?.sexo === 'F' ? 'F' : null, edad = _omEdadAnios(pac?.fechaNac);
  let condiciona = false, ok = true;
  const esH = /\b(hombres?|varon(es)?|masculino)\b/.test(t), esM = /\b(mujer(es)?|femenino)\b/.test(t);
  if(esH || esM) { condiciona = true; ok = ok && !!sexo && ((esH && sexo === 'M') || (esM && sexo === 'F')); }
  const edadCond = (cumple) => { condiciona = true; ok = ok && edad != null && cumple; };
  let m;
  if((m = t.match(/(\d+)\s*a\s*(\d+)\s*anos/))) edadCond(edad >= +m[1] && edad < +m[2] + 1);
  else if((m = t.match(/(?:menores|menos)\s+de\s+(\d+)/))) edadCond(edad < +m[1]);
  else if((m = t.match(/(?:de\s+)?(\d+)\s*anos?\s*o\s*mas|mayores\s+de\s+(\d+)/))) edadCond(edad >= +(m[1] || m[2]));
  else if(/recien\s+nacid/.test(t)) edadCond(edad < 1 / 12);
  else if(/prematur/.test(t)) edadCond(false);
  else if(/\bninos?\b|infantil/.test(t)) edadCond(edad >= 1 / 12 && edad < 18);
  else if(/\badultos?\b/.test(t)) edadCond(edad >= 18);
  return condiciona ? ok : null;
}
function _omRangoDe(texto) {
  const t = texto.replace(/[–—]/g, '-');
  let m;
  if((m = t.match(/(\d[\d.,]*)\s*-\s*(\d[\d.,]*)/)) && !/\d\s*a\s*\d+\s*anos/.test(t.slice(0, m.index))) {
    const min = _omNum(m[1]), max = _omNum(m[2]);
    if(Number.isFinite(min) && Number.isFinite(max) && min <= max) return { min, max };
  }
  if((m = t.match(/(?:menor(?:es)?\s+(?:a|de)|menos\s+de|inferior\s+a|hasta|<)\s*(\d[\d.,]*)/))) return { max:_omNum(m[1]) };
  if((m = t.match(/(?:igual\s+o\s+)?(?:mayor(?:es)?\s+(?:a|de)|superior\s+a|>)\s*(\d[\d.,]*)/))) return { min:_omNum(m[1]), inclusivo:/igual\s+o/.test(t) };
  return null;
}
function _omRangoPara(referencia, pac) {
  const ref = _lumiNormal(referencia || '').replace(/[–—]/g, '-');
  if(!ref || !/\d/.test(ref)) return null;
  const tramos = ref.split(/\s+\/\s*|\/\s+|(?<=\d)\s*\/\s*(?=[a-z])|\s*;\s*|\n|\.\s+(?=[a-z])/).map(x => x.trim()).filter(Boolean);
  // Tramos por sexo o edad: el que corresponde al paciente.
  const conCondicion = tramos.filter(t => _omTramoAplica(t, pac) !== null);
  if(conCondicion.length) {
    const suyo = conCondicion.find(t => _omTramoAplica(t, pac));
    if(!suyo) return null;
    return _omRangoDe(suyo.replace(/^.*?:/, '') || suyo);
  }
  // Tramos de interpretación: el «normal» o, si solo hay alertas, sus umbrales.
  const normal = tramos.find(t => /^(normal|deseable|optimo)\b|\bnormal\b/.test(t));
  if(normal) return _omRangoDe(normal.replace(/\bnormal\b/, ''));
  const alertas = tramos.filter(t => /sospechos|elevad|alto|riesgo|positiv|diabetes|prediabetes/.test(t));
  if(alertas.length) {
    const rangos = alertas.map(t => ({ t, r:_omRangoDe(t.replace(/^.*?:/, '')) })).filter(x => x.r);
    const techos = rangos.filter(x => x.r.min != null && x.r.max == null).map(x => x.r.min);
    const pisos = rangos.filter(x => x.r.max != null && x.r.min == null).map(x => x.r.max);
    if(!techos.length && !pisos.length) return null;
    return { ...(techos.length ? { max:Math.min(...techos), maxExclusivo:rangos.some(x => x.r.inclusivo) } : {}), ...(pisos.length ? { min:Math.max(...pisos) } : {}) };
  }
  if(tramos.length === 1 || tramos.every(t => !/[a-z]{3,}/.test(t.replace(/mg|dl|ul|ml|mmol|mm|hr|min|seg|pg|fl|g|l|u|x|campo|hrs?/g, '')))) return _omRangoDe(tramos[0]);
  return null;
}
function _omFueraDeRango(valor, referencia, paciente) {
  const v = String(valor ?? '').trim();
  if(!/^-?\d[\d,]*(\.\d+)?$/.test(v)) return null;
  const r = _omRangoPara(referencia, paciente);
  if(!r) return null;
  const n = _omNum(v);
  if(!Number.isFinite(n)) return null;
  if(r.min != null && n < r.min) return 'bajo';
  if(r.max != null && (r.maxExclusivo ? n >= r.max : n > r.max)) return 'alto';
  return null;
}
const _omEsPositivoNegativo = ref => /positivo\s*\/\s*negativo/i.test(ref || '');
// Opciones para elegir el resultado: las que trae el parámetro o, si no, las
// que se deducen del valor de referencia («Negativo», «No reactor»…).
function _omOpcionesResultado(x) {
  if(Array.isArray(x?.opciones) && x.opciones.length) return x.opciones;
  const ref = _lumiNormal(x?.referencia || '');
  if(_omEsPositivoNegativo(x?.referencia)) return ['Positivo', 'Negativo'];
  if(/^no reactor/.test(ref) || /^no reactivo/.test(ref)) return ['No reactor', 'Reactor'];
  if(/^negativo$/.test(ref)) return ['Negativo', 'Positivo'];
  if(/^no se observ/.test(ref)) return ['No se observó', 'Escasos', 'Moderados', 'Abundantes'];
  return [];
}

// ── Avance de una orden ──
function _omItemTieneResultado(it, tipo) {
  if(tipo === 'radiologia') return !!String(it.resultado || '').trim();
  if(it.parametros?.length) return it.parametros.every(p => String(p.resultado || '').trim());
  return !!String(it.resultado || '').trim();
}
function _omItemEmpezado(it) {
  return !!String(it.resultado || '').trim() || (it.parametros || []).some(p => String(p.resultado || '').trim());
}
function _omEstadoPorItems(items, tipo) {
  if(!items.length) return 'solicitada';
  if(items.every(it => _omItemTieneResultado(it, tipo))) return 'completada';
  return items.some(_omItemEmpezado) ? 'en_proceso' : 'solicitada';
}
const _omNumero = o => `${OM_TIPOS[o.tipo]?.prefijo || 'OM'}-${String(o.id).padStart(4, '0')}`;
const _omNombrePaciente = id => { const p = C.p.find(x => x.id === id); return p ? `${p.nombre} ${p.apellidos || ''}`.trim() : 'Paciente no registrado'; };

const OM = (() => {
  const h = s => escAttr(s);
  const st = { tipo:'todas', estado:'pendientes', q:'' };
  let ord = null;        // orden que se está pidiendo o editando
  let resultados = null; // orden abierta para llenar resultados
  const cat = { tipo:'laboratorio', q:'', edita:null, importacion:null };
  const toast_ = (m, t) => toast(m, t);
  const errorTabla = e => ['42P01','PGRST205','PGRST204'].includes(e?.code) || /relation .* does not exist|schema cache|ordenes_medicas|catalogo_examenes/i.test(e?.message || '');
  const avisoMigracion = () => toast_('Falta ejecutar migracion_ordenes_medicas.sql en Supabase para usar las órdenes médicas', 'error');
  const el = id => document.getElementById(id);
  const aviso = () => _ordenesDisponibles ? '' : `<div class="om-aviso"><strong>Falta preparar la base de datos.</strong> Ejecuta <code>migracion_ordenes_medicas.sql</code> en Supabase (SQL Editor) y recarga la página.</div>`;

  // ════════ Lista de órdenes ════════
  function filtradas() {
    const q = _lumiNormal(st.q);
    return C.ordenes.filter(o => {
      if(st.tipo !== 'todas' && o.tipo !== st.tipo) return false;
      if(st.estado === 'pendientes' && !['solicitada', 'en_proceso'].includes(o.estado)) return false;
      if(st.estado === 'completadas' && o.estado !== 'completada') return false;
      if(st.estado === 'anuladas' && o.estado !== 'anulada') return false;
      if(!q) return true;
      return _lumiNormal(`${_omNombrePaciente(o.pacienteId)} ${_omNumero(o)} ${o.solicitanteNombre} ${o.items.map(i => i.nombre).join(' ')}`).includes(q);
    });
  }
  function render() {
    const v = el('view-ordenes');
    if(!v) return;
    const pend = C.ordenes.filter(o => ['solicitada', 'en_proceso'].includes(o.estado));
    const hoyOrd = C.ordenes.filter(o => o.fecha === hoy() && o.estado !== 'anulada');
    const chip = (k, valor, texto) => `<button type="button" class="chip${st[k] === valor ? ' active' : ''}" onclick="OM.filtro('${k}','${valor}')">${texto}</button>`;
    v.innerHTML = `<div class="card om-card">
      <div class="card-header">
        <h3>🧪 Órdenes médicas</h3>
        <div class="guia-header-actions om-acciones">
          ${puedeGestionarCatalogoExamenes() ? `<button type="button" class="btn btn-secondary btn-sm" onclick="OM.abrirCatalogo()">📚 Listado de pruebas</button>` : ''}
          <button type="button" class="btn btn-secondary" onclick="OM.nueva('radiologia')">🩻 Estudio radiológico</button>
          <button type="button" class="btn btn-primary" onclick="OM.nueva('laboratorio')">🧪 Orden de laboratorio</button>
        </div>
      </div>
      ${aviso()}
      <div class="stats-grid om-resumen">
        <div class="stat-card"><div class="stat-icon si-orange">⏳</div><div class="stat-info"><h3>${pend.length}</h3><p>Esperando resultado</p></div></div>
        <div class="stat-card"><div class="stat-icon si-blue">🧪</div><div class="stat-info"><h3>${pend.filter(o => o.tipo === 'laboratorio').length}</h3><p>De laboratorio</p></div></div>
        <div class="stat-card"><div class="stat-icon si-cyan">🩻</div><div class="stat-info"><h3>${pend.filter(o => o.tipo === 'radiologia').length}</h3><p>De radiología</p></div></div>
        <div class="stat-card"><div class="stat-icon si-green">📅</div><div class="stat-info"><h3>${hoyOrd.length}</h3><p>Pedidas hoy</p></div></div>
      </div>
      <div class="om-filtros">
        <div class="filter-chips">${chip('tipo', 'todas', 'Todas')}${chip('tipo', 'laboratorio', '🧪 Laboratorio')}${chip('tipo', 'radiologia', '🩻 Radiología')}</div>
        <div class="filter-chips">${chip('estado', 'pendientes', 'Pendientes')}${chip('estado', 'completadas', 'Completadas')}${chip('estado', 'anuladas', 'Anuladas')}${chip('estado', 'todas', 'Todas')}</div>
        <input type="search" id="om-buscar" class="om-buscar" placeholder="Buscar paciente, número o prueba…" value="${h(st.q)}" oninput="OM.buscar(this.value)" autocomplete="off">
      </div>
      <div id="om-lista"></div>
    </div>`;
    pintarLista();
  }
  function pintarLista() {
    const caja = el('om-lista');
    if(!caja) return;
    const lista = filtradas();
    if(!lista.length) {
      caja.innerHTML = `<div class="empty-state"><div class="empty-icon">🧪</div><p>${C.ordenes.length
        ? 'Ninguna orden coincide con lo que buscas.'
        : 'Aún no hay órdenes.<br>Crea la primera con <strong>🧪 Orden de laboratorio</strong> o <strong>🩻 Estudio radiológico</strong>.'}</p></div>`;
      return;
    }
    caja.innerHTML = lista.map(o => {
      const t = OM_TIPOS[o.tipo] || OM_TIPOS.laboratorio, e = OM_ESTADOS[o.estado] || OM_ESTADOS.solicitada;
      const hechas = o.items.filter(i => _omItemTieneResultado(i, o.tipo)).length;
      const nombres = o.items.slice(0, 4).map(i => h(i.nombre)).join(' · ') + (o.items.length > 4 ? ` · +${o.items.length - 4} más` : '');
      const anulada = o.estado === 'anulada';
      return `<div class="om-item om-${o.estado}">
        <div class="om-item-ico" aria-hidden="true">${t.icono}</div>
        <div class="om-item-cuerpo">
          <div class="om-item-linea1"><strong>${h(_omNombrePaciente(o.pacienteId))}</strong>
            <span class="tag ${e.clase}">${e.texto}</span>${o.prioridad === 'urgente' ? ' <span class="tag tag-red">Urgente</span>' : ''}</div>
          <div class="om-item-linea2">${_omNumero(o)} · ${formatFecha(o.fecha)}${o.solicitanteNombre ? ' · Solicitó ' + h(o.solicitanteNombre) : ''}</div>
          <div class="om-item-pruebas">${nombres || 'Sin pruebas'}</div>
          ${anulada ? '' : `<div class="om-barra" title="${hechas} de ${o.items.length} con resultado"><span style="width:${o.items.length ? Math.round(hechas / o.items.length * 100) : 0}%"></span></div>
          <div class="om-item-avance">${hechas} de ${o.items.length} con resultado</div>`}
        </div>
        <div class="om-item-botones">
          ${anulada ? '' : `<button type="button" class="btn btn-primary btn-sm" onclick="OM.abrirResultados(${o.id})">${o.estado === 'completada' ? '📋 Ver / editar' : '✍️ Resultados'}</button>`}
          <button type="button" class="btn btn-secondary btn-sm" title="Imprimir la orden" aria-label="Imprimir la orden" onclick="OM.imprimirOrden(${o.id})">🖨️ Orden</button>
          ${hechas ? `<button type="button" class="btn btn-secondary btn-sm" title="Imprimir los resultados" aria-label="Imprimir los resultados" onclick="OM.imprimirResultados(${o.id})">🖨️ Resultados</button>
          <button type="button" class="btn btn-secondary btn-sm" title="Enviar los resultados por WhatsApp" aria-label="Enviar los resultados por WhatsApp" onclick="OM.enviarWhatsApp(${o.id})">💬 WhatsApp</button>` : ''}
          ${o.tipo === 'laboratorio' ? `<button type="button" class="btn btn-secondary btn-sm" title="Historial de resultados del paciente" aria-label="Historial de resultados del paciente" onclick="OM.historial(${o.pacienteId})">📈 Historial</button>` : ''}
          ${anulada ? '' : `<button type="button" class="btn btn-secondary btn-sm" title="Editar la orden" aria-label="Editar la orden" onclick="OM.editar(${o.id})">✏️</button>
          <button type="button" class="btn btn-secondary btn-sm" title="Anular la orden" aria-label="Anular la orden" onclick="OM.anular(${o.id})">🚫</button>`}
        </div>
      </div>`;
    }).join('');
  }
  function filtro(k, v) { st[k] = v; render(); }
  function buscar(q) { st.q = q; pintarLista(); }

  // ════════ Ventanas ════════
  function asegurarModales() {
    if(el('modal-orden')) return;
    const sec = document.createElement('div');
    sec.innerHTML = `
    <div class="modal-overlay" id="modal-orden">
      <div class="modal modal-fit-screen om-modal">
        <button class="modal-close-btn" onclick="closeModal('modal-orden')" title="Cerrar" aria-label="Cerrar">✕</button>
        <h2 id="om-titulo">🧪 Nueva orden de laboratorio</h2>
        <div class="om-form">
          <div class="om-form-datos">
            <div class="form-group" id="o-paciente-wrap"><label>Paciente *</label>
              <div style="position:relative">
                <input type="text" id="o-pac-txt" placeholder="Buscar paciente por nombre o expediente..." autocomplete="off"
                  oninput="filterPacSug(this.value,'o')" onfocus="filterPacSug(this.value,'o')" onblur="setTimeout(()=>hidePacSug('o'),200)">
                <input type="hidden" id="o-paciente">
                <div id="o-pac-sug" class="om-sug" style="display:none"></div>
              </div>
            </div>
            <div class="om-fila2">
              <div class="form-group"><label>Fecha</label><input type="date" id="om-fecha"></div>
              <div class="form-group"><label>Prioridad</label><select id="om-prioridad"><option value="normal">Normal</option><option value="urgente">Urgente</option></select></div>
            </div>
            <div class="form-group"><label>Médico que solicita *</label>
              <input type="text" id="om-solicitante" list="om-solicitantes" placeholder="Nombre del médico" autocomplete="off" maxlength="120">
              <datalist id="om-solicitantes"></datalist></div>
            <div class="form-group"><label>Diagnóstico o indicación clínica</label><textarea id="om-diagnostico" rows="2" placeholder="Opcional. Ej.: control de diabetes, dolor abdominal…"></textarea></div>
            <div class="form-group"><label>Notas para quien realiza el examen</label><textarea id="om-notas" rows="2" placeholder="Opcional. Ej.: en ayunas, urgente para hoy…"></textarea></div>
          </div>
          <div class="om-form-pruebas">
            <div class="om-picker-cab"><label id="om-picker-titulo">Pruebas a solicitar *</label><span class="tag tag-blue" id="om-contador">0 elegidas</span></div>
            <input type="search" id="om-buscar-examen" class="om-buscar" placeholder="Buscar prueba…" oninput="OM.filtrarExamenes(this.value)" autocomplete="off">
            <div id="om-picker-lista" class="om-picker-lista"></div>
            <div class="om-libre"><input type="text" id="om-libre-nombre" placeholder="Otra que no está en el listado…" maxlength="120" onkeydown="if(event.key==='Enter'){event.preventDefault();OM.agregarLibre();}">
              <button type="button" class="btn btn-secondary btn-sm" onclick="OM.agregarLibre()">+ Agregar</button></div>
            <div id="om-elegidos" class="om-elegidos"></div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" onclick="closeModal('modal-orden')">Cancelar</button>
          <button class="btn btn-secondary" onclick="OM.guardar(true)">🖨️ Guardar e imprimir</button>
          <button class="btn btn-primary" onclick="OM.guardar(false)">💾 Guardar orden</button>
        </div>
      </div>
    </div>
    <div class="modal-overlay" id="modal-orden-resultados">
      <div class="modal modal-fit-screen om-modal">
        <button class="modal-close-btn" onclick="closeModal('modal-orden-resultados')" title="Cerrar" aria-label="Cerrar">✕</button>
        <h2 id="omr-titulo">✍️ Resultados</h2>
        <div id="omr-cabecera" class="om-res-cabecera"></div>
        <div id="omr-cuerpo" class="om-res-cuerpo"></div>
        <div class="modal-footer">
          <button class="btn btn-secondary" onclick="closeModal('modal-orden-resultados')">Cancelar</button>
          <button class="btn btn-secondary" onclick="OM.guardarResultados(true)">🖨️ Guardar e imprimir</button>
          <button class="btn btn-primary" onclick="OM.guardarResultados(false)">💾 Guardar resultados</button>
        </div>
      </div>
    </div>
    <div class="modal-overlay" id="modal-catalogo-examenes">
      <div class="modal modal-fit-screen om-modal">
        <button class="modal-close-btn" onclick="closeModal('modal-catalogo-examenes')" title="Cerrar" aria-label="Cerrar">✕</button>
        <h2>📚 Listado de pruebas y estudios</h2>
        <p class="om-ayuda">Es el listado de lo que se hace en esta clínica. Al pedir una orden se elige de aquí, y al registrar los resultados cada prueba trae sus campos.</p>
        <div class="om-cat-barra">
          <div class="filter-chips"><button type="button" class="chip" id="omc-tab-laboratorio" onclick="OM.catTipo('laboratorio')">🧪 Laboratorio</button><button type="button" class="chip" id="omc-tab-radiologia" onclick="OM.catTipo('radiologia')">🩻 Radiología</button></div>
          <input type="search" id="omc-buscar" class="om-buscar" placeholder="Buscar en el listado…" oninput="OM.catBuscar(this.value)" autocomplete="off">
          <div class="om-cat-acciones">
            <button type="button" class="btn btn-secondary btn-sm" onclick="OM.editarExamen(null)">+ Agregar</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="OM.usarBase()">📋 Listado base</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('omc-archivo').click()">📥 Importar Excel</button>
            <input type="file" id="omc-archivo" accept=".xlsx,.xls,.csv" hidden onchange="OM.importar(this)">
          </div>
        </div>
        <div id="omc-importacion"></div>
        <div id="omc-lista" class="om-cat-lista"></div>
        <div class="modal-footer"><button class="btn btn-secondary" onclick="closeModal('modal-catalogo-examenes')">Cerrar</button></div>
      </div>
    </div>
    <div class="modal-overlay" id="modal-examen-edit">
      <div class="modal modal-lg">
        <button class="modal-close-btn" onclick="closeModal('modal-examen-edit')" title="Cerrar" aria-label="Cerrar">✕</button>
        <h2 id="ome-titulo">Nueva prueba</h2>
        <div class="form-grid">
          <div class="form-group"><label>Categoría *</label><input type="text" id="ome-categoria" list="ome-categorias" placeholder="Ej.: Química, Hematología" maxlength="80" autocomplete="off"><datalist id="ome-categorias"></datalist></div>
          <div class="form-group"><label id="ome-nombre-lbl">Nombre de la prueba *</label><input type="text" id="ome-nombre" maxlength="150" autocomplete="off"></div>
          <div class="form-group" id="ome-metodo-wrap"><label id="ome-metodo-lbl">Método</label><input type="text" id="ome-metodo" maxlength="150" autocomplete="off"></div>
          <div class="form-group" id="ome-unidad-wrap"><label>Unidad de medida</label><input type="text" id="ome-unidad" maxlength="40" placeholder="Ej.: mg/dl" autocomplete="off"></div>
          <div class="form-group full" id="ome-referencia-wrap"><label>Valores de referencia</label><input type="text" id="ome-referencia" maxlength="400" placeholder="Ej.: 74-106  ·  o  positivo/negativo" autocomplete="off"></div>
          <div class="form-group" id="ome-reactivo-wrap"><label>Reactivo</label><input type="text" id="ome-reactivo" maxlength="100" autocomplete="off"></div>
          <div class="form-group full" id="ome-parametros-wrap"><label>Parámetros (si es un perfil: EGO, EGH, BHC…)</label>
            <textarea id="ome-parametros" rows="8" placeholder="Un parámetro por línea:&#10;nombre | valor de referencia | unidad | opciones&#10;# Serie roja&#10;Hematocrito | 35-45 | %&#10;Color | Amarillo |  | Amarillo / Ámbar / Rojizo"></textarea>
            <small>Déjalo vacío si la prueba tiene un solo resultado. Una línea que empieza con <strong>#</strong> abre una sección (Serie roja, Examen físico…). Las <strong>opciones</strong> separadas por «/» salen como lista para elegir el resultado.</small></div>
        </div>
        <div class="modal-footer"><button class="btn btn-secondary" onclick="closeModal('modal-examen-edit')">Cancelar</button><button class="btn btn-primary" onclick="OM.guardarExamen()">💾 Guardar</button></div>
      </div>
    </div>`;
    [...sec.children].forEach(n => document.body.appendChild(n));
    el('modal-orden-resultados').addEventListener('keydown', e => {
      if(e.key !== 'Enter' || e.target.tagName === 'TEXTAREA' || !e.target.classList.contains('om-res-input')) return;
      e.preventDefault();
      const campos = [...el('omr-cuerpo').querySelectorAll('.om-res-input')];
      const i = campos.indexOf(e.target);
      (campos[i + 1] || el('omr-cuerpo').querySelector('.om-res-obs'))?.focus();
    });
  }

  // ════════ Pedir una orden ════════
  function opcionesSolicitantes() {
    return C.prof.filter(p => ROLES_PRESCRIPTORES.includes(p.rol) && p.nombre).map(p => `<option value="${h(p.nombre)}"></option>`).join('');
  }
  function nueva(tipo, pacienteId = null, citaId = null) {
    if(!puedeUsarOrdenes()) { toast_('No tienes permiso para las órdenes médicas', 'error'); return; }
    if(!_ordenesDisponibles) { avisoMigracion(); return; }
    asegurarModales();
    ord = { id:null, tipo, items:[], citaId, estadoActual:null };
    el('om-titulo').textContent = `${OM_TIPOS[tipo].icono} Nueva ${OM_TIPOS[tipo].singular}`;
    el('om-picker-titulo').textContent = tipo === 'radiologia' ? 'Estudios a solicitar *' : 'Pruebas a solicitar *';
    el('o-pac-txt').value = ''; el('o-paciente').value = '';
    if(pacienteId) setPacienteSelect('o-paciente', pacienteId);
    el('om-fecha').value = hoy();
    el('om-prioridad').value = 'normal';
    el('om-solicitante').value = ROLES_PRESCRIPTORES.includes(currentUser?.key) ? (currentUser?.name || '') : '';
    el('om-solicitantes').innerHTML = opcionesSolicitantes();
    el('om-diagnostico').value = ''; el('om-notas').value = '';
    el('om-buscar-examen').value = ''; el('om-libre-nombre').value = '';
    pintarPicker(); pintarElegidos();
    openModalOverlay('modal-orden');
  }
  function editar(id) {
    const o = C.ordenes.find(x => x.id === id);
    if(!o) return;
    nueva(o.tipo);
    if(!el('modal-orden')?.classList.contains('open')) return;   // sin permiso o sin base de datos: ya se avisó
    ord = { id:o.id, tipo:o.tipo, items:JSON.parse(JSON.stringify(o.items)), citaId:o.citaId, estadoActual:o.estado };
    el('om-titulo').textContent = `✏️ Editar ${_omNumero(o)}`;
    setPacienteSelect('o-paciente', o.pacienteId);
    el('om-fecha').value = o.fecha || hoy();
    el('om-prioridad').value = o.prioridad || 'normal';
    el('om-solicitante').value = o.solicitanteNombre || '';
    el('om-diagnostico').value = o.diagnostico || '';
    el('om-notas').value = o.notas || '';
    pintarPicker(); pintarElegidos();
  }
  // Lo que se puede pedir: el listado de la clínica o, mientras no tenga uno
  // propio de ese tipo, el listado base del sistema.
  function listadoBase(tipo) {
    const base = (typeof CATALOGO_EXAMENES_BASE !== 'undefined' && CATALOGO_EXAMENES_BASE[tipo]) || [];
    return base.map((x, i) => ({ ...x, id:`base-${tipo}-${i}`, orden:i, activo:true, base:true }));
  }
  function usaListadoBase(tipo) { return !C.catExamenes.some(x => x.tipo === tipo); }
  function catalogoDe(tipo) { return usaListadoBase(tipo) ? listadoBase(tipo) : C.catExamenes.filter(x => x.tipo === tipo && x.activo); }
  const buscarExamen = id => [...catalogoDe('laboratorio'), ...catalogoDe('radiologia')].find(e => String(e.id) === String(id));
  const claveItem = it => it.examenId ? 'c' + it.examenId : 'l' + _lumiNormal(it.nombre);
  function pintarPicker() {
    const caja = el('om-picker-lista');
    if(!caja || !ord) return;
    const q = _lumiNormal(el('om-buscar-examen')?.value || '');
    const lista = catalogoDe(ord.tipo).filter(x => !q || _lumiNormal(`${x.nombre} ${x.categoria} ${x.metodo}`).includes(q));
    const aviso = usaListadoBase(ord.tipo) ? `<div class="om-base-aviso">📋 Listado base del sistema${puedeGestionarCatalogoExamenes() ? ` · <button type="button" class="om-link" onclick="OM.abrirCatalogo('${ord.tipo}')">ajustarlo a esta clínica</button>` : ''}</div>` : '';
    if(!catalogoDe(ord.tipo).length) {
      caja.innerHTML = `<div class="om-vacio"><strong>Aún no hay ${ord.tipo === 'radiologia' ? 'estudios' : 'pruebas'} en el listado de esta clínica.</strong><br>
        ${puedeGestionarCatalogoExamenes() ? `<button type="button" class="btn btn-secondary btn-sm" onclick="OM.abrirCatalogo('${ord.tipo}')">📚 Armar el listado</button> o ` : 'Pídele a quien administra la clínica que lo cargue, o '}escribe abajo lo que necesitas.</div>`;
      return;
    }
    if(!lista.length) { caja.innerHTML = '<div class="om-vacio">Nada coincide con tu búsqueda.</div>'; return; }
    const grupos = new Map();
    lista.forEach(x => { if(!grupos.has(x.categoria)) grupos.set(x.categoria, []); grupos.get(x.categoria).push(x); });
    const elegidas = new Set(ord.items.map(claveItem));
    caja.innerHTML = aviso + [...grupos.entries()].map(([nombre, xs]) => {
      const marcadas = xs.filter(x => elegidas.has('c' + x.id)).length;
      return `<details class="om-cat"${q || marcadas ? ' open' : ''}><summary><span>${h(nombre)}</span><small>${marcadas ? marcadas + ' de ' : ''}${xs.length}</small></summary>
        ${xs.map(x => `<label class="om-ex${elegidas.has('c' + x.id) ? ' om-ex-on' : ''}"><input type="checkbox" ${elegidas.has('c' + x.id) ? 'checked' : ''} onchange="OM.alternarExamen('${h(x.id)}')">
          <span><strong>${h(x.nombre)}</strong>${x.metodo ? `<small>${h(x.metodo)}</small>` : ''}</span></label>`).join('')}</details>`;
    }).join('');
  }
  function filtrarExamenes() { pintarPicker(); }
  function instantanea(x) {
    return { examenId:x.id, nombre:x.nombre, categoria:x.categoria, metodo:x.metodo, referencia:x.referencia, unidad:x.unidad, reactivo:x.reactivo,
      parametros:(x.parametros || []).map(p => ({ nombre:p.nombre, referencia:p.referencia || '', unidad:p.unidad || '',
        ...(p.seccion ? { seccion:p.seccion } : {}), ...(p.opciones?.length ? { opciones:p.opciones } : {}), resultado:'' })), resultado:'', observacion:'' };
  }
  function alternarExamen(id) {
    const x = buscarExamen(id);
    if(!x || !ord) return;
    const i = ord.items.findIndex(it => String(it.examenId) === String(x.id));
    if(i >= 0) {
      if(_omItemEmpezado(ord.items[i]) || ord.items[i].observacion) { toast_('Esa prueba ya tiene resultado. Si fue un error, anula la orden.', 'warning'); pintarPicker(); return; }
      ord.items.splice(i, 1);
    } else ord.items.push(instantanea(x));
    pintarPicker(); pintarElegidos();
  }
  // «+ Agregar»: si el cuadro está vacío usa lo escrito en el buscador; si el
  // nombre ya existe en el listado elige esa prueba (con su unidad y referencia)
  // en vez de crear una suelta. Nunca se queda callado.
  function agregarLibre() {
    if(!ord) return;
    const campo = el('om-libre-nombre'), buscador = el('om-buscar-examen');
    const nombre = (campo.value.trim() || buscador?.value.trim() || '');
    if(!nombre) {
      toast_('Escribe el nombre de la prueba que no está en el listado', 'warning');
      campo.focus();
      return;
    }
    const clave = _lumiNormal(nombre);
    const delListado = catalogoDe(ord.tipo).find(x => _lumiNormal(x.nombre) === clave);
    if(delListado) {
      if(ord.items.some(it => String(it.examenId) === String(delListado.id))) toast_(`${delListado.nombre} ya está en la orden`, 'info');
      else { ord.items.push(instantanea(delListado)); toast_(`${delListado.nombre} agregada desde el listado`, 'success'); }
    } else if(ord.items.some(it => claveItem(it) === 'l' + clave)) {
      toast_('Esa ya está en la orden', 'info');
    } else {
      ord.items.push({ examenId:null, nombre, categoria:'Otras', metodo:'', referencia:'', unidad:'', reactivo:'', parametros:[], resultado:'', observacion:'' });
      toast_(`${nombre} agregada a la orden`, 'success');
    }
    campo.value = '';
    if(buscador) buscador.value = '';
    pintarPicker(); pintarElegidos();
  }
  function quitar(i) {
    const it = ord?.items[i];
    if(!it) return;
    if(_omItemEmpezado(it) || it.observacion) { toast_('Esa prueba ya tiene resultado. Si fue un error, anula la orden.', 'warning'); return; }
    ord.items.splice(i, 1);
    pintarPicker(); pintarElegidos();
  }
  function pintarElegidos() {
    const caja = el('om-elegidos');
    if(!caja || !ord) return;
    el('om-contador').textContent = ord.items.length === 1 ? '1 elegida' : `${ord.items.length} elegidas`;
    caja.innerHTML = ord.items.length
      ? ord.items.map((it, i) => `<span class="om-chip">${h(it.nombre)}<button type="button" aria-label="Quitar ${h(it.nombre)}" onclick="OM.quitar(${i})">✕</button></span>`).join('')
      : '<span class="om-vacio-mini">Todavía no elegiste ninguna.</span>';
  }
  async function guardar(imprimir) {
    if(!_exigeClinica() || !ord) return;
    const pid = parseInt(el('o-paciente').value) || null;
    if(!pid) { toast_('Selecciona un paciente', 'error'); return; }
    const solicitante = el('om-solicitante').value.trim();
    if(!solicitante) { toast_('Escribe el médico que solicita', 'error'); el('om-solicitante').focus(); return; }
    if(!ord.items.length) { toast_(ord.tipo === 'radiologia' ? 'Elige al menos un estudio' : 'Elige al menos una prueba', 'error'); return; }
    const fila = { paciente_id:pid, tipo:ord.tipo, fecha:el('om-fecha').value || hoy(), prioridad:el('om-prioridad').value,
      solicitante_nombre:solicitante, diagnostico:el('om-diagnostico').value.trim() || null, notas:el('om-notas').value.trim() || null,
      items:ord.items, cita_id:ord.citaId || null };
    const editando = ord.id;
    if(editando) { fila.estado = ord.estadoActual === 'anulada' ? 'anulada' : _omEstadoPorItems(ord.items, ord.tipo); fila.actualizado_en = new Date().toISOString(); }
    else { fila.clinica_id = currentClinicaId; fila.creado_por = currentUser?.name || null; fila.estado = 'solicitada'; }
    setLoading(true);
    const r = editando ? await sb.from('ordenes_medicas').update(fila).eq('id', editando).select('id').single()
      : await sb.from('ordenes_medicas').insert([fila]).select('id').single();
    setLoading(false);
    if(r.error) { errorTabla(r.error) ? avisoMigracion() : toast_('Error: ' + r.error.message, 'error'); return; }
    const id = editando || r.data?.id;
    toast_(editando ? 'Orden actualizada ✅' : `${OM_TIPOS[ord.tipo].singular.replace(/^./, c => c.toUpperCase())} registrada ✅`);
    closeModal('modal-orden');
    await cargarOrdenesMedicas();
    render();
    if(typeof _actualizarBotoneraNota === 'function') _actualizarBotoneraNota();
    if(imprimir && id) imprimirOrden(id);
    ord = null;
  }
  async function anular(id) {
    const o = C.ordenes.find(x => x.id === id);
    if(!o) return;
    const ok = await customConfirm({ icon:'🚫', title:`Anular ${_omNumero(o)}`, msg:`¿Anular la orden de <strong>${h(_omNombrePaciente(o.pacienteId))}</strong>? Queda en la lista como anulada y ya no se puede llenar.`, okText:'Anular' });
    if(!ok) return;
    setLoading(true);
    const { error } = await sb.from('ordenes_medicas').update({ estado:'anulada', actualizado_en:new Date().toISOString() }).eq('id', id);
    setLoading(false);
    if(error) { toast_('Error: ' + error.message, 'error'); return; }
    toast_('Orden anulada');
    await cargarOrdenesMedicas(); render();
  }

  // ════════ Registrar resultados ════════
  function opcionResultado(it, valor, i, j) {
    const fuente = j == null ? it : it.parametros[j];
    const ref = fuente.referencia;
    const id = j == null ? `omr-${i}` : `omp-${i}-${j}`;
    const marca = `OM.marcar(${i},${j == null ? 'null' : j})`;
    const opciones = _omOpcionesResultado(fuente);
    if(opciones.length) {
      // Lista desplegable con lo habitual; «Otro…» deja escribir algo distinto.
      const lista = valor && !opciones.includes(valor) ? [...opciones, valor] : opciones;
      return `<select id="${id}" class="om-res-input" onchange="if(this.value==='__otro'){OM.escribirOtro('${id}',${i},${j == null ? 'null' : j});return;}${marca}">
        <option value="">Elegir…</option>${lista.map(v => `<option${valor === v ? ' selected' : ''}>${h(v)}</option>`).join('')}
        ${_omEsPositivoNegativo(ref) ? '' : '<option value="__otro">Otro (escribir)…</option>'}</select>`;
    }
    return `<input type="text" id="${id}" class="om-res-input" value="${h(valor)}" autocomplete="off" oninput="${marca}" placeholder="Resultado">`;
  }
  function escribirOtro(id, i, j) {
    const viejo = el(id);
    if(!viejo) return;
    viejo.outerHTML = `<input type="text" id="${id}" class="om-res-input" value="" autocomplete="off" oninput="OM.marcar(${i},${j == null ? 'null' : j})" placeholder="Escribe el resultado">`;
    el(id)?.focus();
    marcar(i, j);
  }
  function abrirResultados(id) {
    const o = C.ordenes.find(x => x.id === id);
    if(!o || o.estado === 'anulada') return;
    asegurarModales();
    resultados = { id, tipo:o.tipo, items:JSON.parse(JSON.stringify(o.items)), paciente:C.p.find(x => x.id === o.pacienteId) || null };
    el('omr-titulo').textContent = `${OM_TIPOS[o.tipo].icono} ${_omNumero(o)} · ${OM_TIPOS[o.tipo].nombre}`;
    el('omr-cabecera').innerHTML = `<div><strong>${h(_omNombrePaciente(o.pacienteId))}</strong></div>
      <div>${formatFecha(o.fecha)}${o.solicitanteNombre ? ' · Solicitó ' + h(o.solicitanteNombre) : ''}${o.prioridad === 'urgente' ? ' · <span class="tag tag-red">Urgente</span>' : ''}</div>
      ${o.diagnostico ? `<div class="om-res-diag">Indicación: ${h(o.diagnostico)}</div>` : ''}${o.notas ? `<div class="om-res-diag">Notas: ${h(o.notas)}</div>` : ''}`;
    const rad = o.tipo === 'radiologia';
    let cuerpo = '';
    if(rad) {
      resultados.items.forEach((it, i) => {
        cuerpo += `<div class="om-res-item" id="omi-${i}"><div class="om-res-nombre"><strong>${h(it.nombre)}</strong>${it.metodo ? `<small>${h(it.metodo)}</small>` : ''}<span class="om-ok" id="omok-${i}" hidden>✓</span></div>
          <label class="om-res-etq">Hallazgos</label><textarea id="omr-${i}" class="om-res-input" rows="5" placeholder="Describe los hallazgos del estudio…" oninput="OM.marcar(${i},null)">${h(it.resultado)}</textarea>
          <label class="om-res-etq">Conclusión / impresión diagnóstica</label><textarea id="omc-${i}" class="om-res-obs" rows="2" placeholder="Opcional">${h(it.observacion)}</textarea></div>`;
      });
    } else {
      // Laboratorio: la misma tabla que el impreso (Prueba · Resultado · Unidad ·
      // Valores de referencia), por categoría, con la observación debajo de cada prueba.
      const aux = (id, valor, ph, i, j) => `<input type="text" id="${id}" class="om-res-aux" value="${h(valor)}" placeholder="${ph}" maxlength="160" autocomplete="off"${ph === 'Referencia' ? ` oninput="OM.marcar(${i},${j == null ? 'null' : j})"` : ''}>`;
      const grupos = new Map();
      resultados.items.forEach((it, i) => { const c = it.categoria || 'Otras'; if(!grupos.has(c)) grupos.set(c, []); grupos.get(c).push([it, i]); });
      grupos.forEach((xs, c) => {
        cuerpo += `<div class="om-res-categoria">${h(c)}</div><div class="om-tabla" role="table">
          <div class="om-tr om-th" role="row"><span>Prueba</span><span>Resultado</span><span>Unidad</span><span>Valores de referencia</span></div>`;
        xs.forEach(([it, i]) => {
          const meta = [it.metodo ? 'Método: ' + it.metodo : '', it.reactivo ? 'Reactivo: ' + it.reactivo : ''].filter(Boolean).join(' · ');
          const nombre = `<span class="om-td-n"><strong>${h(it.nombre)}</strong><span class="om-ok" id="omok-${i}" hidden>✓</span>${meta ? `<small>${h(meta)}</small>` : ''}</span>`;
          cuerpo += `<div class="om-grupo" id="omi-${i}">`;
          if(it.parametros?.length) {
            cuerpo += `<div class="om-tr om-tr-perfil" role="row">${nombre}</div>`;
            let secc = null;
            it.parametros.forEach((p, j) => {
              if((p.seccion || null) !== secc) { secc = p.seccion || null; if(secc) cuerpo += `<div class="om-tr om-tr-seccion" role="row"><span>${h(secc)}</span></div>`; }
              cuerpo += `<div class="om-tr om-tr-param" role="row"><span class="om-td-n">${h(p.nombre)}</span>
                <span class="om-td-r" data-etq="Resultado">${opcionResultado(it, p.resultado || '', i, j)}<b class="om-flag" id="omf-${i}-${j}"></b></span>
                <span class="om-td-u" data-etq="Unidad">${aux(`ompu-${i}-${j}`, p.unidad, 'Unidad')}</span>
                <span class="om-td-ref" data-etq="Referencia">${aux(`ompr-${i}-${j}`, p.referencia, 'Referencia', i, j)}</span></div>`;
            });
          } else if(it.referencia === _OM_REF_PENDIENTE) {
            cuerpo += `<div class="om-tr om-tr-pend" role="row">${nombre}<span class="om-td-largo"><textarea id="omr-${i}" class="om-res-input" rows="4" placeholder="Esta prueba aún no tiene sus parámetros en el listado: escribe aquí el resultado completo" oninput="OM.marcar(${i},null)">${h(it.resultado)}</textarea></span></div>`;
          } else {
            cuerpo += `<div class="om-tr" role="row">${nombre}
              <span class="om-td-r" data-etq="Resultado">${opcionResultado(it, it.resultado || '', i, null)}<b class="om-flag" id="omf-${i}"></b></span>
              <span class="om-td-u" data-etq="Unidad">${aux(`omu-${i}`, it.unidad, 'Unidad')}</span>
              <span class="om-td-ref" data-etq="Referencia">${aux(`omref-${i}`, it.referencia, 'Referencia', i, null)}</span></div>`;
          }
          cuerpo += `<div class="om-tr om-tr-obs" role="row"><label class="om-obs-etq" for="omo-${i}">Obs.:</label><input type="text" id="omo-${i}" class="om-res-obs" value="${h(it.observacion)}" placeholder="Observación (opcional)" maxlength="300" autocomplete="off"></div></div>`;
        });
        cuerpo += '</div>';
      });
    }
    el('omr-cuerpo').innerHTML = cuerpo;
    resultados.items.forEach((it, i) => { marcar(i, null, true); (it.parametros || []).forEach((_, j) => marcar(i, j, true)); });
    openModalOverlay('modal-orden-resultados');
    setTimeout(() => el('omr-cuerpo').querySelector('.om-res-input')?.focus({ preventScroll:true }), 120);
  }
  // Marca «alto»/«bajo» frente a un rango simple y el ✓ de las pruebas completas.
  function marcar(i, j, silencioso) {
    if(!resultados) return;
    const it = resultados.items[i];
    if(!it) return;
    if(j != null) {
      const campo = el(`omp-${i}-${j}`), flag = el(`omf-${i}-${j}`);
      if(campo && flag) { const f = _omFueraDeRango(campo.value, el(`ompr-${i}-${j}`)?.value ?? it.parametros[j].referencia, resultados.paciente); flag.textContent = f === 'alto' ? '↑ Alto' : f === 'bajo' ? '↓ Bajo' : ''; flag.className = 'om-flag' + (f ? ' om-flag-' + f : ''); }
    } else if(!it.parametros?.length) {
      const campo = el(`omr-${i}`), flag = el(`omf-${i}`);
      if(campo && flag) { const f = _omFueraDeRango(campo.value, el(`omref-${i}`)?.value ?? it.referencia, resultados.paciente); flag.textContent = f === 'alto' ? '↑ Alto' : f === 'bajo' ? '↓ Bajo' : ''; flag.className = 'om-flag' + (f ? ' om-flag-' + f : ''); }
    }
    const leido = leerItem(i);
    const ok = el(`omok-${i}`);
    if(ok) ok.hidden = !_omItemTieneResultado(leido, resultados.tipo);
  }
  function leerItem(i) {
    const it = JSON.parse(JSON.stringify(resultados.items[i]));
    const v = id => el(id)?.value ?? '';
    const campo = (id, antes) => el(id) ? el(id).value.trim() : antes;
    if(it.parametros?.length) it.parametros.forEach((p, j) => {
      p.resultado = v(`omp-${i}-${j}`).trim();
      p.unidad = campo(`ompu-${i}-${j}`, p.unidad); p.referencia = campo(`ompr-${i}-${j}`, p.referencia);
    });
    else {
      it.resultado = v(`omr-${i}`).trim();
      it.unidad = campo(`omu-${i}`, it.unidad); it.referencia = campo(`omref-${i}`, it.referencia);
    }
    it.observacion = (resultados.tipo === 'radiologia' ? v(`omc-${i}`) : v(`omo-${i}`)).trim();
    return it;
  }
  async function guardarResultados(imprimir) {
    if(!resultados) return;
    const ahora = new Date().toISOString(), quien = currentUser?.name || '';
    const items = resultados.items.map((antes, i) => {
      const it = leerItem(i);
      const firma = x => JSON.stringify([x.resultado, x.observacion, x.unidad, x.referencia, (x.parametros || []).map(p => [p.resultado, p.unidad, p.referencia])]);
      if(firma(it) !== firma(antes) && _omItemEmpezado(it)) { it.validadoPor = quien; it.validadoEn = ahora; }
      return it;
    });
    const estado = _omEstadoPorItems(items, resultados.tipo);
    const o = C.ordenes.find(x => x.id === resultados.id);
    const fila = { items, estado, resultado_fecha:estado === 'completada' ? (o?.resultadoFecha || hoy()) : null, actualizado_en:new Date().toISOString() };
    setLoading(true);
    const { error } = await sb.from('ordenes_medicas').update(fila).eq('id', resultados.id);
    setLoading(false);
    if(error) { errorTabla(error) ? avisoMigracion() : toast_('Error: ' + error.message, 'error'); return; }
    const id = resultados.id;
    toast_(estado === 'completada' ? 'Resultados completos ✅' : 'Resultados guardados. Faltan algunos campos.', estado === 'completada' ? 'success' : 'info');
    closeModal('modal-orden-resultados');
    resultados = null;
    await cargarOrdenesMedicas(); render();
    if(imprimir) imprimirResultados(id);
  }

  // ════════ Impresos ════════
  function cajaPaciente(p) {
    const ini2 = (a, b) => ((a || '')[0] || '').toUpperCase() + ((b || '')[0] || '').toUpperCase();
    return `<div class="patient-box" style="margin-bottom:18px"><div class="patient-av">${p ? escAttr(ini2(p.nombre, p.apellidos)) : '?'}</div><div style="flex:1">
      <div class="patient-name">${p ? escAttr(p.nombre + ' ' + (p.apellidos || '')) : 'Paciente no registrado'}</div>
      <div class="patient-meta">${p?.identificacion ? '<span>🪪 ' + escAttr(p.identificacion) + '</span>' : ''}${p?.fechaNac ? '<span>🎂 ' + escAttr(calcEdad(p.fechaNac)) + '</span>' : ''}${p?.sexo ? '<span>' + (p.sexo === 'M' ? 'Masculino' : p.sexo === 'F' ? 'Femenino' : escAttr(p.sexo)) + '</span>' : ''}${p?.telefono ? '<span>📞 ' + escAttr(p.telefono) + '</span>' : ''}</div></div></div>`;
  }
  function datosOrden(o) {
    return `<table><tbody><tr><td style="width:120px;font-weight:700;color:#475569">N.° de orden</td><td>${_omNumero(o)}</td><td style="width:120px;font-weight:700;color:#475569">Fecha</td><td>${formatFecha(o.fecha)}</td></tr>
      <tr><td style="font-weight:700;color:#475569">Solicita</td><td>${escAttr(o.solicitanteNombre || '—')}</td><td style="font-weight:700;color:#475569">Prioridad</td><td>${o.prioridad === 'urgente' ? '<strong style="color:#B91C1C">URGENTE</strong>' : 'Normal'}</td></tr></tbody></table>
      ${o.diagnostico ? `<div class="section-title">📋 Indicación clínica</div><div class="note-box"><div class="note-body">${escAttr(o.diagnostico)}</div></div>` : ''}`;
  }
  function imprimirOrden(id) {
    const o = C.ordenes.find(x => x.id === id);
    if(!o) return;
    const p = C.p.find(x => x.id === o.pacienteId), cfg = getClinicaConfig(), t = OM_TIPOS[o.tipo];
    const grupos = new Map();
    o.items.forEach(i => { const c = i.categoria || 'Otras'; if(!grupos.has(c)) grupos.set(c, []); grupos.get(c).push(i); });
    const nombre = o.solicitanteNombre || currentUser?.name || cfg.nombreDoctor || 'Médico solicitante';
    const conCodigo = !!o.solicitanteCodigo;
    const body = `<div class="badge-tipo" style="background:${o.tipo === 'radiologia' ? '#0891B2' : '#D97706'}">${t.icono} ${o.tipo === 'radiologia' ? 'ORDEN DE ESTUDIO RADIOLÓGICO' : 'ORDEN DE LABORATORIO'}</div>
      ${cajaPaciente(p)}${datosOrden(o)}
      <div class="section-title">${o.tipo === 'radiologia' ? '🩻 Estudios solicitados' : '🧪 Pruebas solicitadas'}</div>
      ${[...grupos.entries()].map(([c, xs]) => `<div style="margin-bottom:10px">${o.tipo === 'laboratorio' ? `<div style="font-weight:800;color:#0F172A;font-size:12px;text-transform:uppercase;letter-spacing:.04em;margin-bottom:4px">${escAttr(c)}</div>` : ''}
        <ul style="margin:0 0 0 18px;padding:0;columns:2;font-size:13px;line-height:1.7">${xs.map(i => `<li>${escAttr(i.nombre)}</li>`).join('')}</ul></div>`).join('')}
      ${o.notas ? `<div class="section-title">📝 Notas</div><div class="note-box"><div class="note-body">${escAttr(o.notas)}</div></div>` : ''}
      <div class="sig-wrap"><div class="sig-box">${conCodigo ? '' : _firmaImgUrlHTML(cfg.firmaUrl, 46)}<div class="sig-line"></div>
        <div class="sig-name">${escAttr(nombre)}</div>${!conCodigo && especialidadFirma(cfg) ? `<div class="sig-role">${escAttr(especialidadFirma(cfg))}</div>` : ''}
        ${conCodigo ? `<div class="sig-role">${escAttr(o.solicitanteCodigo)}</div>` : (cfg.registro ? `<div class="sig-role">Reg. Med. ${escAttr(cfg.registro)}</div>` : '')}</div></div>`;
    pdfAbrir(`${t.nombre} - Orden ${_omNumero(o)}`, body, cfg);
  }
  // ── Informe de resultados: mismo formato de un laboratorio clínico ──
  // (encabezado de la clínica, datos de la petición, ficha del paciente y, por
  // área, EXAMEN · RESULTADO · U. MEDIDA · V. REFERENCIA · OBSERVACIONES, con
  // «**» en lo que sale del rango y quién validó cada área).
  const INFORME_CSS = `<style>
    .inf-banda{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin:-10px 0 12px}
    .inf-titulo{font-size:15px;font-weight:900;letter-spacing:.04em;color:#0F172A;text-transform:uppercase}
    .inf-titulo small{display:block;font-size:10.5px;font-weight:600;letter-spacing:0;color:#64748B;text-transform:none;margin-top:2px}
    .inf-peticion{display:grid;grid-template-columns:auto auto;gap:1px 10px;font-size:10.5px;color:#334155;text-align:left}
    .inf-peticion b{font-style:italic;font-weight:700;color:#0F172A}
    .inf-num{grid-column:1/-1;margin-top:4px;padding:3px 8px;border:1.5px solid #0F172A;font-size:12px;font-weight:900;text-align:center;letter-spacing:.03em}
    .inf-urg{color:#B91C1C}
    .inf-pac{display:grid;grid-template-columns:1fr 1fr;gap:3px 22px;padding:10px 0 9px;border-top:2.5px solid #0F172A;border-bottom:2.5px solid #0F172A;margin-bottom:12px;font-size:11.5px}
    .inf-pac div{display:flex;gap:6px;min-width:0}.inf-pac b{white-space:nowrap;color:#0F172A}
    .inf-pac span{color:#1E293B;overflow-wrap:anywhere}.inf-pac .inf-ancho{grid-column:1/-1}
    .inf-area{margin:0 0 12px;break-inside:auto}
    .inf-area-t{background:#E5E7EB;border-top:2.5px solid #0F172A;padding:3px 6px 0;font-size:12px;font-weight:900;text-decoration:underline;text-transform:uppercase;color:#0F172A}
    .inf-tabla{width:100%;border-collapse:collapse;margin:0;font-size:11px}
    .inf-tabla thead tr{background:#E5E7EB}
    .inf-tabla th{padding:2px 6px 4px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.02em;color:#1F2937;text-align:left;border-bottom:1.2px solid #0F172A;border-radius:0!important}
    .inf-tabla td{padding:3px 6px;border:0;font-size:11px;color:#111827;vertical-align:top}
    .inf-tabla tbody tr:nth-child(even){background:transparent}
    .inf-tabla .inf-res{text-align:right;white-space:nowrap;font-weight:600;width:16%}
    .inf-tabla .inf-um{width:13%;padding-left:14px}.inf-tabla .inf-ref{width:22%;text-align:center;color:#1F2937}
    .inf-tabla .inf-obs{width:20%;color:#334155;font-size:10.5px}
    .inf-fuera{font-weight:900}.inf-fuera sup{font-size:10px;margin-left:1px}
    .inf-pend{color:#94A3B8;font-weight:400;font-style:italic}
    .inf-perfil td{font-weight:800;font-style:italic;text-decoration:underline;padding-top:6px}
    .inf-secc td{font-weight:700;font-style:italic;text-decoration:underline;font-size:10.5px;padding-top:4px}
    .inf-param td:first-child{padding-left:14px}
    .inf-valida{text-align:right;font-size:10px;color:#334155;margin:6px 4px 0}.inf-valida b{font-weight:600;margin-right:8px}
    .inf-estudio-t{background:#E5E7EB;border-top:2.5px solid #0F172A;padding:4px 8px;font-size:12.5px;font-weight:900;text-transform:uppercase;color:#0F172A}
    .inf-estudio-t small{font-weight:600;text-transform:none;color:#475569;margin-left:6px}
    .inf-bloque{padding:8px 4px 2px}.inf-bloque h4{font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:#334155;margin-bottom:4px}
    .inf-bloque p{white-space:pre-wrap;font-size:12px;line-height:1.7;color:#111827}
    .inf-nota{font-size:10px;color:#64748B;margin-top:10px;border-top:1px solid #CBD5E1;padding-top:6px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
  </style>`;
  const _fh = iso => { if(!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('es-NI', { day:'2-digit', month:'2-digit', year:'numeric' }) + ' ' + d.toLocaleTimeString('es-NI', { hour:'2-digit', minute:'2-digit', hour12:false }); };
  const _fd = f => { const m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  function bandaInforme(o, titulo) {
    const valid = o.items.map(i => i.validadoEn).filter(Boolean).sort().pop();
    return `<div class="inf-banda"><div class="inf-titulo">${titulo}</div>
      <div class="inf-peticion"><b>Fecha de solicitud:</b><span>${_fd(o.fecha)}</span>
        ${valid ? `<b>Última validación:</b><span>${_fh(valid)}</span>` : ''}
        <b>Prioridad:</b><span class="${o.prioridad === 'urgente' ? 'inf-urg' : ''}">${o.prioridad === 'urgente' ? 'URGENTE' : 'RUTINA'}</span>
        <div class="inf-num">N.° de petición: ${_omNumero(o)}</div></div></div>`;
  }
  function fichaPaciente(p, o) {
    const sexo = p?.sexo === 'M' ? 'MASCULINO' : p?.sexo === 'F' ? 'FEMENINO' : (p?.sexo || '');
    const exp = p && typeof getExpedienteNum === 'function' ? getExpedienteNum(p.id) : '';
    const campo = (et, v, ancho) => v ? `<div${ancho ? ' class="inf-ancho"' : ''}><b>${et}:</b><span>${escAttr(v)}</span></div>` : '';
    return `<div class="inf-pac">
      ${campo('Apellidos', (p?.apellidos || '').toUpperCase())}${campo('Nombres', (p?.nombre || 'Paciente no registrado').toUpperCase())}
      ${(() => { const m = String(p?.identificacion || '').match(/^([^:]{2,30}):\s*(.+)$/); return m ? campo(m[1].trim(), m[2].trim()) : campo('Cédula', p?.identificacion); })()}${campo('Edad', p?.fechaNac ? calcEdad(p.fechaNac) : '')}
      ${campo('F. Nacimiento', _fd(p?.fechaNac))}${campo('Sexo', sexo)}
      ${campo('Expediente', exp)}${campo('Teléfono', p?.telefono)}
      ${campo('Médico', (o.solicitanteNombre || '').toUpperCase(), true)}
      ${campo('Indicación clínica', o.diagnostico, true)}</div>`;
  }
  let pacInforme = null; // paciente del informe que se arma: elige el rango por sexo y edad
  function celdaResultado(valor, ref) {
    const val = String(valor || '').trim();
    if(!val) return '<td class="inf-res"><span class="inf-pend">Pendiente</span></td>';
    const f = _omFueraDeRango(val, ref, pacInforme);
    return `<td class="inf-res${f ? ' inf-fuera' : ''}">${escAttr(val)}${f ? '<sup>**</sup>' : ''}</td>`;
  }
  const refTexto = ref => escAttr(ref && ref !== _OM_REF_PENDIENTE ? ref : '');
  function filasPrueba(i) {
    if(!i.parametros?.length) return `<tr><td>${escAttr(i.nombre.toUpperCase())}</td>${celdaResultado(i.resultado, i.referencia)}
      <td class="inf-um">${escAttr(i.unidad || '')}</td><td class="inf-ref">${refTexto(i.referencia)}</td><td class="inf-obs">${escAttr(i.observacion || '')}</td></tr>`;
    let secc = null, out = `<tr class="inf-perfil"><td colspan="4">${escAttr(i.nombre.toUpperCase())}</td><td class="inf-obs" style="font-weight:400;font-style:normal;text-decoration:none">${escAttr(i.observacion || '')}</td></tr>`;
    i.parametros.forEach(pa => {
      if((pa.seccion || null) !== secc) { secc = pa.seccion || null; if(secc) out += `<tr class="inf-secc"><td colspan="5">${escAttr(secc)}</td></tr>`; }
      out += `<tr class="inf-param"><td>${escAttr(pa.nombre.toUpperCase())}</td>${celdaResultado(pa.resultado, pa.referencia)}
        <td class="inf-um">${escAttr(pa.unidad || '')}</td><td class="inf-ref">${refTexto(pa.referencia)}</td><td class="inf-obs"></td></tr>`;
    });
    return out;
  }
  function validadoPor(xs) {
    const v = xs.filter(i => i.validadoEn).sort((a, b) => a.validadoEn.localeCompare(b.validadoEn)).pop();
    return v ? `<div class="inf-valida"><b>Validado:</b>${escAttr(v.validadoPor || '')} - ${_fh(v.validadoEn)}</div>` : '';
  }
  function armarInforme(o) {
    const p = C.p.find(x => x.id === o.pacienteId), cfg = getClinicaConfig(), t = OM_TIPOS[o.tipo];
    pacInforme = p || null;
    const rad = o.tipo === 'radiologia';
    let cuerpo;
    if(rad) {
      cuerpo = o.items.map(i => `<div class="inf-area"><div class="inf-estudio-t">${escAttr(i.nombre)}${i.metodo ? `<small>${escAttr(i.metodo)}</small>` : ''}</div>
        <div class="inf-bloque"><h4>Hallazgos</h4><p>${i.resultado ? escAttr(i.resultado) : '<span class="inf-pend">Pendiente</span>'}</p></div>
        ${i.observacion ? `<div class="inf-bloque"><h4>Conclusión / impresión diagnóstica</h4><p><strong>${escAttr(i.observacion)}</strong></p></div>` : ''}
        ${validadoPor([i])}</div>`).join('');
      const firmante = currentUser?.name || cfg.nombreDoctor || '';
      cuerpo += `<div class="sig-wrap"><div class="sig-box">${_firmaImgUrlHTML(currentUser?.firmaUrl || cfg.firmaUrl, 46)}<div class="sig-line"></div>
        <div class="sig-name">${escAttr(firmante || 'Médico que informa')}</div>${especialidadFirma(cfg) ? `<div class="sig-role">${escAttr(especialidadFirma(cfg))}</div>` : ''}</div></div>`;
    } else {
      const grupos = new Map();
      o.items.forEach(i => { const c = i.categoria || 'Otras'; if(!grupos.has(c)) grupos.set(c, []); grupos.get(c).push(i); });
      cuerpo = [...grupos.entries()].map(([c, xs]) => `<div class="inf-area"><div class="inf-area-t">${escAttr(c)}</div>
        <table class="inf-tabla"><thead><tr><th>Examen</th><th style="text-align:right">Resultado</th><th style="padding-left:14px">U. medida</th><th style="text-align:center">Valores de referencia</th><th>Observaciones</th></tr></thead>
        <tbody>${xs.map(filasPrueba).join('')}</tbody></table>${validadoPor(xs)}</div>`).join('');
    }
    const body = `${INFORME_CSS}${bandaInforme(o, rad ? 'INFORME DE ESTUDIO RADIOLÓGICO' : 'RESULTADOS DE LABORATORIO')}
      ${fichaPaciente(p, o)}${cuerpo}
      <div class="inf-nota"><span>${rad ? 'Informe sujeto a correlación clínica.' : '** Valor fuera del rango de referencia. Los valores de referencia son orientativos; los interpreta el médico.'}</span>
        <span>Usuario: ${escAttr(currentUser?.name || '')} · Fecha de impresión: ${_fh(new Date().toISOString())}</span></div>`;
    pacInforme = null;
    return { titulo:`${t.nombre} - Resultados ${_omNumero(o)}`, body, cfg, paciente:p };
  }
  function imprimirResultados(id) {
    const o = C.ordenes.find(x => x.id === id);
    if(!o) return;
    const inf = armarInforme(o);
    pdfAbrir(inf.titulo, inf.body, inf.cfg);
  }

  // ── Enviar los resultados por WhatsApp ──
  // En el teléfono se comparte el PDF directo a WhatsApp (el sistema pide elegir
  // la app). En la computadora, donde WhatsApp Web no recibe archivos por enlace,
  // se descarga el PDF y se abre el chat del paciente con el mensaje listo para
  // adjuntarlo.
  function telefonoWhatsApp(tel) {
    let d = String(tel || '').replace(/\D/g, '');
    if(d.length === 8) d = '505' + d; // número nacional de 8 dígitos (Nicaragua)
    return d.length >= 10 ? d : '';
  }
  async function enviarWhatsApp(id) {
    const o = C.ordenes.find(x => x.id === id);
    if(!o) return;
    const inf = armarInforme(o), p = inf.paciente;
    const tel = telefonoWhatsApp(p?.telefono);
    const nombreArchivo = `Resultados ${_omNumero(o)} - ${(p ? p.nombre + ' ' + (p.apellidos || '') : 'paciente').trim()}.pdf`.replace(/[\\/:*?"<>|]+/g, '-');
    const clinica = inf.cfg.nombreClinica || 'la clínica';
    const msg = `Hola${p ? ' ' + p.nombre : ''}, le saluda ${clinica}. Le enviamos sus resultados de ${o.tipo === 'radiologia' ? 'imagen' : 'laboratorio'} (${_omNumero(o)}). Cualquier consulta, estamos para servirle.`;
    let blob;
    setLoading(true);
    try {
      const doc = _armarDocumentoPdf(inf.titulo, inf.body, inf.cfg);
      blob = await _descargarHtmlComoPdf({ titulo:doc.titulo, html:doc.html, cssDescarga:doc.cssDescarga, paraZip:true });
    } catch(e) {
      toast_('No se pudo preparar el PDF: ' + (e.message || 'error') + '. Puedes usar 🖨️ Resultados → Guardar como PDF.', 'error');
      return;
    } finally { setLoading(false); }
    const archivo = new File([blob], nombreArchivo, { type:'application/pdf' });
    const puedeCompartir = !!navigator.canShare?.({ files:[archivo] });
    const ok = await customConfirm({ icon:'💬', title:'Resultados listos para enviar',
      msg:puedeCompartir ? `Se abrirá el menú para compartir: elige <strong>WhatsApp</strong> y el chat de ${h(p ? p.nombre : 'el paciente')}.`
        : `Se descargará <strong>${h(nombreArchivo)}</strong> y se abrirá ${tel ? `el chat de WhatsApp de ${h(p.nombre)}` : 'WhatsApp'} con el mensaje escrito. Solo adjunta el PDF descargado (📎).`,
      okText:puedeCompartir ? 'Compartir' : 'Abrir WhatsApp' });
    if(!ok) return;
    if(puedeCompartir) {
      try { await navigator.share({ files:[archivo], title:nombreArchivo, text:msg }); return; }
      catch(e) { if(e?.name === 'AbortError') return; }
    }
    _descargarArchivo(blob, nombreArchivo);
    window.open('https://' + 'wa.me/' + tel + '?text=' + encodeURIComponent(msg), '_blank');
    if(!tel) toast_('El paciente no tiene un teléfono válido: elige el chat en WhatsApp', 'info');
  }

  // ── Historial de resultados del paciente: la misma prueba en distintas fechas ──
  function historial(pacienteId) {
    const p = C.p.find(x => x.id === pacienteId);
    const ordenes = C.ordenes.filter(o => o.pacienteId === pacienteId && o.tipo === 'laboratorio' && o.estado !== 'anulada')
      .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || b.id - a.id);
    // Filas: cada prueba simple o parámetro de un perfil; columnas: cada fecha.
    const filas = new Map();
    const columnas = [];
    ordenes.forEach(o => {
      let usada = false;
      o.items.forEach(it => {
        const lineas = it.parametros?.length ? it.parametros.map(x => ({ ...x, perfil:it.nombre })) : [{ nombre:it.nombre, resultado:it.resultado, referencia:it.referencia, unidad:it.unidad, perfil:'' }];
        lineas.forEach(l => {
          if(!String(l.resultado || '').trim()) return;
          const clave = _lumiNormal((l.perfil ? l.perfil + ' › ' : '') + l.nombre);
          if(!filas.has(clave)) filas.set(clave, { nombre:l.nombre, perfil:l.perfil, categoria:it.categoria || 'Otras', unidad:l.unidad, referencia:l.referencia, valores:{} });
          filas.get(clave).valores[o.id] = { v:String(l.resultado).trim(), f:_omFueraDeRango(l.resultado, l.referencia, p) };
          usada = true;
        });
      });
      if(usada) columnas.push(o);
    });
    asegurarModalHistorial();
    el('omh-titulo').textContent = `📈 Historial de resultados · ${p ? p.nombre + ' ' + (p.apellidos || '') : 'Paciente'}`;
    if(!columnas.length) {
      el('omh-cuerpo').innerHTML = '<div class="empty-state"><div class="empty-icon">📈</div><p>Este paciente aún no tiene resultados de laboratorio registrados.</p></div>';
    } else {
      const porCat = new Map();
      [...filas.values()].forEach(f => { if(!porCat.has(f.categoria)) porCat.set(f.categoria, []); porCat.get(f.categoria).push(f); });
      el('omh-cuerpo').innerHTML = `<p class="om-ayuda">De la más reciente a la más antigua. <strong class="om-flag-alto">↑</strong> / <strong class="om-flag-bajo">↓</strong> fuera del rango de referencia.</p>
        <div class="om-hist-scroll"><table class="om-hist"><thead><tr><th>Prueba</th>${columnas.map(o => `<th>${formatFecha(o.fecha)}<small>${_omNumero(o)}</small></th>`).join('')}<th>Referencia</th></tr></thead>
        <tbody>${[...porCat.entries()].map(([c, fs]) => `<tr class="om-hist-cat"><td colspan="${columnas.length + 2}">${h(c)}</td></tr>` + fs.map(f => `<tr>
          <td><strong>${h(f.nombre)}</strong>${f.perfil ? `<small>${h(f.perfil)}</small>` : ''}</td>
          ${columnas.map(o => { const x = f.valores[o.id]; return `<td class="${x?.f ? 'om-flag-' + x.f : ''}">${x ? h(x.v) + (x.f === 'alto' ? ' ↑' : x.f === 'bajo' ? ' ↓' : '') : '<span class="om-hist-vacio">—</span>'}</td>`; }).join('')}
          <td class="om-hist-ref">${h([f.referencia !== _OM_REF_PENDIENTE ? f.referencia : '', f.unidad].filter(Boolean).join(' · '))}</td></tr>`).join('')).join('')}</tbody></table></div>`;
    }
    openModalOverlay('modal-orden-historial');
  }
  function asegurarModalHistorial() {
    if(el('modal-orden-historial')) return;
    const caja = document.createElement('div');
    caja.innerHTML = `<div class="modal-overlay" id="modal-orden-historial"><div class="modal modal-fit-screen om-modal">
      <button class="modal-close-btn" onclick="closeModal('modal-orden-historial')" title="Cerrar" aria-label="Cerrar">✕</button>
      <h2 id="omh-titulo">📈 Historial de resultados</h2><div id="omh-cuerpo"></div>
      <div class="modal-footer"><button class="btn btn-secondary" onclick="closeModal('modal-orden-historial')">Cerrar</button></div></div></div>`;
    document.body.appendChild(caja.firstElementChild);
  }

  // ════════ Listado de pruebas de la clínica ════════
  function abrirCatalogo(tipo) {
    if(!puedeGestionarCatalogoExamenes()) { toast_('No tienes permiso para cambiar el listado de pruebas', 'error'); return; }
    asegurarModales();
    cat.tipo = tipo || cat.tipo; cat.q = ''; cat.importacion = null;
    el('omc-buscar').value = '';
    pintarCatalogo();
    openModalOverlay('modal-catalogo-examenes');
  }
  function catTipo(t) { cat.tipo = t; cat.importacion = null; pintarCatalogo(); }
  function catBuscar(q) { cat.q = q; pintarLista_cat(); }
  function pintarCatalogo() {
    ['laboratorio', 'radiologia'].forEach(t => el('omc-tab-' + t)?.classList.toggle('active', cat.tipo === t));
    pintarImportacion();
    pintarLista_cat();
  }
  function pintarLista_cat() {
    const caja = el('omc-lista');
    if(!caja) return;
    const q = _lumiNormal(cat.q);
    const todas = C.catExamenes.filter(x => x.tipo === cat.tipo);
    const lista = todas.filter(x => !q || _lumiNormal(`${x.nombre} ${x.categoria} ${x.metodo} ${x.reactivo}`).includes(q));
    if(!todas.length) {
      const base = listadoBase(cat.tipo);
      const porCat = new Map();
      base.forEach(x => porCat.set(x.categoria, (porCat.get(x.categoria) || 0) + 1));
      caja.innerHTML = `<div class="om-base-card"><div class="om-base-card-t">📋 Esta clínica usa el <strong>listado base del sistema</strong>: ${base.length} ${cat.tipo === 'radiologia' ? 'estudios' : 'pruebas'} listas para pedir.</div>
        <div class="om-import-cats">${[...porCat.entries()].map(([c, n]) => `<span class="tag tag-blue">${h(c)} · ${n}</span>`).join(' ')}</div>
        <p>Para quitar lo que no se hace aquí o cambiar valores de referencia según sus reactivos, cópialo a esta clínica y edítalo. También puedes importar el Excel propio de la clínica.</p>
        <button type="button" class="btn btn-primary btn-sm" onclick="OM.usarBase()">📋 Copiar el listado base a esta clínica</button></div>`;
      return;
    }
    if(!lista.length) { caja.innerHTML = '<div class="om-vacio">Nada coincide con tu búsqueda.</div>'; return; }
    const grupos = new Map();
    lista.forEach(x => { if(!grupos.has(x.categoria)) grupos.set(x.categoria, []); grupos.get(x.categoria).push(x); });
    caja.innerHTML = [...grupos.entries()].map(([nombre, xs]) => `<details class="om-cat" ${q || grupos.size === 1 ? 'open' : ''}><summary><span>${h(nombre)}</span><small>${xs.length}</small></summary>
      ${xs.map(x => `<div class="om-cat-fila${x.activo ? '' : ' om-cat-off'}"><div class="om-cat-fila-t"><strong>${h(x.nombre)}</strong>
        ${x.parametros.length ? `<span class="tag tag-blue">${x.parametros.length} parámetros</span>` : ''}
        ${x.referencia === _OM_REF_PENDIENTE && !x.parametros.length ? '<span class="tag tag-orange">Faltan sus parámetros</span>' : ''}${x.activo ? '' : '<span class="tag tag-gray">Oculta</span>'}
        <small>${[x.metodo, x.referencia && x.referencia !== _OM_REF_PENDIENTE ? 'Ref.: ' + x.referencia : '', x.unidad].filter(Boolean).map(h).join(' · ')}</small></div>
        <div class="om-cat-fila-b"><button type="button" class="btn btn-secondary btn-sm" aria-label="Editar ${h(x.nombre)}" onclick="OM.editarExamen(${x.id})">✏️</button>
        <button type="button" class="btn btn-secondary btn-sm" aria-label="Eliminar ${h(x.nombre)}" onclick="OM.eliminarExamen(${x.id})">🗑️</button></div></div>`).join('')}</details>`).join('');
  }
  function editarExamen(id) {
    const x = id ? C.catExamenes.find(e => e.id === id) : null;
    cat.edita = x ? x.id : null;
    const rad = cat.tipo === 'radiologia';
    el('ome-titulo').textContent = x ? `✏️ Editar ${rad ? 'estudio' : 'prueba'}` : (rad ? '+ Nuevo estudio' : '+ Nueva prueba');
    el('ome-nombre-lbl').textContent = rad ? 'Nombre del estudio *' : 'Nombre de la prueba *';
    el('ome-metodo-lbl').textContent = rad ? 'Técnica o proyección' : 'Método';
    ['unidad', 'referencia', 'reactivo', 'parametros'].forEach(k => { el(`ome-${k}-wrap`).style.display = rad ? 'none' : ''; });
    el('ome-categoria').value = x?.categoria || cat.ultimaCategoria || '';
    el('ome-nombre').value = x?.nombre || ''; el('ome-metodo').value = x?.metodo || '';
    el('ome-unidad').value = x?.unidad || ''; el('ome-referencia').value = x?.referencia && x.referencia !== _OM_REF_PENDIENTE ? x.referencia : '';
    el('ome-reactivo').value = x?.reactivo || ''; el('ome-parametros').value = _omParametrosATexto(x?.parametros);
    el('ome-categorias').innerHTML = [...new Set(C.catExamenes.filter(e => e.tipo === cat.tipo).map(e => e.categoria))].map(c => `<option value="${h(c)}"></option>`).join('');
    openModalOverlay('modal-examen-edit');
  }
  async function guardarExamen() {
    const categoria = el('ome-categoria').value.trim(), nombre = el('ome-nombre').value.trim();
    if(!categoria || !nombre) { toast_('Escribe la categoría y el nombre', 'error'); return; }
    const rad = cat.tipo === 'radiologia';
    const parametros = rad ? [] : _omParametrosDesdeTexto(el('ome-parametros').value);
    const fila = { tipo:cat.tipo, categoria, nombre, metodo:el('ome-metodo').value.trim() || null,
      referencia:rad ? null : (el('ome-referencia').value.trim() || null), unidad:rad ? null : (el('ome-unidad').value.trim() || null),
      reactivo:rad ? null : (el('ome-reactivo').value.trim() || null), parametros };
    if(C.catExamenes.some(x => x.tipo === cat.tipo && x.id !== cat.edita && _lumiNormal(x.nombre) === _lumiNormal(nombre) && _lumiNormal(x.categoria) === _lumiNormal(categoria))) {
      toast_('Ya existe esa prueba en esa categoría', 'error'); return;
    }
    setLoading(true);
    const r = cat.edita ? await sb.from('catalogo_examenes').update(fila).eq('id', cat.edita)
      : await sb.from('catalogo_examenes').insert([{ ...fila, clinica_id:currentClinicaId }]);
    setLoading(false);
    if(r.error) { errorTabla(r.error) ? avisoMigracion() : toast_('Error: ' + r.error.message, 'error'); return; }
    toast_(cat.edita ? 'Guardado ✅' : 'Agregada al listado ✅');
    cat.ultimaCategoria = categoria;
    closeModal('modal-examen-edit');
    await cargarOrdenesMedicas(); pintarCatalogo();
  }
  async function eliminarExamen(id) {
    const x = C.catExamenes.find(e => e.id === id);
    if(!x) return;
    const ok = await customConfirm({ icon:'🗑️', title:'Quitar del listado', msg:`¿Quitar <strong>${h(x.nombre)}</strong> del listado? Las órdenes que ya la incluyen no cambian.`, okText:'Quitar' });
    if(!ok) return;
    setLoading(true);
    const { error } = await sb.from('catalogo_examenes').delete().eq('id', id);
    setLoading(false);
    if(error) { toast_('Error: ' + error.message, 'error'); return; }
    toast_('Quitada del listado');
    await cargarOrdenesMedicas(); pintarCatalogo();
  }

  // ── Importar el listado desde Excel ──
  function leerArchivo(archivo) {
    return new Promise((resolve, reject) => {
      const lector = new FileReader();
      lector.onerror = () => reject(new Error('No se pudo abrir el archivo.'));
      lector.onload = () => {
        const worker = new Worker('js/catalogo-examenes-parser.js?v=20261213ordenes');
        worker.onmessage = ({ data }) => { worker.terminate(); data.error ? reject(new Error(data.error)) : resolve(data.hojas); };
        worker.onerror = () => { worker.terminate(); reject(new Error('No se pudo leer el archivo. Vuelve a intentar.')); };
        worker.postMessage({ buffer:lector.result }, [lector.result]);
      };
      lector.readAsArrayBuffer(archivo);
    });
  }
  async function importar(input) {
    const archivo = input.files?.[0];
    input.value = '';
    if(!archivo) return;
    if(archivo.size > 5 * 1024 * 1024) { toast_('El archivo es muy grande (máximo 5 MB)', 'error'); return; }
    el('omc-importacion').innerHTML = '<div class="om-importando">Leyendo el archivo…</div>';
    try {
      const hojas = await leerArchivo(archivo);
      const juntas = { pruebas:[], categorias:[], pendientes:0 };
      hojas.forEach(hoja => { const r = parsearListadoExamenes(hoja.filas, cat.tipo); juntas.pruebas.push(...r.pruebas); r.categorias.forEach(c => { if(!juntas.categorias.includes(c)) juntas.categorias.push(c); }); juntas.pendientes += r.pendientes; });
      if(!juntas.pruebas.length) { cat.importacion = null; pintarImportacion(); toast_('No encontré pruebas en el archivo. La primera columna debe tener el nombre de cada prueba.', 'warning'); return; }
      cat.importacion = { ...juntas, archivo:archivo.name };
      pintarImportacion();
    } catch(e) { cat.importacion = null; pintarImportacion(); toast_(e.message, 'error'); }
  }
  function pintarImportacion() {
    const caja = el('omc-importacion');
    if(!caja) return;
    const imp = cat.importacion;
    if(!imp) { caja.innerHTML = ''; return; }
    const porCat = new Map();
    imp.pruebas.forEach(p => porCat.set(p.categoria, (porCat.get(p.categoria) || 0) + 1));
    const existentes = C.catExamenes.filter(x => x.tipo === cat.tipo);
    const repetidas = imp.pruebas.filter(p => existentes.some(x => _lumiNormal(x.nombre) === _lumiNormal(p.nombre) && _lumiNormal(x.categoria) === _lumiNormal(p.categoria))).length;
    caja.innerHTML = `<div class="om-import">
      <div class="om-import-t"><strong>${imp.pruebas.length} ${cat.tipo === 'radiologia' ? 'estudios' : 'pruebas'}</strong> en ${imp.categorias.length || 1} categoría${imp.categorias.length === 1 ? '' : 's'} · <small>${h(imp.archivo)}</small></div>
      <div class="om-import-cats">${[...porCat.entries()].map(([c, n]) => `<span class="tag tag-blue">${h(c)} · ${n}</span>`).join(' ')}</div>
      ${imp.pendientes ? `<div class="om-import-aviso">⚠️ ${imp.pendientes} prueba${imp.pendientes === 1 ? '' : 's'} dicen «agregar todos los parámetros» (EGO, EGH…). Se cargan para poder pedirlas y luego les defines sus parámetros con ✏️.</div>` : ''}
      <label class="om-import-op"><input type="radio" name="omc-modo" value="agregar" checked> Agregar al listado actual${repetidas ? ` <small>(${repetidas} ya existen y se omiten)</small>` : ''}</label>
      ${existentes.length ? `<label class="om-import-op"><input type="radio" name="omc-modo" value="reemplazar"> Reemplazar todo el listado (se quitan las ${existentes.length} actuales)</label>` : ''}
      <div class="om-import-botones"><button type="button" class="btn btn-secondary btn-sm" onclick="OM.cancelarImportacion()">Cancelar</button><button type="button" class="btn btn-primary btn-sm" onclick="OM.confirmarImportacion()">📥 Cargar al listado</button></div></div>`;
  }
  function cancelarImportacion() { cat.importacion = null; pintarImportacion(); }
  function usarBase() {
    const pruebas = listadoBase(cat.tipo).map(({ id, base, activo, orden, ...x }) => x);
    if(!pruebas.length) { toast_('No hay listado base para este tipo', 'info'); return; }
    cat.importacion = { pruebas, categorias:[...new Set(pruebas.map(x => x.categoria))], pendientes:0, archivo:'Listado base del sistema' };
    pintarImportacion();
    el('omc-importacion')?.scrollIntoView({ block:'nearest' });
  }
  async function confirmarImportacion() {
    const imp = cat.importacion;
    if(!imp || !_exigeClinica()) return;
    const modo = document.querySelector('input[name="omc-modo"]:checked')?.value || 'agregar';
    const existentes = C.catExamenes.filter(x => x.tipo === cat.tipo);
    let nuevas = imp.pruebas;
    if(modo === 'reemplazar') {
      const ok = await customConfirm({ icon:'⚠️', title:'Reemplazar el listado', msg:`Se quitan las <strong>${existentes.length}</strong> actuales y se cargan <strong>${imp.pruebas.length}</strong> nuevas. Las órdenes ya hechas no cambian.`, okText:'Reemplazar' });
      if(!ok) return;
    } else nuevas = imp.pruebas.filter(p => !existentes.some(x => _lumiNormal(x.nombre) === _lumiNormal(p.nombre) && _lumiNormal(x.categoria) === _lumiNormal(p.categoria)));
    if(!nuevas.length) { toast_('Todas ya estaban en el listado', 'info'); cat.importacion = null; pintarImportacion(); return; }
    setLoading(true);
    let error = null;
    if(modo === 'reemplazar') ({ error } = await sb.from('catalogo_examenes').delete().eq('clinica_id', currentClinicaId).eq('tipo', cat.tipo));
    const base = modo === 'reemplazar' ? 0 : existentes.length;
    for(let i = 0; i < nuevas.length && !error; i += 100) {
      ({ error } = await sb.from('catalogo_examenes').insert(nuevas.slice(i, i + 100).map((p, k) => ({
        clinica_id:currentClinicaId, tipo:cat.tipo, categoria:p.categoria, nombre:p.nombre, metodo:p.metodo || null, referencia:p.referencia || null,
        unidad:p.unidad || null, reactivo:p.reactivo || null, parametros:p.parametros || [], orden:base + i + k }))));
    }
    setLoading(false);
    if(error) { errorTabla(error) ? avisoMigracion() : toast_('Error: ' + error.message, 'error'); await cargarOrdenesMedicas(); pintarCatalogo(); return; }
    toast_(`${nuevas.length} ${cat.tipo === 'radiologia' ? 'estudios cargados' : 'pruebas cargadas'} ✅`);
    cat.importacion = null;
    await cargarOrdenesMedicas(); pintarCatalogo();
  }

  // Al cerrar sesión o cambiar de clínica: que no quede abierta una orden ni sus
  // resultados de la clínica anterior (guardar por id sobre otra clínica no daría error).
  function limpiar() {
    ['modal-orden', 'modal-orden-resultados', 'modal-catalogo-examenes', 'modal-examen-edit', 'modal-orden-historial']
      .forEach(id => document.getElementById(id)?.classList.remove('open'));
    ord = null; resultados = null;
    cat.edita = null; cat.importacion = null; cat.q = '';
    st.q = '';
    const vista = document.getElementById('view-ordenes');
    if(vista) vista.innerHTML = '';
  }

  return { render, filtro, buscar, limpiar, escribirOtro, usarBase, enviarWhatsApp, historial, nueva, editar, guardar, anular, quitar, filtrarExamenes, alternarExamen, agregarLibre,
    abrirResultados, marcar, guardarResultados, imprimirOrden, imprimirResultados,
    abrirCatalogo, catTipo, catBuscar, editarExamen, guardarExamen, eliminarExamen, importar, cancelarImportacion, confirmarImportacion };
})();
