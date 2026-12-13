// Usa los mismos campos que los formularios, también cuando se crean después de cargar la página.
(() => {
  'use strict';
  const campos = 'input[type="date"],input[type="month"],input[type="week"],input[type="time"],input[type="datetime-local"],input[data-anio],select[data-horario]';
  const DIA = 86400000;
  const nombresMes = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const diasSemana = ['Lu','Ma','Mi','Ju','Vi','Sá','Do'];
  const formatoLargo = new Intl.DateTimeFormat('es', {weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  const formatoDia = new Intl.DateTimeFormat('es', {day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  const dos = n => String(n).padStart(2,'0');
  const anioISO = n => String(n).padStart(4,'0');
  const limitar = (n,min,max) => Math.min(Math.max(n,min),max);
  const seguro = texto => String(texto).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const tipoDe = campo => campo.matches('select') ? 'horario' : campo.hasAttribute('data-anio') ? 'anio' : campo.getAttribute('type');

  // UTC representa un día de calendario sin pasar por la hora local ni por el cambio de horario.
  function fechaUTC(anio, mes, dia=1) {
    const fecha = new Date(0);
    fecha.setUTCFullYear(anio,mes,dia);
    return fecha;
  }
  function mes(anio, mesIndex) {
    return {dias:fechaUTC(anio,mesIndex+1,0).getUTCDate(),desfase:(fechaUTC(anio,mesIndex).getUTCDay()+6)%7};
  }
  function diaISO(fecha) {
    return anioISO(fecha.getUTCFullYear())+'-'+dos(fecha.getUTCMonth()+1)+'-'+dos(fecha.getUTCDate());
  }
  function delDia(iso) {
    const [anio, mes, dia] = iso.split('-').map(Number);
    return fechaUTC(anio,mes-1,dia || 1);
  }
  function lunesISO(fecha) {
    return new Date(+fecha-((fecha.getUTCDay()+6)%7)*DIA);
  }
  function semanaISO(fecha) {
    const lunes = lunesISO(fecha);
    const anio = new Date(+lunes+3*DIA).getUTCFullYear();
    const primera = lunesISO(fechaUTC(anio,0,4));
    return anioISO(anio)+'-W'+dos(1+Math.round((lunes-primera)/(7*DIA)));
  }
  function fechaSemana(valor) {
    const [anio, semana] = valor.split('-W').map(Number);
    return new Date(+lunesISO(fechaUTC(anio,0,4))+(semana-1)*7*DIA);
  }
  function milisHora(texto) {
    const [h,m,s=0] = texto.split(':').map(Number);
    return Math.round((h*3600+m*60+s)*1000);
  }
  function numeroValor(tipo,valor) {
    if(!valor) return NaN;
    if(tipo==='anio') return Number(valor);
    if(tipo==='month') { const f=delDia(valor); return (f.getUTCFullYear()-1970)*12+f.getUTCMonth(); }
    if(tipo==='week') return +fechaSemana(valor);
    if(tipo==='time') return milisHora(valor);
    if(tipo==='datetime-local') {
      const [dia,hora] = valor.split('T');
      return hora ? +delDia(dia)+milisHora(hora) : NaN;
    }
    return +delDia(valor);
  }
  function restricciones(campo,tipo) {
    const minimo = numeroValor(tipo,campo.min);
    const maximo = numeroValor(tipo,campo.max);
    const conHora = tipo==='time' || tipo==='datetime-local';
    const unidad = tipo==='week' ? 7*DIA : tipo==='date' ? DIA : conHora ? 1000 : 1;
    const pasoDeclarado = Number(campo.step);
    const paso = campo.step==='any' ? 0 : unidad*(pasoDeclarado>0 ? pasoDeclarado : conHora ? 60 : 1);
    const inicial = numeroValor(tipo,campo.defaultValue);
    const base = Number.isFinite(minimo) ? minimo : Number.isFinite(inicial) ? inicial : tipo==='week' ? -3*DIA : 0;
    const rangos = tipo==='time' && minimo>maximo ? [[0,maximo],[minimo,DIA-1]] :
      [[Number.isFinite(minimo)?minimo:-Infinity,Number.isFinite(maximo)?maximo:Infinity]];
    return {base,paso,rangos};
  }
  function primerPermitido(desde,hasta,reglas) {
    for(const [minimo,maximo] of reglas.rangos) {
      const inicio = Math.max(desde,minimo);
      const fin = Math.min(hasta,maximo);
      if(inicio>fin) continue;
      const primero = reglas.paso ? reglas.base+Math.ceil((inicio-reglas.base)/reglas.paso)*reglas.paso : inicio;
      if(primero<=fin) return primero;
    }
    return null;
  }

  let dialogo, campo, tipo, vista, elegido, horaDia, observador;
  const buscar = selector=>dialogo.querySelector(selector);
  const tieneDia = ()=>['date','week','datetime-local'].includes(tipo);
  const tieneHora = ()=>tipo==='time' || tipo==='datetime-local';
  function hoyCivil() {
    const local = new Date();
    return fechaUTC(local.getFullYear(),local.getMonth(),local.getDate());
  }
  function aniosDisponibles() {
    if(tipo==='week') return [
      campo.min ? Math.max(1,Number(diaLimite(campo.min).slice(0,4))) : 1,
      campo.max ? Math.min(9999,Number(diaLimite(campo.max,true).slice(0,4))) : 9999
    ];
    return [
      limitar(parseInt(campo.min,10) || 1,1,9999),
      limitar(parseInt(campo.max,10) || 9999,1,9999)
    ];
  }
  function baseHora() { return tipo==='time' ? 0 : +delDia(elegido); }
  function valorHora() {
    const h=Math.floor(horaDia/3600000), m=Math.floor(horaDia/60000)%60, s=Math.floor(horaDia/1000)%60, ms=horaDia%1000;
    let texto = dos(h)+':'+dos(m);
    if(s || ms) texto += ':'+dos(s);
    if(ms) texto += '.'+String(ms).padStart(3,'0');
    return texto;
  }
  function valorDia(fecha) { return tipo==='week' ? semanaISO(fecha) : diaISO(fecha); }
  function asegurarHora() {
    const base = baseHora(), reglas = restricciones(campo,tipo);
    if(primerPermitido(base+horaDia,base+horaDia,reglas)!==null) return;
    const disponible = primerPermitido(base,base+DIA-1,reglas);
    if(disponible!==null) horaDia = disponible-base;
  }
  function valido(valor) {
    const n = numeroValor(tipo,valor);
    return Number.isFinite(n) && primerPermitido(n,n,restricciones(campo,tipo))!==null;
  }
  function cerrar(devolverFoco=true) {
    const destino = campo;
    if(!destino) return;
    campo = null;
    observador?.disconnect();
    if(dialogo.open) dialogo.close();
    if(devolverFoco && destino.isConnected && destino.getClientRects().length) destino.focus({preventScroll:true});
  }
  function elegir(valor) {
    const destino = campo;
    if(!destino || destino.disabled || destino.readOnly) return cerrar(false);
    if(valor) {
      if(tipo==='horario') {
        if(!Array.from(destino.options).some(o=>o.value===valor && !o.matches(':disabled') && !o.hidden)) return;
      } else if(!valido(valor)) return;
    } else if(destino.required) return;
    const anterior = destino.value;
    destino.value = valor;
    const cambio = destino.value!==anterior;
    cerrar();
    if(cambio) {
      destino.dispatchEvent(new Event('input',{bubbles:true}));
      destino.dispatchEvent(new Event('change',{bubbles:true}));
    }
  }
  function navMes(salto) {
    const f = fechaUTC(vista.getUTCFullYear(),vista.getUTCMonth()+salto);
    const [min,max] = aniosDisponibles();
    return f.getUTCFullYear()>=min && f.getUTCFullYear()<=max &&
      (!campo.min || diaISO(fechaUTC(f.getUTCFullYear(),f.getUTCMonth()+1,0))>=diaLimite(campo.min)) &&
      (!campo.max || diaISO(f)<=diaLimite(campo.max,true));
  }
  function diaLimite(valor,ultimo=false) {
    if(tipo==='week') return diaISO(new Date(+fechaSemana(valor)+(ultimo?6:0)*DIA));
    return valor.slice(0,10);
  }
  function moverVista(salto) {
    const [min,max] = aniosDisponibles();
    if(tipo==='anio' || tipo==='month') {
      const anio = limitar(vista.getUTCFullYear()+salto*(tipo==='anio'?12:1),min,max);
      vista = fechaUTC(anio,vista.getUTCMonth());
    } else if(navMes(salto)) vista=fechaUTC(vista.getUTCFullYear(),vista.getUTCMonth()+salto);
    pintar();
  }
  function textoBoton(etiqueta, atributo, texto, seleccionado=false, habilitado=true, extra='') {
    return '<button type="button" '+atributo+' aria-label="'+seguro(etiqueta)+'" aria-pressed="'+seleccionado+'"'+
      (habilitado?'':' disabled')+extra+'>'+seguro(texto)+'</button>';
  }
  function pintarDias() {
    const anio=vista.getUTCFullYear(), numMes=vista.getUTCMonth(), {dias,desfase}=mes(anio,numMes);
    const reglas=restricciones(campo,tipo), hoy=diaISO(hoyCivil());
    const valorElegido = tipo==='week' ? elegido : elegido.slice(0,10);
    let html = '<div class="lm-cal-semana" aria-hidden="true">'+diasSemana.map(d=>'<span>'+d+'</span>').join('')+'</div>';
    html += '<div class="lm-cal-dias">'+Array.from({length:desfase},()=>'<span></span>').join('');
    for(let dia=1;dia<=dias;dia++) {
      const fecha=fechaUTC(anio,numMes,dia), iso=diaISO(fecha), valor=valorDia(fecha);
      const numero=tipo==='week' ? +lunesISO(fecha) : +fecha;
      const disponible=primerPermitido(numero,numero+(tipo==='datetime-local'?DIA-1:0),reglas)!==null;
      html += textoBoton(formatoLargo.format(fecha),'data-cal-dia="'+iso+'"',dia,valor===valorElegido,disponible,
        (iso===hoy?' aria-current="date"':'')+' tabindex="-1"');
    }
    return html+'</div>';
  }
  function pintarPeriodos() {
    const anio=vista.getUTCFullYear();
    const arranque = tipo==='anio' ? 1+Math.floor((anio-1)/12)*12 : 1;
    let html = '<div class="lm-cal-periodos">';
    for(let i=0;i<12;i++) {
      const valor = tipo==='anio' ? String(arranque+i) : anioISO(anio)+'-'+dos(i+1);
      const etiqueta=tipo==='anio'?valor:nombresMes[i];
      html+=textoBoton(etiqueta,'data-cal-periodo="'+valor+'"',etiqueta,valor===elegido,
        (tipo!=='anio' || Number(valor)<=9999) && valido(valor));
    }
    html+='</div>';
    if(tipo==='anio' && campo.list) {
      const sugeridos=Array.from(campo.list.options).filter(o=>valido(o.value) && Number(o.value)>=1 && Number(o.value)<=9999);
      if(sugeridos.length) html+='<section class="lm-cal-sugeridos"><h3>Años sugeridos</h3><div class="lm-cal-periodos">'+sugeridos.map(o=>
        textoBoton(o.label,'data-cal-periodo="'+seguro(o.value)+'"',o.label,o.value===elegido)).join('')+'</div></section>';
    }
    return html;
  }
  function pintarHoras() {
    const base = baseHora(), reglas=restricciones(campo,tipo);
    const unidades=[['hora','Hora',3600000,24],['minuto','Minuto',60000,60]];
    const segundos = (campo.step==='any' || (reglas.paso % 60000)!==0 ||
      [campo.value,campo.min,campo.max].some(v=>v && /\d\d:\d\d:\d\d/.test(v)));
    if(segundos) unidades.push(['segundo','Segundo',1000,60]);
    let html = '<div class="lm-cal-horas">';
    for(const [nombre,etiqueta,unidad,cantidad] of unidades) {
      const parte=Math.floor(horaDia/unidad)%cantidad;
      const superior=nombre==='hora'?0:Math.floor(horaDia/(unidad*cantidad))*unidad*cantidad;
      html+='<label>'+etiqueta+'<select data-cal-'+nombre+' aria-label="'+etiqueta+'">';
      for(let i=0;i<cantidad;i++) {
        const inicio=base+superior+i*unidad;
        const disponible=primerPermitido(inicio,inicio+unidad-1,reglas)!==null;
        html+='<option value="'+dos(i)+'"'+(i===parte?' selected':'')+(disponible?'':' disabled')+'>'+dos(i)+'</option>';
      }
      html+='</select></label>';
    }
    if(segundos && (reglas.paso%1000!==0 || campo.step==='any' || horaDia%1000)) {
      html+='<label>Milisegundos<input data-cal-ms type="number" min="0" max="999" value="'+horaDia%1000+'"></label>';
    }
    return html+'</div>';
  }
  function pintarOpciones() {
    const opciones = Array.from(campo.options).filter(o=>o.value && !o.hidden && !o.parentElement?.hidden);
    if(!opciones.length) return '<p class="lm-cal-vacio">'+seguro(campo.options[0]?.text || 'Sin horarios disponibles')+'</p>';
    return '<div class="lm-cal-periodos">'+opciones.map(o=>
      textoBoton(o.text,'data-cal-opcion="'+seguro(o.value)+'"',o.text,o.selected,!o.matches(':disabled'))).join('')+'</div>';
  }
  function pintar() {
    const conFecha = tieneDia() || tipo==='month' || tipo==='anio';
    const anio=vista.getUTCFullYear(), [min,max] = aniosDisponibles();
    buscar('.lm-cal-nav').hidden=!conFecha;
    if(conFecha) {
      buscar('[data-cal-anio]').value=anio;
      buscar('[data-cal-anio]').min=min;
      buscar('[data-cal-anio]').max=max;
      const meses=buscar('[data-cal-mes]');
      meses.hidden=!tieneDia();
      if(tieneDia()) {
        const primerMes=campo.min?diaLimite(campo.min).slice(0,7):'0001-01';
        const ultimoMes=campo.max?diaLimite(campo.max,true).slice(0,7):'9999-12';
        for(const o of meses.options) {
          const periodo=anioISO(anio)+'-'+dos(o.value);
          o.disabled=periodo<primerMes || periodo>ultimoMes;
        }
        const valor=String(vista.getUTCMonth()+1);
        if(meses.options[Number(valor)-1].disabled) {
          const disponible=Array.from(meses.options).find(o=>!o.disabled);
          if(disponible) vista=fechaUTC(anio,Number(disponible.value)-1);
        }
        meses.value=vista.getUTCMonth()+1;
      }
      const unidad = tieneDia()?'Mes':'Año';
      [-1,1].forEach((salto,i)=>{
        const boton=buscar('[data-cal-salto="'+salto+'"]');
        boton.setAttribute('aria-label',unidad+(i?' siguiente':' anterior'));
        boton.disabled=tieneDia() ? !navMes(salto) : i ? anio>=max : anio<=min;
      });
    }
    const centro=buscar('.lm-cal-contenido');
    centro.innerHTML=tipo==='horario' ? pintarOpciones() : tieneDia() ? pintarDias() : tipo==='time' ? '' : pintarPeriodos();
    if(tieneHora()) centro.insertAdjacentHTML('beforeend',pintarHoras());
    if(tieneDia()) {
      const activo=centro.querySelector('[data-cal-dia][aria-pressed="true"]:enabled') ||
        centro.querySelector('[aria-current="date"]:enabled') || centro.querySelector('[data-cal-dia]:enabled');
      if(activo) activo.tabIndex=0;
    }
    const ahora=buscar('[data-cal-hoy]');
    ahora.hidden=!tieneDia() && tipo!=='month' && tipo!=='anio';
    const hoy=hoyCivil(), actual=tipo==='month'?diaISO(hoy).slice(0,7):tipo==='anio'?String(hoy.getUTCFullYear()):valorDia(hoy);
    ahora.textContent = tipo==='month'?'Este mes':tipo==='anio'?'Este año':'Hoy';
    ahora.disabled=tipo==='datetime-local' ? primerPermitido(+hoy,+hoy+DIA-1,restricciones(campo,tipo))===null : !ahora.hidden && !valido(actual);
    buscar('[data-cal-borrar]').hidden=campo.required || !campo.value || (tipo==='horario' && !Array.from(campo.options).some(o=>!o.value && !o.matches(':disabled')));
    buscar('[data-cal-aplicar]').hidden=!tieneHora() && tipo!=='anio';
    const lectura=buscar('.lm-cal-lectura');
    lectura.textContent='';
    if(tipo==='date' || tipo==='datetime-local') {
      if(elegido) lectura.textContent=formatoDia.format(delDia(elegido));
    } else if(tipo==='week' && elegido) {
      const lunes=fechaSemana(elegido);
      lectura.textContent='Semana del '+formatoDia.format(lunes)+' al '+formatoDia.format(new Date(+lunes+6*DIA));
    }
    lectura.hidden=!lectura.textContent;
    buscar('.lm-cal-anuncio').textContent=conFecha?(tieneDia()?nombresMes[vista.getUTCMonth()]+' ':'')+anioISO(vista.getUTCFullYear()):'';
    actualizarAplicar();
    posicionar();
  }
  function actualizarAplicar() {
    if(!tieneHora() && tipo!=='anio') return;
    const valor = tipo==='anio'?buscar('[data-cal-anio]').value:tipo==='time'?valorHora():elegido+'T'+valorHora();
    const ms = buscar('[data-cal-ms]');
    buscar('[data-cal-aplicar]').disabled=!valido(valor) || (tipo==='anio' && !(Number.isInteger(+valor) && +valor>=1 && +valor<=9999)) || (!!ms && (!ms.value || !ms.validity.valid));
  }
  function posicionar() {
    if(!campo || !dialogo.open || window.matchMedia('(max-width: 540px)').matches) return;
    const caja=campo.getBoundingClientRect(), ancho=dialogo.offsetWidth, alto=dialogo.offsetHeight;
    const w=document.documentElement.clientWidth, h=window.innerHeight;
    const debajo=caja.bottom+6, encima=caja.top-alto-6;
    dialogo.style.left=limitar(caja.left,8,Math.max(8,w-ancho-8))+'px';
    dialogo.style.top=limitar(debajo+alto<=h-8 || encima<8 ? debajo : encima,8,Math.max(8,h-alto-8))+'px';
  }
  function preparar() {
    if(dialogo) return;
    dialogo=document.createElement('dialog');
    dialogo.id='calendario-lumea';
    dialogo.setAttribute('aria-labelledby','lm-cal-titulo');
    dialogo.innerHTML='<header class="lm-cal-cab"><div><h2 id="lm-cal-titulo"></h2><p class="lm-cal-lectura"></p></div><button type="button" data-cal-cerrar aria-label="Cerrar">×</button></header>'+
      '<div class="lm-cal-nav"><button type="button" data-cal-salto="-1" class="lm-cal-flecha"></button>'+
      '<div class="lm-cal-periodo"><select data-cal-mes aria-label="Mes">'+nombresMes.map((m,i)=>'<option value="'+(i+1)+'">'+m+'</option>').join('')+
      '</select><input type="number" data-cal-anio aria-label="Año" step="1" inputmode="numeric"></div>'+
      '<button type="button" data-cal-salto="1" class="lm-cal-flecha"></button></div>'+
      '<span class="lm-cal-anuncio" aria-live="polite" aria-atomic="true"></span><div class="lm-cal-contenido"></div><footer class="lm-cal-pie"><button type="button" data-cal-borrar>Borrar</button>'+
      '<button type="button" data-cal-hoy>Hoy</button><button type="button" data-cal-aplicar>Aplicar</button></footer>';
    document.body.appendChild(dialogo);
    dialogo.addEventListener('cancel',e=>{e.preventDefault();cerrar();});
    dialogo.addEventListener('click',clicPanel);
    dialogo.addEventListener('change',cambioPanel);
    dialogo.addEventListener('input',e=>{
      if(e.target.hasAttribute('data-cal-ms')) {
        horaDia=Math.floor(horaDia/1000)*1000+limitar(Number(e.target.value)||0,0,999);
        actualizarAplicar();
      }
      if(e.target.hasAttribute('data-cal-anio')) {
        const n=Number(e.target.value),[min,max]=aniosDisponibles();
        if(Number.isInteger(n) && n>=min && n<=max && e.target.value.length>=4) cambiarAnio(n);
        actualizarAplicar();
      }
    });
    document.addEventListener('scroll',posicionar,true);
    window.addEventListener('resize',posicionar);
    observador=new MutationObserver(()=>{
      if(!campo) return;
      if(!campo.isConnected || !campo.getClientRects().length || campo.disabled || campo.readOnly) cerrar(false);
    });
  }
  function cambiarAnio(n) {
    if(n===vista.getUTCFullYear()) return;
    vista=fechaUTC(n,vista.getUTCMonth());
    pintar();
  }
  function abrir(destino) {
    if(!compatible || !destino?.matches(campos) || destino.matches(':disabled') || destino.readOnly) return;
    preparar();
    if(campo) cerrar(false);
    campo=destino; tipo=tipoDe(campo);
    const hoy=hoyCivil(), [min,max]=aniosDisponibles();
    const valor=tipo==='horario' || Number.isFinite(numeroValor(tipo,campo.value)) ? campo.value : '';
    let dia=hoy;
    if(tipo==='week' && valor) dia=fechaSemana(valor);
    else if(['date','datetime-local','month'].includes(tipo) && valor) dia=delDia(valor.slice(0,10));
    else if(tipo==='anio' && +valor>=1 && +valor<=9999) dia=fechaUTC(+valor,0);
    if(tieneDia() || tipo==='month') {
      const minimo=campo.min && delDia(diaLimite(campo.min)), maximo=campo.max && delDia(diaLimite(campo.max,true));
      if(minimo && dia<minimo) dia=minimo;
      if(maximo && dia>maximo) dia=maximo;
    }
    vista=fechaUTC(tipo==='time'||tipo==='horario'?hoy.getUTCFullYear():limitar(dia.getUTCFullYear(),min,max),dia.getUTCMonth());
    elegido=tipo==='datetime-local'?diaISO(dia):valor;
    const local=new Date(), hora=tipo==='time'?valor:tipo==='datetime-local'?valor.split('T')[1]:'';
    horaDia=hora?milisHora(hora):(local.getHours()*60+local.getMinutes())*60000;
    if(tieneHora()) asegurarHora();
    buscar('#lm-cal-titulo').textContent=({date:'Elegir fecha',month:'Elegir mes',week:'Elegir semana',time:'Elegir hora','datetime-local':'Elegir fecha y hora',anio:'Elegir año',horario:'Elegir horario'})[tipo];
    dialogo.dataset.tipo=tipo;
    pintar();
    dialogo.showModal();
    posicionar();
    const inicial = buscar('[data-cal-dia][tabindex="0"], [data-cal-periodo][aria-pressed="true"], [data-cal-opcion][aria-pressed="true"], [data-cal-hora]') ||
      buscar('.lm-cal-contenido button:enabled') || buscar('[data-cal-cerrar]');
    inicial.focus({preventScroll:true});
    observador.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','hidden','disabled','readonly']});
  }
  function clicPanel(e) {
    if(!campo) return;
    if(e.target===dialogo) {
      const r=dialogo.getBoundingClientRect();
      if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) cerrar();
      return;
    }
    const b=e.target.closest('button');
    if(!b || b.disabled) return;
    if(b.hasAttribute('data-cal-cerrar')) return cerrar();
    if(b.hasAttribute('data-cal-borrar')) return elegir('');
    if(b.hasAttribute('data-cal-salto')) return moverVista(+b.dataset.calSalto);
    if(b.hasAttribute('data-cal-periodo')) return elegir(b.dataset.calPeriodo);
    if(b.hasAttribute('data-cal-opcion')) return elegir(b.dataset.calOpcion);
    if(b.hasAttribute('data-cal-aplicar')) return elegir(tipo==='anio'?buscar('[data-cal-anio]').value:tipo==='time'?valorHora():elegido+'T'+valorHora());
    if(b.hasAttribute('data-cal-hoy') || b.hasAttribute('data-cal-dia')) {
      const fecha=b.dataset.calDia?delDia(b.dataset.calDia):hoyCivil();
      if(tipo==='month') return elegir(diaISO(fecha).slice(0,7));
      if(tipo==='anio') return elegir(String(fecha.getUTCFullYear()));
      if(tipo!=='datetime-local') return elegir(valorDia(fecha));
      vista=fechaUTC(fecha.getUTCFullYear(),fecha.getUTCMonth()); elegido=diaISO(fecha);
      asegurarHora(); pintar(); buscar('[data-cal-hora]').focus({preventScroll:true});
    }
  }
  function cambioPanel(e) {
    if(!campo) return;
    const el=e.target;
    if(el.hasAttribute('data-cal-anio')) {
      const [min,max]=aniosDisponibles();
      const n=Number(el.value);
      if(!Number.isInteger(n) || !el.value || n<min || n>max) {
        if(tipo!=='anio') el.value=vista.getUTCFullYear();
        actualizarAplicar(); return;
      }
      cambiarAnio(n);
    } else if(el.hasAttribute('data-cal-mes')) {
      vista=fechaUTC(vista.getUTCFullYear(),Number(el.value)-1); pintar();
    } else if(tieneHora() && el.matches('select')) {
      const unidad=el.hasAttribute('data-cal-hora')?3600000:el.hasAttribute('data-cal-minuto')?60000:1000;
      const tamaño=unidad===3600000?DIA:unidad*60;
      const inicio=Math.floor(horaDia/tamaño)*tamaño+Number(el.value)*unidad;
      const base=baseHora(), reglas=restricciones(campo,tipo), candidato=inicio+horaDia%unidad;
      const primero=primerPermitido(base+inicio,base+inicio+unidad-1,reglas);
      if(primero!==null) horaDia=primerPermitido(base+candidato,base+candidato,reglas)!==null?candidato:primero-base;
      const etiqueta=el.getAttribute('aria-label'); pintar();
      buscar('select[aria-label="'+etiqueta+'"]').focus({preventScroll:true});
    }
  }
  function teclado(e) {
    if(!campo || !dialogo.open) {
      if(e.target.matches?.(campos) && (e.key==='F4' || (e.altKey && e.key==='ArrowDown') ||
        (['Enter',' '].includes(e.key) && !e.ctrlKey && !e.metaKey))) {
        e.preventDefault(); abrir(e.target);
      }
      return;
    }
    if(e.key==='Escape') {e.preventDefault();e.stopImmediatePropagation();cerrar();return;}
    const dia=e.target.dataset.calDia;
    if(!dia) return;
    const f=delDia(dia), indice=(f.getUTCDay()+6)%7;
    let nueva;
    const saltos={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-indice,End:6-indice};
    if(Object.hasOwn(saltos,e.key)) nueva=new Date(+f+saltos[e.key]*DIA);
    else if(['PageDown','PageUp'].includes(e.key)) {
      const d=(e.key==='PageDown'?1:-1)*(e.shiftKey?12:1);
      nueva=fechaUTC(f.getUTCFullYear(),f.getUTCMonth()+d,Math.min(f.getUTCDate(),mes(f.getUTCFullYear(),f.getUTCMonth()+d).dias));
    } else return;
    e.preventDefault();
    const reglas=restricciones(campo,tipo), direccion=Math.sign(nueva-f);
    const longitud=tipo==='datetime-local'?DIA-1:0;
    let n=tipo==='week'?+lunesISO(nueva):+nueva;
    if(primerPermitido(n,n+longitud,reglas)===null && direccion && reglas.paso>0) {
      // Una flecha también debe poder pasar del día 1 al 3 con step="2".
      const cercano=direccion>0 ? Math.ceil((n-reglas.base)/reglas.paso) : Math.floor((n+longitud-reglas.base)/reglas.paso);
      nueva=new Date(reglas.base+cercano*reglas.paso);
      nueva=fechaUTC(nueva.getUTCFullYear(),nueva.getUTCMonth(),nueva.getUTCDate());
      n=tipo==='week'?+lunesISO(nueva):+nueva;
    }
    if(!Number.isFinite(n) || nueva.getUTCFullYear()<1 || nueva.getUTCFullYear()>9999 ||
      primerPermitido(n,n+longitud,reglas)===null) return;
    vista=fechaUTC(nueva.getUTCFullYear(),nueva.getUTCMonth()); pintar();
    const destino=buscar('[data-cal-dia="'+diaISO(nueva)+'"]');
    if(destino) {const previo=buscar('[data-cal-dia][tabindex="0"]'); if(previo) previo.tabIndex=-1; destino.tabIndex=0; destino.focus({preventScroll:true});}
  }
  const compatible=typeof HTMLDialogElement!=='undefined' && typeof HTMLDialogElement.prototype.showModal==='function';
  window.CalendarioLumea={mes,abrir};
  if(!compatible) return;
  document.documentElement.classList.add('lm-cal-activo');
  function puedeAbrir(el) { return el.matches?.(campos) && !el.matches(':disabled') && !el.readOnly; }
  document.addEventListener('mousedown',e=>{if(e.button===0 && puedeAbrir(e.target)) e.preventDefault();},true);
  document.addEventListener('click',e=>{
    if(!puedeAbrir(e.target)) return;
    e.preventDefault();
    abrir(e.target);
  },true);
  window.addEventListener('keydown',teclado,true);
})();
