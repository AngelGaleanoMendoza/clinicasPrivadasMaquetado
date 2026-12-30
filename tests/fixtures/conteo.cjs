const fs = require('node:fs');
const path = require('node:path');
const leer = archivo => fs.readFileSync(path.join(__dirname, '../..', archivo), 'utf8');
const XLSX = require('../../js/vendor/xlsx-0.20.3.full.min.js');

const titulo = 'INVENTARIO FÍSICO AL 29 DE FEBRERO 2028';
const cabecera = ['Producto','Categoría','Existencia','Costo unitario base','Valor conocido','Conteo Físico','Diferencia','Saldo Final'];
// El escritor comunitario omite rellenos personalizados. Agregar dos estilos al
// XLSX sintético en memoria permite probar la detección con el lector de la app.
function libro(filas, amarillas = ['A4'], fecha = titulo, pestana = 'Revisión') {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[],[fecha],cabecera,...filas]), pestana);
  const zip = XLSX.CFB.read(XLSX.write(wb, {type:'buffer', bookType:'xlsx'}), {type:'buffer'});
  function cambiar(archivo, editar) {
    const parte = XLSX.CFB.find(zip,'/xl/'+archivo);
    parte.content = Buffer.from(editar(Buffer.from(parte.content).toString()));
    parte.size = parte.content.length;
  }
  cambiar('styles.xml', xml => xml.replace('<fills count="2">','<fills count="4">')
    .replace('</fills>', ['FFFFFF00','FFF5F7FA'].map(c =>
      '<fill><patternFill patternType="solid"><fgColor rgb="'+c+'"/></patternFill></fill>').join('')+'</fills>')
    .replace('<cellXfs count="1">','<cellXfs count="3">')
    .replace('</cellXfs>','<xf fillId="2" xfId="0"/><xf fillId="3" xfId="0"/></cellXfs>'));
  cambiar('worksheets/sheet1.xml', xml => xml.replace(/<c r="([A-K]\d+)"/g, (match,ref) =>
    match+' s="'+(amarillas.includes(ref) ? '1' : '2')+'"'));
  const buffer = XLSX.CFB.write(zip,{type:'buffer',fileType:'zip'});
  return buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);
}

async function preparar(db) {
  const contabilidad = leer('migracion_contabilidad.sql');
  const tabla = nombre => contabilidad.match(new RegExp('CREATE TABLE IF NOT EXISTS public\\.' + nombre + ' \\([\\s\\S]*?\\n\\);'))[0];
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{}'::jsonb $$;
    CREATE TABLE clinicas(id bigint PRIMARY KEY, tipo text);
    CREATE TABLE profiles(id uuid PRIMARY KEY, clinica_id bigint, rol text, email text, permisos jsonb);
    CREATE FUNCTION get_my_clinica_id() RETURNS bigint LANGUAGE sql STABLE AS
      $$ SELECT clinica_id FROM public.profiles WHERE id=auth.uid() $$;
    CREATE FUNCTION is_superadmin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE TABLE inventario(id bigserial PRIMARY KEY,clinica_id bigint,nombre text,unidad text,categoria text,
      stock_actual numeric(14,3), stock_minimo numeric(14,3), costo_unitario numeric(14,4),precio_unitario numeric(14,2));
    CREATE TABLE inventario_movimientos(id bigserial PRIMARY KEY,clinica_id bigint,inventario_id bigint REFERENCES inventario(id),
      fecha date, tipo text CHECK (tipo IN ('entrada','salida')), cantidad numeric(14,3) CHECK (cantidad>0), motivo text);
    CREATE TABLE proveedores(id bigint PRIMARY KEY);
    CREATE TABLE clientes_comerciales(id bigint PRIMARY KEY);
    CREATE TABLE compras(id bigint PRIMARY KEY, clinica_id bigint, numero_factura text, fecha date, estado text);
    CREATE TABLE compra_items(id bigint PRIMARY KEY, clinica_id bigint, compra_id bigint, inventario_id bigint, cantidad numeric);
    ${tabla('inventario_lotes')}
    ${tabla('ventas')}
    ${tabla('venta_items')}
    INSERT INTO clinicas VALUES (10,'empresa_medica'),(20,'empresa_medica');
    INSERT INTO profiles(id,clinica_id,rol) VALUES
      ('c0000000-0000-0000-0000-000000000001',10,'admin_empresa'),
      ('c0000000-0000-0000-0000-000000000002',10,'farmaceutico');
    SET test.uid='c0000000-0000-0000-0000-000000000001';
  `);
  // Usar los permisos, la apertura, los costos y la huella que utiliza el sistema.
  await db.exec(leer('migracion_importar_excel.sql'));
  await db.exec(leer('migracion_informe_maestro.sql'));
  await db.exec(`
    INSERT INTO inventario(id,clinica_id,nombre,unidad,stock_actual,costo_unitario) VALUES
      (1,10,'Gasas','unidad',5,7.50),(2,10,'Sondas','unidad',5,8),
      (3,10,'Guantes A','caja',4,172.50),(4,10,'Guantes B','caja',38,172.50),
      (5,10,'Muestra','unidad',2,NULL),(6,10,'Ambiguo','unidad',1,3),
      (7,10,'Ambiguo','unidad',2,4),(8,20,'Gasas','unidad',55,2),
      (9,10,'Frascos','unidad',4,9),(10,10,'Algodón','unidad',1,5),
      (11,10,'Sueros','unidad',3,8);
    INSERT INTO inventario_movimientos(clinica_id,inventario_id,fecha,tipo,cantidad,motivo)
      SELECT clinica_id,id,'2025-11-01','entrada',CASE WHEN id=2 THEN 7 WHEN id=9 THEN 3 ELSE stock_actual END,
        'Excel · Apertura de inventario · General' FROM inventario ORDER BY id;
    INSERT INTO controles_inventario(clinica_id,fecha,bodega,modo,firma,filas,creado_por)
      SELECT 10,'2025-11-01','General','apertura','inicial',
        jsonb_agg(jsonb_build_object('inventario_id',inventario_id,'actual',cantidad,'movimiento_inicial_id',id)),auth.uid()
      FROM inventario_movimientos WHERE clinica_id=10;
    INSERT INTO inventario_lotes(clinica_id,inventario_id,lote,fecha_ingreso,cantidad_inicial,cantidad_disponible,costo_unitario)
      SELECT i.clinica_id,i.id,'L-'||i.id,m.fecha,m.cantidad,m.cantidad-CASE WHEN i.id IN (1,2) THEN 2 ELSE 0 END,i.costo_unitario
      FROM inventario i JOIN inventario_movimientos m ON m.inventario_id=i.id WHERE i.costo_unitario IS NOT NULL AND i.id<>3;
    INSERT INTO inventario_lotes(clinica_id,inventario_id,lote,fecha_ingreso,cantidad_inicial,cantidad_disponible,costo_unitario) VALUES
      (10,3,'Parte A','2025-11-01',2,2,172),(10,3,'Parte B','2025-11-01',2,2,173);
    -- Ambas ventas ya consumieron dos unidades del lote. Solo la primera dejó desactualizada la ficha.
    INSERT INTO ventas(id,clinica_id,numero,fecha) VALUES (1,10,'101','2025-11-01');
    INSERT INTO venta_items(venta_id,clinica_id,inventario_id,lote_id,descripcion,cantidad,precio_unitario,costo_unitario,subtotal)
      SELECT 1,10,i.id,l.id,i.nombre,2,10,i.costo_unitario,20 FROM inventario i
      JOIN inventario_lotes l ON l.inventario_id=i.id WHERE i.id IN (1,2);
    INSERT INTO inventario_movimientos(clinica_id,inventario_id,fecha,tipo,cantidad,motivo) VALUES
      (10,1,'2025-11-01','salida',2,'Venta 101 · Cliente'),
      (10,2,'2025-11-01','salida',2,'Venta 101 · Cliente'),
      (10,9,'2025-12-03','entrada',1,'Ajuste de entrada'),
      (10,11,'2025-12-04','salida',3,'Consumo'),
      (10,11,'2025-12-05','entrada',3,'Ajuste de entrada');
    GRANT SELECT ON inventario, inventario_lotes, inventario_movimientos, compras, ventas, venta_items TO authenticated;
  `);
}

module.exports = {libro,preparar,leer};
