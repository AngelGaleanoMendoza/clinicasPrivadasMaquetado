// ════════════════════ LISTADO BASE DE EXÁMENES ════════════════════
// Listado general de pruebas de laboratorio y estudios de imagen que trae el
// sistema. No es de ninguna clínica en particular: mientras una clínica no tenga
// su propio listado, al pedir una orden se elige de este; y quien administra el
// listado puede copiarlo a su clínica (📚 Listado de pruebas → 📋 Usar el
// listado base) para editarlo, quitar lo que no hace o cambiar los valores de
// referencia según sus reactivos.
//
// Cada prueba: categoria, nombre, metodo, referencia, unidad, reactivo y, si es
// un perfil (EGO, BHC, Dengue…), sus parametros. Un parámetro puede llevar
// `seccion` (Características físicas, Serie roja…) y `opciones` para elegir el
// resultado de una lista en vez de escribirlo.
const CATALOGO_EXAMENES_BASE = (() => {
  const NEG = ['Negativo', 'Positivo'];
  const REACTOR = ['No reactor', 'Reactor'];
  const OBSERVA = ['No se observó', 'Escasos', 'Moderados', 'Abundantes'];
  const CANTIDAD = ['Escasas', 'Pocas', 'Moderadas', 'Abundantes'];
  const lab = [];
  const p = (nombre, referencia = '', unidad = '', opciones) => ({ nombre, referencia, unidad, ...(opciones ? { opciones } : {}) });
  const seccion = (titulo, params) => params.map(x => ({ ...x, seccion:titulo }));
  const prueba = (categoria, nombre, metodo = '', referencia = '', unidad = '', reactivo = '', parametros = []) =>
    lab.push({ tipo:'laboratorio', categoria, nombre, metodo, referencia, unidad, reactivo, parametros });
  const IC = 'Inmunoensayo cromatográfico', LATEX = 'Inmunoaglutinación en látex';
  const igs = ref => [p('IgG', ref, '', NEG), p('IgM', ref, '', NEG)];

  // ── Química ──
  const Q = 'Química';
  prueba(Q, 'Glucosa', 'GOD-PAP', '75-115', 'mg/dl', 'Human');
  prueba(Q, 'Creatinina', 'Cinético', 'Mujeres 0.6-1.1 mg/dl / Hombres 0.7-1.4 mg/dl', 'mg/dl', 'Spin React');
  prueba(Q, 'Ácido úrico', 'Uricasa', 'Mujeres 2.4-5.7 mg/dl / Hombres 3.4-7.0 mg/dl', 'mg/dl', 'Human');
  prueba(Q, 'Urea', '', '18 a 60 años: 13-43 / 61 a 90 años: 17-49 / Menores de 12 años: 11-39', 'mg/dl', 'Human');
  prueba(Q, 'Nitrógeno de urea', '', '6-20', 'mg/dl', 'Human');
  prueba(Q, 'HbA1C (hemoglobina glicosilada)', 'Turbidimetría', '', '', 'Human', [
    p('Glicemia', 'Normal: menor de 99 mg/dl / Prediabetes: 100 a 125 mg/dl / Diabetes: 126 mg/dl o más', 'mg/dl'),
    p('Hemoglobina glicosilada', 'ADA: menor de 5.7 % normal / 5.7 a 6.4 % prediabetes / 6.5 % o más diabetes', '%')]);
  prueba(Q, 'Colesterol total', 'CHOD-PAP', 'Menor de 200', 'mg/dl', 'Human');
  prueba(Q, 'Triglicéridos', 'GPO-POD', 'Sospechoso: mayor de 150 mg/dl / Elevado: mayor de 200 mg/dl', 'mg/dl', 'Human');
  prueba(Q, 'Colesterol LDL', 'Cálculo diferencial', 'Sospechoso: mayor de 150 mg/dl / Elevado: mayor de 190 mg/dl', 'mg/dl', 'Human');
  prueba(Q, 'Colesterol HDL', 'Reactivo precipitante', 'Favorable: mayor de 60 mg/dl / Riesgo coronario: menor de 40 mg/dl', 'mg/dl', 'Human');
  prueba(Q, 'Colesterol VLDL', 'Cálculo diferencial', 'Menor de 30', 'mg/dl', 'Human');
  prueba(Q, 'Proteínas totales', '', 'Adultos 6.4-8.3 / Prematuros 3.6-6.0 / Recién nacidos 4.6-7.0', 'g/dl', 'Human');
  prueba(Q, 'Albúmina', '', '', 'g/dl', 'Human');
  prueba(Q, 'Fosfatasa alcalina', '', '', 'U/L', 'Human');
  prueba(Q, 'TGO (AST)', 'Mod. IFCC', 'Hombres: menor de 37 U/L / Mujeres: menor de 31 U/L', 'U/L', 'Human');
  prueba(Q, 'TGP (ALT)', 'Mod. IFCC', 'Hombres: menor de 42 U/L / Mujeres: menor de 32 U/L', 'U/L', 'Human');
  prueba(Q, 'Bilirrubina total', 'Jendrassik/Grof', 'Menor de 1.1', 'mg/dl', 'Human');
  prueba(Q, 'Bilirrubina directa', 'Jendrassik/Grof', 'Menor de 0.25', 'mg/dl', 'Human');
  prueba(Q, 'Bilirrubina indirecta', 'Cálculo diferencial', 'Menor de 0.8', 'mg/dl', 'Human');
  prueba(Q, 'Sodio', '', '135-155', 'mmol/L', 'Human');
  prueba(Q, 'Potasio', 'Tetrafenilborato', '3.60-5.50', 'mmol/L', 'Human');
  prueba(Q, 'Calcio', '', 'Adultos 8.5-10.5 / Niños 10-12 / Recién nacidos 8-13', 'mg/dl', 'Human');
  prueba(Q, 'Magnesio', 'Azul de xilidil', '1.9-2.5', 'mg/dl', 'Human');

  // ── Uroanálisis ──
  prueba('Uroanálisis', 'Examen general de orina (EGO)', '', '', '', '', [
    ...seccion('Características físicas', [
      p('Color', 'Amarillo, amarillo pálido', '', ['Amarillo', 'Amarillo pálido', 'Amarillo intenso', 'Ámbar', 'Rojizo', 'Café']),
      p('Aspecto', 'Claro', '', ['Claro', 'Ligeramente turbio', 'Turbio'])]),
    ...seccion('Características químicas', [
      p('Densidad', '1.005-1.030'), p('pH', '6.0-7.0'),
      p('Proteínas', 'Negativo', '', ['Negativo', 'Trazas', '+', '++', '+++']),
      p('Glucosa', 'Negativo', '', ['Negativo', 'Trazas', '+', '++', '+++']),
      p('Cuerpos cetónicos', 'Negativo', '', ['Negativo', 'Trazas', '+', '++', '+++']),
      p('Bilirrubina', 'Negativo', '', NEG), p('Hemoglobina', 'Negativo', '', ['Negativo', 'Trazas', '+', '++', '+++']),
      p('Nitritos', 'Negativo', '', NEG), p('Esterasa leucocitaria', 'Negativo', '', ['Negativo', 'Trazas', '+', '++', '+++']),
      p('Urobilinógeno', '0.2-1.0', 'mg/dl', ['Normal', '0.2', '1.0', '2.0', '4.0', '8.0'])]),
    ...seccion('Examen microscópico', [
      p('Células epiteliales', 'Escasas / pocas', 'x campo', CANTIDAD), p('Leucocitos', '0-5', 'x campo'),
      p('Eritrocitos', '0-3', 'x campo'), p('Bacterias', 'Escasas / pocas', 'x campo', CANTIDAD),
      p('Hilos mucosos', 'No se observaron', '', OBSERVA), p('Cristales', 'No se observaron', '', OBSERVA),
      p('Cilindros', 'No se observaron', '', OBSERVA)])]);
  prueba('Pruebas de embarazo', 'Gravidex (en orina)', IC, 'Negativo');
  prueba('Pruebas de embarazo', 'Hemogravidex (en sangre)', IC, 'Negativo');

  // ── Coprología ──
  prueba('Coprología', 'Examen general de heces (EGH)', '', '', '', '', [
    ...seccion('Examen físico', [
      p('Color', 'Café / marrón', '', ['Café', 'Marrón', 'Amarillo', 'Verde', 'Negro', 'Rojizo', 'Blanquecino']),
      p('Consistencia', 'Blanda / suave', '', ['Formada', 'Blanda', 'Pastosa', 'Semilíquida', 'Líquida', 'Dura']),
      p('Restos de alimentos', 'No se observó', '', OBSERVA), p('Moco', 'No se observó', '', OBSERVA),
      p('Sangre visible', 'No se observó', '', ['No se observó', 'Presente']),
      p('Parásitos macroscópicos', 'No se observó', '', ['No se observó', 'Presentes'])]),
    ...seccion('Examen químico', [p('pH', '6.0-7.5')]),
    ...seccion('Examen microscópico', [
      p('Parásitos', 'No se observaron parásitos', '', ['No se observaron parásitos']),
      p('Bacterias', 'Escasas / pocas', 'x campo', CANTIDAD), p('Glóbulos de grasa', 'No se observó', '', OBSERVA),
      p('Leucocitos', '0-4', 'x campo'), p('Eritrocitos', 'No se observó', 'x campo', OBSERVA),
      p('Levaduras', 'No se observó', '', OBSERVA)])]);

  // ── Pruebas rápidas ──
  const R = 'Pruebas rápidas';
  prueba(R, 'Sangre oculta en heces', IC, 'Negativo');
  prueba(R, 'Helicobacter pylori en heces', IC, 'Negativo');
  prueba(R, 'Helicobacter pylori en sangre', IC, 'Negativo');
  prueba(R, 'VIH', IC, 'No reactor');
  prueba(R, 'Sífilis', IC, 'No reactor');
  prueba(R, 'Hepatitis A', IC, '', '', '', igs('Negativo'));
  prueba(R, 'Hepatitis B', IC, '', '', '', [
    p('HBsAg (antígeno de superficie)', 'Negativo', '', NEG), p('HBsAb (anticuerpo de superficie)', 'Negativo', '', NEG),
    p('HBeAg (antígeno «e»)', 'Negativo', '', NEG), p('HBeAb (anticuerpo «e»)', 'Negativo', '', NEG),
    p('HBcAb (anticuerpo del núcleo)', 'Negativo', '', NEG)]);
  prueba(R, 'Chagas', IC, 'Negativo');
  prueba(R, 'PSA semicuantitativo', IC, 'Negativo: menor de 3 ng/ml / Positivo: 3-10 ng/ml / Positivo: mayor de 10 ng/ml', 'ng/ml');
  prueba(R, 'PSA total', IC, 'Negativo');
  prueba(R, 'Dengue', IC, '', '', '', [...igs('Negativo'), p('Antígeno NS1', 'Negativo', '', NEG)]);
  prueba(R, 'Chikungunya', IC, '', '', '', igs('Negativo'));
  prueba(R, 'Malaria', IC, '', '', '', [p('P. falciparum', 'Negativo', '', NEG), p('P. vivax', 'Negativo', '', NEG)]);
  prueba(R, 'Toxoplasmosis', IC, '', '', '', igs('Negativo'));
  prueba(R, 'Combo Aedes (dengue, zika, chikungunya)', IC, '', '', '', [
    ...seccion('Dengue', igs('Negativo')), ...seccion('Zika', igs('Negativo')), ...seccion('Chikungunya', igs('Negativo'))]);
  prueba(R, 'Combo multi-infeccioso', IC, '', '', '', [
    p('VIH', 'No reactor', '', REACTOR), p('Treponema pallidum', 'No reactor', '', REACTOR),
    p('HBsAg (hepatitis B)', 'Negativo', '', NEG), p('VHC (hepatitis C)', 'Negativo', '', NEG)]);
  prueba(R, 'Panel respiratorio', IC, '', '', '', [
    p('SARS-CoV-2', 'Negativo', '', NEG), p('Influenza A', 'Negativo', '', NEG), p('Influenza B', 'Negativo', '', NEG),
    p('Virus sincitial respiratorio', 'Negativo', '', NEG), p('Adenovirus', 'Negativo', '', NEG), p('Mycoplasma', 'Negativo', '', NEG)]);
  prueba(R, 'Panel TORCH', IC, '', '', '', [
    ...seccion('Toxoplasma', igs('Negativo')), ...seccion('Rubéola', igs('Negativo')),
    ...seccion('Citomegalovirus', igs('Negativo')), ...seccion('Herpes simple 1/2', igs('Negativo'))]);

  // ── Serología ──
  const S = 'Serología';
  prueba(S, 'Antiestreptolisina O (ASO)', LATEX, 'Igual o mayor de 200 UI/ml se considera positivo', 'UI/ml');
  prueba(S, 'Factor reumatoideo', LATEX, 'Igual o mayor de 20 UI/ml se considera positivo', 'UI/ml');
  prueba(S, 'Proteína C reactiva (PCR)', LATEX, 'Igual o mayor de 6 mg/L se considera positivo', 'mg/L');
  prueba(S, 'RPR', LATEX, 'No reactor');

  // ── Banco de sangre ──
  prueba('Banco de sangre', 'Grupo sanguíneo y Rh', 'Inmunoaglutinación', '', '', '', [
    p('Grupo sanguíneo', '', '', ['A', 'B', 'AB', 'O']), p('Factor Rh', '', '', ['Positivo', 'Negativo'])]);

  // ── Hematología ──
  const H = 'Hematología';
  prueba(H, 'Biometría hemática completa (BHC)', '', '', '', '', [
    ...seccion('Serie blanca', [
      p('Leucocitos', '5,000-10,000', 'mm³'), p('Linfocitos', '25-35', '%'), p('Segmentados', '55-65', '%'),
      p('Eosinófilos', '2-10', '%'), p('Monocitos', '0-2', '%'), p('Basófilos', '0-1', '%'),
      p('Blastos', 'Ausentes', '%', ['Ausentes', 'Presentes'])]),
    ...seccion('Serie roja', [
      p('Glóbulos rojos', '4.00-6.20', 'millones/mm³'), p('Hemoglobina', '11.0-17.0', 'g/dl'), p('Hematocrito', '35-45', '%'),
      p('VCM', '80-100', 'fl'), p('HCM', '26.0-34.0', 'pg'), p('CHCM', '31.0-35.5', 'g/dl')]),
    ...seccion('Serie plaquetaria', [p('Plaquetas', '150,000-450,000', 'mm³')])]);
  prueba(H, 'Velocidad de sedimentación (VSG)', '', 'Hombres menores de 50: 0-15 / Hombres de 50 o más: 0-20 / Mujeres menores de 50: 0-20 / Mujeres de 50 o más: 0-30', 'mm/h');
  prueba(H, 'Tiempo de sangría (TS)', '', 'Hasta 3', 'min');
  prueba(H, 'Tiempo de coagulación (TC)', '', 'Hasta 10', 'min');
  prueba(H, 'Reticulocitos', '', '0.5-2.0', '%');

  // ── Imagen: los estudios más frecuentes, para pedirlos sin armar el listado ──
  const img = [];
  const estudio = (categoria, nombre, metodo = '') => img.push({ tipo:'radiologia', categoria, nombre, metodo, referencia:'', unidad:'', reactivo:'', parametros:[] });
  const RX = 'Rayos X';
  [['Tórax PA', 'Proyección posteroanterior'], ['Tórax PA y lateral', 'PA y lateral'], ['Abdomen simple', 'De pie y acostado'],
   ['Cráneo AP y lateral'], ['Senos paranasales', 'Waters y Caldwell'], ['Columna cervical AP y lateral'], ['Columna dorsal AP y lateral'],
   ['Columna lumbosacra AP y lateral'], ['Pelvis AP'], ['Cadera AP y axial'], ['Hombro AP'], ['Codo AP y lateral'], ['Muñeca AP y lateral'],
   ['Mano AP y oblicua'], ['Rodilla AP y lateral'], ['Tobillo AP y lateral'], ['Pie AP y oblicua']].forEach(([n, m]) => estudio(RX, n, m));
  const US = 'Ultrasonido';
  ['Abdominal completo', 'Hepatobiliar', 'Renal y vías urinarias', 'Pélvico', 'Obstétrico', 'Transvaginal', 'Prostático',
   'Tiroides', 'Mamario', 'Testicular', 'Partes blandas', 'Doppler venoso de miembros inferiores', 'Doppler arterial de miembros inferiores']
    .forEach(n => estudio(US, n));
  const TC = 'Tomografía';
  ['Cráneo simple', 'Tórax', 'Abdomen y pelvis'].forEach(n => estudio(TC, n, 'Simple y contrastada según indicación'));
  estudio('Mamografía', 'Mamografía bilateral', 'Proyecciones craneocaudal y oblicua');

  return { laboratorio:lab, radiologia:img };
})();
