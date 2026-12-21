/* Sala de espera dentro del sistema: recepción marca quién llegó y quién pasa a
   consulta, y desde aquí se abre la pantalla para el televisor (sala-espera.html).
   Cada clínica la activa en Configuración. Necesita migracion_sala_espera.sql.
   Se apoya en funciones de app.js (C, sb, toast, customConfirm, hoy…). */
const SalaEspera = (() => {
  const VISTA = 'sala-espera';
  const CADA_MS = 20000;
  let temporizador = null;

  // La lista es de pacientes: empresas, farmacias y veterinarias no la usan.
  const aplica = (cl = currentClinica) => !!cl && !['empresa_medica','farmacia','veterinaria'].includes(cl.tipo);
  const activa = () => aplica() && currentClinica.sala_espera === true;
  const puede  = () => activa() && (hasPermiso('citas') || hasPermiso('agendas'));

  // La clave va después del «#»: el navegador no la manda al servidor ni queda en registros.
  const enlace = (cl = currentClinica) => cl?.sala_espera_token
    ? new URL('sala-espera.html', location.href.split('#')[0].split('?')[0]).href + '#' + cl.sala_espera_token : '';
  const nuevaClave = () => [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');

  const deHoy = () => C.c.filter(c => c.fecha === hoy() && c.pacienteId && _citaAbierta(c));
  const minutos = (desde, hasta = Date.now()) => Math.max(0, Math.floor((hasta - Date.parse(desde)) / 60000));
  const texto = m => m < 1 ? 'Recién llegado' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;

  function tarjeta(c, etapa) {
    const p = C.p.find(x => x.id === c.pacienteId);
    const med = C.prof.find(x => x.id === c.medicoId);
    const espera = etapa === 'llegar' ? '' : etapa === 'espera' ? texto(minutos(c.llegadaAt))
      : 'Esperó ' + texto(minutos(c.llegadaAt, Date.parse(c.consultaAt))).replace('Recién llegado', 'menos de 1 min');
    const botones = {
      llegar:`<button class="btn btn-primary btn-sm" onclick="SalaEspera.llego(${c.id})">Llegó</button>`,
      espera:`<button class="btn btn-secondary btn-sm" onclick="SalaEspera.quitar(${c.id})">Quitar</button>
        <button class="btn btn-primary btn-sm" onclick="SalaEspera.pasar(${c.id})">Pasar a consulta</button>`,
      consulta:`<button class="btn btn-secondary btn-sm" onclick="SalaEspera.regresar(${c.id})">Regresar a espera</button>
        <button class="btn btn-primary btn-sm" onclick="marcarCitaCompletada(${c.id})">Atendido</button>`
    }[etapa];
    return `<li class="sala-item" data-cita="${c.id}">
      <div class="sala-item-cab"><strong>${escAttr(p ? `${p.nombre} ${p.apellidos || ''}`.trim() : 'Paciente')}</strong>
        ${espera ? `<span class="sala-tiempo${etapa === 'espera' && minutos(c.llegadaAt) >= 30 ? ' sala-larga' : ''}">${espera}</span>` : ''}</div>
      <div class="sala-item-sub">${escAttr(med?.nombre || 'Médico por asignar')}${med?.especialidad ? ' · ' + escAttr(med.especialidad) : ''} · Cita ${formatHora12(c.hora)}</div>
      <div class="sala-item-btns">${botones}</div></li>`;
  }

  function render() {
    const el = document.getElementById('view-' + VISTA);
    if(!el || !activa()) return;
    const citas = deHoy();
    const grupos = {
      llegar:  citas.filter(c => !c.llegadaAt).sort((a, b) => a.hora.localeCompare(b.hora)),
      espera:  citas.filter(c => c.llegadaAt && !c.consultaAt).sort((a, b) => Date.parse(a.llegadaAt) - Date.parse(b.llegadaAt)),
      consulta:citas.filter(c => c.llegadaAt && c.consultaAt).sort((a, b) => Date.parse(b.consultaAt) - Date.parse(a.consultaAt))
    };
    const col = (id, titulo, vacio) => `<section class="card sala-col sala-col-${id}">
      <h3>${titulo} <span>${grupos[id].length}</span></h3>
      ${grupos[id].length ? `<ul>${grupos[id].map(c => tarjeta(c, id)).join('')}</ul>` : `<p class="text-light">${vacio}</p>`}</section>`;
    el.innerHTML = `<div class="card sala-cab">
        <div><h3>Pacientes de hoy</h3>
          <p class="text-light">Marca «Llegó» y el paciente aparece en la pantalla con su médico y su tiempo de espera.</p></div>
        <div class="sala-cab-btns">
          <button class="btn btn-secondary" onclick="SalaEspera.copiar()">Copiar enlace</button>
          <button class="btn btn-primary" onclick="SalaEspera.abrir()">Abrir pantalla</button></div>
      </div>
      <div class="sala-cols">
        ${col('llegar', 'Por llegar', 'No quedan citas por llegar hoy.')}
        ${col('espera', 'En espera', 'Nadie está esperando.')}
        ${col('consulta', 'En consulta', 'Nadie está en consulta.')}
      </div>`;
    clearInterval(temporizador);
    temporizador = setInterval(refrescar, CADA_MS);
  }

  // Otro equipo pudo mover a un paciente: se vuelven a pedir solo las citas de hoy.
  async function refrescar() {
    if(currentView !== VISTA || !activa()) { clearInterval(temporizador); return; }
    if(document.visibilityState !== 'visible') return;
    const clinica = currentClinicaId, fecha = hoy();
    const { data, error } = await sb.from('citas').select('*').eq('clinica_id', clinica).eq('fecha', fecha);
    if(error || clinica !== currentClinicaId || currentView !== VISTA) return;
    const nuevas = (data || []).map(fromC);
    const faltan = [...new Set(nuevas.map(c => c.pacienteId).filter(id => id && !C.p.some(p => p.id === id)))];
    if(faltan.length) {
      const r = await sb.from('pacientes').select('*').in('id', faltan);
      if(clinica !== currentClinicaId || currentView !== VISTA) return;
      (r.data || []).map(fromP).forEach(p => { if(!C.p.some(x => x.id === p.id)) C.p.push(p); });
    }
    const ids = new Set(nuevas.map(c => c.id));
    C.c = C.c.filter(c => c.fecha !== fecha && !ids.has(c.id)).concat(nuevas);
    render();
  }

  async function cambiar(id, cambios, aviso) {
    const { data, error } = await sb.from('citas').update(cambios).eq('id', id).select('*');
    if(error) {
      const falta = ['llegada_at','consulta_at'].some(c => _faltaColumna(error, c));
      toast(falta ? 'La sala de espera necesita que se ejecute migracion_sala_espera.sql en Supabase.' : 'Error: ' + error.message, 'error');
      return;
    }
    if(!data?.length) { toast('No se pudo cambiar: la cita ya no existe o no tienes acceso.', 'error'); return refrescar(); }
    const i = C.c.findIndex(c => c.id === id);
    if(i >= 0) C.c[i] = fromC(data[0]);
    render();
    toast(aviso);
  }
  const ya = () => new Date().toISOString();   // la hora definitiva la pone el servidor

  async function copiar(url = enlace()) {
    if(!url) { toast('Falta generar el enlace: guarda la Configuración de la clínica con la sala de espera activada.', 'warning'); return; }
    try { await navigator.clipboard.writeText(url); toast('Enlace copiado. Ábrelo en el televisor de la sala.'); }
    catch(e) { window.prompt('Copia el enlace de la pantalla:', url); }
  }
  function abrir(url = enlace()) {
    if(!url) { toast('Falta generar el enlace: guarda la Configuración de la clínica con la sala de espera activada.', 'warning'); return; }
    window.open(url, '_blank', 'noopener');
  }

  // ── Configuración de la clínica ──
  let editando = null;
  function cargarConfig(cl) {
    const card = document.getElementById('config-sala-card');
    if(!card) return;
    editando = cl;
    card.hidden = !aplica(cl);
    document.getElementById('config-sala-activa').checked = cl.sala_espera === true;
    pintarConfig();
  }
  function pintarConfig() {
    const url = editando?.sala_espera ? enlace(editando) : '';
    const marcada = document.getElementById('config-sala-activa').checked;
    document.getElementById('config-sala-enlace').innerHTML = !marcada ? ''
      : !url ? '<p class="text-light">El enlace de la pantalla aparece aquí después de guardar.</p>'
      : `<label for="config-sala-url">Enlace para el televisor</label>
        <input type="text" id="config-sala-url" readonly value="${escAttr(url)}" onfocus="this.select()">
        <div class="sala-cab-btns">
          <button type="button" class="btn btn-secondary btn-sm" onclick="SalaEspera.cambiarEnlace()">Generar enlace nuevo</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="SalaEspera.copiarConfig()">Copiar enlace</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="SalaEspera.abrirConfig()">Abrir pantalla</button></div>
        <p class="text-light">Quien tenga este enlace ve los nombres de los pacientes en espera. Si lo recibió alguien que no debía, genera uno nuevo.</p>`;
  }
  // Solo viaja si se usa o si la columna ya existe: así guardar la configuración de
  // una clínica que no la usa no avisa de columnas faltantes.
  function datosConfig(cl) {
    if(!cl || !aplica(cl)) return {};
    const marcada = document.getElementById('config-sala-activa')?.checked === true;
    if(!marcada && !('sala_espera' in cl)) return {};
    const d = { sala_espera:marcada };
    if(marcada && !cl.sala_espera_token) d.sala_espera_token = nuevaClave();
    return d;
  }
  async function cambiarEnlace() {
    const cl = editando;
    const ok = await customConfirm({ icon:'🔗', title:'Generar enlace nuevo', msg:'El enlace actual deja de funcionar y hay que abrir el nuevo en cada televisor.', okText:'Generar enlace' });
    if(!ok || !cl) return;
    const clave = nuevaClave();
    const { error } = await sb.from('clinicas').update({ sala_espera_token:clave }).eq('id', cl.id);
    if(error) { toast('Error: ' + error.message, 'error'); return; }
    cl.sala_espera_token = clave;
    if(currentClinica?.id === cl.id) currentClinica.sala_espera_token = clave;
    if(editando === cl) pintarConfig();
    toast('Enlace nuevo generado. El anterior ya no funciona.');
  }

  return { puede, activa, render, copiar, abrir, cargarConfig, pintarConfig, datosConfig, cambiarEnlace,
    copiarConfig:() => copiar(enlace(editando)), abrirConfig:() => abrir(enlace(editando)),
    llego:   id => cambiar(id, { llegada_at:ya() }, 'Paciente en espera'),
    pasar:   id => cambiar(id, { consulta_at:ya() }, 'Paciente en consulta'),
    regresar:id => cambiar(id, { consulta_at:null }, 'Paciente de vuelta en espera'),
    quitar:  id => cambiar(id, { llegada_at:null, consulta_at:null }, 'Paciente quitado de la sala de espera') };
})();
