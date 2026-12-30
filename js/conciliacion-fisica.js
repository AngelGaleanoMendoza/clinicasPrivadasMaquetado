// Las únicas escrituras de esta pantalla ocurren al confirmar la revisión de Supabase.
const ConciliacionFisica = (() => {
  'use strict';
  const campo = nombre => document.getElementById('cf-'+nombre);
  const permitido = () => esEmpresaMedica() && hasPermiso('inventario') &&
    (currentUser?.key==='admin_empresa' || isSuperAdmin());
  const cantidad = n => n == null ? '—' : _cant(n);
  const importe = n => n == null ? '—' : fmtC(n);
  const costo = n => n == null ? '—' : _fmtCostoUnitario(Number(n));
  const normal = s => String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const esTraslado = f => /\b(?:traslad\w*|transfer\w*|mandar\w*|sumarl\w*)\b/.test(normal(f.nota));
  const requiereRevision = f => f.ajustar_costo || f.rectifica || f.estado==='costo' || f.estado==='traslado' || f.stock!==f.existencia ||
    (f.stock!==f.kardex && f.estado!=='reparar') || (f.importe==null && f.delta!==0) ||
    (f.conteo>0 && /\b(?:sacalo|sacarl[oa]|quitarl[oa]|eliminarl[oa])\b/.test(normal(f.nota)));

  // Solo proponer el par cuando las dos notas de traslado se corresponden, la
  // marca de destino aparece en la nota de origen y las cantidades se compensan.
  function vincular(filas) {
    const pares = new Map();
    const cambio = f => Math.round(1000*(f.conteo-f.existencia));
    const candidatos = filas.filter(f=>esTraslado(f) && f.conteo!=null);
    for (const origen of candidatos.filter(f=>cambio(f)<0)) {
      const palabras = normal(origen.nota).match(/[a-z]{4,}/g)||[];
      const destinos = candidatos.filter(f=>cambio(f)===-cambio(origen) && f.unidad===origen.unidad &&
        palabras.some(p=>normal(f.nombre).split(/[^a-z]+/).includes(p) && !normal(origen.nombre).split(/[^a-z]+/).includes(p)));
      if (destinos.length!==1 || pares.has(destinos[0].fila))
        throw new Error('No se identifica un destino único para el traslado de la fila '+origen.fila+'. Revisa ambas marcas y cantidades.');
      pares.set(origen.fila,destinos[0].fila);
      pares.set(destinos[0].fila,origen.fila);
    }
    return filas.map(({fila,nombre,unidad,existencia,conteo,pendiente,nota,costo_excel,valor_excel,solo_referencia,marcada})=>{
      if (esTraslado({nota}) && !pares.has(fila))
        throw new Error('Revisa la fila '+fila+'. El traslado debe incluir ambos productos en amarillo.');
      const datos={fila,nombre,unidad,existencia,conteo,pendiente,nota,par:pares.get(fila)??null};
      if (costo_excel!==undefined) Object.assign(datos,{costo_excel,valor_excel,solo_referencia,marcada});
      return datos;
    });
  }

  function leer(archivo) {
    if (!/\.xlsx$/i.test(archivo.name) || archivo.size>5*1024*1024)
      throw new Error('Selecciona un Excel .xlsx de hasta 5 MB.');
    return new Promise((resolve,reject)=>{
      const worker = new Worker('js/conteo-fisico-worker.js?v=20261230valor');
      const finalizar = (error,datos) => {
        clearTimeout(timer);
        worker.terminate();
        if (error) reject(new Error(error)); else resolve(datos);
      };
      const timer = setTimeout(()=>finalizar('El archivo tardó demasiado en abrirse. Revisa su contenido.'),30000);
      worker.onerror = ()=>finalizar('No se pudo abrir el lector de Excel. Vuelve a cargar la página.');
      worker.onmessage = ({data})=>finalizar(data.error,data);
      archivo.arrayBuffer().then(buffer=>worker.postMessage(buffer,[buffer])).catch(e=>finalizar(e.message));
    });
  }

  let sesion;
  function activa(s) {
    return s===sesion && currentClinicaId===s.empresa && currentUser===s.usuario && permitido() &&
      document.getElementById('modal-conteo').classList.contains('open');
  }
  function mensaje(texto,alerta=false) {
    campo('mensaje').textContent=texto;
    campo('mensaje').classList.toggle('cf-alerta',alerta);
  }
  function seleccion(s) {
    const elegidos=[];
    for (const el of campo('vista').querySelectorAll('[data-fila]')) {
      if (el.tagName==='SELECT' ? !el.value : !el.checked) continue;
      const f=s.porFila.get(Number(el.dataset.fila));
      if (!f || f.solo_referencia) continue;
      const item={fila:f.fila,motivo:el.value};
      if (f.ajustar_costo) item.acepta_costo=true;
      if (f.rectifica) item.acepta_rectificacion=true;
      elegidos.push(item);
    }
    return elegidos;
  }
  function actualizar(s) {
    const filas=s.plan?.filas||[], elegidos=seleccion(s);
    const seleccionadas=elegidos.map(e=>s.porFila.get(e.fila));
    let centavos=0, sinCosto=0;
    for (const f of seleccionadas) {
      if (!f.delta) continue;
      if (f.importe==null) sinCosto++;
      else centavos+=Math.sign(f.delta)*Math.round(100*f.importe);
    }
    const costos=seleccionadas.filter(f=>f.ajustar_costo).length;
    const label=s.plan?.valoracion?'Movimientos a costo':'Ajustes valorados';
    campo('resumen').textContent=filas.length?
      `${elegidos.length} de ${filas.length} filas · ${label} ${fmtC(centavos/100)}${sinCosto?' · '+sinCosto+' sin costo':''}${costos?' · '+costos+' con cambio de costo':''}`:'';
    campo('confirmar').disabled=s.ocupado || !elegidos.length || !!s.plan?.aviso || s.fecha!==campo('fecha').value;
    campo('revisar').disabled=s.ocupado || !s.datos || !campo('fecha').value;
    for (const id of ['archivo','fecha','cerrar']) campo(id).disabled=s.ocupado;
    for (const el of campo('vista').querySelectorAll('input,select,button')) el.disabled=s.ocupado;
  }
  function limpiar(s) {
    s.plan=null;
    s.porFila=null;
    campo('vista').replaceChildren();
    actualizar(s);
  }
  function control(f) {
    if (f.estado==='bloqueado') {
      const falta=f.conteo==null?'F'+f.fila+' está vacía. Introduce el conteo en el Excel solo si lo verificaste. ':'';
      return '<strong>Revisar</strong><small>'+escAttr(falta+f.aviso)+'</small>';
    }
    if (f.estado==='igual') return '<strong>Ya coincide</strong><small>Sin cambios</small>';
    if (f.solo_referencia || f.estado==='referencia') return '<strong>Solo referencia</strong><small>Sin conteo ni ajuste</small>';
    if (f.estado==='pendiente') return `<select data-fila="${f.fila}" aria-label="Destino de la fila ${f.fila}">
      <option value="">Sin cambios</option><option value="muestra">Baja por muestra</option>
      <option value="obsoleto">Baja por obsolescencia</option></select><small>Sin conteo. La baja deja cero al corte.</small>`;
    const traslado=f.estado==='traslado', revisar=requiereRevision(f);
    const accion=f.estado==='costo'?'Actualizar costo':
      f.estado==='reparar'?(f.ajustar_costo?'Corregir ficha y costo':'Corregir solo la ficha'):
      (traslado?'Traslado ':'Ajuste ')+(f.delta>0?'+':'')+cantidad(f.delta);
    const aclaracion=['reparar','costo'].includes(f.estado)?'Sin movimiento adicional':
      (traslado?'Con fila '+f.par+' · ':'')+(f.importe==null?'Sin costo registrado':fmtC(f.importe));
    const cambia=f.ajustar_costo && !['reparar','costo'].includes(f.estado);
    return `<label><input type="checkbox" data-fila="${f.fila}" value="${traslado?'traslado':'conteo'}" ${revisar?'':'checked'}>${accion}${cambia?' y costo':''}</label>
      ${f.rectifica?'<strong class="cf-rectifica">Rectifica el mismo corte</strong>':''}
      <small>${aclaracion}${revisar?' · Verificar':''}</small>`;
  }
  function tablaValorada(filas) {
    const titulos='<div class="cf-compara cf-leyenda"><span></span><span>Unidades</span><span>Costo unitario</span><span>Valor total</span></div>';
    return `<table class="cf-tabla cf-valorada"><thead><tr>
      <th>Producto</th><th>${titulos}</th><th>Acción al corte</th>
      </tr></thead><tbody>${filas.map(f=>`<tr class="${['pendiente','bloqueado'].includes(f.estado)?'cf-alerta':''}">
      <td><b>${escAttr(f.nombre)}</b>
        <small>Fila ${f.fila} · ${escAttr(f.unidad)}${f.marcada?' · Amarilla':''}</small>
        ${f.nota?'<small>'+escAttr(f.nota)+'</small>':''}
        <small>Ficha al corte ${cantidad(f.stock)} · Kárdex ${cantidad(f.kardex)}</small>
      </td>
      <td>${titulos}
        <div class="cf-compara"><span>Sistema</span><span>${cantidad(f.actual??f.stock)}</span>
          <span>${costo(f.costo_anterior)}</span><span>${importe(f.valor_anterior)}</span></div>
        <div class="cf-compara cf-meta"><span>Excel</span><span>${cantidad(f.conteo)}</span>
          <span>${costo(f.costo_excel)}</span><span>${importe(f.valor_excel)}</span></div>
      </td>
      <td>${control(f)}${f.posterior && f.nuevo!=null?'<small>Con operaciones posteriores → '+cantidad(f.nuevo)+'</small>':''}</td>
      </tr>`).join('')}</tbody></table>`;
  }
  function vistaValorada(plan) {
    const {filas,valor_excel,valor_sistema,sin_costo,posteriores,fuera_excel=[]}=plan;
    const diferencia=valor_excel==null || valor_sistema==null || sin_costo>0 ? null :
      (Math.round(valor_excel*100)-Math.round(valor_sistema*100))/100;
    const sinAccion=f=>['igual','referencia'].includes(f.estado);
    const otras=filas.filter(sinAccion);
    const revisar=filas.filter(f=>!sinAccion(f));
    const bloqueadas=revisar.filter(f=>f.estado==='bloqueado').length;
    const hayCantidades=revisar.some(marcarCantidad);
    return `<div class="cf-totales">
      <div>Objetivo del Excel<b>${importe(valor_excel)}</b></div>
      <div>Sistema actual<b>${importe(valor_sistema)}</b></div>
      <div>Excel − sistema<b>${importe(diferencia)}</b></div>
      </div>
      ${sin_costo?'<p class="cf-nota">Productos sin costo en el sistema: '+Number(sin_costo)+'. Falta valorarlos para comparar el total.</p>':''}
      ${posteriores?'<p class="cf-nota">El valor actual incluye movimientos posteriores al corte. Estos se conservan al ajustar el conteo.</p>':''}
      ${fuera_excel.length?`<details class="cf-nota"><summary>Productos con saldo fuera del Excel (${fuera_excel.length}). Se conservan sin cambios.</summary>
        ${fuera_excel.map(f=>`<p>${escAttr(f.nombre)} · ${cantidad(f.stock)} ${escAttr(f.unidad)}</p>`).join('')}</details>`:''}
      <div class="cf-barra">
        <b>${revisar.length} de ${filas.length} por revisar${bloqueadas?' · '+bloqueadas+' con bloqueo':''}</b>
        <div class="cf-acciones">
          ${hayCantidades?'<button class="btn btn-secondary btn-sm" type="button" id="cf-cantidades">Marcar solo cantidades</button>':''}
          <button class="btn btn-secondary btn-sm" type="button" id="cf-desmarcar">Desmarcar todo</button>
        </div>
      </div>
      ${revisar.length?tablaValorada(revisar):''}
      ${otras.length?`<details><summary>Ver filas sin ajustes (${otras.length})</summary>${tablaValorada(otras)}</details>`:''}`;
  }
  function marcarCantidad(f) {
    return ['ajuste','reparar'].includes(f.estado) && f.conteo!=null && !f.ajustar_costo && !f.rectifica && !f.par && !f.solo_referencia;
  }
  function mostrar(s) {
    const {filas,aviso,valoracion}=s.plan;
    s.porFila=new Map(filas.map(f=>[f.fila,f]));
    const contar=estado=>filas.filter(f=>f.estado===estado).length;
    const bloqueadas=contar('bloqueado');
    const sinConteo=filas.filter(f=>f.conteo==null).length;
    const notaFecha=s.fecha!==s.datos.fecha?' El título indica '+formatFecha(s.datos.fecha)+'.':'';
    const ayuda=valoracion?' Revisa y marca por separado los costos, traslados y rectificaciones. Solo se aplican las filas seleccionadas.':
      ' Si el kárdex ya coincide, solo se corrige la ficha. Revisa las filas sin marcar.';
    mensaje(aviso || 'Revisión al '+formatFecha(s.fecha)+'.'+notaFecha+ayuda,!!aviso);
    campo('vista').innerHTML=valoracion?vistaValorada(s.plan):`<div class="cf-barra"><b>${filas.length} filas amarillas</b>
      <span>${contar('igual')} coinciden · ${sinConteo} sin conteo · ${bloqueadas} ${bloqueadas===1?'bloqueada':'bloqueadas'}</span>
      <button class="btn btn-secondary btn-sm" type="button" id="cf-desmarcar">Desmarcar todo</button></div>
      <table class="cf-tabla"><thead><tr><th>Producto</th><th>Excel</th><th>Ficha</th><th>Kárdex</th><th>Físico</th><th>Acción al corte</th></tr></thead>
      <tbody>${filas.map(f=>`<tr class="${['pendiente','bloqueado'].includes(f.estado)?'cf-alerta':''}">
        <td><b>${escAttr(f.nombre)}</b><small>Fila ${f.fila} · ${escAttr(f.unidad)}${f.nota?' · '+escAttr(f.nota):''}</small></td>
        <td data-col="Excel">${cantidad(f.existencia)}</td><td data-col="Ficha">${cantidad(f.stock)}</td>
        <td data-col="Kárdex">${cantidad(f.kardex)}</td><td data-col="Físico"><b>${cantidad(f.conteo)}</b></td>
        <td>${control(f)}${f.posterior && f.nuevo!=null?'<small>Con operaciones posteriores → '+cantidad(f.nuevo)+'</small>':''}</td>
      </tr>`).join('')}</tbody></table>`;
    if (campo('cantidades')) campo('cantidades').onclick=()=>{
      if (s.ocupado) return;
      for (const el of campo('vista').querySelectorAll('[data-fila]')) {
        if (el.tagName==='SELECT') el.value='';
        else el.checked=marcarCantidad(s.porFila.get(Number(el.dataset.fila)));
      }
      actualizar(s);
    };
    campo('desmarcar').onclick=()=>{
      if(s.ocupado) return;
      for(const el of campo('vista').querySelectorAll('[data-fila]')) {
        if(el.tagName==='SELECT') el.value=''; else el.checked=false;
      }
      actualizar(s);
    };
    campo('vista').onchange=({target})=>{
      const f=s.porFila.get(Number(target.dataset.fila));
      if (f?.par) {
        const par=campo('vista').querySelector('input[data-fila="'+f.par+'"]');
        if (par && s.porFila.get(f.par)?.par===f.fila) par.checked=target.checked;
        else target.checked=false;
      }
      actualizar(s);
    };
  }

  function errorVisible(error) {
    if (['PGRST202','PGRST205','42P01','42883'].includes(error?.code))
      return 'Falta actualizar la base de datos. Ejecuta migracion_conciliacion_fisica.sql en Supabase.';
    return error?.message || 'No se pudo completar la operación. Revisa la conexión y el historial.';
  }
  async function rpc(s,seleccionadas) {
    const {data,error}=await sb.rpc('conciliar_inventario_fisico',{
      p_clinica:s.empresa,p_fecha:s.fecha,p_filas:s.datos.filas,p_confirmar:!!seleccionadas,
      p_revision:s.plan?.revision??null,p_seleccion:seleccionadas||[]
    });
    if (error) throw error;
    if (!seleccionadas && s.datos.valoracion && data?.valoracion!==true)
      throw new Error('Para comparar y aplicar los costos del Excel, ejecuta migracion_conciliacion_fisica.sql en Supabase y vuelve a revisar.');
    return data;
  }
  async function revisar(s,archivo) {
    if (!activa(s) || s.ocupado) return;
    s.ocupado=true;
    if (archivo) {
      s.datos=null;
      campo('fecha').value='';
    }
    limpiar(s);
    mensaje('Leyendo el conteo y verificando los movimientos…');
    try {
      if (archivo) {
        const datos=await leer(archivo);
        if (!activa(s)) return;
        s.datos={fecha:datos.fecha,filas:vincular(datos.filas),valoracion:datos.valoracion===true};
        if (datos.fechaHoja && datos.fechaHoja!==datos.fecha) {
          mensaje(`Se leyeron ${datos.filas.length} filas${datos.valoracion?'':' amarillas'}. La pestaña indica ${formatFecha(datos.fechaHoja)} y el título ${formatFecha(datos.fecha)}. Elige la fecha real del conteo y pulsa «Volver a revisar».`,true);
          return;
        }
        campo('fecha').value=datos.fecha;
      }
      s.fecha=campo('fecha').value;
      const plan=await rpc(s);
      if (!activa(s)) return;
      s.plan=plan;
      mostrar(s);
    } catch (e) {
      if (activa(s)) mensaje(errorVisible(e),true);
    } finally {
      s.ocupado=false;
      if (activa(s)) actualizar(s);
    }
  }
  async function historial(s) {
    const recibos=campo('recibos');
    const turno=++s.historial;
    recibos.textContent='Consultando comprobantes…';
    try {
      const {data,error}=await sb.from('conciliaciones_fisicas').select('id,fecha,filas,creado_en')
        .eq('clinica_id',s.empresa).order('creado_en',{ascending:false}).limit(10);
      if (error) throw error;
      if (!activa(s) || turno!==s.historial) return;
      recibos.innerHTML=data.length?'<small>Últimas 10 confirmaciones</small>'+data.map(c=>`<details>
        <summary>${formatFecha(c.fecha)} · ${c.filas.length} filas · ${escAttr(c.id.slice(0,8))}</summary>
        ${c.filas.map(f=>`<p>${escAttr(f.nombre)} · Fila ${f.fila} · ${cantidad(f.stock)} → ${cantidad(f.objetivo)} ${escAttr(f.unidad)}
          · ${f.movimiento?'Movimiento '+escAttr(f.movimiento)+' · '+escAttr(f.motivo):'Sin movimiento nuevo'}
          ${f.ajustar_costo?' · Costo base '+costo(f.costo_anterior)+' → '+costo(f.costo_excel)+' · Valor '+importe(f.valor_anterior)+' → '+importe(f.valor_excel):''}
          ${f.rectifica?' · Rectificación del corte':''}</p>`).join('')}
        </details>`).join(''):'Todavía no hay conciliaciones.';
    } catch(e) { if (activa(s) && turno===s.historial) recibos.textContent=errorVisible(e); }
  }
  async function confirmar(s) {
    const elegidos=seleccion(s);
    if (!activa(s) || s.ocupado || !elegidos.length || !s.plan || s.plan.aviso || s.fecha!==campo('fecha').value) return;
    s.ocupado=true;
    actualizar(s);
    let guardado=false;
    try {
      const bajas=elegidos.filter(e=>['muestra','obsoleto'].includes(e.motivo)).length;
      const costos=elegidos.filter(e=>e.acepta_costo).length;
      const rectificaciones=elegidos.filter(e=>e.acepta_rectificacion).length;
      const pregunta=customConfirm({title:'Confirmar conciliación física',icon:'📦',okText:'Guardar ajustes',
        msg:`<strong>${escAttr(currentClinica.nombre)} · ${formatFecha(s.fecha)}</strong><br>
          ${escAttr(campo('resumen').textContent)}<br>
          ${bajas?'<b>Bajas ('+bajas+'). La existencia al corte quedará en cero.</b><br>':''}
          ${costos?'<b>Cambios de costo ('+costos+').</b> Se aplicará el costo del Excel a la ficha y a los lotes disponibles. Se conservan las facturas.<br>':''}
          ${rectificaciones?'<b>Rectificaciones ('+rectificaciones+').</b> Se corregirán saldos ya conciliados en este corte.<br>':''}
          Confirma que el conteo corresponde a toda la empresa en esa fecha. Las ventas y compras se conservan.${s.plan.valoracion?'':' Cada producto solo se puede conciliar una vez por fecha.'}`});
      openModalOverlay('modal-confirm');
      const ok=await pregunta;
      document.getElementById('modal-confirm').style.zIndex='';
      if (!ok || !activa(s) || s.fecha!==campo('fecha').value) return;
      mensaje('Guardando las correcciones seleccionadas…');
      const comprobante=await rpc(s,elegidos);
      guardado=true;
      if (!activa(s)) return;
      const sinAplicar=s.plan.filas.filter(f=>!['igual','referencia'].includes(f.estado)).length-comprobante.filas.length;
      const reparadas=comprobante.filas.filter(f=>!f.movimiento).length;
      const valoracion=s.plan.valoracion;
      const detalle=valoracion?` Cambios de costo: ${costos}. Rectificaciones: ${rectificaciones}.`:'';
      const recibo=`Comprobante ${comprobante.id.slice(0,8)} · ${comprobante.filas.length} filas confirmadas, ${reparadas} sin movimiento nuevo.${detalle}`;
      limpiar(s);
      mensaje(recibo+(valoracion?' Verificando el inventario guardado…':` ${sinAplicar} sin aplicar. Consulta el historial o vuelve a revisar.`));
      campo('historial').open=true;
      historial(s);
      await loadAll();
      if (!activa(s)) return;
      renderInventario();
      if (valoracion) {
        // Una confirmación puede ser parcial. Volver a consultar antes de dar el saldo por conciliado.
        const actualizado=await rpc(s);
        if (!activa(s)) return;
        s.plan=actualizado;
        mostrar(s);
        for (const el of campo('vista').querySelectorAll('input[data-fila]')) el.checked=false;
        const pendientes=actualizado.filas.filter(f=>!['igual','referencia'].includes(f.estado)).length;
        const coincide=!pendientes && !actualizado.fuera_excel.length && !actualizado.posteriores &&
          !actualizado.sin_costo && actualizado.valor_sistema!=null && actualizado.valor_sistema===actualizado.valor_excel;
        const resultado=coincide?'El inventario coincide con el Excel. Total verificado de '+importe(actualizado.valor_sistema)+'.':
          (pendientes?pendientes+' filas por revisar. ':'')+'Revisa la comparación antes de dar el inventario por conciliado.';
        mensaje(recibo+' '+(actualizado.aviso||resultado),!!actualizado.aviso||!coincide);
      }
    } catch(e) {
      if (activa(s)) {
        limpiar(s);
        mensaje(guardado?'Las correcciones se guardaron. Recarga la página para actualizar el inventario.':
          errorVisible(e)+' Consulta el historial y vuelve a revisar antes de confirmar otra vez.',true);
        historial(s);
      }
    } finally {
      s.ocupado=false;
      if (activa(s)) {
        actualizar(s);
        document.querySelector('#modal-conteo .cf-cuerpo').scrollTop=0;
      }
    }
  }
  function abrir(desdeImportador=null) {
    if (!permitido()) return;
    const s=sesion={empresa:currentClinicaId,usuario:currentUser,ocupado:false,historial:0};
    campo('empresa').textContent=currentClinica.nombre+' · Inventario';
    campo('archivo').value='';
    campo('fecha').value='';
    campo('fecha').max=hoy();
    campo('archivo').onchange=()=>{
      const archivo=campo('archivo').files[0];
      if (archivo) revisar(s,archivo);
      else { s.datos=null; limpiar(s); mensaje(''); }
    };
    campo('fecha').onchange=()=>{
      if (!s.ocupado && s.datos && (!s.plan || campo('fecha').value!==s.fecha)) {
        limpiar(s);
        mensaje(campo('fecha').value?'Pulsa «Volver a revisar» para calcular los saldos de la nueva fecha.':'Elige la fecha real del conteo.',!campo('fecha').value);
      }
    };
    campo('revisar').onclick=()=>revisar(s);
    campo('confirmar').onclick=()=>confirmar(s);
    campo('cerrar').onclick=()=>{
      if (s.ocupado) return;
      sesion=null;
      closeModal('modal-conteo');
      campo('archivo').value='';
      campo('recibos').replaceChildren();
      campo('vista').replaceChildren();
    };
    campo('historial').open=false;
    campo('historial').ontoggle=()=>{ if (campo('historial').open && activa(s) && !s.ocupado) historial(s); };
    limpiar(s);
    mensaje('');
    openModalOverlay('modal-conteo');
    document.querySelector('#modal-conteo .cf-cuerpo').scrollTop=0;
    if (desdeImportador) {
      if (typeof DataTransfer==='function') {
        const archivos=new DataTransfer();
        archivos.items.add(desdeImportador);
        campo('archivo').files=archivos.files;
      }
      revisar(s,desdeImportador);
    }
  }
  return {abrir,permitido,vincular};
})();
if (typeof module!=='undefined' && module.exports) module.exports=ConciliacionFisica;
else window.ConciliacionFisica=ConciliacionFisica;
