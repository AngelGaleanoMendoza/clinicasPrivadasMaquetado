// Aviso de versión nueva. Una pestaña que lleva horas abierta sigue usando el
// app.js con el que cargó, aunque ya se haya publicado otro: los reportes salen
// con la lógica vieja sin que nadie lo note. Cada cierto tiempo (y al volver a la
// pestaña) se compara la versión de app.js de index.html con la que está
// corriendo; si cambió, aparece un aviso para recargar.
(function () {
  const VERSION_RE = /js\/app\.js\?v=([\w.-]+)/;
  const actual = (() => {
    const s = document.querySelector('script[src*="js/app.js"]');
    const m = s && VERSION_RE.exec(s.getAttribute('src') || '');
    return m ? m[1] : null;
  })();
  if (!actual) return;

  let publicada = null;     // última versión vista en el servidor
  let ultima = 0;           // cuándo se consultó por última vez
  let descartado = null;    // versión cuyo aviso se cerró con «Después»

  async function versionPublicada() {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ctl && setTimeout(() => ctl.abort(), 4000);
    try {
      const r = await fetch('index.html?_=' + Date.now(), { cache:'no-store', signal:ctl?.signal });
      if (!r.ok) return null;
      const m = VERSION_RE.exec(await r.text());
      return m ? m[1] : null;
    } catch (_) {
      return null;          // sin conexión: no se avisa nada
    } finally {
      if (t) clearTimeout(t);
    }
  }

  function mostrarAviso() {
    if (document.getElementById('aviso-version')) return;
    const caja = document.createElement('div');
    caja.id = 'aviso-version';
    caja.className = 'aviso-version';
    caja.setAttribute('role', 'alert');
    caja.innerHTML = `
      <div class="aviso-version-txt">
        <strong>Hay una versión nueva del sistema.</strong>
        <span>Recarga para usar los cambios; los reportes que exportes antes salen con la versión anterior.</span>
      </div>
      <div class="aviso-version-btns">
        <button type="button" class="btn btn-secondary btn-sm" data-accion="despues">Después</button>
        <button type="button" class="btn btn-primary btn-sm" data-accion="recargar">Recargar ahora</button>
      </div>`;
    caja.addEventListener('click', e => {
      const accion = e.target.closest('[data-accion]')?.dataset.accion;
      if (accion === 'recargar') location.reload();
      if (accion === 'despues') { descartado = publicada; caja.remove(); }
    });
    document.body.appendChild(caja);
  }

  // Devuelve true si hay una versión nueva publicada (y muestra el aviso).
  async function verificar(forzar) {
    if (!forzar && Date.now() - ultima < 60000) return publicada != null && publicada !== actual;
    ultima = Date.now();
    const v = await versionPublicada();
    if (v) publicada = v;
    const nueva = publicada != null && publicada !== actual;
    if (nueva && (forzar || descartado !== publicada)) mostrarAviso();
    return nueva;
  }
  window.lumeaHayVersionNueva = () => verificar(true);

  setInterval(() => { if (document.visibilityState === 'visible') verificar(); }, 5 * 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') verificar(); });
  window.addEventListener('focus', () => verificar());
})();
