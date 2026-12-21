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
  var CADA_MS = 10000, PAGINA_MS = 9000, VERSION_MS = 3 * 3600000;

  var $ = function (id) { return document.getElementById(id); };
  var clave = location.hash.replace(/^#/, '');
  var datos = null, desfase = 0, pagina = 0, ultima = null, pidiendo = false, huellaLogo = null;
  var enConsulta = null, recien = {};

  function ahora() { return Date.now() + desfase; }
  function dos(n) { return (n < 10 ? '0' : '') + n; }
  function fechaLocal() { var d = new Date(); return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); }
  function hora12(h, m) { return (h % 12 || 12) + ':' + dos(m) + (h < 12 ? ' a.m.' : ' p.m.'); }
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
    var llego = Date.parse(x.llegada_at), estado = nodo('');
    estado.appendChild(nodo('est', x.consulta_at ? 'En consulta' : 'En espera'));
    var celdas = [nodo('pac', x.paciente), med, nodo('hora', h.length > 1 ? hora12(+h[0], +h[1]) : '—'),
      estado,
      // En consulta el tiempo se detiene: es lo que esperó.
      nodo('tiempo der', duracion((x.consulta_at ? Date.parse(x.consulta_at) : ahora()) - llego))];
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
    $('n-promedio').textContent = datos.promedio_seg == null ? '—' : duracion(datos.promedio_seg * 1000);

    var todos = consulta.concat(espera), cont = $('filas');
    $('vacio').hidden = todos.length > 0;
    cont.hidden = !todos.length;
    cont.innerHTML = '';
    todos.forEach(function (x) { cont.appendChild(fila(x)); });

    // En el televisor nadie puede deslizar: si no caben, las páginas se turnan.
    var paginas = 1;
    if (todos.length && !window.matchMedia('(max-width:760px)').matches) {
      var porPagina = Math.max(1, Math.floor((cont.clientHeight + 1) / cont.firstChild.offsetHeight));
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
      if (enConsulta && !enConsulta[x.id] && ahora() - Date.parse(x.consulta_at) < 60000) { recien[x.id] = Date.now() + 10000; pagina = 0; }
    });
    enConsulta = actuales;
  }

  function ponerLogo(url) {
    url = String(url || '');
    if (/^(https:|data:image\/)/i.test(url)) { $('logo').src = url; $('logo').hidden = false; }
    else { $('logo').removeAttribute('src'); $('logo').hidden = true; }
  }

  function pedir() {
    if (pidiendo) return;
    pidiendo = true;
    var ctl = window.AbortController ? new AbortController() : null;
    var limite = ctl && setTimeout(function () { ctl.abort(); }, 20000);
    fetch(SURL + '/rest/v1/rpc/sala_espera_publica', {
      method:'POST', cache:'no-store', signal:ctl ? ctl.signal : undefined,
      headers:{ apikey:SKEY, 'Content-Type':'application/json' },
      // La huella evita que el logo, que puede pesar varios MB, viaje en cada consulta.
      body:JSON.stringify({ p_token:clave, p_fecha:fechaLocal(), p_logo:huellaLogo })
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
    if (d.clinica.logo !== huellaLogo) { ponerLogo(d.clinica.logo_url); huellaLogo = d.clinica.logo; }
    $('clinica').textContent = d.clinica.nombre || '';
    document.title = 'Pacientes en espera · ' + (d.clinica.nombre || '');
    marcarLlamados(d.pacientes);
    datos = d;
    pintarReloj(); pintar();
  }

  // La pantalla pasa días encendida. Se recarga solo si se publicó otra versión:
  // recargar saca del modo de pantalla completa.
  function versiones(html) { return (html.match(/\?v=[\w.-]+/g) || []).join(); }
  var version = versiones(document.documentElement.innerHTML);
  function revisarVersion() {
    fetch('sala-espera.html', { cache:'no-store' }).then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (html) { if (html && versiones(html) && versiones(html) !== version) location.reload(); }).catch(function () {});
  }

  // Que el equipo no se apague solo mientras la pantalla está a la vista.
  function despierta() {
    if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(function () {});
  }
  var raton;
  function mover() { document.body.classList.remove('quieto'); clearTimeout(raton); raton = setTimeout(function () { document.body.classList.add('quieto'); }, 4000); }
  function alCambiarPantalla() {
    document.body.classList.toggle('completa', !!(document.fullscreenElement || document.webkitFullscreenElement));
    pintar();
  }

  $('logo').onerror = function () { this.hidden = true; };
  $('logo').onload = pintar;   // el logo puede cambiar el alto disponible para la lista
  $('pantalla').onclick = function () { var e = document.documentElement; (e.requestFullscreen || e.webkitRequestFullscreen || function () {}).call(e); };
  document.addEventListener('fullscreenchange', alCambiarPantalla);
  document.addEventListener('webkitfullscreenchange', alCambiarPantalla);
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
  setInterval(revisarVersion, VERSION_MS);
})();
