// Peticiones y tomas de muestras identificadas por la visita del paciente.
function _labNombre(paciente) {
  return paciente ? [paciente.nombre, paciente.apellidos].filter(Boolean).join(' ') : 'Paciente';
}

function _labVisitaDisponible(cita) {
  return cita?.pacienteId && cita.fecha <= hoy() && !ESTADOS_CITA_MUERTA.includes(cita.estado);
}

function _labTextoVisita(cita) {
  return cita ? [formatFecha(cita.fecha), cita.hora, cita.motivo || cita.tipo, '#' + cita.id].filter(Boolean).join(' · ') : 'Visita registrada';
}

function _labOpcionesPaciente(seleccionado) {
  return C.p.slice().sort((a, b) => _labNombre(a).localeCompare(_labNombre(b), 'es'))
    .map(p => `<option value="${Number(p.id)}"${p.id === seleccionado ? ' selected' : ''}>${escAttr(_labNombre(p))} · ${escAttr(getExpedienteNum(p.id))}</option>`).join('');
}

function _labHistoria(pacienteId, citaId, estado = '', mostrarPaciente = false) {
  if(laboratorioLoadError) return '<p class="lab-aviso" role="alert">No se pudo cargar el historial de laboratorio. Actualiza la página para volver a intentarlo.</p>';
  const solicitudes = C.labSolicitudes.filter(s => (!pacienteId || s.paciente_id === pacienteId) && (!citaId || s.cita_id === citaId))
    .sort((a, b) => b.fecha_solicitud.localeCompare(a.fecha_solicitud) || b.id - a.id);
  const muestrasPorPeticion = new Map();
  for(const muestra of C.labMuestras) {
    if(!muestrasPorPeticion.has(muestra.solicitud_id)) muestrasPorPeticion.set(muestra.solicitud_id, []);
    muestrasPorPeticion.get(muestra.solicitud_id).push(muestra);
  }
  const visibles = solicitudes.filter(s => !estado || (muestrasPorPeticion.has(s.id) ? 'tomada' : 'pendiente') === estado);
  if(!visibles.length) return `<p class="lab-vacio">${estado ? 'No hay peticiones con este filtro.' : citaId ? 'Esta visita aún no tiene peticiones.' : 'Aún no hay peticiones de laboratorio.'}</p>`;

  const puedeCobrar = hasPermiso('finanzas');
  const facturas = puedeCobrar ? indiceFacturasLaboratorio() : new Map();
  const visitas = new Map(C.c.map(c => [c.id,c]));
  const pacientes = mostrarPaciente ? new Map(C.p.map(p => [p.id,p])) : new Map();
  return `<ul class="lab-historial">${visibles.map(s => {
    const muestras = muestrasPorPeticion.get(s.id) || [];
    const cita = visitas.get(s.cita_id);
    const textoVisita = escAttr(_labTextoVisita(cita));
    const enlaceVisita = cita && !citaId && currentView === 'laboratorio' && hasPermiso('citas')
      ? `<button type="button" class="lab-enlace-visita" onclick="verResumenCita(${Number(cita.id)})">${textoVisita}</button>`
      : textoVisita;
    const paciente = pacientes.get(s.paciente_id);
    const factura = facturas.get(s.id);
    let cobro = '';
    if(puedeCobrar) {
      const accion = factura ? (factura.estado === 'pagada' ? 'Ver factura' : 'Registrar pago') : 'Facturar';
      cobro = `<button type="button" class="btn btn-secondary btn-sm" onclick="_labFacturar(${Number(s.id)})">${accion}</button>`;
    }
    const tomas = muestras.slice().sort((a,b) => a.fecha_muestra.localeCompare(b.fecha_muestra) || a.id - b.id);
    return `<li class="lab-peticion">
      <div class="lab-fila"><strong>${escAttr(s.tipo_examen)}</strong><span class="lab-estado${muestras.length ? ' lab-con-muestra' : ''}">${muestras.length ? 'Con muestra' : 'Pendiente de muestra'}</span></div>
      ${paciente ? `<div class="lab-paciente">${escAttr(_labNombre(paciente))} · ${escAttr(getExpedienteNum(paciente.id))}</div>` : ''}
      <dl class="lab-datos"><div><dt>Petición</dt><dd>${formatFecha(s.fecha_solicitud)}</dd></div><div><dt>Visita</dt><dd>${enlaceVisita}</dd></div>
      ${factura ? `<div><dt>Factura</dt><dd>${escAttr(factura.numero || factura.id)} · ${factura.estado === 'pagada' ? 'Pagada' : 'Pendiente'}</dd></div>` : ''}</dl>
      ${tomas.length ? `<ul class="lab-muestras" aria-label="Muestras registradas">${tomas.map(m => `<li><span>${escAttr(m.tipo_muestra)}</span> <time datetime="${escAttr(m.fecha_muestra)}">${formatFecha(m.fecha_muestra)}</time></li>`).join('')}</ul>` : ''}
      <div class="lab-acciones"><button type="button" class="btn btn-secondary btn-sm" onclick="abrirMuestraLaboratorio(${Number(s.id)})">Registrar muestra</button>
        ${cita && puedeGestionarExamenes() ? `<button type="button" class="btn btn-secondary btn-sm" onclick="abrirResultadoVisitaLaboratorio(${Number(s.id)})">Adjuntar resultado a la visita</button>` : ''}${cobro}</div>
    </li>`;
  }).join('')}</ul>`;
}

function _labFacturar(id) {
  const solicitud = C.labSolicitudes.find(s => s.id === id);
  if(solicitud && puedeUsarLaboratorio() && hasPermiso('finanzas')) abrirFacturaLaboratorio(solicitud);
}

function abrirResultadoVisitaLaboratorio(id) {
  if(!puedeUsarLaboratorio() || !puedeGestionarExamenes()) return;
  const solicitud = C.labSolicitudes.find(s => s.id === id && s.clinica_id === currentClinicaId);
  const visita = solicitud && C.c.find(c => c.id === solicitud.cita_id && c.pacienteId === solicitud.paciente_id);
  if(!visita) return;
  openModalExamen(visita.pacienteId, visita, solicitud.tipo_examen);
}

function renderLaboratorio() {
  const vista = document.getElementById('view-laboratorio');
  if(!vista) return;
  if(!puedeUsarLaboratorio()) { vista.replaceChildren(); return; }
  const mismaClinica = vista.dataset.clinica === String(currentClinicaId);
  const pacienteId = mismaClinica ? Number(document.getElementById('lab-filtro-paciente')?.value) : 0;
  const estado = mismaClinica ? document.getElementById('lab-filtro-muestra')?.value || '' : '';
  vista.dataset.clinica = String(currentClinicaId);
  vista.innerHTML = `<section class="card"><div class="lab-cabecera"><h3>Historial de peticiones y muestras</h3>
    <button type="button" class="btn btn-primary" onclick="abrirPeticionLaboratorio(Number(document.getElementById('lab-filtro-paciente').value) || null)">Nueva petición</button></div>
    <div class="form-grid lab-filtros"><div class="form-group"><label for="lab-filtro-paciente">Paciente</label><select id="lab-filtro-paciente" onchange="_labFiltrar()"><option value="">Todos los pacientes</option>${_labOpcionesPaciente(pacienteId)}</select></div>
    <div class="form-group"><label for="lab-filtro-muestra">Estado de la muestra</label><select id="lab-filtro-muestra" onchange="_labFiltrar()"><option value="">Todas las peticiones</option><option value="pendiente">Pendiente de muestra</option><option value="tomada">Con muestra</option></select></div></div>
    <div id="lab-historia-general"></div></section>`;
  document.getElementById('lab-filtro-muestra').value = estado;
  _labFiltrar();
}

function _labFiltrar() {
  const paciente = Number(document.getElementById('lab-filtro-paciente').value);
  document.getElementById('lab-historia-general').innerHTML = _labHistoria(paciente, null, document.getElementById('lab-filtro-muestra').value, !paciente);
}

function htmlLaboratorioPaciente(pacienteId, citaId = null) {
  if(!pacienteId || !puedeUsarLaboratorio()) return '';
  const puedePedir = !citaId || _labVisitaDisponible(C.c.find(c => c.id === citaId && c.pacienteId === pacienteId));
  return `<section class="card lab-seccion" data-lab-paciente="${Number(pacienteId)}" data-lab-cita="${Number(citaId) || ''}">
    <div class="lab-cabecera"><h3>Exámenes de laboratorio</h3>${puedePedir ? `<button type="button" class="btn btn-secondary btn-sm" onclick="abrirPeticionLaboratorio(${Number(pacienteId)},${Number(citaId) || 'null'})">Nueva petición</button>` : ''}</div>
    ${_labHistoria(pacienteId, citaId)}</section>`;
}

function refrescarLaboratorio() {
  if(currentView === 'laboratorio') renderLaboratorio();
  document.querySelectorAll('[data-lab-paciente]').forEach(el => {
    el.outerHTML = htmlLaboratorioPaciente(Number(el.dataset.labPaciente), Number(el.dataset.labCita) || null);
  });
}

function limpiarLaboratorio() {
  document.getElementById('modal-laboratorio')?.remove();
  if(document.querySelector('#modal-examen.open')?.dataset.visitaLaboratorio) closeModal('modal-examen');
  document.getElementById('view-laboratorio')?.replaceChildren();
  document.querySelectorAll('[data-lab-paciente]').forEach(el => el.remove());
  if(!document.querySelector('.modal-overlay.open')) document.body.classList.remove('modal-open');
}

function _labModal(titulo, contenido, accion, modo) {
  let modal = document.getElementById('modal-laboratorio');
  if(!modal) {
    modal = document.createElement('div');
    modal.id = 'modal-laboratorio';
    modal.className = 'modal-overlay';
    document.body.appendChild(modal);
  }
  modal.innerHTML = `<form class="modal" role="dialog" aria-modal="true" aria-labelledby="lab-modal-titulo">
    <h2 id="lab-modal-titulo">${titulo}</h2>${contenido}
    <p class="lab-aviso" id="lab-error" role="alert" hidden></p>
    <div class="modal-footer"><button class="btn btn-secondary" type="button" onclick="closeModal('modal-laboratorio')">Cancelar</button>
    <button type="submit" class="btn btn-primary">${accion}</button></div></form>`;
  const form = modal.querySelector('form');
  form.dataset.clinica = currentClinicaId;
  form.dataset.uid = crypto.randomUUID();
  form.dataset.modo = modo;
  form.addEventListener('submit', _labGuardar);
  openModalOverlay(modal.id);
  return form;
}

function abrirPeticionLaboratorio(pacienteId = null, citaId = null) {
  if(!puedeUsarLaboratorio() || !_exigeClinica()) return;
  if(laboratorioLoadError) { toast('Actualiza la página para volver a cargar el laboratorio.','error'); return; }
  if(!C.p.length) { toast('Registra primero el paciente y su visita.','info'); return; }
  if(citaId && !_labVisitaDisponible(C.c.find(c => c.id === citaId && c.pacienteId === pacienteId))) {
    toast('Selecciona una visita válida del paciente.','error'); return;
  }
  const fecha = hoy();
  _labModal('Nueva petición de laboratorio', `<div class="form-grid">
    <div class="form-group full"><label for="lab-paciente">Paciente *</label><select id="lab-paciente" onchange="_labCambiarPaciente()" required${pacienteId ? ' disabled' : ''}><option value="">Seleccionar paciente…</option>${_labOpcionesPaciente(pacienteId)}</select></div>
    <div class="form-group full"><label for="lab-visita">Visita del paciente *</label><select id="lab-visita" required onchange="_labFechaVisita()"></select></div>
    <div class="form-group"><label for="lab-fecha">Fecha de petición *</label><input id="lab-fecha" type="date" value="${fecha}" max="${fecha}" required></div>
    <div class="form-group full"><label for="lab-tipo">Tipo de examen *</label><input id="lab-tipo" type="text" maxlength="160" placeholder="Ej. Hemograma completo" required></div>
    </div>`, 'Guardar petición', 'peticion');
  _labCambiarPaciente(citaId);
}

function _labCambiarPaciente(citaId = null) {
  const pacienteId = Number(document.getElementById('lab-paciente').value);
  const visitas = C.c.filter(c => c.pacienteId === pacienteId && _labVisitaDisponible(c))
    .sort((a,b) => b.fecha.localeCompare(a.fecha) || (b.hora || '').localeCompare(a.hora || '') || b.id - a.id);
  const selector = document.getElementById('lab-visita');
  const mensaje = visitas.length ? 'Seleccionar visita…' : pacienteId ? 'Registra primero una visita en Citas' : 'Selecciona primero el paciente';
  selector.innerHTML = `<option value="">${mensaje}</option>` + visitas.map(c => `<option value="${Number(c.id)}">${escAttr(_labTextoVisita(c))}</option>`).join('');
  selector.value = citaId || (visitas.length === 1 ? visitas[0].id : '');
  selector.disabled = Boolean(citaId) || !visitas.length;
  selector.form.querySelector('[type="submit"]').disabled = !visitas.length;
  _labFechaVisita();
}

function _labFechaVisita() {
  const cita = C.c.find(c => c.id === Number(document.getElementById('lab-visita').value));
  document.getElementById('lab-fecha').min = cita?.fecha || '';
}

function abrirMuestraLaboratorio(solicitudId) {
  if(!puedeUsarLaboratorio() || !_exigeClinica() || laboratorioLoadError) return;
  const s = C.labSolicitudes.find(x => x.id === solicitudId && x.clinica_id === currentClinicaId);
  if(!s) return;
  const paciente = C.p.find(p => p.id === s.paciente_id);
  const cita = C.c.find(c => c.id === s.cita_id);
  const form = _labModal('Registrar muestra', `<p class="lab-contexto"><strong>${escAttr(s.tipo_examen)}</strong> · ${escAttr(_labNombre(paciente))}<br>Petición del ${formatFecha(s.fecha_solicitud)} · Visita del ${escAttr(_labTextoVisita(cita))}</p>
    <div class="form-grid"><div class="form-group"><label for="lab-fecha">Fecha de toma *</label><input type="date" id="lab-fecha" value="${hoy()}" min="${escAttr(s.fecha_solicitud)}" max="${hoy()}" required></div>
    <div class="form-group"><label for="lab-tipo">Tipo de muestra *</label><input id="lab-tipo" type="text" maxlength="160" placeholder="Ej. Sangre" required></div></div>`,
    'Guardar muestra', 'muestra');
  form.dataset.solicitud = s.id;
}

async function _labGuardar(evento) {
  evento.preventDefault();
  const form = evento.currentTarget;
  const btn = form.querySelector('[type="submit"]');
  const clinica = currentClinicaId;
  const usuario = currentUser?.id;
  if(btn.disabled || !puedeUsarLaboratorio() || form.dataset.clinica !== String(clinica)) return;
  const fecha = form.querySelector('#lab-fecha').value;
  const tipo = form.querySelector('#lab-tipo').value.trim();
  const esPeticion = form.dataset.modo === 'peticion';
  const errorEl = form.querySelector('#lab-error');
  const uid = esPeticion ? 'solicitud_uid' : 'muestra_uid';
  const tabla = esPeticion ? 'laboratorio_solicitudes' : 'laboratorio_muestras';
  const fila = { clinica_id:clinica, [uid]:form.dataset.uid };
  btn.disabled = true;
  errorEl.hidden = true;
  try {
    if(!tipo || tipo.length > 160) throw new Error('Indica el tipo en un máximo de 160 caracteres.');
    if(!fecha || fecha > hoy()) throw new Error('Selecciona una fecha de hoy o anterior.');
    if(esPeticion) {
      const pacienteId = Number(form.querySelector('#lab-paciente').value);
      const cita = C.c.find(c => c.id === Number(form.querySelector('#lab-visita').value) && c.pacienteId === pacienteId);
      if(!_labVisitaDisponible(cita) || fecha < cita.fecha) throw new Error('Elige una visita del paciente en la fecha de petición o antes.');
      Object.assign(fila, { paciente_id:pacienteId, cita_id:cita.id, fecha_solicitud:fecha, tipo_examen:tipo });
    } else {
      const solicitud = C.labSolicitudes.find(s => s.id === Number(form.dataset.solicitud) && s.clinica_id === clinica);
      if(!solicitud || fecha < solicitud.fecha_solicitud) throw new Error('La toma debe corresponder a una petición existente y tener fecha igual o posterior.');
      Object.assign(fila, { solicitud_id:solicitud.id, fecha_muestra:fecha, tipo_muestra:tipo });
    }
    let resultado = await sb.from(tabla).insert(fila).select().single();
    if(resultado.error?.code === '23505') {
      resultado = await sb.from(tabla).select('*').eq('clinica_id',clinica).eq(uid,fila[uid]).single();
    }
    if(resultado.error) throw new Error('No se pudo guardar el registro. Revisa la conexión y tus permisos e intenta de nuevo.');
    if(currentClinicaId !== clinica || currentUser?.id !== usuario || !puedeUsarLaboratorio()) return;
    const guardado = resultado.data;
    const lista = esPeticion ? C.labSolicitudes : C.labMuestras;
    if(!lista.some(x => x.id === guardado.id)) lista.push(guardado);
    if(form.isConnected) closeModal('modal-laboratorio');
    refrescarLaboratorio();
    const coincide = Object.keys(fila).every(k => fila[k] === guardado[k]);
    toast(coincide ? (esPeticion ? 'Petición guardada.' : 'Muestra registrada.') : 'El registro ya se había guardado con los datos del primer intento.', coincide ? 'success' : 'info');
  } catch(e) {
    errorEl.textContent = e.message || 'Error al guardar el registro.';
    errorEl.hidden = false;
  } finally { btn.disabled = false; }
}
