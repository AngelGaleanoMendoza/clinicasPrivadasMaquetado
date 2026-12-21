/* Control de inventario en Excel con el formato del «Maestro de inventario»:
   artículo, unidades (saldo anterior, entradas, salidas, saldo) y valores
   (costo por unidad, costo de venta, venta, utilidad), agrupado por categoría.
   Se arma en un worker para no trabar la pantalla con catálogos grandes. */
/* global XLSX, importScripts */
importScripts('vendor/xlsx-0.20.3.full.min.js');

const FORMATOS = {
  cantidad:'#,##0.###;-#,##0.###;0',
  dinero:'"C$" #,##0.00;-"C$" #,##0.00;"C$" 0.00',
  unitario:'"C$" #,##0.00##;-"C$" #,##0.00##;"C$" 0.00',
  fecha:'dd/mm/yyyy'
};
const COLUMNAS = [
  ['codigo','Código de inventario','texto',16], ['nombre','Descripción','texto',44],
  ['anterior','Saldo anterior','cantidad',12], ['entrada','Entrada','cantidad',11], ['salida','Salida','cantidad',11],
  ['saldo','Saldo unidades','cantidad',12],
  ['costo','Costo x unidad','unitario',14], ['costoVenta','Costo de venta','dinero',15], ['venta','Venta','dinero',15],
  ['utilidad','Utilidad','dinero',15], ['valor','Valor del saldo','dinero',16]
];

function celda(valor, tipo) {
  if(valor === null || valor === undefined || valor === '') return null;
  // Una cantidad entera lleva formato sin decimales: con «0.###» Excel muestra «1.» con el punto colgando.
  if(tipo === 'cantidad' && Number.isInteger(valor)) return { t:'n', v:valor, z:'#,##0;-#,##0;0' };
  if(FORMATOS[tipo] && typeof valor === 'number' && Number.isFinite(valor)) return { t:'n', v:valor, z:FORMATOS[tipo] };
  // Códigos y descripciones van como texto literal (también si empiezan con '=').
  return { t:'s', v:String(valor) };
}

function maestro({ empresa, mes, generado, filas, notas }) {
  const util = XLSX.utils;
  const ws = {};
  const ultimaCol = COLUMNAS.length - 1;
  const poner = (r, c, valor, tipo = 'texto') => { const x = celda(valor, tipo); if(x) ws[util.encode_cell({ r, c })] = x; };
  const merges = [];
  poner(0, 0, empresa); merges.push({ s:{ r:0, c:0 }, e:{ r:0, c:ultimaCol } });
  poner(1, 0, 'Maestro de Inventario · Control de inventario'); merges.push({ s:{ r:1, c:0 }, e:{ r:1, c:ultimaCol } });
  poner(2, 0, 'Fecha'); poner(2, 1, generado);
  poner(3, 0, 'Mes'); poner(3, 1, mes);
  // Encabezado en dos filas, como el maestro de la empresa.
  poner(5, 0, 'Artículo'); merges.push({ s:{ r:5, c:0 }, e:{ r:5, c:1 } });
  poner(5, 2, 'Unidades'); merges.push({ s:{ r:5, c:2 }, e:{ r:5, c:5 } });
  poner(5, 6, 'Valores'); merges.push({ s:{ r:5, c:6 }, e:{ r:5, c:ultimaCol } });
  COLUMNAS.forEach(([, titulo], c) => poner(6, c, titulo.toUpperCase()));
  let r = 7;
  const primeraDato = r;
  const filasTotales = [];
  let categoria = null;
  for(const f of filas) {
    if(f.grupo !== categoria) {
      categoria = f.grupo;
      poner(r, 0, categoria); merges.push({ s:{ r, c:0 }, e:{ r, c:ultimaCol } });
      r++;
    }
    COLUMNAS.forEach(([clave, , tipo], c) => poner(r, c, f[clave], tipo));
    // Saldo y utilidad quedan como fórmulas para que cuadren si se corrige una cifra.
    const ref = c => util.encode_col(c) + (r + 1);
    if(ws[ref(2)]?.t === 'n' && ws[ref(3)]?.t === 'n' && ws[ref(4)]?.t === 'n' && ws[ref(5)])
      ws[ref(5)].f = `ROUND(${ref(2)}+${ref(3)}-${ref(4)},3)`;
    if(ws[ref(9)] && ws[ref(8)]?.t === 'n' && ws[ref(7)]?.t === 'n') ws[ref(9)].f = `ROUND(${ref(8)}-${ref(7)},2)`;
    if(ws[ref(10)] && ws[ref(5)]?.t === 'n' && ws[ref(6)]?.t === 'n') ws[ref(10)].f = `ROUND(${ref(5)}*${ref(6)},2)`;
    filasTotales.push(r + 1);
    r++;
  }
  if(filasTotales.length) {
    r++;
    poner(r, 0, 'Total general'); merges.push({ s:{ r, c:0 }, e:{ r, c:1 } });
    // SUM salta las filas de categoría (vacías en estas columnas) y los importes pendientes.
    for(const c of [7, 8, 9, 10]) {
      const col = util.encode_col(c);
      const suma = filas.reduce((s, f) => s + (typeof f[COLUMNAS[c][0]] === 'number' ? f[COLUMNAS[c][0]] : 0), 0);
      ws[col + (r + 1)] = { t:'n', v:Math.round(suma * 100) / 100, z:FORMATOS.dinero,
        f:`ROUND(SUM(${col}${primeraDato + 1}:${col}${filasTotales.at(-1)}),2)` };
    }
  } else {
    poner(r, 0, 'No hay productos en el inventario.');
  }
  (notas || []).forEach((n, i) => poner(r + 2 + i, 0, n));
  ws['!ref'] = util.encode_range({ s:{ r:0, c:0 }, e:{ r:r + 2 + (notas || []).length, c:ultimaCol } });
  ws['!merges'] = merges;
  ws['!cols'] = COLUMNAS.map(c => ({ wch:c[3] }));
  if(filasTotales.length) ws['!autofilter'] = { ref:util.encode_range({ s:{ r:6, c:0 }, e:{ r:filasTotales.at(-1) - 1, c:ultimaCol } }) };
  ws['!margins'] = { left:.3, right:.3, top:.5, bottom:.5, header:.2, footer:.2 };
  return ws;
}

function movimientos({ movimientos: lista, compras, mes }) {
  const util = XLSX.utils;
  // En empresa privada va lo comprado: el monto de cada compra junto a su cantidad,
  // el total del mes arriba (se ve sin bajar, también en el teléfono) y al final.
  const columnas = [['fecha','Fecha','fecha',compras ? 16 : 12], ['codigo','Código','texto',compras ? 19 : 16], ['producto','Producto','texto',40],
    ['tipo','Tipo','texto',10], ['cantidad','Cantidad','cantidad',11],
    ...(compras ? [['comprado','Total comprado (con IVA)','dinero',27]] : []), ['motivo','Motivo','texto',50]];
  const ws = {}, merges = [], ultimaCol = columnas.length - 1;
  const poner = (r, c, valor, tipo = 'texto') => { const x = celda(valor, tipo); if(x) ws[util.encode_cell({ r, c })] = x; };
  const linea = (r, texto) => { poner(r, 0, texto); merges.push({ s:{ r, c:0 }, e:{ r, c:ultimaCol } }); };
  let r = 0;
  if(compras) {
    linea(r++, 'Movimientos del mes · ' + mes);
    [['Total comprado', compras.total, `con IVA, en ${compras.facturas} compra${compras.facturas === 1 ? '' : 's'} del mes`],
      ['Subtotal', compras.subtotal, 'sin IVA'], ['IVA', compras.iva]]
      .forEach(([titulo, monto, detalle]) => { poner(r, 0, titulo); poner(r, 1, monto, 'dinero'); poner(r++, 2, detalle); });
    linea(r++, 'Solo las entradas por compra llevan monto: las ventas, las existencias iniciales y los ajustes van vacíos.');
    (compras.avisos || []).forEach(x => linea(r++, x));
    r++;
  }
  const encabezado = r, primera = r + 1;
  columnas.forEach(([, titulo], c) => poner(encabezado, c, titulo.toUpperCase()));
  lista.forEach((m, i) => columnas.forEach(([clave, , tipo], c) => {
    if(clave === 'fecha' && /^\d{4}-\d{2}-\d{2}$/.test(m.fecha || ''))
      ws[util.encode_cell({ r:primera + i, c })] = { t:'n', v:25569 + Date.parse(m.fecha + 'T00:00:00Z') / 86400000, z:FORMATOS.fecha };
    else poner(primera + i, c, m[clave], tipo);
  }));
  let ultima = Math.max(primera, encabezado + lista.length);
  if(compras && lista.length) {
    // Una fila vacía de por medio deja el total fuera del filtro. SUBTOTAL suma solo
    // lo que se ve: al filtrar por proveedor o producto da lo comprado de ese filtro.
    const c = columnas.findIndex(x => x[0] === 'comprado'), col = util.encode_col(c);
    ultima += 2;
    poner(ultima, 0, 'Total comprado');
    ws[col + (ultima + 1)] = { t:'n', v:Math.round(lista.reduce((s, m) => s + (m.comprado || 0), 0) * 100) / 100, z:FORMATOS.dinero,
      f:`SUBTOTAL(109,${col}${primera + 1}:${col}${primera + lista.length})` };
    poner(ultima, c + 1, 'Suma lo que está a la vista: para ver un proveedor, busca su nombre en el filtro de MOTIVO.');
  }
  ws['!ref'] = util.encode_range({ s:{ r:0, c:0 }, e:{ r:ultima, c:ultimaCol } });
  ws['!cols'] = columnas.map(c => ({ wch:c[3] }));
  if(merges.length) ws['!merges'] = merges;
  if(lista.length) ws['!autofilter'] = { ref:util.encode_range({ s:{ r:encabezado, c:0 }, e:{ r:encabezado + lista.length, c:ultimaCol } }) };
  return ws;
}

// Productos que cierran el mes en negativo (o con algo raro), con la causa que
// muestran sus propios movimientos: entradas con fecha posterior al mes, la
// misma venta descontada más de una vez o ventas sin existencia registrada.
function revisar({ revisar: lista, mes }) {
  const util = XLSX.utils;
  const filas = [['Revisar saldos · ' + (mes || '')], ['Productos que cierran el mes en negativo y por qué, según sus movimientos en el sistema.'], [],
    ['CÓDIGO', 'PRODUCTO', 'SALDO DEL MES', 'POR QUÉ', 'QUÉ HACER']];
  (lista || []).forEach(x => filas.push([x.codigo || '', x.nombre, x.saldo, x.causa, x.accion]));
  if(!(lista || []).length) filas.push(['', 'Ningún producto cierra el mes en negativo.', '', '', '']);
  const ws = util.aoa_to_sheet(filas);
  (lista || []).forEach((x, i) => { const c = util.encode_cell({ r:i + 4, c:2 }); if(ws[c] && typeof x.saldo === 'number') ws[c].z = FORMATOS.cantidad; });
  ws['!cols'] = [{ wch:16 }, { wch:44 }, { wch:12 }, { wch:80 }, { wch:60 }];
  ws['!merges'] = [{ s:{ r:0, c:0 }, e:{ r:0, c:4 } }, { s:{ r:1, c:0 }, e:{ r:1, c:4 } }];
  if((lista || []).length) ws['!autofilter'] = { ref:util.encode_range({ s:{ r:3, c:0 }, e:{ r:3 + lista.length, c:4 } }) };
  return ws;
}

self.onmessage = ({ data }) => {
  try {
    const libro = XLSX.utils.book_new();
    libro.Props = { Title:'Control de inventario · ' + data.empresa + ' · ' + data.mes, Author:data.empresa };
    XLSX.utils.book_append_sheet(libro, maestro(data), 'Maestro de inventario');
    XLSX.utils.book_append_sheet(libro, movimientos(data), 'Movimientos del mes');
    if(data.revisar?.length) XLSX.utils.book_append_sheet(libro, revisar(data), 'Revisar saldos');
    const archivo = XLSX.write(libro, { bookType:'xlsx', type:'array', compression:true });
    self.postMessage({ archivo }, [archivo]);
  } catch(error) {
    self.postMessage({ error:error.message || 'No se pudo crear el Excel.' });
  }
};
