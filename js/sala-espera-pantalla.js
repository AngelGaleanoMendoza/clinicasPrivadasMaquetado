/* Pantalla de sala de espera (sala-espera.html).
   No inicia sesión ni carga app.js: el televisor queda a la vista de todos y no
   debe tener abierta la cuenta de nadie. La clave de la clínica viaja después del
   «#», que el navegador no manda al servidor, y solo sirve para llamar a
   sala_espera_publica() (migracion_sala_espera.sql).
   Sintaxis sencilla a propósito: los navegadores de televisor suelen ser viejos. */
(function () {
  // Los mismos datos públicos de conexión que js/app.js.
  var SURL = 'https://ckpskotpdkmojgaqxyht.supabase.co';
  var SKEY = 'sb_publishable_2W-uJNSJSFLMYn5NJShPKw_sRCynIka';
  var CADA_MS = 10000, PAGINA_MS = 9000, RECARGA_MS = 3 * 3600000;

  var $ = function (id) { return document.getElementById(id); };
  var clave = decodeURIComponent(location.hash.replace(/^#/, ''));
  var datos = null, desfase = 0, pagina = 0, ultima = null, pidiendo = false;
  var enConsulta = null, recien = {}, inicio = Date.now();

  function ahora() { return Date.now() + desfase; }
  function dos(n) { return (n < 10 ? '0' : '') + n; }
  function fechaLocal() { var d = new Date(); return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); }
  function hora12(h, m) { return (h % 12 || 12) + ':' + dos(m) + (h < 12 ? ' a. m.' : ' p. m.'); }
  function duracion(ms) {
    var min = Math.max(0, Math.floor(ms / 60000));
    if (min < 1) return '< 1 min';
    return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + dos(min % 60) + ' min';
  }
  function nodo(clase, texto, etiqueta) {
    var n = document.createElement(etiqueta || 'span');
    if (clase) n.className = clase;
    if (texto != null) n.textContent = texto;   // siempre como texto: son datos de personas
    return n;
  }

  function mensaje(titulo, texto) {
    $('tablero').hidden = true; $('mensaje').hidden = false;
    $('msj-titulo').textContent = titulo; $('msj-texto').textContent = texto || '';
    $('paginas').textContent = '';
  }

  function pintarReloj() {
    var d = new Date(ahora());
    $('reloj').textContent = hora12(d.getHours(), d.getMinutes());
    $('fecha').textContent = d.toLocaleDateString('es', { weekday:'long', day:'numeric', month:'long' });
  }

  function fila(x) {
    var f = nodo('fila' + (x.consulta_at ? ' en-consulta' : '') + (recien[x.id] > Date.now() ? ' recien' : ''), null, 'div');
    f.setAttribute('role', 'row');
    var med = nodo('med');
    med.appendChild(nodo('', x.medico || 'Médico por asignar', 'b'));
    if (x.especialidad) med.appendChild(nodo('', x.especialidad));
    var h = String(x.hora || '').split(':');
    var llego = Date.parse(x.llegada_at);
    var celdas = [nodo('pac', x.paciente), med, nodo('hora', h.length > 1 ? hora12(+h[0], +h[1]).replace(/ ([ap])\. m\./, ' $1.m.') : '—'),
      nodo('est', x.consulta_at ? 'En consulta' : 'En espera'),
      // En consulta el tiempo se detiene: es lo que esperó.
      nodo('tiempo der', x.consulta_at ? duracion(Date.parse(x.consulta_at) - llego) : duracion(ahora() - llego))];
    celdas.forEach(function (c) { c.setAttribute('role', 'cell'); f.appendChild(c); });
    return f;
  }

  function pintar() {
    if (!datos) return;
    $('mensaje').hidden = true; $('tablero').hidden = false;
    var espera = datos.pacientes.filter(function (x) { return !x.consulta_at; });
    var consulta = datos.pacientes.filter(function (x) { return x.consulta_at; })
      .sort(function (a, b) { return Date.parse(b.consulta_at) - Date.parse(a.consulta_at); });
    $('n-espera').textContent = espera.length;
    $('n-consulta').textContent = consulta.length;
    $('n-atendidos').textContent = datos.atendidos || 0;
    $('n-promedio').textContent = datos.promedio_seg == null ? '—' : Math.max(1, Math.round(datos.promedio_seg / 60)) + ' min';

    var todos = consulta.concat(espera), cont = $('filas');
    $('vacio').hidden = todos.length > 0;
    cont.hidden = !todos.length;
    cont.innerHTML = '';
    todos.forEach(function (x) { cont.appendChild(fila(x)); });

    // En el televisor nadie puede deslizar: si no caben, las páginas se turnan.
    var paginas = 1;
    if (todos.length && !window.matchMedia('(max-width:760px)').matches) {
      var porPagina = Math.max(1, Math.floor(cont.clientHeight / cont.firstChild.offsetHeight));
      paginas = Math.ceil(todos.length / porPagina);
      pagina = pagina % paginas;
      Array.prototype.forEach.call(cont.children, function (f, i) { f.hidden = Math.floor(i / porPagina) !== pagina; });
    } else pagina = 0;
    $('paginas').textContent = paginas > 1 ? 'Página ' + (pagina + 1) + ' de ' + paginas : '';
  }

  // Quien acaba de pasar a consulta se resalta unos segundos y se muestra de primero.
  function marcarLlamados(lista) {
    var actuales = {};
    lista.forEach(function (x) {
      if (!x.consulta_at) return;
      actuales[x.id] = true;
      if (enConsulta && !enConsulta[x.id]) { recien[x.id] = Date.now() + 10000; pagina = 0; }
    });
    enConsulta = actuales;
  }

  function pedir() {
    if (pidiendo) return;
    pidiendo = true;
    var ctl = window.AbortController ? new AbortController() : null;
    var limite = ctl && setTimeout(function () { ctl.abort(); }, 9000);
    fetch(SURL + '/rest/v1/rpc/sala_espera_publica', {
      method:'POST', cache:'no-store', signal:ctl ? ctl.signal : undefined,
      headers:{ apikey:SKEY, 'Content-Type':'application/json' },
      body:JSON.stringify({ p_token:clave, p_fecha:fechaLocal() })
    }).then(function (r) {
      if (r.status === 404) { datos = null; mensaje('La sala de espera todavía no está instalada', 'Falta ejecutar migracion_sala_espera.sql en la base de datos.'); return; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json().then(recibir);
    }).catch(function () {
      if (!datos) mensaje('Sin conexión', 'Se vuelve a intentar automáticamente.');
      $('aviso').className = 'falla';
      $('aviso').textContent = 'Sin conexión' + (ultima ? ' · datos de las ' + hora12(ultima.getHours(), ultima.getMinutes()) : '');
    }).then(function () { if (limite) clearTimeout(limite); pidiendo = false; });
  }

  function recibir(d) {
    $('aviso').className = ''; $('aviso').textContent = '';
    if (!d) { datos = null; mensaje('Esta pantalla no está disponible', 'El enlace cambió o la clínica desactivó la sala de espera. Pide el enlace actual en recepción.'); return; }
    if (d.error === 'fecha') { datos = null; mensaje('Revisa la fecha de este equipo', 'La fecha del televisor o la computadora no coincide con la de hoy.'); return; }
    desfase = Date.parse(d.ahora) - Date.now() || 0;
    ultima = new Date(ahora());
    var logo = String(d.clinica.logo_url || '');
    if (/^(https:|data:image\/)/i.test(logo)) { if ($('logo').getAttribute('src') !== logo) $('logo').src = logo; $('logo').hidden = false; }
    else $('logo').hidden = true;
    $('clinica').textContent = d.clinica.nombre || '';
    document.title = 'Pacientes en espera · ' + (d.clinica.nombre || '');
    marcarLlamados(d.pacientes);
    datos = d;
    pintarReloj(); pintar();
    // La pantalla pasa días encendida: se recarga sola para tomar versiones nuevas.
    if (Date.now() - inicio > RECARGA_MS) location.reload();
  }

  // Que el equipo no se apague solo mientras la pantalla está a la vista.
  function despierta() {
    if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(function () {});
  }
  var raton;
  function mover() { document.body.classList.remove('quieto'); clearTimeout(raton); raton = setTimeout(function () { document.body.classList.add('quieto'); }, 4000); }

  $('logo').onerror = function () { this.hidden = true; };
  $('pantalla').onclick = function () { var e = document.documentElement; (e.requestFullscreen || e.webkitRequestFullscreen || function () {}).call(e); };
  document.addEventListener('fullscreenchange', function () { document.body.classList.toggle('completa', !!document.fullscreenElement); pintar(); });
  document.addEventListener('mousemove', mover);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { despierta(); if (clave) pedir(); } });
  window.addEventListener('resize', pintar);
  window.addEventListener('hashchange', function () { location.reload(); });

  pintarReloj();
  setInterval(pintarReloj, 5000);
  if (!clave) { mensaje('Falta el enlace de la clínica', 'Abre esta pantalla con el botón «Abrir pantalla» del módulo Sala de espera.'); return; }
  despierta();
  pedir();
  setInterval(pedir, CADA_MS);
  setInterval(function () { pagina++; pintar(); }, PAGINA_MS);
})();
