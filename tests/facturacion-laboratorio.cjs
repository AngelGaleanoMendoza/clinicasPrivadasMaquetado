// Facturación clínica: selección de peticiones, factura mixta y cobro posterior.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const fuente = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
function bloque(inicio, fin) {
  const a = fuente.indexOf(inicio);
  const b = fuente.indexOf(fin, a);
  assert(a >= 0 && b > a);
  return fuente.slice(a, b);
}
const C = {p:[{id:5,nombre:'Paciente',apellidos:'Uno'}],fact:[],factItems:[],labSolicitudes:[]};
for(const [id,clinica_id,paciente_id,cita_id] of [[1,8,5,7],[2,8,5,7],[3,8,5,9],[4,8,6,10],[5,6,5,7]]) {
  C.labSolicitudes.push({id,clinica_id,paciente_id,cita_id,tipo_examen:'Examen '+id,fecha_solicitud:'2026-12-11'});
}
const campos = new Map();
function campo(id) {
  if(!campos.has(id)) campos.set(id,{value:'',classList:{add(){}}});
  return campos.get(id);
}
const log = [], cobros = [], recibos = [];
let clinica = true, finanzas = true, fallo = false;
const ctx = vm.createContext({
  C, currentClinicaId:8, laboratorioLoadError:null, _FACT_ANULADA:['anulada','cancelada'],
  esClinicaLaboratorio:()=>clinica, hasPermiso:()=>finanzas, formatFecha:x=>x, escAttr:String, fmtC:String,
  generarNumFactura:()=>'', hoy:()=>'2026-12-11', initDatePickers(){},setTimeout(){},openModalOverlay(){},
  _porcentajeClinica:()=>null, _balanceManual:()=>false, reservarNumFactura:async()=>'F-01',
  document:{getElementById:campo,querySelector:()=>({})}, _lockSubmit:()=>true,
  _unlockSubmit:()=>log.push('desbloquear'), setLoading(){}, _docFactura:()=>({sing:'Factura',gen:'a'}),
  closeModal:()=>log.push('cerrar'), loadAll:async()=>{}, renderFinanzas(){}, refrescarLaboratorio:()=>log.push('actualizar'),
  pagarFactura:id=>cobros.push(id), verFacturaPDF:id=>recibos.push(id), toast:mensaje=>log.push(mensaje),
  _faltaFuncion:()=>false, sb:{rpc:async(nombre,args)=>{
    assert.equal(nombre,'facturar_examenes_laboratorio');
    log.push(JSON.parse(JSON.stringify(args)));
    return {error:fallo?{message:'La petición ya tiene factura.'}:null};
  }}
});
vm.runInContext('let facturaItems=[], _factItemCounter=0, editingFacturaId=null;\n'+
  bloque('function openModalFactura(', 'async function pagarFactura(')+
  bloque('const TIPOS_SERVICIO_FACTURA = [','let _repartoDisponible'),ctx);
const ejecutar = expr => vm.runInContext(expr,ctx);
const opciones = indice => Array.from(ejecutar('_opcionesLaboratorioFactura(facturaItems['+indice+']).map(s=>s.id)'));

(async () => {
  ejecutar('openModalFactura()');
  campo('fact-paciente').value='5';
  ejecutar("addFacturaItem('','laboratorio'); seleccionarSolicitudFactura(1,1); updateFactItem(1,'precio',75)");
  assert.deepEqual(opciones(0),[1,2,3]);
  ejecutar("addFacturaItem('','laboratorio')");
  assert.deepEqual(opciones(1),[2]);
  ejecutar("seleccionarSolicitudFactura(2,2); updateFactItem(2,'precio',120); addFacturaItem('Consulta','consulta',1,25)");
  fallo=true;
  await ejecutar('guardarFactura()');
  assert(!log.includes('cerrar'));
  assert(log.some(x=>typeof x==='string' && x.includes('ya tiene factura')));
  fallo=false; log.length=0;
  await ejecutar('guardarFactura()');
  const peticion = log.find(x=>x?.p_factura);
  assert.equal(peticion.p_factura.total,220);
  assert.equal(peticion.p_factura.cita_id,7);
  assert.equal(peticion.p_factura.paciente_id,5);
  assert.deepEqual(peticion.p_lineas.map(x=>x.laboratorio_solicitud_id),[1,2,undefined]);
  assert(log.includes('cerrar') && log.includes('actualizar'));
  ejecutar("addFacturaItem('Fracción 1','servicio',0.5,0.01); addFacturaItem('Fracción 2','servicio',0.5,0.01)");
  assert.equal(ejecutar('subtotalFactura()'),220.02);
  C.factItems.push({facturaId:15,laboratorioSolicitudId:1}); C.fact.push({id:15,estado:'pendiente'});
  ejecutar('abrirFacturaLaboratorio(C.labSolicitudes[0])'); assert.deepEqual(cobros,[15]);
  C.fact[0].estado='pagada';
  ejecutar('abrirFacturaLaboratorio(C.labSolicitudes[0])'); assert.deepEqual(recibos,[15]);
  C.fact[0].estado='anulada';
  ejecutar('abrirFacturaLaboratorio(C.labSolicitudes[0])'); assert.equal(ejecutar('facturaItems[0].laboratorioSolicitudId'),1);
  assert.equal(campo('fact-paciente').disabled,true);
  ejecutar('cambiarPacienteFactura()'); assert.equal(ejecutar('facturaItems[0].laboratorioSolicitudId'),null);
  finanzas=false;
  ejecutar('abrirFacturaLaboratorio(C.labSolicitudes[1])'); assert.equal(ejecutar('facturaItems[0].laboratorioSolicitudId'),null);
  clinica=false; assert.equal(ejecutar("_tiposParaFacturar().some(t=>t.id==='laboratorio')"),false);
  Object.assign(ctx,{currentUser:{name:'Caja'},customConfirm:async()=>true,renderFacturasList(){},
    document:{getElementById:campo,querySelector:()=>null}});
  C.fact[0].estado='pendiente'; C.factItems[0].tipo='laboratorio';
  vm.runInContext(bloque('async function pagarFactura(', 'let _pagandoFactura')+'let _pagandoFactura=false;',ctx);
  let estado='pendiente';
  ctx.sb.rpc=async(nombre,args)=>{
    assert.equal(nombre,'cobrar_examenes_laboratorio'); assert.equal(args.p_factura,15);
    const nuevo=estado==='pendiente'; estado='pagada';
    return {data:nuevo,error:null};
  };
  await ejecutar('pagarFactura(15)'); await ejecutar('pagarFactura(15)');
  assert(log.some(m=>typeof m==='string' && m.includes('ingreso registrado')));
  assert(log.some(m=>typeof m==='string' && m.includes('ya estaba pagada')));
  console.log('OK: selección por clínica, paciente y visita, factura mixta, reintento, cobro, anulación y permisos.');
})().catch(error=>{console.error(error); process.exitCode=1;});
