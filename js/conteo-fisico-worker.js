// Un libro grande o dañado no debe detener el formulario.
importScripts('vendor/xlsx-0.20.3.full.min.js','conteo-fisico-parser.js?v=20261230valor');
self.onmessage = ({data}) => {
  try { self.postMessage(ConteoFisicoParser.leer(data, XLSX)); }
  catch (e) { self.postMessage({error:e.message}); }
};
