/* Sala de espera dentro del sistema: recepción marca quién llegó y quién pasa a
   consulta, y desde aquí se abre la pantalla para el televisor (sala-espera.html).
   Cada clínica la activa en Configuración. Necesita migracion_sala_espera.sql.
   Se apoya en funciones de app.js (C, sb, toast, customConfirm, hoy…). */
const SalaEspera = (() => {
  const VISTA = 'sala-espera';
  const CADA_MS = 20000;
  let temporizador = null;
  // Cuándo llegó y cuándo pasó cada cita (sala_espera_visitas). No va en C.c: esos
  // tiempos no son parte de la cita ni de su historial.
  let visitas = new Map(), visitasDe = null, fallo = null, cambios = 0, alDia = 0, sinRed = false;

  // La lista es de pacientes: empresas, farmacias y veterinarias no la usan.
  const aplica = (cl = currentClinica) => !!cl && !['empresa_medica','farmacia','veterinaria'].includes(cl.tipo);
  const activa = () => aplica() && currentClinica.sala_espera === true;
  const puede  = () => activa() && (hasPermiso('citas') || hasPermiso('agendas'));

  // Código de 12 letras y números al azar, sin las letras que se confunden (I, L, O, U):
  // se puede escribir con el control del televisor y sigue sin poder adivinarse.
  const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const nuevaClave = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => ALFABETO[b & 31]).join('');
  const pagina = () => new URL('sala-espera.html', location.href.split('#')[0].split('?')[0]).href;
  const codigo = (cl = currentClinica) => { const t = cl?.sala_espera_token || ''; return t.length === 12 ? t.match(/.{4}/g).join('-') : t; };
  // El código va después del «#»: el navegador no lo manda al servidor ni queda en registros.
  const enlace = (cl = currentClinica) => cl?.sala_espera_token ? pagina() + '#' + codigo(cl) : '';

  const deHoy = () => C.c.filter(c => c.fecha === hoy() && c.pacienteId && _citaAbierta(c)).map(c => {
    const v = visitas.get(c.id), vale = v?.fecha === c.fecha;   // una visita de otro día ya no cuenta
    return { ...c, llegadaAt:vale ? v.llegada_at : null, consultaAt:vale ? v.consulta_at : null };
  });
  const nombre = c => { const p = C.p.find(x => x.id === c?.pacienteId); return p ? `${p.nombre} ${p.apellidos || ''}`.trim() : 'Paciente'; };
  const minutos = (desde, hasta = Date.now()) => Math.max(0, Math.floor((hasta - Date.parse(desde)) / 60000));
  const texto = m => m < 1 ? '< 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;

  function tarjeta(c, etapa) {
    const med = C.prof.find(x => x.id === c.medicoId);
    const espera = etapa === 'llegar' ? '' : etapa === 'espera' ? texto(minutos(c.llegadaAt))
      : 'Esperó ' + texto(minutos(c.llegadaAt, Date.parse(c.consultaAt)));
    const botones = {
      llegar:`<button class="btn btn-primary btn-sm" onclick="SalaEspera.llego(${c.id})">Llegó</button>`,
      espera:`<button class="btn btn-secondary btn-sm" onclick="SalaEspera.quitar(${c.id})">Quitar</button>
        <button class="btn btn-primary btn-sm" onclick="SalaEspera.pasar(${c.id})">Pasar a consulta</button>`,
      consulta:`<button class="btn btn-secondary btn-sm" onclick="SalaEspera.regresar(${c.id})">Regresar a espera</button>
        <button class="btn btn-primary btn-sm" onclick="marcarCitaCompletada(${c.id})">Atendido</button>`
    }[etapa];
    return `<li class="sala-item" data-cita="${c.id}">
      <div class="sala-item-cab"><strong>${escAttr(nombre(c))}</strong>
        ${espera ? `<span class="sala-tiempo${etapa === 'espera' && minutos(c.llegadaAt) >= 30 ? ' sala-larga' : ''}">${escAttr(espera)}</span>` : ''}</div>
      <div class="sala-item-sub">${escAttr(med?.nombre || 'Médico por asignar')}${med?.especialidad ? ' · ' + escAttr(med.especialidad) : ''} · Cita ${formatHora12(c.hora)}</div>
      <div class="sala-item-btns">${botones}</div></li>`;
  }

  function render() {
    const el = document.getElementById('view-' + VISTA);
    if(!el) return;
    // Al cambiar a una clínica que no la usa no pueden quedar a la vista los pacientes de la anterior.
    if(!activa()) { parar(); el.innerHTML = '<div class="card"><p class="text-light">Esta clínica no tiene activada la sala de espera. Se activa en Configuración.</p></div>'; return; }
    // El turno no se reinicia en cada cambio: con recepción ocupada nunca llegaría.
    const entra = !temporizador;
    if(entra) temporizador = setInterval(refrescar, CADA_MS);
    // Al entrar sin tiempos recientes no se pinta nada: saldrían como «Por llegar»
    // pacientes que otro equipo ya marcó mientras esta vista estaba cerrada.
    if(visitasDe !== currentClinicaId || (entra && Date.now() - alDia > CADA_MS * 3)) {
      visitas = new Map(); visitasDe = null; fallo = null;
      el.innerHTML = '<div class="card"><p class="text-light">Cargando la sala de espera…</p></div>';
      void refrescar();
      return;
    }
    if(entra) void refrescar();
    if(fallo) {
      el.innerHTML = `<div class="card"><p>${escAttr(fallo)}</p></div>`;
      return;
    }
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
        ${ayudaTelevisor(currentClinica)}
        ${sinRed ? `<p class="sala-sin-red" role="status">Sin conexión: datos de las ${new Date(alDia).toLocaleTimeString('es-NI', { hour:'numeric', minute:'2-digit' })}. Se vuelve a intentar solo.</p>` : ''}
      </div>
      <div class="sala-cols">
        ${col('llegar', 'Por llegar', 'No quedan citas por llegar hoy.')}
        ${col('espera', 'En espera', 'Nadie está esperando.')}
        ${col('consulta', 'En consulta', 'Nadie está en consulta.')}
      </div>`;
  }

  const parar = () => { clearInterval(temporizador); temporizador = null; };
  function limpiar() {
    parar(); visitas = new Map(); visitasDe = null; fallo = null; alDia = 0; sinRed = false; cambios++;
    const el = document.getElementById('view-' + VISTA);
    if(el) el.innerHTML = '';
  }

  // Un doble clic en «Llegó» marcaba también al siguiente paciente: la lista ya se había
  // movido y el segundo clic caía en su botón. El segundo, en el mismo punto, no cuenta;
  // con la red lenta se mide desde que la lista se movió, que es cuando estorba.
  let ultimoClic = { t:-1e4, x:0, y:0 }, movida = -1e4;
  document.addEventListener('click', e => {
    const repetido = e.timeStamp - Math.max(ultimoClic.t, movida) < 600 && Math.hypot(e.clientX - ultimoClic.x, e.clientY - ultimoClic.y) < 24;
    ultimoClic = { t:e.timeStamp, x:e.clientX, y:e.clientY };
    // Con el teclado (detail 0) no aplica: ahí el foco no salta al siguiente.
    if(repetido && e.detail && e.target.closest?.('#view-' + VISTA)) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  // Otro equipo pudo mover a un paciente: se vuelven a pedir solo las citas de hoy.
  // El código y el interruptor también: si cambian, recepción no abre un enlace muerto.
  async function refrescar() {
    if(currentView !== VISTA || !activa()) { parar(); return; }
    if(document.visibilityState !== 'visible' && visitasDe === currentClinicaId) return;
    const clinica = currentClinicaId, fecha = hoy(), antes = cambios;
    const vigente = () => clinica === currentClinicaId && currentView === VISTA && antes === cambios;
    // Un servidor que no contesta no da error: sin límite, la lista quedaría congelada sin decirlo.
    const [rc, rv, rcl] = await _conLimite(Promise.all([
      ...['citas', 'sala_espera_visitas'].map(t => sb.from(t).select('*').eq('clinica_id', clinica).eq('fecha', fecha)),
      sb.from('clinicas').select('sala_espera,sala_espera_token').eq('id', clinica).maybeSingle()
    ]), 15000, 'El servidor').catch(error => [{}, { error }, {}]);
    if(!vigente()) return;
    if(rcl.data) {
      Object.assign(currentClinica, { sala_espera:rcl.data.sala_espera, sala_espera_token:rcl.data.sala_espera_token });
      if(!activa()) { applyRoleMenu(); render(); return; }
    }
    if(rv.error) {
      // Un corte no borra lo que ya está en pantalla, pero se dice y los minutos siguen corriendo.
      if(visitasDe === clinica && !fallo) { sinRed = true; render(); return; }
      visitasDe = clinica; fallo = motivoFallo(rv.error); render();
      return;
    }
    if(rc.error) {
      if(visitasDe === clinica && !fallo) sinRed = true;
      else { visitasDe = clinica; fallo = 'No se pudieron cargar las citas de hoy: ' + rc.error.message; }
      render(); return;
    }
    const nuevas = (rc.data || []).map(fromC);
    const faltan = [...new Set(nuevas.map(c => c.pacienteId).filter(id => id && !C.p.some(p => p.id === id)))];
    if(faltan.length) {
      const r = await sb.from('pacientes').select('*').in('id', faltan);
      if(!vigente()) return;
      (r.data || []).map(fromP).forEach(p => { if(!C.p.some(x => x.id === p.id)) C.p.push(p); });
    }
    const ids = new Set(nuevas.map(c => c.id));
    C.c = C.c.filter(c => c.fecha !== fecha && !ids.has(c.id)).concat(nuevas);
    visitas = new Map((rv.data || []).map(v => [v.cita_id, v]));
    visitasDe = clinica; fallo = null; sinRed = false; alDia = Date.now();
    render();
  }

  // Al volver a la pestaña no se espera al siguiente turno para ponerse al día.
  document.addEventListener('visibilitychange', () => {
    if(document.visibilityState === 'visible' && currentView === VISTA) void refrescar();
  });

  // La tabla o la función que falta: el SQL todavía no se ha corrido en Supabase.
  const sinInstalar = e => ['PGRST202','PGRST205','42P01','42883'].includes(e?.code) || /schema cache|does not exist/i.test(e?.message || '');
  const motivoFallo = e => sinInstalar(e) ? 'La sala de espera todavía no está instalada: falta ejecutar migracion_sala_espera.sql en Supabase.'
    : 'No se pudo cargar la sala de espera: ' + (e?.message || 'error desconocido');

  async function mover(id, paso, aviso) {
    try { await cambiarPaso(id, paso, aviso); } finally { movida = performance.now(); }
  }
  async function cambiarPaso(id, paso, aviso) {
    cambios++;   // una actualización que venga en camino traería el estado anterior
    const { data, error } = await _conLimite(sb.rpc('sala_espera_mover', { p_cita:id, p_paso:paso }), 15000, 'El servidor').catch(error => ({ error }));
    cambios++;
    if(error) { toast(sinInstalar(error) ? motivoFallo(error) : 'No se pudo cambiar: ' + error.message, 'error'); await refrescar(); return; }
    // Otro equipo la reprogramó mientras aquí seguía en la lista de hoy: llegaría marcada para ese día.
    if(paso === 'llego' && data && data.fecha !== hoy()) {
      await sb.rpc('sala_espera_mover', { p_cita:id, p_paso:'quitar' });
      cambios++;
      toast(`No se marcó: la cita se cambió al ${formatFecha(data.fecha)}.`, 'warning');
      await refrescar(); return;
    }
    if(data) visitas.set(id, data); else visitas.delete(id);
    if(currentView === VISTA) render();
    toast(escAttr(nombre(C.c.find(c => c.id === id))) + ' ' + aviso);
  }
  async function quitar(id) {
    const ok = await customConfirm({ icon:'🪑', title:'Quitar de la sala de espera', okText:'Quitar',
      msg:`<strong>${escAttr(nombre(C.c.find(c => c.id === id)))}</strong> deja de aparecer en la pantalla y se borra su hora de llegada. La cita se conserva.` });
    if(ok) await mover(id, 'quitar', 'ya no está en la sala de espera');
  }

  async function copiar(url = enlace()) {
    if(!url) { toast('Falta generar el enlace: guarda la Configuración de la clínica con la sala de espera activada.', 'warning'); return; }
    try { await navigator.clipboard.writeText(url); toast('Enlace copiado. Ábrelo en el televisor de la sala.'); }
    catch(e) { window.prompt('Copia el enlace de la pantalla:', url); }
  }
  function abrir(url = enlace()) {
    if(!url) { toast('Falta generar el enlace: guarda la Configuración de la clínica con la sala de espera activada.', 'warning'); return; }
    window.open(url, '_blank', 'noopener');
  }

  // Lo que hay que hacer en el televisor, sin iniciar sesión en él.
  const ayudaTelevisor = cl => !cl?.sala_espera_token ? '' : `<p class="sala-tv">En el televisor abre
    <strong>${escAttr(pagina().replace(/^https?:\/\//, ''))}</strong>${cl.sala_espera_token.length === 12
      ? ` y escribe el código <strong class="sala-codigo">${escAttr(codigo(cl))}</strong>` : ' con el enlace copiado'}. Solo hace falta la primera vez.</p>`;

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
      : !url ? '<p class="text-light">El código para el televisor aparece aquí después de guardar.</p>'
      : `${ayudaTelevisor(editando)}
        <label for="config-sala-url">O copia el enlace completo</label>
        <input type="text" id="config-sala-url" readonly value="${escAttr(url)}" onfocus="this.select()">
        <div class="sala-cab-btns">
          <button type="button" class="btn btn-secondary btn-sm" onclick="SalaEspera.cambiarEnlace()">Generar código nuevo</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="SalaEspera.copiarConfig()">Copiar enlace</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="SalaEspera.abrirConfig()">Abrir pantalla</button></div>
        <p class="text-light">Quien tenga este código ve los nombres de los pacientes en espera. Si lo recibió alguien que no debía, genera uno nuevo.</p>`;
    if(marcada && url) void comprobarCodigo(editando);
  }
  // Un código que la pantalla no va a aceptar se avisa aquí y no delante del televisor:
  // pasa si en Supabase sigue la versión anterior del SQL, que pedía claves más largas.
  async function comprobarCodigo(cl) {
    const clave = cl.sala_espera_token;
    const { data, error } = await sb.rpc('sala_espera_publica', { p_token:clave, p_fecha:hoy() });
    if(data || (error && !sinInstalar(error)) || editando !== cl || cl.sala_espera_token !== clave) return;
    const caja = document.getElementById('config-sala-enlace');
    if(caja?.innerHTML && !caja.querySelector('.sala-sin-red')) caja.insertAdjacentHTML('afterbegin',
      '<p class="sala-sin-red" role="alert">La pantalla todavía no acepta este código: falta ejecutar la versión actual de migracion_sala_espera.sql en Supabase.</p>');
  }
  // Solo viaja si aquí se cambió la casilla: guardar otro dato desde un equipo que la
  // cargó antes no la apaga ni cambia el código. Y así, en una clínica que no la usa,
  // guardar la configuración no avisa de columnas faltantes.
  async function datosConfig(cl) {
    if(!cl || !aplica(cl)) return {};
    const marcada = document.getElementById('config-sala-activa')?.checked === true;
    if(marcada === (cl.sala_espera === true) && (!marcada || cl.sala_espera_token)) return {};
    if(!marcada) return { sala_espera:false };
    // Otro equipo pudo haberla activado ya: su código se respeta.
    const { data } = await sb.from('clinicas').select('sala_espera_token').eq('id', cl.id).maybeSingle();
    return data?.sala_espera_token ? { sala_espera:true } : { sala_espera:true, sala_espera_token:nuevaClave() };
  }
  async function cambiarEnlace() {
    const cl = editando;
    const ok = await customConfirm({ icon:'🔗', title:'Generar código nuevo', msg:'El código y el enlace actuales dejan de funcionar: hay que escribir el nuevo en cada televisor.', okText:'Generar código' });
    if(!ok || !cl) return;
    const clave = nuevaClave();
    // Con la sesión vencida la base no deja tocar la fila y no da error: se pide de vuelta para saberlo.
    const { data, error } = await sb.from('clinicas').update({ sala_espera_token:clave }).eq('id', cl.id).select('id');
    if(error || !data?.length) {
      toast('No se cambió el código: ' + (error?.message || 'tu sesión ya no es válida, vuelve a entrar') + '. El anterior sigue funcionando.', 'error');
      return;
    }
    cl.sala_espera_token = clave;
    if(currentClinica?.id === cl.id) currentClinica.sala_espera_token = clave;
    if(editando === cl) pintarConfig();
    toast('Código nuevo generado. El anterior ya no funciona.');
  }

  return { puede, activa, render, limpiar, copiar, abrir, cargarConfig, pintarConfig, datosConfig, cambiarEnlace,
    copiarConfig:() => copiar(enlace(editando)), abrirConfig:() => abrir(enlace(editando)),
    quitar,
    llego:   id => mover(id, 'llego', 'está en espera'),
    pasar:   id => mover(id, 'consulta', 'pasó a consulta'),
    regresar:id => mover(id, 'espera', 'volvió a espera') };
})();
