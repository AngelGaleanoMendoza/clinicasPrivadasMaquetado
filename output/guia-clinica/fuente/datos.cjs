// Datos de ejemplo de una clínica ficticia para las capturas del manual clínico y
// el video. Son filas como las devuelve Supabase (nombres de columna reales).
// La fecha de «hoy» en las capturas es HOY.
const HOY = '2026-12-15';
const LOGO = 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="26" fill="#0E7490"/><circle cx="60" cy="60" r="38" fill="#ECFEFF"/><path d="M52 34h16v18h18v16H68v18H52V68H34V52h18z" fill="#0E7490"/><path d="M60 98c-14-8-22-16-22-16" stroke="#67E8F9" stroke-width="5" fill="none" stroke-linecap="round"/></svg>`).toString('base64');
const CLINICA = {logo_url:LOGO, id:20, tipo:'clinica', nombre:'Clínica Santa Lucía', nombre_doctor:'Dra. Laura Méndez', especialidad:'Medicina interna',
  registro:'MINSA 24518', telefono:'2250 1234', email:'contacto@clinica-ejemplo.com', direccion:'Km 4 carretera a Masaya, Managua',
  nota_pie:'Atención de lunes a sábado'};
const USUARIO = {id:'u1', name:'Dra. Laura Méndez', nombre:'Dra. Laura Méndez', role:'Médico Admin.', avatar:'LM', key:'medico_admin', email:'laura@clinica-ejemplo.com', permisos:null};

function datosClinica() {
  const pacientes = [
    {id:1, nombre:'María José', apellidos:'Hernández Ruiz', identificacion:'Cédula: 001-150390-0004K', fecha_nac:'1990-03-15', sexo:'F', sangre:'O+', telefono:'8888 1234', email:'mariajose@correo-ejemplo.com', direccion:'Bo. San Judas, Managua', alergias:'Penicilina', estado:'activo', emergencia:'Pedro Hernández · 8777 0000', fecha_registro:'2026-06-02', expediente:'CSL2026-001'},
    {id:2, nombre:'Carlos Alberto', apellidos:'Mejía Torres', identificacion:'Cédula: 001-020185-0012A', fecha_nac:'1985-01-02', sexo:'M', sangre:'A+', telefono:'8777 5555', direccion:'Col. Centroamérica, Managua', alergias:'', estado:'activo', fecha_registro:'2026-07-10', expediente:'CSL2026-002'},
    {id:3, nombre:'Rosa Elena', apellidos:'Gutiérrez López', identificacion:'Cédula: 001-020154-0064E', fecha_nac:'1954-01-02', sexo:'F', sangre:'B+', telefono:'8666 4321', direccion:'Ciudad Sandino', alergias:'Ninguna conocida', estado:'activo', fecha_registro:'2026-08-21', expediente:'CSL2026-003'},
    {id:4, nombre:'Jorge Luis', apellidos:'Pérez Castillo', identificacion:'Cédula: 041-100798-0001B', fecha_nac:'1998-07-10', sexo:'M', telefono:'8555 1122', estado:'activo', fecha_registro:'2026-11-30', expediente:'CSL2026-004'},
    {id:5, nombre:'Ana Sofía', apellidos:'Martínez Vega', identificacion:'Cédula: 001-250602-0010C', fecha_nac:'2002-06-25', sexo:'F', telefono:'8444 9988', estado:'activo', fecha_registro:'2026-12-01', expediente:'CSL2026-005'},
  ];
  const citas = [
    {id:101, paciente_id:1, medico_id:'u1', fecha:HOY, hora:'08:00', duracion_min:30, motivo:'Control de presión arterial', tipo:'control', estado:'confirmada'},
    {id:102, paciente_id:3, medico_id:'u1', fecha:HOY, hora:'08:30', duracion_min:30, motivo:'Revisión de exámenes', tipo:'consulta', estado:'pendiente'},
    {id:103, paciente_id:2, medico_id:'u2', fecha:HOY, hora:'09:00', duracion_min:30, motivo:'Dolor abdominal', tipo:'consulta', estado:'confirmada'},
    {id:104, paciente_id:4, medico_id:'u1', fecha:HOY, hora:'10:00', duracion_min:30, motivo:'Primera consulta', tipo:'primera_vez', estado:'pendiente'},
    {id:105, paciente_id:5, medico_id:'u2', fecha:'2026-12-16', hora:'11:00', duracion_min:30, motivo:'Chequeo general', tipo:'consulta', estado:'pendiente'},
    {id:106, paciente_id:1, medico_id:'u1', fecha:'2026-11-17', hora:'08:00', duracion_min:30, motivo:'Control', tipo:'control', estado:'completada'},
    {id:107, paciente_id:3, medico_id:'u1', fecha:'2026-12-01', hora:'09:30', duracion_min:30, motivo:'Dolor de rodilla', tipo:'consulta', estado:'completada'},
    {id:108, paciente_id:2, medico_id:'u2', fecha:'2026-12-10', hora:'15:00', duracion_min:30, motivo:'Seguimiento', tipo:'control', estado:'cancelada', motivo_cancelacion:'Paciente reprogramó'},
  ];
  const notas = [
    {id:201, paciente_id:1, cita_id:106, tipo:'evolucion', fecha:'2026-11-17', titulo:'Control de hipertensión', estado:'finalizada', profesional_id:'u1', profesional_nombre:'Dra. Laura Méndez', profesional_especialidad:'Medicina interna',
      contenido:'Paciente femenina de 36 años con HTA en tratamiento con losartán 50 mg/día. Refiere buena adherencia. PA 132/84 mmHg. Se mantiene tratamiento y se indican exámenes de control.',
      signos:{pa:'132/84', fc:'76', fr:'16', temp:'36.6', peso:'64', talla:'160', spo2:'98'}},
    {id:202, paciente_id:3, cita_id:107, tipo:'evolucion', fecha:'2026-12-01', titulo:'Gonalgia derecha', estado:'finalizada', profesional_id:'u1', profesional_nombre:'Dra. Laura Méndez', profesional_especialidad:'Medicina interna',
      contenido:'Dolor en rodilla derecha de 2 semanas, mecánico, sin trauma. Crepitación leve. Se indica analgesia, fisioterapia y radiografía de rodilla.'},
    {id:203, paciente_id:2, tipo:'evolucion', fecha:'2026-12-10', titulo:'Dolor abdominal', estado:'borrador', profesional_id:'u2', profesional_nombre:'Dr. Pablo Soto',
      contenido:'Dolor epigástrico de 3 días, relacionado con comidas. Pendiente completar examen físico.'},
  ];
  const medicaciones = [
    {id:301, paciente_id:1, receta_id:'R-1001', fecha_emision:'2026-11-17', prescriptor_id:'u1', prescriptor_nombre:'Dra. Laura Méndez', prescriptor_especialidad:'Medicina interna',
      diagnostico:'Hipertensión arterial esencial', nombre:'Losartán 50 mg tabletas', dosis:'1 tableta', frecuencia:'Cada 24 horas', inicio:'2026-11-17', fin:'2027-02-17', via:'oral', estado:'activa', indicaciones:'Tomar en la mañana'},
    {id:302, paciente_id:1, receta_id:'R-1001', fecha_emision:'2026-11-17', prescriptor_id:'u1', prescriptor_nombre:'Dra. Laura Méndez', prescriptor_especialidad:'Medicina interna',
      diagnostico:'Hipertensión arterial esencial', nombre:'Ácido acetilsalicílico 100 mg', dosis:'1 tableta', frecuencia:'Cada 24 horas', inicio:'2026-11-17', fin:'2027-02-17', via:'oral', estado:'activa', indicaciones:'Después del almuerzo'},
    {id:303, paciente_id:3, receta_id:'R-1002', fecha_emision:'2026-12-01', prescriptor_id:'u1', prescriptor_nombre:'Dra. Laura Méndez', prescriptor_especialidad:'Medicina interna',
      diagnostico:'Gonalgia derecha', nombre:'Paracetamol 500 mg tabletas', dosis:'2 tabletas', frecuencia:'Cada 8 horas', inicio:'2026-12-01', fin:'2026-12-08', via:'oral', estado:'completada', indicaciones:'Con alimentos'},
  ];
  const expediente = [
    {id:401, paciente_id:1, peso:64, talla:160, presion:'132/84', temperatura:36.6, enfermedades_cronicas:'Hipertensión arterial (2022)', cirugias_previas:'Apendicectomía (2010)',
      antecedentes_familiares:'Madre con diabetes tipo 2', vacunas:'COVID-19, influenza 2026', habito_tabaco:'no', habito_alcohol:'ocasional', actividad_fisica:'moderada', ocupacion:'Contadora', estado_civil:'Casada'},
    {id:402, paciente_id:3, peso:70, talla:155, presion:'128/80', enfermedades_cronicas:'Diabetes tipo 2', antecedentes_familiares:'Padre con cardiopatía', habito_tabaco:'no', habito_alcohol:'no', actividad_fisica:'sedentario', ocupacion:'Jubilada', estado_civil:'Viuda'},
  ];
  const profiles = [
    {id:'u1', nombre:'Dra. Laura Méndez', rol:'medico_admin', especialidad:'Medicina interna', email:'laura@clinica-ejemplo.com', clinica_id:20},
    {id:'u2', nombre:'Dr. Pablo Soto', rol:'medico', especialidad:'Medicina general', email:'pablo@clinica-ejemplo.com', clinica_id:20},
    {id:'u3', nombre:'Karla Rivas', rol:'recepcion', email:'karla@clinica-ejemplo.com', clinica_id:20},
  ];
  const procedimientos = [
    {id:501, paciente_id:3, procedimiento:'Infiltración de rodilla', servicio:'procedimiento', categoria:'traumatologia', tipo:'terapeutico', fecha:'2026-12-08', hora:'10:00',
      profesional_id:'u1', profesional_nombre:'Dra. Laura Méndez', estado:'realizado', prioridad:'normal', lateralidad:'derecha', diagnostico_indicacion:'Gonartrosis derecha',
      procedimiento_realizado:'Infiltración intraarticular con corticoide', complicaciones:'Ninguna', consentimiento_informado:true, consentimiento_fecha:'2026-12-08', adjuntos:[]},
    {id:502, paciente_id:1, procedimiento:'Electrocardiograma', servicio:'procedimiento', categoria:'cardiologia', tipo:'diagnostico', fecha:HOY, hora:'11:00',
      profesional_id:'u1', profesional_nombre:'Dra. Laura Méndez', estado:'programado', prioridad:'normal', diagnostico_indicacion:'Control de HTA', adjuntos:[]},
  ];
  // Órdenes médicas con resultados (pruebas del listado base del sistema).
  const ordenes = [
    {id:601, paciente_id:3, tipo:'laboratorio', fecha:'2026-12-01', estado:'completada', prioridad:'normal', solicitante_nombre:'Dra. Laura Méndez', diagnostico:'Control de diabetes',
      resultado_fecha:'2026-12-02', creado_por:'Dra. Laura Méndez', items:[
        {examenId:'base-laboratorio-0', nombre:'Glucosa', categoria:'Química', metodo:'GOD-PAP', referencia:'75-115', unidad:'mg/dl', reactivo:'Human', parametros:[], resultado:'142', observacion:'En ayunas', validadoPor:'Lic. Marta Castro', validadoEn:'2026-12-02T09:40:00-06:00'},
        {examenId:'base-laboratorio-5', nombre:'HbA1C (hemoglobina glicosilada)', categoria:'Química', metodo:'Turbidimetría', referencia:'', unidad:'', reactivo:'Human', resultado:'', observacion:'', validadoPor:'Lic. Marta Castro', validadoEn:'2026-12-02T09:40:00-06:00', parametros:[
          {nombre:'Glicemia', referencia:'Normal: menor de 99 mg/dl / Prediabetes: 100 a 125 mg/dl / Diabetes: 126 mg/dl o más', unidad:'mg/dl', resultado:'142'},
          {nombre:'Hemoglobina glicosilada', referencia:'ADA: menor de 5.7 % normal / 5.7 a 6.4 % prediabetes / 6.5 % o más diabetes', unidad:'%', resultado:'7.2'}]},
        {examenId:'base-laboratorio-1', nombre:'Creatinina', categoria:'Química', metodo:'Cinético', referencia:'Mujeres 0.6-1.1 mg/dl / Hombres 0.7-1.4 mg/dl', unidad:'mg/dl', parametros:[], resultado:'0.9', observacion:'', validadoPor:'Lic. Marta Castro', validadoEn:'2026-12-02T09:40:00-06:00'}]},
    {id:602, paciente_id:3, tipo:'laboratorio', fecha:'2026-09-02', estado:'completada', prioridad:'normal', solicitante_nombre:'Dra. Laura Méndez', diagnostico:'Control de diabetes', resultado_fecha:'2026-09-03', items:[
        {nombre:'Glucosa', categoria:'Química', referencia:'75-115', unidad:'mg/dl', parametros:[], resultado:'168', observacion:''},
        {nombre:'Creatinina', categoria:'Química', referencia:'Mujeres 0.6-1.1 mg/dl / Hombres 0.7-1.4 mg/dl', unidad:'mg/dl', parametros:[], resultado:'1.0', observacion:''}]},
    {id:603, paciente_id:1, tipo:'laboratorio', fecha:HOY, estado:'solicitada', prioridad:'normal', solicitante_nombre:'Dra. Laura Méndez', diagnostico:'Control de hipertensión', items:[]},
    {id:604, paciente_id:3, tipo:'radiologia', fecha:'2026-12-01', estado:'en_proceso', prioridad:'urgente', solicitante_nombre:'Dra. Laura Méndez', diagnostico:'Gonalgia derecha', items:[
        {examenId:'base-radiologia-14', nombre:'Rodilla AP y lateral', categoria:'Rayos X', metodo:'', referencia:'', unidad:'', parametros:[], resultado:'', observacion:''}]},
  ];
  const examenes = [
    {id:701, paciente_id:3, categoria:'laboratorio', tipo:'hematologia', titulo:'Biometría hemática externa', fecha:'2026-11-20', origen:'externo', centro_laboratorio:'Laboratorio Central', profesional_responsable:'Lic. Ana Torres',
      hallazgos:'Hemoglobina 12.8 g/dl. Leucocitos 6,900.', conclusion:'Dentro de límites normales.', archivo_url:'', archivo_tipo:'application/pdf', archivo_nombre:'biometria-externa.pdf', tamano:184000, subido_por:'Karla Rivas'},
    {id:702, paciente_id:3, categoria:'imagenes', tipo:'radiografia', titulo:'Rayos X de rodilla derecha', fecha:'2026-12-02', origen:'interno', profesional_responsable:'Dra. Laura Méndez',
      hallazgos:'Disminución del espacio articular medial.', conclusion:'Gonartrosis grado II.', archivo_url:'', archivo_tipo:'image/jpeg', archivo_nombre:'rx-rodilla.jpg', tamano:420000, subido_por:'Dra. Laura Méndez'},
  ];
  return {pacientes, citas, notas, medicaciones, expediente, profiles, procedimientos, ordenes, examenes};
}

module.exports = {HOY, CLINICA, USUARIO, datosClinica};
