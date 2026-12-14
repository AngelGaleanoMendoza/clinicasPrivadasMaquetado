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
function puedeUsarOrdenes() {
  return !!currentClinicaId && !esEmpresaMedica() && !esVeterinaria() && currentClinica?.tipo !== 'farmacia' && hasPermiso('ordenes');
}
// El listado de pruebas lo mantiene quien manda en la clínica; recepción solo lo usa.
function puedeGestionarCatalogoExamenes() {
  return puedeUsarOrdenes() && (isSuperAdmin() || ['medico','medico_admin','admin','dr','dra','odontologo','oftalmologo','dermatologo'].includes(currentUser?.key));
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
function _omParametrosDesdeTexto(texto) {
  return String(texto || '').split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0])
    .map(p => ({ nombre:p[0], referencia:p[1] || '', unidad:p[2] || '' }));
}
const _omParametrosATexto = ps => (ps || []).map(p => [p.nombre, p.referencia || '', p.unidad || ''].join(' | ').replace(/( \| )+$/, '')).join('\n');

// Un resultado numérico frente a un rango simple («74-106», «150,000-450,000»).
// Los rangos por sexo o edad no se evalúan: se deja a criterio de quien lee.
function _omFueraDeRango(valor, referencia) {
  const v = String(valor ?? '').trim();
  if(!/^-?\d[\d,]*(\.\d+)?$/.test(v)) return null;
  const m = String(referencia || '').match(/^\s*(\d[\d,]*(?:\.\d+)?)\s*[-–]\s*(\d[\d,]*(?:\.\d+)?)\s*(?:[a-zA-Zµ%/°³].*)?$/);
  if(!m || /hombre|mujer|var[oó]n|ni[ñn]|adult/i.test(referencia)) return null;
  const n = Number(v.replace(/,/g, '')), min = Number(m[1].replace(/,/g, '')), max = Number(m[2].replace(/,/g, ''));
  if(!Number.isFinite(n) || !(min <= max)) return null;
  return n < min ? 'bajo' : n > max ? 'alto' : null;
}
const _omEsPositivoNegativo = ref => /positivo\s*\/\s*negativo/i.test(ref || '');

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
          ${hechas ? `<button type="button" class="btn btn-secondary btn-sm" title="Imprimir los resultados" aria-label="Imprimir los resultados" onclick="OM.imprimirResultados(${o.id})">🖨️ Resultados</button>` : ''}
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
            <textarea id="ome-parametros" rows="5" placeholder="Un parámetro por línea:&#10;nombre | valor de referencia | unidad&#10;Hematocrito | 40-52 | %"></textarea>
            <small>Déjalo vacío si la prueba tiene un solo resultado. Si los pones, al registrar resultados saldrá un campo por cada uno.</small></div>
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
  function catalogoDe(tipo) { return C.catExamenes.filter(x => x.tipo === tipo && x.activo); }
  const claveItem = it => it.examenId ? 'c' + it.examenId : 'l' + _lumiNormal(it.nombre);
  function pintarPicker() {
    const caja = el('om-picker-lista');
    if(!caja || !ord) return;
    const q = _lumiNormal(el('om-buscar-examen')?.value || '');
    const lista = catalogoDe(ord.tipo).filter(x => !q || _lumiNormal(`${x.nombre} ${x.categoria} ${x.metodo}`).includes(q));
    if(!catalogoDe(ord.tipo).length) {
      caja.innerHTML = `<div class="om-vacio"><strong>Aún no hay ${ord.tipo === 'radiologia' ? 'estudios' : 'pruebas'} en el listado de esta clínica.</strong><br>
        ${puedeGestionarCatalogoExamenes() ? `<button type="button" class="btn btn-secondary btn-sm" onclick="OM.abrirCatalogo('${ord.tipo}')">📚 Armar el listado</button> o ` : 'Pídele a quien administra la clínica que lo cargue, o '}escribe abajo lo que necesitas.</div>`;
      return;
    }
    if(!lista.length) { caja.innerHTML = '<div class="om-vacio">Nada coincide con tu búsqueda.</div>'; return; }
    const grupos = new Map();
    lista.forEach(x => { if(!grupos.has(x.categoria)) grupos.set(x.categoria, []); grupos.get(x.categoria).push(x); });
    const elegidas = new Set(ord.items.map(claveItem));
    caja.innerHTML = [...grupos.entries()].map(([nombre, xs]) => {
      const marcadas = xs.filter(x => elegidas.has('c' + x.id)).length;
      return `<details class="om-cat"${q || marcadas ? ' open' : ''}><summary><span>${h(nombre)}</span><small>${marcadas ? marcadas + ' de ' : ''}${xs.length}</small></summary>
        ${xs.map(x => `<label class="om-ex${elegidas.has('c' + x.id) ? ' om-ex-on' : ''}"><input type="checkbox" ${elegidas.has('c' + x.id) ? 'checked' : ''} onchange="OM.alternarExamen(${x.id})">
          <span><strong>${h(x.nombre)}</strong>${x.metodo ? `<small>${h(x.metodo)}</small>` : ''}</span></label>`).join('')}</details>`;
    }).join('');
  }
  function filtrarExamenes() { pintarPicker(); }
  function instantanea(x) {
    return { examenId:x.id, nombre:x.nombre, categoria:x.categoria, metodo:x.metodo, referencia:x.referencia, unidad:x.unidad, reactivo:x.reactivo,
      parametros:(x.parametros || []).map(p => ({ nombre:p.nombre, referencia:p.referencia || '', unidad:p.unidad || '', resultado:'' })), resultado:'', observacion:'' };
  }
  function alternarExamen(id) {
    const x = C.catExamenes.find(e => e.id === id);
    if(!x || !ord) return;
    const i = ord.items.findIndex(it => it.examenId === id);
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
    const delListado = C.catExamenes.find(x => x.tipo === ord.tipo && x.activo !== false && _lumiNormal(x.nombre) === clave);
    if(delListado) {
      if(ord.items.some(it => it.examenId === delListado.id)) toast_(`${delListado.nombre} ya está en la orden`, 'info');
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
    const ref = j == null ? it.referencia : it.parametros[j].referencia;
    const id = j == null ? `omr-${i}` : `omp-${i}-${j}`;
    const evento = `oninput="OM.marcar(${i},${j == null ? 'null' : j})"`;
    if(_omEsPositivoNegativo(ref)) {
      return `<select id="${id}" class="om-res-input" onchange="OM.marcar(${i},${j == null ? 'null' : j})"><option value="">Elegir…</option>
        ${['Positivo', 'Negativo'].map(v => `<option${valor === v ? ' selected' : ''}>${v}</option>`).join('')}</select>`;
    }
    return `<input type="text" id="${id}" class="om-res-input" value="${h(valor)}" autocomplete="off" ${evento} placeholder="Resultado">`;
  }
  function abrirResultados(id) {
    const o = C.ordenes.find(x => x.id === id);
    if(!o || o.estado === 'anulada') return;
    asegurarModales();
    resultados = { id, tipo:o.tipo, items:JSON.parse(JSON.stringify(o.items)) };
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
            it.parametros.forEach((p, j) => {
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
      if(campo && flag) { const f = _omFueraDeRango(campo.value, el(`ompr-${i}-${j}`)?.value ?? it.parametros[j].referencia); flag.textContent = f === 'alto' ? '↑ Alto' : f === 'bajo' ? '↓ Bajo' : ''; flag.className = 'om-flag' + (f ? ' om-flag-' + f : ''); }
    } else if(!it.parametros?.length) {
      const campo = el(`omr-${i}`), flag = el(`omf-${i}`);
      if(campo && flag) { const f = _omFueraDeRango(campo.value, el(`omref-${i}`)?.value ?? it.referencia); flag.textContent = f === 'alto' ? '↑ Alto' : f === 'bajo' ? '↓ Bajo' : ''; flag.className = 'om-flag' + (f ? ' om-flag-' + f : ''); }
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
    const items = resultados.items.map((_, i) => leerItem(i));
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
  function filaResultado(nombre, valor, unidad, ref, indent) {
    const f = _omFueraDeRango(valor, ref);
    const val = String(valor || '').trim();
    return `<tr><td style="${indent ? 'padding-left:22px;' : 'font-weight:600;'}">${escAttr(nombre)}</td>
      <td style="white-space:nowrap;${f ? 'font-weight:800;color:#B91C1C' : (val ? 'font-weight:700' : 'color:#94A3B8')}">${val ? escAttr(val) : 'Pendiente'}${f ? ' ' + (f === 'alto' ? '↑' : '↓') : ''}</td>
      <td>${escAttr(unidad || '')}</td><td style="font-size:11px;color:#475569">${escAttr(ref && ref !== _OM_REF_PENDIENTE ? ref : '')}</td></tr>`;
  }
  function imprimirResultados(id) {
    const o = C.ordenes.find(x => x.id === id);
    if(!o) return;
    const p = C.p.find(x => x.id === o.pacienteId), cfg = getClinicaConfig(), t = OM_TIPOS[o.tipo];
    let cuerpo;
    if(o.tipo === 'radiologia') {
      cuerpo = o.items.map(i => `<div class="section-title">🩻 ${escAttr(i.nombre)}</div>
        <div class="note-box"><div class="note-body">${i.resultado ? escAttr(i.resultado) : '<span style="color:#94A3B8">Pendiente</span>'}</div></div>
        ${i.observacion ? `<div style="font-size:13px;margin:6px 0 14px"><strong>Conclusión:</strong> ${escAttr(i.observacion)}</div>` : ''}`).join('');
    } else {
      const grupos = new Map();
      o.items.forEach(i => { const c = i.categoria || 'Otras'; if(!grupos.has(c)) grupos.set(c, []); grupos.get(c).push(i); });
      cuerpo = [...grupos.entries()].map(([c, xs]) => `<div class="section-title">${escAttr(c)}</div>
        <table style="font-size:12px"><thead><tr><th>Prueba</th><th>Resultado</th><th>Unidad</th><th>Valores de referencia</th></tr></thead><tbody>
        ${xs.map(i => (i.parametros?.length
          ? `<tr><td colspan="4" style="font-weight:800;background:#F1F5F9">${escAttr(i.nombre)}</td></tr>` + i.parametros.map(pa => filaResultado(pa.nombre, pa.resultado, pa.unidad, pa.referencia, true)).join('')
          : filaResultado(i.nombre, i.resultado, i.unidad, i.referencia, false)) + (i.observacion ? `<tr><td colspan="4" style="font-size:11px;color:#475569;padding-left:22px">Obs.: ${escAttr(i.observacion)}</td></tr>` : '')).join('')}
        </tbody></table>`).join('');
    }
    const body = `<div class="badge-tipo" style="background:${o.tipo === 'radiologia' ? '#0891B2' : '#059669'}">${t.icono} ${o.tipo === 'radiologia' ? 'INFORME DE ESTUDIO RADIOLÓGICO' : 'RESULTADOS DE LABORATORIO'}</div>
      ${cajaPaciente(p)}${datosOrden(o)}${cuerpo}
      <p style="font-size:11px;color:#64748B;margin-top:16px">Resultados registrados por ${escAttr(currentUser?.name || 'el personal de la clínica')}${o.resultadoFecha ? ' · ' + formatFecha(o.resultadoFecha) : ''}. Los valores de referencia son orientativos y los interpreta el médico.</p>`;
    pdfAbrir(`${t.nombre} - Resultados ${_omNumero(o)}`, body, cfg);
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
    if(!todas.length) { caja.innerHTML = `<div class="empty-state"><div class="empty-icon">📚</div><p>Aún no hay ${cat.tipo === 'radiologia' ? 'estudios' : 'pruebas'} en el listado.<br>Agrégalos uno por uno con <strong>+ Agregar</strong> o importa el listado que te envió la doctora con <strong>📥 Importar Excel</strong>.</p></div>`; return; }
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
    ['modal-orden', 'modal-orden-resultados', 'modal-catalogo-examenes', 'modal-examen-edit']
      .forEach(id => document.getElementById(id)?.classList.remove('open'));
    ord = null; resultados = null;
    cat.edita = null; cat.importacion = null; cat.q = '';
    st.q = '';
    const vista = document.getElementById('view-ordenes');
    if(vista) vista.innerHTML = '';
  }

  return { render, filtro, buscar, limpiar, nueva, editar, guardar, anular, quitar, filtrarExamenes, alternarExamen, agregarLibre,
    abrirResultados, marcar, guardarResultados, imprimirOrden, imprimirResultados,
    abrirCatalogo, catTipo, catBuscar, editarExamen, guardarExamen, eliminarExamen, importar, cancelarImportacion, confirmarImportacion };
})();
