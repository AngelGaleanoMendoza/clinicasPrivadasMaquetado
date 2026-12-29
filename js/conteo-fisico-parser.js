// Formato de revisión física. Solo lee el archivo: las coincidencias con el catálogo
// y la decisión de aplicar cada diferencia corresponden al paso de conciliación.
const ConteoFisicoParser = (() => {
  const meses = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
  const texto = v => String(v ?? '').trim().replace(/\s+/g, ' ');
  const clave = v => texto(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function fechaCorte(titulo) {
    const t = clave(titulo);
    const largo = /^inventario fisico al (\d{1,2}) de ([a-z]+) (?:de )?(\d{4})$/.exec(t);
    const corto = /^inventario fisico al (\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
    const [,dia,mes,anio] = largo || corto || [];
    const mesNum = largo ? meses.indexOf(mes)+1 : Number(mes);
    const fecha = anio+'-'+String(mesNum).padStart(2,'0')+'-'+String(dia).padStart(2,'0');
    const fechaUTC = new Date(Date.UTC(+anio,mesNum-1,+dia));
    if (!Number.isFinite(fechaUTC.getTime()) || fechaUTC.toISOString().slice(0,10) !== fecha)
      throw new Error('Revisa la fecha del título «Inventario físico al DD/MM/AAAA».');
    return fecha;
  }

  function amarilla(celda) {
    const color = celda?.s?.fgColor;
    return celda?.s?.patternType === 'solid' &&
      (/^(?:FF)?FFFF00$/i.test(color?.rgb) || [5,13].includes(color?.indexed));
  }

  function numero(dato, campo, precision) {
    if (texto(dato) === '') return null;
    let t = texto(dato);
    if (precision !== 3) {
      if (['pendiente','—','–','-'].includes(clave(t))) return null;
      t = t.replace(/^C\$\s*/i, '');
    }
    // La existencia que exporta la app es texto (p. ej. «3,398 unidad»).
    // En un conteo escrito a mano no adivinar si una coma significa miles.
    if (campo === 'conteo' && typeof dato === 'string' && /^\d{1,3},\d{3}$/.test(t))
      throw new Error('Conteo ambiguo. Escribe una cantidad numérica sin separador de miles.');
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    else t = t.replace(',', '.');
    const n = Number(t);
    const factor = 10 ** precision;
    const ajustado = Math.round(n*factor)/factor;
    if (!/^\d+(\.\d+)?$/.test(t) || !Number.isFinite(n) || n >= 1e9 ||
        Math.abs(ajustado-n) > Number.EPSILON*Math.max(1,n))
      throw new Error('Revisa el '+campo+'. Usa un número no negativo de hasta '+precision+' decimales.');
    return ajustado;
  }

  function leerFila(hoja, fila, XLSX) {
    function valor(col) {
      const c = hoja[col+fila];
      if (c?.t === 'e' || (c?.f && c.v == null) || (c?.t === 'n' && XLSX.SSF.is_date(c.z || 'General')))
        throw new Error('Revisa la celda '+col+fila+' y guarda el resultado como valor.');
      return c?.v;
    }
    const nombre = texto(valor('A'));
    if (!nombre) throw new Error('Falta el nombre del producto.');
    const partes = /^([\d.,]+) (.+)$/.exec(texto(valor('C')));
    if (!partes || !/^\p{L}/u.test(partes[2]) || partes[2].length > 60)
      throw new Error('La existencia debe incluir cantidad y unidad, por ejemplo «12 cajas».');
    const existencia = numero(partes[1], 'saldo de la existencia', 3);
    const unidad = partes[2].toLowerCase();
    const conteo = numero(valor('F'), 'conteo', 3);
    const costo = numero(valor('D'), 'costo unitario', 4);
    const valorConocido = numero(valor('E'), 'valor conocido', 2);
    // G:J pueden estar vacías o tener cálculos de un corte anterior. K es solo una nota.
    return {fila, nombre, unidad, existencia, conteo, costo, valor:valorConocido,
      nota:texto(valor('K')), pendiente:costo === null || valorConocido === null};
  }

  function leer(buffer, XLSX) {
    if (!XLSX?.read) throw new Error('No se pudo cargar el lector de Excel.');
    if (buffer?.byteLength > 5*1024*1024) throw new Error('El Excel supera los 5 MB.');
    const bytes = new Uint8Array(buffer);
    if (bytes[0] !== 80 || bytes[1] !== 75) throw new Error('Selecciona un archivo .xlsx con las filas marcadas en amarillo.');
    let libro;
    try {
      libro = XLSX.read(bytes, {type:'array', cellStyles:true, sheetStubs:true, cellHTML:false, sheetRows:2001});
    } catch {
      throw new Error('No se pudo leer el libro. Guárdalo como .xlsx sin contraseña.');
    }
    const tablas = [];
    libro.SheetNames.forEach((nombre, i) => {
      const hoja = libro.Sheets[nombre];
      if (!hoja?.['!ref'] || libro.Workbook?.Sheets?.[i]?.Hidden) return;
      for (let f=2; f<=20; f++) {
        if (clave(hoja['A'+f]?.v) === 'producto' && clave(hoja['C'+f]?.v) === 'existencia' &&
            clave(hoja['D'+f]?.v) === 'costo unitario base' && clave(hoja['E'+f]?.v) === 'valor conocido' &&
            clave(hoja['F'+f]?.v) === 'conteo fisico') tablas.push({hoja, encabezado:f});
      }
    });
    if (tablas.length !== 1)
      throw new Error('Usa una sola hoja visible de inventario físico con Producto, Existencia, Costo unitario base, Valor conocido y Conteo físico en las columnas A, C, D, E y F.');
    const [{hoja, encabezado}] = tablas;
    const fin = XLSX.utils.decode_range(hoja['!fullref'] || hoja['!ref']).e;
    if (fin.r >= 2000 || fin.c >= 80) throw new Error('Usa como máximo 2,000 filas y 80 columnas.');
    const titulo = Array.from({length:encabezado-1}, (_,i) => hoja['A'+(i+1)]?.v)
      .filter(v => clave(v).startsWith('inventario fisico al '));
    if (titulo.length !== 1) throw new Error('Incluye una sola fecha en el título «Inventario físico al DD/MM/AAAA».');
    const fecha = fechaCorte(titulo[0]);
    const filas = [];
    const vistas = new Map();
    for (let f=encabezado+1; f<=fin.r+1; f++) {
      if (hoja['!rows']?.[f-1]?.hidden || !['A','C','F'].some(col => amarilla(hoja[col+f]))) continue;
      if (['total costo','total general'].includes(clave(hoja['A'+f]?.v))) continue;
      if (!['A','C','F','K'].some(col => texto(hoja[col+f]?.v))) continue;
      try {
        const registro = leerFila(hoja,f,XLSX);
        const id = clave(registro.nombre)+'|'+clave(registro.unidad);
        if (vistas.has(id)) throw new Error('El mismo producto y unidad ya aparecen en la fila '+vistas.get(id)+'. Verifica el conteo duplicado.');
        vistas.set(id,f);
        filas.push(registro);
      } catch (error) { throw new Error('Fila '+f+'. '+error.message); }
    }
    if (!filas.length) throw new Error('No hay productos visibles marcados en amarillo. Usa relleno amarillo sólido en Producto, Existencia o Conteo físico.');
    return {fecha,filas};
  }

  return {leer};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ConteoFisicoParser;
else globalThis.ConteoFisicoParser = ConteoFisicoParser;
