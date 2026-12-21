/* Pantalla de sala de espera (sala-espera.html).
   No inicia sesión ni carga app.js: el televisor queda a la vista de todos y no
   debe tener abierta la cuenta de nadie. Se abre con el código de la clínica, que
   solo sirve para llamar a sala_espera_publica() (migracion_sala_espera.sql).
   Sintaxis sencilla a propósito: los navegadores de televisor suelen ser viejos. */
(function () {
  // Los mismos datos públicos de conexión que js/app.js.
  var SURL = 'https://ckpskotpdkmojgaqxyht.supabase.co';
  var SKEY = 'sb_publishable_2W-uJNSJSFLMYn5NJShPKw_sRCynIka';
  var CADA_MS = 10000, PAGINA_MS = 9000, VERSION_MS = 3 * 3600000, GUARDA = 'lm_sala_clave';
  // En el teléfono se desliza con el dedo. Un televisor vertical con escala también
  // mide menos de 760 px, pero nadie lo toca: ahí se turnan las páginas. Va igual en el CSS.
  var TELEFONO = '(max-width:520px),(max-width:760px) and (orientation:landscape)';

  var $ = function (id) { return document.getElementById(id); };
  var datos = null, desfase = 0, pagina = 0, ultima = null, dia = null, pidiendo = 0;
  var huella = null, logoPuesto = null, logoDesde = 0;
  var enConsulta = null, recien = {}, andando = false;

  // ── Código de la clínica ──
  // Se acepta con guiones, espacios o minúsculas, y la letra que se confunde con un
  // número vale por él. Los enlaces largos de la primera versión valen tal cual.
  function limpiarClave(t) {
    t = String(t || '').replace(/^.*#/, '').trim();
    if (/^[0-9a-f]{48}$/.test(t)) return t;
    return t.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  }
  // La clave no se queda escrita en la barra de direcciones: el televisor la
  // enseñaría a toda la sala. Guardada, además, se abre sola al encenderlo.
  function guardarClave(c) {
    try { sessionStorage.setItem(GUARDA, c); localStorage.setItem(GUARDA, c); } catch (e) { return false; }
    return true;
  }
  function claveGuardada() {
    try { return sessionStorage.getItem(GUARDA) || localStorage.getItem(GUARDA) || ''; } catch (e) { return ''; }
  }
  var clave = limpiarClave(location.hash);
  if (!clave) clave = claveGuardada();
  else if (guardarClave(clave) && history.replaceState) history.replaceState(null, '', location.pathname);

  // El reloj del equipo puede estar mal: hora y fecha salen de la del servidor.
  function ahora() { return Date.now() + desfase; }
  function dos(n) { return (n < 10 ? '0' : '') + n; }
  function fechaLocal() { var d = new Date(ahora()); return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); }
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

  function mensaje(titulo, texto, conCodigo) {
    $('tablero').hidden = true; $('mensaje').hidden = false;
    $('msj-titulo').textContent = titulo; $('msj-texto').textContent = texto || '';
    $('f-codigo').hidden = !conCodigo;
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
    // El nombre largo va con letra más chica: nunca se corta el apellido.
    var celdas = [nodo('pac' + (String(x.paciente).length > 42 ? ' largo' : ''), x.paciente), med,
      nodo('hora', h.length > 1 ? hora12(+h[0], +h[1]) : '—'), estado,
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
    if (todos.length && !window.matchMedia(TELEFONO).matches) {
      var porPagina = Math.max(1, Math.floor((cont.clientHeight + 1) / cont.firstChild.offsetHeight));
      paginas = Math.ceil(todos.length / porPagina);
      pagina = pagina % paginas;
      Array.prototype.forEach.call(cont.children, function (f, i) { f.hidden = Math.floor(i / porPagina) !== pagina; });
    } else pagina = 0;
    $('paginas').textContent = paginas > 1 ? 'Página ' + (pagina + 1) + ' de ' + paginas : '';
  }

  // Quien acaba de pasar a consulta se resalta unos segundos y se muestra de primero.
  function marcarLlamados(lista) {
    var actuales = {}, siguen = {};
    lista.forEach(function (x) {
      if (!x.consulta_at) return;
      actuales[x.id] = true;
      if (recien[x.id]) siguen[x.id] = recien[x.id];
      if (enConsulta && !enConsulta[x.id] && ahora() - Date.parse(x.consulta_at) < 60000) { siguen[x.id] = Date.now() + 10000; pagina = 0; }
    });
    enConsulta = actuales; recien = siguen;
  }
  function hayRecien() { return Object.keys(recien).some(function (id) { return recien[id] > Date.now(); }); }

  function ponerLogo(url) {
    url = String(url || '');
    if (/^(https:|data:image\/)/i.test(url)) { $('logo').src = url; $('logo').hidden = false; }
    else { $('logo').removeAttribute('src'); $('logo').hidden = true; }
  }

  // ── Consultas ──
  // XMLHttpRequest y no fetch: trae su propio límite de tiempo. Los televisores de
  // 2018 y 2019 no pueden cancelar un fetch, y uno sin respuesta los congelaba.
  function llamar(logo, limite, listo, fallo) {
    var x = new XMLHttpRequest();
    x.open('POST', SURL + '/rest/v1/rpc/sala_espera_publica');
    x.setRequestHeader('apikey', SKEY);
    x.setRequestHeader('Content-Type', 'application/json');
    x.timeout = limite;
    x.onload = function () {
      var d;
      if (x.status === 404) return listo(null, true);
      if (x.status < 200 || x.status > 299) return fallo();
      try { d = JSON.parse(x.responseText); } catch (e) { return fallo(); }
      listo(d, false);
    };
    x.onerror = x.ontimeout = x.onabort = fallo;
    x.send(JSON.stringify({ p_token:clave, p_fecha:fechaLocal(), p_logo:logo }));
  }

  function pedir() {
    // Si el equipo se durmió a media consulta puede no llegar ningún aviso: pasado el límite se sigue.
    if (!clave || Date.now() - pidiendo < 30000) return;
    pidiendo = Date.now();
    var de = clave, pedida = fechaLocal();
    llamar(huella, 20000, function (d, falta) {
      pidiendo = 0;
      if (de === clave) recibir(d, falta, pedida);
    }, function () {
      pidiendo = 0;
      if (de === clave) sinConexion();
    });
  }

  function sinConexion() {
    // La lista de otro día no se queda a la vista: serían nombres de quienes ya no esperan.
    if (datos && dia !== fechaLocal()) datos = null;
    if (!datos) mensaje('Sin conexión', 'Se vuelve a intentar automáticamente.');
    $('aviso').className = 'falla';
    $('aviso').textContent = 'Sin conexión' + (datos ? ' · datos de las ' + hora12(ultima.getHours(), ultima.getMinutes()) : '');
  }

  function recibir(d, falta, pedida) {
    $('aviso').className = ''; $('aviso').textContent = '';
    if (falta) { datos = null; mensaje('La sala de espera todavía no está instalada', 'Falta ejecutar migracion_sala_espera.sql en la base de datos.'); return; }
    if (!d) { datos = null; mensaje('Esta pantalla no está disponible', 'El código no es correcto, cambió, o la clínica desactivó la sala de espera. El código actual está en el módulo Sala de espera del sistema.', true); return; }
    if (d.ahora) desfase = Date.parse(d.ahora) - Date.now() || 0;
    if (d.error === 'fecha') {
      // Con la hora del servidor la fecha ya sale bien: se repite la consulta una vez.
      if (fechaLocal() !== pedida) { pedir(); return; }
      datos = null; mensaje('Revisa la fecha de este equipo', 'La fecha del televisor o la computadora no coincide con la de hoy.'); return;
    }
    ultima = new Date(ahora()); dia = fechaLocal();
    $('clinica').textContent = d.clinica.nombre || '';
    document.title = 'Pacientes en espera · ' + (d.clinica.nombre || '');
    marcarLlamados(d.pacientes);
    datos = d;
    pintarReloj(); pintar();
    revisarLogo(d.clinica);
  }

  // El logo puede pesar varios MB: se pide aparte, una vez, y con tiempo de sobra.
  // Los pacientes no esperan por él.
  function revisarLogo(c) {
    huella = c.logo;
    if (c.logo_url || !c.logo) { ponerLogo(c.logo_url); logoPuesto = c.logo; return; }
    if (c.logo === logoPuesto || Date.now() - logoDesde < 240000) return;
    logoDesde = Date.now();
    var de = clave;
    llamar('pedir', 180000, function (d) {
      if (!d || !d.clinica || de !== clave) return;
      ponerLogo(d.clinica.logo_url); logoPuesto = d.clinica.logo; logoDesde = 0;
    }, function () {});
  }

  // La pantalla pasa días encendida. Se recarga solo si se publicó otra versión:
  // recargar saca del modo de pantalla completa.
  function versiones(html) { return (html.match(/\?v=[\w.-]+/g) || []).join(); }
  var version = versiones(document.documentElement.innerHTML);
  function revisarVersion() {
    var x = new XMLHttpRequest();
    x.open('GET', location.pathname + '?_=' + Date.now());
    x.timeout = 30000;
    x.onload = function () { var v = x.status === 200 ? versiones(x.responseText) : ''; if (v && v !== version) location.reload(); };
    x.send();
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

  function empezar() {
    pidiendo = 0; pedir();
    if (andando) return;
    andando = true;
    despierta();
    setInterval(pedir, CADA_MS);
    // Mientras se resalta a quien pasa a consulta no se cambia de página.
    setInterval(function () { if (!hayRecien()) pagina++; pintar(); }, PAGINA_MS);
    setInterval(revisarVersion, VERSION_MS);
  }

  $('logo').onerror = function () { this.hidden = true; };
  $('logo').onload = pintar;   // el logo puede cambiar el alto disponible para la lista
  $('pantalla').onclick = function () {
    var e = document.documentElement, p = (e.requestFullscreen || e.webkitRequestFullscreen || function () {}).call(e);
    if (p && p.catch) p.catch(function () {});
  };
  $('f-codigo').onsubmit = function (ev) {
    ev.preventDefault();
    var c = limpiarClave($('codigo').value);
    if (c.length < 12) { $('codigo-error').textContent = 'El código tiene 12 letras y números.'; $('codigo').focus(); return; }
    $('codigo-error').textContent = '';
    clave = c; guardarClave(c);
    datos = null; huella = logoPuesto = null; logoDesde = 0; enConsulta = null; recien = {};
    mensaje('Cargando…');
    empezar();
  };
  document.addEventListener('fullscreenchange', alCambiarPantalla);
  document.addEventListener('webkitfullscreenchange', alCambiarPantalla);
  document.addEventListener('mousemove', mover);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { despierta(); pedir(); } });
  window.addEventListener('resize', pintar);
  window.addEventListener('hashchange', function () { if (location.hash.length > 1) location.reload(); });

  pintarReloj();
  setInterval(pintarReloj, 5000);
  if (clave) empezar();
  else mensaje('Pantalla de sala de espera', 'Escribe el código que aparece en el módulo Sala de espera del sistema. Solo hace falta la primera vez.', true);
})();
