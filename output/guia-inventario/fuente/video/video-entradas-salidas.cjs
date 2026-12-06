// Video con motion del proceso de inventario: la app real (con datos de
// ejemplo) dentro de un escenario animado, cuadro a cuadro, codificado con ffmpeg.
// Uso: node video.cjs <raíz del repo> <salida.mp4>
//   SOLO=compra,venta  → solo esos capítulos (para revisar)
//   CUADROS=<carpeta>  → además guarda un cuadro de muestra cada 2 s
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const path = require('path');
const fs = require('fs');
const {spawn} = require('child_process');

const raiz = process.argv[2], salida = process.argv[3];
const aqui = __dirname;
const FPS = 30;
const SOLO = ['intro','compra','cajas','salida','final'];
const CUADROS = process.env.CUADROS || '';
const origen = 'http://lumea.test';

// Los mismos datos de ejemplo que las capturas de la guía.
const fuenteCapturas = fs.readFileSync(path.join(raiz, 'output/guia-inventario/fuente/capturar.cjs'), 'utf8');
const iniDatos = fuenteCapturas.indexOf('function datosEjemplo()');
const datosEjemplo = new Function(fuenteCapturas.slice(iniDatos, fuenteCapturas.indexOf('\n}\n', iniDatos) + 2) + '; return datosEjemplo;')();

// ── Animación: estado del escenario y transiciones calculadas en cada cuadro ──
const S = { cursor:{x:600, y:360, o:0}, onda:{x:0, y:0, s:0.3, o:0}, foco:{x:0, y:0, w:0, h:0, o:0},
  rotulo:{o:0, dy:14}, aviso:{o:0, dy:-12}, escena:{nombre:'intro', t:0, o:1, f0:0}, cam:{s:1, x:576, y:324} };
const suave = p => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
const salidaRapida = p => 1 - Math.pow(1 - p, 3);
const lineal = p => p;
let activos = [], nCuadro = 0, page, app, ff;

function anim(obj, clave, hacia, segs, ease = suave) {
  activos = activos.filter(a => !(a.obj === obj && a.clave === clave));
  activos.push({obj, clave, desde:obj[clave], hacia, f0:nCuadro, dur:Math.max(1, Math.round(segs * FPS)), ease});
}
function avanzar() {
  for(const a of activos) { const p = Math.min(1, (nCuadro - a.f0 + 1) / a.dur); a.obj[a.clave] = a.desde + (a.hacia - a.desde) * a.ease(p); }
  activos = activos.filter(a => nCuadro - a.f0 + 1 < a.dur);
  if(S.escena.nombre) S.escena.t = (nCuadro - S.escena.f0) / FPS;
}
// El resaltado sigue a su elemento en cada cuadro (si la página se desplaza o la
// fila cambia de alto), salvo mientras viaja de un elemento a otro.
let focoSel = null, focoMargen = 0;
async function seguirFoco() {
  if(!focoSel) return;
  if(activos.some(a => a.obj === S.foco && a.clave !== 'o')) return;
  if(S.foco.o < 0.01 && !activos.some(a => a.obj === S.foco)) { focoSel = null; return; }
  try {
    const r = await rect(focoSel);
    Object.assign(S.foco, {x:r.x - focoMargen, y:r.y - focoMargen, w:r.w + 2 * focoMargen, h:r.h + 2 * focoMargen});
  } catch(e) { focoSel = null; anim(S.foco, 'o', 0, 0.2); }
}
async function cuadro() {
  avanzar();
  await seguirFoco();
  await page.evaluate(s => pintar(s), S);
  const buf = await page.screenshot({type:'jpeg', quality:92});
  if(CUADROS && nCuadro % (FPS * 2) === 0) fs.writeFileSync(path.join(CUADROS, `c${String(nCuadro).padStart(5, '0')}.jpg`), buf);
  if(!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  nCuadro++;
}
async function esperar(segs, cada) {
  const n = Math.round(segs * FPS);
  for(let i = 0; i < n; i++) { if(cada) await cada(i / FPS); await cuadro(); }
}

// ── Acciones sobre la app ──
const enApp = (codigo, arg) => app.evaluate(codigo, arg);
// Rectángulo de un elemento (o la unión de varios) en coordenadas de la app.
async function rect(sel) {
  return app.evaluate(sels => {
    let u = null;
    for(const s of sels) {
      const e = document.querySelector(s);
      if(!e) continue;
      const b = e.getBoundingClientRect();
      u = u ? {l:Math.min(u.l, b.left), t:Math.min(u.t, b.top), r:Math.max(u.r, b.right), b:Math.max(u.b, b.bottom)} : {l:b.left, t:b.top, r:b.right, b:b.bottom};
    }
    if(!u) throw new Error('No existe: ' + sels.join(', '));
    return {x:u.l, y:u.t, w:u.r - u.l, h:u.b - u.t};
  }, Array.isArray(sel) ? sel : [sel]);
}
// Desplaza (suave) el contenedor que corresponda para que se vea el elemento.
async function desplazar(sel, segs = 0.6, bloque = 'center') {
  const info = await app.$eval(Array.isArray(sel) ? sel[0] : sel, (e, bloque) => {
    let c = e.parentElement;
    while(c && c !== document.body) { const st = getComputedStyle(c); if(/(auto|scroll)/.test(st.overflowY) && c.scrollHeight > c.clientHeight + 2) break; c = c.parentElement; }
    const doc = !c || c === document.body;
    if(doc) c = document.scrollingElement;
    const r = e.getBoundingClientRect(), cr = doc ? {top:70, height:innerHeight - 70} : c.getBoundingClientRect();
    let destino = c.scrollTop + (r.top - cr.top) - (bloque === 'center' ? Math.max(10, (cr.height - r.height) / 2) : 16);
    destino = Math.max(0, Math.min(c.scrollHeight - c.clientHeight, destino));
    window.__desplazable = c;
    return {desde:c.scrollTop, destino};
  }, bloque);
  if(Math.abs(info.destino - info.desde) < 4) return;
  const n = Math.max(1, Math.round(segs * FPS));
  for(let i = 1; i <= n; i++) {
    await app.evaluate(v => { window.__desplazable.scrollTop = v; }, info.desde + (info.destino - info.desde) * suave(i / n));
    await cuadro();
  }
}
// Cámara: acerca la ventana. Si el elemento está en una ventana emergente, se
// centra en ella a lo ancho para no cortar sus textos por los lados.
let zoomDestino = 1;
function centroCamara() {
  const W = 1152, H = 676, k = S.cam.s;
  let tx = W / 2 - k * S.cam.x, ty = H / 2 - k * (28 + S.cam.y);
  tx = Math.min(0, Math.max(W - k * W, tx)); ty = Math.min(0, Math.max(H - k * H, ty));
  return {x:(W / 2 - tx) / k, y:(H / 2 - ty) / k - 28};
}
async function camara(escala, sel = null, segs = 0.8) {
  zoomDestino = escala;
  if(sel) {
    const r = await rect(sel);
    const modal = await app.evaluate(s => { const m = document.querySelector(s)?.closest('.modal'); if(!m) return null; const b = m.getBoundingClientRect(); return b.left + b.width / 2; }, Array.isArray(sel) ? sel[0] : sel);
    anim(S.cam, 'x', modal ?? r.x + r.w / 2, segs); anim(S.cam, 'y', r.y + r.h / 2, segs);
  } else if(escala === 1) { anim(S.cam, 'x', 576, segs); anim(S.cam, 'y', 324, segs); }
  anim(S.cam, 's', escala, segs);
}
async function mover(sel, segs = 0.65, fx = 0.5, fy = 0.5) {
  const r = await rect(sel);
  const x = r.x + r.w * fx, y = r.y + r.h * fy;
  if(S.cursor.o < 1) anim(S.cursor, 'o', 1, 0.25);
  anim(S.cursor, 'x', x, segs); anim(S.cursor, 'y', y, segs);
  // Zona muerta: la cámara solo se mueve si el punto se acerca al borde de lo visible.
  if(zoomDestino > 1.02) {
    const c = centroCamara(), mx = 1152 / (2 * zoomDestino), my = 648 / (2 * zoomDestino);
    if(Math.abs(x - c.x) > mx * 0.72) anim(S.cam, 'x', x, segs * 1.15);
    if(Math.abs(y - c.y) > my * 0.6) anim(S.cam, 'y', y, segs * 1.15);
  }
  await esperar(segs);
  return {x, y};
}
async function clic(sel, accion, opciones = {}) {
  const p = await mover(sel, opciones.segs ?? 0.65, opciones.fx ?? 0.5, opciones.fy ?? 0.5);
  await esperar(0.12);
  Object.assign(S.onda, {x:p.x, y:p.y, s:0.3, o:0.95});
  anim(S.onda, 's', 1.7, 0.45, salidaRapida); anim(S.onda, 'o', 0, 0.45, lineal);
  await esperar(0.22);
  if(accion) await accion();
  await esperar(opciones.despues ?? 0.4);
}
async function escribir(sel, texto, cps = 16) {
  await app.$eval(sel, e => { e.focus({preventScroll:true}); e.value = ''; e.dispatchEvent(new Event('input', {bubbles:true})); });
  let hechos = 0, acumulado = 0;
  while(hechos < texto.length) {
    acumulado += cps / FPS;
    const n = Math.min(texto.length, Math.floor(acumulado));
    if(n > hechos) {
      hechos = n;
      await app.$eval(sel, (e, v) => {
        e.value = v; e.dispatchEvent(new Event('input', {bubbles:true}));
        try { e.setSelectionRange(v.length, v.length); } catch(_) {}
        e.scrollLeft = e.scrollWidth;
      }, texto.slice(0, n));
    }
    await cuadro();
  }
}
async function elegir(sel, valor, despues) {
  await clic(sel, () => app.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('change', {bubbles:true})); }, valor), {despues:0.1});
  if(despues) await enApp(despues);
  await esperar(0.3);
}
async function enfocar(sel, segs = 0.45, margen = 0) {
  const r = await rect(sel);
  const d = {x:r.x - margen, y:r.y - margen, w:r.w + 2 * margen, h:r.h + 2 * margen};
  // Con zoom, la cámara se centra en lo resaltado y se aleja lo justo para que quepa.
  if(zoomDestino > 1.02) {
    const cabe = Math.min(1152 * 0.92 / d.w, 648 * 0.86 / d.h);
    if(cabe < zoomDestino) { zoomDestino = Math.max(1, cabe); anim(S.cam, 's', zoomDestino, segs + 0.2); }
    anim(S.cam, 'x', d.x + d.w / 2, segs + 0.2); anim(S.cam, 'y', d.y + d.h / 2, segs + 0.2);
  }
  if(S.foco.o < 0.05) { Object.assign(S.foco, d); anim(S.foco, 'o', 1, segs); }
  else for(const k of ['x', 'y', 'w', 'h']) anim(S.foco, k, d[k], segs);
  focoSel = sel; focoMargen = margen;
}
const soltarFoco = (segs = 0.3) => anim(S.foco, 'o', 0, segs);
const ocultarCursor = (segs = 0.3) => anim(S.cursor, 'o', 0, segs);
async function rotulo(num, cap, txt) {
  if(S.rotulo.o > 0.05) { anim(S.rotulo, 'o', 0, 0.2); await esperar(0.2); }
  await page.evaluate(([a, b, c]) => rotular(a, b, c), [num, cap, txt]);
  S.rotulo.dy = 14; anim(S.rotulo, 'o', 1, 0.35); anim(S.rotulo, 'dy', 0, 0.4, salidaRapida);
}
async function aviso(txt, segs = 2.2, ambar = false) {
  await page.evaluate(([t, a]) => avisar(t, a), [txt, ambar]);
  S.aviso.dy = -12; anim(S.aviso, 'o', 1, 0.3); anim(S.aviso, 'dy', 0, 0.35, salidaRapida);
  await esperar(segs);
  anim(S.aviso, 'o', 0, 0.3);
}
async function escena(nombre, segs, salidaSegs = 0.5) {
  Object.assign(S.escena, {nombre, f0:nCuadro, t:0});
  if(S.escena.o < 0.99) anim(S.escena, 'o', 1, 0.5);
  await esperar(segs);
  if(salidaSegs) { anim(S.escena, 'o', 0, salidaSegs); await esperar(salidaSegs); S.escena.nombre = ''; }
}
const capitulo = n => page.evaluate(n => capitulos(n), n);
const cerrarModales = () => enApp(() => document.querySelectorAll('.modal-overlay.open').forEach(m => { m.classList.remove('open'); m.style.zIndex = ''; }));

// ── Capítulos ──
const CAPITULOS = {
  async intro() {
    await escena('intro', 4.6, 0.5);
  },
  async recorrido() {
    await capitulo(1);
    await escena('recorrido', 11.5);
  },
  async revision() {
    await capitulo(2);
    await enApp(() => { try { localStorage.removeItem(_lumiDiaClave()); } catch(e) {} navigate('dashboard'); window.scrollTo(0, 0); });
    await esperar(0.2);
    await rotulo('Paso 1', 'Revisión del día', 'Cada mañana, Lumi te muestra en el Dashboard <em>lo que pide atención hoy</em>.');
    await esperar(0.5);
    await enfocar('#lumi-dia .lumi-dia-veo', 0.5, 4);
    await esperar(3.2);
    await rotulo('Paso 1', 'Revisión del día', '¿El inventario está al día? Si falta registrar algo, responde <em>«No»</em>.');
    await camara(1.35, '#lumi-dia [data-pregunta="alDia"]');
    await enfocar('#lumi-dia [data-pregunta="alDia"]', 0.5, 2);
    await esperar(1.2);
    await clic('#lumi-dia [data-pregunta="alDia"] .lumi-dia-op:nth-child(2)', () => enApp(() => responderLumiDia('alDia', 'no')));
    await rotulo('Paso 1', 'Revisión del día', 'Lumi te dice <em>qué registrar</em> y te lleva al formulario con un toque.');
    await desplazar('#lumi-dia [data-pregunta="alDia"] .lumi-dia-guia', 0.6);
    await enfocar('#lumi-dia [data-pregunta="alDia"] .lumi-dia-guia', 0.5, 4);
    await esperar(3.4);
    soltarFoco();
    await rotulo('Paso 1', 'Revisión del día', 'Cuando lo registres, pulsa <em>«✔ Ya quedó al día»</em>.');
    await clic('#lumi-dia [data-pregunta="alDia"] .lumi-dia-guia .btn-primary', () => enApp(() => responderLumiDia('alDia', 'corregido')), {despues:0.8});
    await rotulo('Paso 1', 'Revisión del día', '¿Llegó mercadería? Si no llegó nada, <em>«No, hoy no»</em>.');
    await desplazar('#lumi-dia', 0.5, 'start');
    await enfocar('#lumi-dia [data-pregunta="ingresos"]', 0.5, 2);
    await esperar(1.6);
    await clic('#lumi-dia [data-pregunta="ingresos"] .lumi-dia-op:nth-child(2)', () => enApp(() => responderLumiDia('ingresos', 'no')));
    soltarFoco();
    await camara(1, null, 0.6);
    await esperar(0.5);
    await enfocar('#lumi-dia', 0.5, 2);
    await aviso('✦ Revisión del día lista. Mañana Lumi vuelve a preguntar.', 2.6);
    soltarFoco(); ocultarCursor();
    await esperar(0.4);
  },
  async producto() {
    await capitulo(3);
    await enApp(() => { invTab = 'productos'; navigate('inventario'); window.scrollTo(0, 0); });
    await esperar(0.2);
    await rotulo('Paso 2', 'Crear un producto', 'En <em>Inventario › + Producto</em> se da de alta lo que vendes.');
    await enfocar('button[onclick="openModalProducto()"]', 0.4, 4);
    await esperar(0.8);
    soltarFoco(0.15);
    await clic('button[onclick="openModalProducto()"]', () => enApp(() => openModalProducto()));
    await camara(1.45, '#prod-nombre');
    await escribir('#prod-nombre', 'Mascarilla quirúrgica 3 pliegues (caja x50)', 22);
    await enApp(() => { const s = document.getElementById('prod-sug'); if(s) s.style.display = 'none'; });
    await esperar(1);
    await elegir('#prod-categoria', 'material');
    await elegir('#prod-unidad', 'caja');
    await rotulo('Paso 2', 'Crear un producto', '<em>Stock mínimo:</em> desde ese número el producto se marca «Stock bajo».');
    await enfocar('.form-group:has(> #prod-stock-min)', 0.4, 4);
    await clic('#prod-stock-min', null, {despues:0.1});
    await escribir('#prod-stock-min', '15', 8);
    await esperar(1.8);
    await rotulo('Paso 2', 'Crear un producto', 'Costo y precio <em>sin IVA</em>: el sistema calcula tu margen.');
    await enfocar(['.form-group:has(> #prod-costo)', '.form-group:has(> #prod-precio)'], 0.4, 4);
    await clic('#prod-costo', null, {despues:0.1});
    await escribir('#prod-costo', '95', 8);
    await clic('#prod-precio', null, {despues:0.1});
    await escribir('#prod-precio', '140', 8);
    await desplazar('#prod-margen', 0.4);
    await enfocar('#prod-margen', 0.4, 4);
    await esperar(2);
    await rotulo('Paso 2', 'Crear un producto', 'Pon la <em>fecha de vencimiento</em> y cuántos meses antes quieres el aviso.');
    await desplazar('#prod-vencimiento', 0.5);
    await enfocar('#prod-vencimiento-wrap', 0.4, 4);
    await clic('#prod-vencimiento', () => enApp(() => { const v = document.getElementById('prod-vencimiento'); v.value = '2027-09-30'; _onProdVencChange(); }), {despues:0.3});
    await enfocar(['#prod-vencimiento-wrap', '#prod-alerta-wrap'], 0.4, 4);
    await clic('#prod-alerta-meses', null, {despues:0.1});
    await escribir('#prod-alerta-meses', '3', 8);
    await enApp(() => _onProdVencChange());
    await esperar(2.2);
    soltarFoco();
    await rotulo('Paso 2', 'Crear un producto', 'Pulsa <em>💾 Guardar</em>. Su stock entra después, con la compra o la carga inicial.');
    await desplazar('#modal-producto .modal-footer .btn-primary', 0.4);
    await clic('#modal-producto .modal-footer .btn-primary', async () => {
      await enApp(() => {
        closeModal('modal-producto');
        C.inv.push(fromInv({id:9, nombre:'Mascarilla quirúrgica 3 pliegues (caja x50)', sku:'MAS-3P', categoria:'material', unidad:'caja', stock_actual:0, stock_minimo:15,
          costo_unitario:95, precio_unitario:140, fecha_vencimiento:'2027-09-30', alerta_meses_antes:3}));
        renderInventario();
        const b = document.getElementById('inv-search'); b.value = 'mascarilla'; filterInventario('mascarilla');
      });
    });
    await camara(1, null, 0.6);
    await desplazar('#inv-panel-productos .inv-item', 0.5);
    await enfocar('#inv-panel-productos .inv-item', 0.4, 4);
    await aviso('✅ Producto guardado: aparece en la lista con «Sin stock · 0».', 2.6);
    soltarFoco();
    await enApp(() => { const b = document.getElementById('inv-search'); b.value = ''; filterInventario(''); window.scrollTo(0, 0); });
    ocultarCursor();
    await esperar(0.3);
  },
  async compra() {
    await capitulo(1);
    await enApp(async () => { invTab = 'productos'; await navigate('inventario'); window.scrollTo(0, 0); });
    await rotulo('Paso 1', 'Registrar una compra', 'Toda factura de proveedor entra como <em>🛒 Compra</em>, nunca como entrada manual.');
    await enfocar('button[onclick="abrirNuevaCompra()"]', 0.4, 4);
    await esperar(1.2);
    soltarFoco(0.15);
    await clic('button[onclick="abrirNuevaCompra()"]', () => enApp(() => abrirNuevaCompra()));
    await camara(1.4, '#compra-proveedor');
    await elegir('#compra-proveedor', '8');
    await rotulo('Paso 1', 'Registrar una compra', 'Fecha y <em>número de factura</em> tal como vienen en el papel.');
    await enfocar(['.form-group:has(> #compra-fecha)', '.form-group:has(> #compra-numero)'], 0.4, 4);
    await clic('#compra-numero', null, {despues:0.1});
    await escribir('#compra-numero', 'IP-347', 10);
    await esperar(1);
    soltarFoco();
    await rotulo('Paso 1', 'Registrar una compra', '<em>Al crédito:</em> queda en «Por pagar» con su fecha de vencimiento.');
    await elegir('#compra-condicion', 'credito', () => _ajustarCondicionCompra());
    await enfocar(['.form-group:has(> #compra-condicion)', '.form-group:has(> #compra-vencimiento)'], 0.4, 4);
    await esperar(1.6);
    soltarFoco();
    await rotulo('Paso 1', 'Registrar una compra', 'Busca el producto escribiendo <em>parte del nombre o del código</em>.');
    await desplazar('#compra-lineas', 0.5);
    await clic('#compra-lineas .compra-linea:first-child .prod-buscador-campo', null, {despues:0.1});
    await escribir('#compra-lineas .compra-linea:first-child .prod-buscador-campo', 'gu', 6);
    const linea = await enApp(() => _lineasCompra[0].id);
    await enfocar(['#compra-lineas .compra-linea:first-child .prod-buscador-campo', `#compra-buscador-lista-${linea}`], 0.4, 4);
    await esperar(1.4);
    soltarFoco(0.15);
    await clic(`#compra-buscador-lista-${linea} .prod-buscador-op[data-id="2"]`, () => enApp(id => _elegirProductoBuscador('compra', id, 2), linea));
    await rotulo('Paso 1', 'Registrar una compra', 'Escribe el <em>lote</em> de la caja, la cantidad y el costo sin IVA.');
    await clic('#compra-lineas .compra-linea:first-child .compra-campo-lote input', null, {despues:0.1});
    await escribir('#compra-lineas .compra-linea:first-child .compra-campo-lote input', 'L-2612', 10);
    await clic(`#compra-lineas [data-cantidad="${linea}"]`, null, {despues:0.1});
    await escribir(`#compra-lineas [data-cantidad="${linea}"]`, '10', 8);
    await clic('#compra-lineas .compra-linea:first-child input[placeholder="0.00"]', null, {despues:0.1});
    await escribir('#compra-lineas .compra-linea:first-child input[placeholder="0.00"]', '182', 8);
    if(await app.$('#compra-lineas .compra-linea:first-child .compra-linea-iva select'))
      await elegir('#compra-lineas .compra-linea:first-child .compra-linea-iva select', 'gravado');
    await enfocar('#compra-lineas .compra-linea:first-child', 0.4, 4);
    await rotulo('Paso 1', 'Registrar una compra', 'Debajo ves <em>a cuánto lo vendes y tu margen</em> con ese costo.');
    await esperar(2.2);
    soltarFoco();
    await rotulo('Paso 1', 'Registrar una compra', 'Compara el resumen con la factura y pulsa <em>Registrar compra</em>.');
    await desplazar('#modal-compra .compra-totales', 0.6);
    await enfocar('#modal-compra .compra-totales', 0.4, 4);
    await esperar(2.2);
    soltarFoco();
    await clic('#btn-guardar-compra', () => enApp(() => {
      closeModal('modal-compra');
      const g = C.inv.find(x => x.id === 2);
      // Costo promedio ponderado, como al guardar una compra de verdad.
      g.costo = Math.round((g.stock * g.costo + 10 * 182) / (g.stock + 10) * 100) / 100;
      g.stock += 10;
      C.lotes.push(fromLote({id:15, inventario_id:2, proveedor_id:8, compra_id:47, lote:'L-2612', fecha_ingreso:hoy(), cantidad_inicial:10, cantidad_disponible:10, costo_unitario:182}));
      C.mov.push(fromMov({id:60, inventario_id:2, tipo:'entrada', cantidad:10, motivo:'Compra a Insumos del Pacífico · Fact. IP-347', fecha:hoy()}));
      invTab = 'productos'; renderInventario(); window.scrollTo(0, 0);
    }), {despues:0.3});
    await camara(1, null, 0.6);
    await desplazar('button[onclick="openModalEntrada(2)"]', 0.5);
    await enfocar('.inv-item:has(button[onclick="openModalEntrada(2)"])', 0.4, 4);
    await aviso('🛒 Compra registrada: Guantes pasó de 6 a 16 cajas, con el lote L-2612, y quedó en «Por pagar».', 3);
    soltarFoco();
    ocultarCursor();
  },
  async cajas() {
    await capitulo(2);
    await rotulo('Paso 2', 'Agregar cajas a un producto', '«Hay 16, súmale 3»: botón verde <em>📥</em> del producto.');
    await desplazar('button[onclick="openModalEntrada(2)"]', 0.5);
    await camara(1.5, 'button[onclick="openModalEntrada(2)"]');
    await enfocar('button[onclick="openModalEntrada(2)"]', 0.4, 3);
    await esperar(1.2);
    soltarFoco(0.15);
    await clic('button[onclick="openModalEntrada(2)"]', () => enApp(() => { openModalEntrada(2); const b = document.getElementById('mov-search'); b.value = 'guantes'; filtrarInventarioMov('guantes'); }));
    await camara(1.35, '#mov-qty-2', 0.6);
    await rotulo('Paso 2', 'Agregar cajas a un producto', 'Escribe <em>solo lo que entra</em>, no el total: aquí, 3.');
    await enfocar('#mov-lbl-2', 0.4, 4);
    await clic('#mov-qty-2', null, {despues:0.1});
    await escribir('#mov-qty-2', '3', 6);
    await enApp(() => { _movItems[2] = 3; _actualizarConteoMov(); });
    await esperar(1.6);
    await rotulo('Paso 2', 'Agregar cajas a un producto', 'El <em>motivo</em> es la observación: queda guardada en el kardex.');
    await enfocar('#mov-motivo', 0.4, 4);
    await clic('#mov-motivo', null, {despues:0.1});
    await escribir('#mov-motivo', 'Conteo: había 19, sistema 16', 22);
    await esperar(1.4);
    soltarFoco();
    await clic('#mov-confirm-btn', () => enApp(() => {
      closeModal('modal-mov-masivo');
      C.inv.find(x => x.id === 2).stock += 3;
      C.mov.push(fromMov({id:61, inventario_id:2, tipo:'entrada', cantidad:3, motivo:'Conteo: había 19, sistema 16', fecha:hoy()}));
      renderInventario();
    }));
    await camara(1.5, 'button[onclick="abrirKardex(2)"]', 0.6);
    await aviso('📥 1 entrada registrada: Guantes quedó en 19 cajas.', 1.6);
    await rotulo('Paso 2', 'Agregar cajas a un producto', 'Compruébalo en el <em>📋 kardex</em>: el stock y la entrada con su observación.');
    await clic('button[onclick="abrirKardex(2)"]', () => enApp(() => abrirKardex(2)));
    await camara(1.25, '#modal-kardex .modal', 0.6);
    await esperar(0.3);
    await enfocar(['#kardex-product-info', '#kardex-tbody tr:first-child'], 0.45, 2);
    await esperar(1.2);
    await enfocar('#kardex-tbody tr:first-child', 0.45, 2);
    await esperar(2.4);
    soltarFoco();
    await enApp(() => closeModal('modal-kardex'));
    ocultarCursor();
    await esperar(0.3);
  },
  async salida() {
    await capitulo(3);
    await rotulo('Paso 3', 'Salida por merma', 'Vencido o dañado: botón rojo <em>📤</em> del producto.');
    await desplazar('button[onclick="openModalSalida(6)"]', 0.6);
    await camara(1.5, 'button[onclick="openModalSalida(6)"]');
    await enfocar('button[onclick="openModalSalida(6)"]', 0.4, 3);
    await esperar(1);
    soltarFoco(0.15);
    await clic('button[onclick="openModalSalida(6)"]', () => enApp(() => { openModalSalida(6); const b = document.getElementById('mov-search'); b.value = 'suero'; filtrarInventarioMov('suero'); }));
    await camara(1.35, '#mov-qty-6', 0.6);
    await rotulo('Paso 3', 'Salida por merma', 'Cuántos salen (aquí, 5) y el motivo: <em>«Merma: producto vencido»</em>.');
    await enfocar('#mov-lbl-6', 0.4, 4);
    await clic('#mov-qty-6', null, {despues:0.1});
    await escribir('#mov-qty-6', '5', 6);
    await enApp(() => { _movItems[6] = 5; _actualizarConteoMov(); });
    await esperar(1.4);
    await enfocar('#mov-motivo', 0.4, 4);
    await clic('#mov-motivo', null, {despues:0.1});
    await escribir('#mov-motivo', 'Merma: producto vencido', 24);
    await rotulo('Paso 3', 'Salida por merma', 'Sale primero del <em>lote más antiguo</em>. Las ventas no van por aquí.');
    await esperar(1.8);
    soltarFoco();
    await clic('#mov-confirm-btn', () => enApp(() => {
      closeModal('modal-mov-masivo');
      C.inv.find(x => x.id === 6).stock -= 5;
      C.mov.push(fromMov({id:62, inventario_id:6, tipo:'salida', cantidad:5, motivo:'Merma: producto vencido', fecha:hoy()}));
      renderInventario();
    }));
    await camara(1, null, 0.6);
    await aviso('📤 1 salida registrada: Suero quedó en 35 frascos.', 2);
    ocultarCursor();
  },
  async venta() {
    await capitulo(7);
    await enApp(() => { contTab = 'ventas'; contPeriodo = 'todo'; navigate('contabilidad'); window.scrollTo(0, 0); });
    await esperar(0.2);
    await rotulo('Paso 6', 'Registrar una venta', 'En <em>Contabilidad › Ventas › + Nueva venta</em>. El stock baja solo.');
    await enfocar('#btn-cont-venta', 0.4, 4);
    await esperar(1);
    soltarFoco(0.15);
    await clic('#btn-cont-venta', () => enApp(() => abrirNuevaVenta()));
    await camara(1.4, '#venta-cliente');
    await elegir('#venta-cliente', '21');
    await rotulo('Paso 6', 'Registrar una venta', 'El sistema propone el número: escríbelo <em>como está en tu factura</em>.');
    await enfocar(['#venta-numero', '#venta-numero-ayuda'], 0.4, 2);
    await esperar(2.2);
    soltarFoco();
    await rotulo('Paso 6', 'Registrar una venta', 'Si es a crédito, elige <em>«Al crédito»</em>: el sistema pone la fecha de vencimiento.');
    await elegir('#venta-condicion', 'credito', () => _ajustarCondicionVenta(true));
    await enfocar(['.form-group:has(> #venta-condicion)', '#venta-vence-wrap'], 0.4, 4);
    await esperar(1.8);
    soltarFoco();
    await rotulo('Paso 6', 'Registrar una venta', 'Busca el producto. El lote <em>«Automático»</em> saca primero del más antiguo.');
    await desplazar('#venta-lineas', 0.5);
    await clic('#venta-lineas .compra-linea:first-child .prod-buscador-campo', null, {despues:0.1});
    await escribir('#venta-lineas .compra-linea:first-child .prod-buscador-campo', 'agu', 6);
    await esperar(0.8);
    const linea = await enApp(() => _lineasVenta[0].id);
    await clic(`#venta-buscador-lista-${linea} .prod-buscador-op[data-id="1"]`, () => enApp(id => _elegirProductoBuscador('venta', id, 1), linea));
    await clic(`#venta-lineas [data-cantidad="${linea}"]`, null, {despues:0.1});
    await escribir(`#venta-lineas [data-cantidad="${linea}"]`, '4', 6);
    await esperar(0.4);
    await rotulo('Paso 6', 'Registrar una venta', 'En verde: <em>cuánto hay, el costo, el margen</em> y de qué lote sale.');
    await enfocar(`#venta-info-${linea}`, 0.4, 4);
    await esperar(2.8);
    soltarFoco();
    await desplazar('#modal-venta .compra-totales', 0.6);
    await enfocar('#modal-venta .compra-totales', 0.4, 4);
    await rotulo('Paso 6', 'Registrar una venta', 'Revisa el total y la ganancia, y pulsa <em>Registrar venta</em>.');
    await esperar(2);
    soltarFoco();
    await clic('#modal-venta .modal-footer .btn-primary', () => enApp(() => {
      closeModal('modal-venta');
      C.ventas.push(fromVenta({id:106, numero:'4848', fecha:hoy(), cliente_id:21, subtotal:448, iva_pct:0, iva:0, total:448, condicion:'credito', vencimiento:'2027-01-04', estado:'registrada',
        venta_items:[{id:9, inventario_id:1, descripcion:'', cantidad:4, precio_unitario:112, costo_unitario:80.5, subtotal:448, lote_id:11, lote:'C45-1', iva_pct:0, iva:0}], venta_cobros:[]}));
      C.inv.find(x => x.id === 1).stock -= 4;
      renderContabilidad();
    }), {despues:0.3});
    await camara(1, null, 0.6);
    await desplazar('#cont-panel-ventas [onclick="verVenta(106)"]', 0.6);
    await enfocar('#cont-panel-ventas [onclick="verVenta(106)"]', 0.4, 4);
    await aviso('🧾 Venta 4848 registrada: salió del lote C45-1 y quedó por cobrar.', 2.8);
    soltarFoco();
    ocultarCursor();
  },
  async cobro() {
    await capitulo(8);
    await rotulo('Paso 7', 'Cobrar', 'Toca la venta en la lista para abrirla: aquí, la <em>4843</em>.');
    await desplazar('#cont-panel-ventas [onclick="verVenta(101)"]', 0.5);
    await enfocar('#cont-panel-ventas [onclick="verVenta(101)"]', 0.4, 4);
    await esperar(1);
    soltarFoco(0.15);
    await clic('#cont-panel-ventas [onclick="verVenta(101)"]', () => enApp(() => verVenta(101)), {fx:0.3});
    await camara(1.3, '#venta-detalle-titulo', 0.6);
    await esperar(1);
    await rotulo('Paso 7', 'Cobrar', 'El <em>estado del cobro</em> dice cuánto falta y si está vencida.');
    await desplazar('#venta-detalle-cuerpo .venta-estado-cobro', 0.5);
    await enfocar('#venta-detalle-cuerpo .venta-estado-cobro', 0.45, 4);
    await esperar(2.4);
    await rotulo('Paso 7', 'Cobrar', 'Si te pagan todo de una vez: <em>✅ Marcar como cobrada</em>.');
    await enfocar('#venta-detalle-cuerpo .venta-estado-cobro button[onclick="abrirCobroVenta(101,true)"]', 0.4, 4);
    await esperar(2.2);
    soltarFoco();
    await rotulo('Paso 7', 'Cobrar', 'Para un abono o un pago con recibo: <em>💵 Registrar cobro</em>.');
    await desplazar('#venta-detalle-acciones button[onclick="abrirCobroVenta(101)"]', 0.4);
    await clic('#venta-detalle-acciones button[onclick="abrirCobroVenta(101)"]', () => enApp(() => abrirCobroVenta(101)));
    await camara(1.4, '#cobro-venta-recibo', 0.6);
    await rotulo('Paso 7', 'Cobrar', 'Monto, <em>número de recibo</em>, forma de cobro y referencia.');
    await clic('#cobro-venta-recibo', null, {despues:0.1});
    await escribir('#cobro-venta-recibo', '000125', 10);
    await elegir('#cobro-venta-metodo', 'cheque');
    await clic('#cobro-venta-referencia', null, {despues:0.1});
    await escribir('#cobro-venta-referencia', 'CHQ 5521', 12);
    await esperar(0.8);
    await clic('#modal-cobro-venta .modal-footer .btn-primary', () => enApp(() => {
      document.querySelectorAll('.modal-overlay.open').forEach(m => { m.classList.remove('open'); m.style.zIndex = ''; });
      C.ventas.find(v => v.id === 101).cobros.push({id:3, fecha:hoy(), monto:3072, metodoPago:'cheque', referencia:'CHQ 5521', recibo:'000125', finanzasId:null, creadoPor:''});
      renderContabilidad(); window.scrollTo(0, 0);
    }), {despues:0.3});
    await camara(1, null, 0.6);
    await rotulo('Paso 7', 'Cobrar', 'La venta queda <em>cobrada</em> y el «Por cobrar» baja solo.');
    await enfocar('#ventas-resumen', 0.4, 4);
    await aviso('💵 Cobro registrado en Finanzas con el recibo 000125.', 2.6);
    soltarFoco();
    ocultarCursor();
    await esperar(0.3);
  },
  async alertas() {
    await capitulo(9);
    anim(S.rotulo, 'o', 0, 0.3);
    await escena('alertas', 14.5);
    await rotulo('Paso 8', 'Número repetido', 'Al editar la venta 4844 se escribe un número que <em>ya tiene otra venta</em>.');
    await enApp(async () => { await abrirEditarVenta(102); document.querySelector('#modal-venta .modal').scrollTop = 0; });
    await camara(1.35, '#venta-numero', 0.6);
    await esperar(1.4);
    await clic('#venta-numero', null, {despues:0.1});
    await escribir('#venta-numero', '4843', 6);
    await esperar(0.4);
    await rotulo('Paso 8', 'Número repetido', 'El sistema <em>avisa mientras escribes</em> qué venta ya tiene ese número.');
    await enfocar('#venta-numero-conflicto', 0.45, 4);
    await esperar(2.8);
    soltarFoco();
    await rotulo('Paso 8', 'Número repetido', 'Al guardar, el sistema <em>compara las dos ventas</em> antes de seguir.');
    await desplazar('#modal-venta .modal-footer .btn-primary', 0.5);
    await clic('#modal-venta .modal-footer .btn-primary', () => enApp(() => { window.__pend = guardarVenta(); }));
    await esperar(0.4);
    await camara(1.3, '#comparar-tabla', 0.7);
    await enfocar('#comparar-tabla', 0.45, 4);
    await esperar(3);
    await rotulo('Paso 8', 'Número repetido', 'Elige: <em>intercambiar, usar el siguiente libre</em> o guardar con el número repetido.');
    await enfocar('#comparar-acciones', 0.45, 4);
    await esperar(3);
    soltarFoco();
    await clic('#comparar-acciones .btn', () => enApp(async () => { document.querySelector('#comparar-acciones .btn').click(); await window.__pend; }));
    anim(S.rotulo, 'o', 0, 0.3);
    await cerrarModales();
    await camara(1, null, 0.4);
    ocultarCursor();
    await esperar(0.4);
  },
  async cierre() {
    await capitulo(10);
    await enApp(() => {
      if(!crypto.randomUUID) crypto.randomUUID = () => '00000000-0000-4000-8000-' + String(Math.random()).slice(2, 14).padEnd(12, '0');
      const fila = (codigo, nombre, categoria, unidad, inicial, entradas, salidas, conteo, costo, precio) => ({codigo, nombre, categoria, unidad, inicial, entradas, salidas,
        finalCalculado:inicial + entradas - salidas, finalReportado:conteo, diferenciaUnidades:conteo - (inicial + entradas - salidas), costoUnitario:costo,
        valorFinal:conteo * costo, costoVentas:salidas * costo, ventas:salidas * precio, utilidad:salidas * (precio - costo), pendientes:''});
      const filas = [fila('AGU-21G','Aguja hipodérmica 21G x 1.5" (caja x100)','Material médico','caja',0,30,6,24,80.5,112),
        fila('GUA-NM','Guantes de nitrilo talla M (caja x100)','Material médico','caja',0,20,14,6,185,260),
        fila('TEN-DIG','Tensiómetro digital de brazo','Equipos','unidad',0,10,2,8,1790.21,2700),
        fila('ALC-70','Alcohol etílico 70% (galón)','Insumos','unidad',20,0,6,14,240,330),
        fila('GAS-44','Gasas estériles 4×4 (paquete x10)','Material médico','paquete',120,0,0,120,22,32)];
      const suma = k => filas.reduce((s, f) => s + f[k], 0);
      const valorInicial = 20 * 240 + 120 * 22, compras = 30 * 80.5 + 20 * 185 + 10 * 1790.21, valorFinal = suma('valorFinal'), costoVentas = suma('costoVentas');
      window.__maestro = {mes:'2026-11', desde:'2026-11-01', hasta:'2026-11-30', aprobado:false, aprobable:true, revision:1,
        totales:{valorInicial, compras, valorFinal, valorFinalConocido:valorFinal, costoPeriodico:valorInicial + compras - valorFinal, costoVentas, ajusteNeto:0,
          diferenciaSinExplicar:Math.round((valorInicial + compras - valorFinal - costoVentas) * 100) / 100 || 0, ventas:suma('ventas'), utilidad:suma('utilidad')},
        cobertura:{bodegasCierre:['Principal']}, pendientes:[], filas, fuentes:[], libro:{cuentas:[]}, diario:[]};
      MaestroInventario.cargar = async () => JSON.parse(JSON.stringify(window.__maestro));
    });
    // Se entra directo a la pestaña del informe: el resto del libro no tiene datos de ejemplo.
    await enApp(async () => {
      const pausa = ms => new Promise(r => setTimeout(r, ms));
      // La pestaña se abre cuando el libro terminó de cargar su catálogo; si no, vuelve a «Reportes».
      document.getElementById('lc-estado').style.display = 'none';
      await navigate('libro-contable');
      for(let i = 0; i < 80 && !document.querySelector('#lc-tabs [data-panel="reportes"].active'); i++) await pausa(50);
      await pausa(150);
      document.querySelector('#lc-tabs [data-panel="maestro"]').click();
      for(let i = 0; i < 80 && !document.getElementById('im-filtros'); i++) await pausa(50);
      const m = document.querySelector('#lc-panel input[name=mes]'); m.value = '2026-11';
      document.getElementById('im-informe').replaceChildren(); document.getElementById('im-estado').textContent = '';
      window.scrollTo(0, 0);
    });
    await esperar(0.4);
    await rotulo('Paso 9', 'Cierre del mes', 'El último día: cuenta cada bodega y carga el <em>conteo de fin de mes</em>.');
    await camara(1.35, '#im-filtros', 0.7);
    await enfocar('#im-cargar', 0.4, 4);
    await esperar(2.4);
    soltarFoco();
    await rotulo('Paso 9', 'Cierre del mes', 'En el <em>Informe maestro</em> elige el mes y pulsa Consultar.');
    await enfocar('#im-filtros', 0.4, 4);
    await esperar(1.2);
    soltarFoco(0.15);
    await clic('#im-filtros .btn-primary', () => enApp(() => document.getElementById('im-filtros').requestSubmit()), {despues:0.6});
    await camara(1.15, '#lc-panel .im-cifras', 0.6);
    await rotulo('Paso 9', 'Cierre del mes', 'Inicial + compras − final = <em>costo de ventas</em>.');
    await enfocar('#lc-panel .im-cifras', 0.45, 4);
    await esperar(2.8);
    soltarFoco(0.2);
    await rotulo('Paso 9', 'Cierre del mes', '«Diferencia por explicar» debe quedar en <em>C$ 0.00</em>. Si no, registra lo que falta.');
    await desplazar('#lc-panel .im-tabla', 0.7, 'start');
    await enfocar('#lc-panel .im-tabla', 0.45, 4);
    await esperar(3.2);
    soltarFoco(0.2);
    await rotulo('Paso 9', 'Cierre del mes', 'Descarga el respaldo: <em>Exportar Excel</em> o <em>PDF del resumen</em>.');
    await desplazar('#im-excel', 0.7);
    await enfocar(['#im-excel', '#im-pdf'], 0.4, 4);
    await esperar(2.4);
    soltarFoco(0.2);
    await rotulo('Paso 9', 'Cierre del mes', 'Con todo en orden, pulsa <em>Aprobar cierre de inventario</em>.');
    await desplazar('#im-cierre .btn-primary', 0.8);
    await enfocar('#im-cierre .btn-primary', 0.4, 4);
    await esperar(1.6);
    soltarFoco(0.15);
    await clic('#im-cierre .btn-primary', () => enApp(() => { window.__maestro.aprobado = true; document.getElementById('im-filtros').requestSubmit(); }), {despues:0.5});
    await desplazar('#lc-panel .im-cabecera', 0.7);
    await rotulo('Paso 9', 'Cierre del mes', 'El estado pasa a <em>«Cierre aprobado»</em>: el mes quedó finiquitado.');
    await enfocar('#lc-panel .im-cabecera span', 0.4, 4);
    await aviso('✅ Cierre aprobado: ese mes ya no se puede modificar.', 3);
    soltarFoco();
    ocultarCursor();
    await esperar(0.3);
  },
  async telefono() {
    anim(S.rotulo, 'o', 0, 0.3);
    await escena('telefono', 9, 0);
  },
  async final() {
    await capitulo(4);
    anim(S.rotulo, 'o', 0, 0.3);
    await escena('final', 9, 0);
  },
};

(async () => {
  for(const [de, a] of [['30-tel-inventario.jpg', 'tel-inventario.jpg'], ['31-tel-venta.jpg', 'tel-venta.jpg'], ['32-tel-salida.jpg', 'tel-salida.jpg']]) {
    const f = path.join(raiz, 'output/guia-inventario/fuente/img', de);
    if(fs.existsSync(f)) fs.copyFileSync(f, path.join(aqui, a));
  }
  if(CUADROS) fs.mkdirSync(CUADROS, {recursive:true});
  ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', salida], {stdio:['pipe', 'inherit', 'inherit']});
  const terminado = new Promise((ok, ko) => ff.on('close', c => c === 0 ? ok() : ko(new Error('ffmpeg terminó con ' + c))));

  const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM, args:['--lang=es-419'], env:{...process.env, LANGUAGE:'es', LANG:'es_NI.UTF-8'}});
  const ctx = await browser.newContext({locale:'es-419', timezoneId:'America/Managua', viewport:{width:1536, height:864}, deviceScaleFactor:1.25});
  page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.route('**/*', r => {
    const u = new URL(r.request().url());
    if(u.origin === origen) {
      if(u.pathname.startsWith('/__video/')) return r.fulfill({path:path.join(aqui, u.pathname.slice(9))});
      return r.fulfill({path:path.join(raiz, u.pathname === '/' ? 'index.html' : u.pathname)});
    }
    if(u.href.includes('@supabase/supabase-js')) return r.fulfill({contentType:'text/javascript',
      body:'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}})}'});
    return r.abort();
  });
  await page.goto(origen + '/__video/escenario.html');
  await page.evaluate(() => { document.getElementById('app').src = '/'; });
  await page.waitForTimeout(300);
  app = page.frame({name:'app'});
  await app.waitForLoadState('load');
  await page.waitForTimeout(700);
  const d = datosEjemplo();
  await app.evaluate(d => {
    const tablas = {controles_inventario:d.controles};
    sb.from = tabla => {
      const q = {op:'select'};
      const b = {select(){return b;},eq(){return b;},neq(){return b;},in(){return b;},gte(){return b;},lte(){return b;},order(){return b;},limit(){return b;},
        not(){return b;},range(){return b;},single(){q.single=true;return b;},maybeSingle(){q.single=true;return b;},
        insert(){q.op='insert';return b;},update(){q.op='update';return b;},delete(){q.op='delete';return b;},upsert(){q.op='upsert';return b;},
        then(ok,ko){ const data = q.op==='select' ? (q.single ? null : (tablas[tabla]||[])) : (q.single?{id:9999}:[]); return Promise.resolve({data,error:null}).then(ok,ko); }};
      return b;
    };
    sb.rpc = async () => ({data:null, error:null});
    hoy = () => '2026-12-05'; loadAll = async () => {};
    currentClinicaId = 10; currentClinica = {id:10, tipo:'empresa_medica', nombre:'Distribuidora Demo'};
    currentUser = {id:'u1', name:'Ana López', role:'Admin. Empresa', avatar:'AL', key:'admin_empresa', permisos:['inventario','finanzas','contabilidad','estadisticas','exportar']};
    C.inv = d.inv.map(fromInv); C.mov = d.mov.map(fromMov); C.lotes = d.lotes.map(fromLote); C.prov = d.prov.map(fromProv);
    C.cliCom = d.cliCom.map(fromCliCom); C.comp = d.comp.map(fromCompra); C.ventas = d.ventas.map(fromVenta); C.fin = d.fin.map(fromFin);
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('loading-overlay').classList.remove('show', 'boot');
    document.getElementById('app').classList.add('visible');
    document.getElementById('sf-name').textContent = currentUser.name;
    document.getElementById('sf-role').textContent = currentUser.role;
    document.getElementById('sf-avatar').textContent = currentUser.avatar;
    applyRoleMenu();
    const st = document.createElement('style');
    st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}' +
      '#toasts,.toast-container{display:none!important}::-webkit-scrollbar{width:0!important;height:0!important}' +
      // El menú fijo, en su propia capa: dentro del marco con zoom, Chrome dejaba de pintarlo.
      '#sidebar,.sidebar{will-change:transform}';
    document.head.appendChild(st);
    navigate('dashboard');
  }, d);
  await page.waitForTimeout(400);

  // Si la prueba no incluye la intro, la escena inicial no debe tapar la app.
  await page.evaluate(() => { window.totalCap = 3; window.tituloIntro = 'Entradas y salidas'; window.bajadaIntro = 'Cómo meter y sacar producto del inventario'; document.getElementById('marca-sub').textContent = '· Entradas y salidas'; capitulos(0); });
  try {
    for(const [nombre, fn] of Object.entries(CAPITULOS)) {
      if(SOLO.length && !SOLO.includes(nombre)) continue;
      const antes = nCuadro;
      if(zoomDestino !== 1) await camara(1, null, 0.6);
      await fn();
      console.log(`🎬 ${nombre}: ${((nCuadro - antes) / FPS).toFixed(1)} s`);
    }
    anim(S.escena, 'o', 1, 0.01);
  } finally {
    ff.stdin.end();
    await terminado.catch(e => console.error(e.message));
    await browser.close();
    console.log(`Total: ${(nCuadro / FPS).toFixed(1)} s · ${nCuadro} cuadros`);
    if(errores.length) console.log('Errores de la página:', errores);
  }
})().catch(e => { console.error(e); process.exit(1); });
