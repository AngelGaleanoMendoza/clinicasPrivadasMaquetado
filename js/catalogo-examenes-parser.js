/* Lee el Excel (o CSV) con el listado de pruebas de una clínica y devuelve sus
   filas como texto. Corre en un worker para no trabar la pantalla.
   Entrada:  { buffer:ArrayBuffer }
   Salida:   { hojas:[{ nombre, filas:[[celda, ...], ...] }] }  o  { error } */
/* global XLSX, importScripts */
importScripts('vendor/xlsx-0.20.3.full.min.js');

self.onmessage = ({ data }) => {
  try {
    const libro = XLSX.read(data.buffer, { type:'array', cellDates:false });
    const hojas = libro.SheetNames.slice(0, 12).map(nombre => {
      const filas = XLSX.utils.sheet_to_json(libro.Sheets[nombre], { header:1, defval:'', raw:false, blankrows:false });
      return { nombre, filas:filas.slice(0, 3000).map(f => f.slice(0, 12).map(c => String(c ?? ''))) };
    });
    self.postMessage({ hojas });
  } catch(e) {
    self.postMessage({ error:'No se pudo leer el archivo. Comprueba que sea un Excel (.xlsx) o un CSV.' });
  }
};
