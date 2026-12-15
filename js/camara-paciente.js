// La cámara solo prepara la foto. El formulario del paciente se encarga de guardarla.
window.CamaraPaciente = (() => {
  'use strict';
  const dialogo = document.getElementById('camara-paciente');
  const video = dialogo.querySelector('video');
  const lienzo = dialogo.querySelector('canvas');
  const guia = dialogo.querySelector('.camara-guia');
  const estado = document.getElementById('camara-estado');
  const selector = document.getElementById('camara-dispositivo');
  const tomar = document.getElementById('camara-tomar');
  const usar = document.getElementById('camara-usar');
  const repetir = document.getElementById('camara-repetir');
  const cancelar = document.getElementById('camara-cancelar');
  const reintentar = document.getElementById('camara-reintentar');
  const archivo = document.getElementById('camara-archivo');
  let solicitud = 0;
  let foto = null;

  function mostrar(paso, mensaje = '') {
    const revision = paso === 'revision';
    estado.textContent = mensaje;
    video.hidden = revision;
    lienzo.hidden = !revision;
    guia.hidden = paso !== 'listo';
    selector.parentElement.hidden = revision || !selector.length;
    selector.disabled = paso === 'cargando' || selector.length < 2;
    tomar.hidden = revision || paso === 'error';
    tomar.disabled = paso !== 'listo';
    reintentar.hidden = paso !== 'error';
    cancelar.hidden = revision;
    repetir.hidden = usar.hidden = !revision;
    usar.disabled = !foto;
    archivo.hidden = revision;
  }

  function detener(stream) {
    stream?.getTracks().forEach(pista => pista.stop());
  }

  function liberarCamara() {
    // El permiso y la conversión a JPEG pueden terminar después de cerrar o cambiar de cámara.
    solicitud++;
    detener(video.srcObject);
    video.srcObject = null;
  }

  function limpiar() {
    if (dialogo.open) return;
    dialogo.removeEventListener('close', limpiar);
    liberarCamara();
    foto = null;
    lienzo.width = 0;
    selector.replaceChildren();
    navigator.mediaDevices?.removeEventListener?.('devicechange', listarCamaras);
  }

  function cerrar() {
    if (!dialogo.open) return;
    dialogo.close();
    limpiar();
  }

  async function listarCamaras() {
    const turno = solicitud;
    const pista = video.srcObject?.getVideoTracks()[0];
    if (!pista && reintentar.hidden) return;
    let camaras = [];
    try {
      const dispositivos = await navigator.mediaDevices.enumerateDevices();
      camaras = dispositivos.filter(d => d.kind === 'videoinput' && d.deviceId);
    } catch {
      // Algunos móviles solo exponen la orientación de la cámara activa.
    }
    if (turno !== solicitud || !dialogo.open) return;
    const ajustes = pista?.getSettings?.() || {};
    const activa = ajustes.deviceId || camaras.find(d => d.label === pista?.label)?.deviceId || selector.value;
    selector.replaceChildren();
    if (pista && camaras.length < 2 && (navigator.maxTouchPoints > 0 || (!camaras.length && ajustes.facingMode))) {
      selector.add(new Option('Cámara trasera', 'modo:environment'));
      selector.add(new Option('Cámara frontal', 'modo:user'));
      selector.value = ajustes.facingMode === 'user' || (!ajustes.facingMode && activa === 'modo:user')
        ? 'modo:user' : 'modo:environment';
    } else {
      camaras.forEach((camara, i) => {
        selector.add(new Option(camara.label || 'Cámara ' + (i + 1), camara.deviceId, false, camara.deviceId === activa));
      });
    }
    selector.parentElement.hidden = !selector.length;
    if (!pista && selector.length > 1) {
      const elegir = new Option('Elige una cámara', '', true, true);
      elegir.disabled = true;
      selector.add(elegir, 0);
    }
    selector.disabled = selector.length < 2;
  }

  function mostrarError(error) {
    liberarCamara();
    const mensajes = {
      NotAllowedError: 'Permite el acceso a la cámara en el navegador y pulsa Reintentar.',
      NotFoundError: 'No se detectó ninguna cámara. Conecta una o sube una imagen.',
      OverconstrainedError: 'Esa cámara no está disponible. Elige otra o vuelve a intentarlo.',
      NotReadableError: 'La cámara está ocupada o desconectada. Revisa la conexión y cierra otras aplicaciones que la usen.'
    };
    mostrar('error', mensajes[error.name] || 'No se pudo abrir la cámara. Inténtalo de nuevo o sube una imagen.');
    // Si la cámara predeterminada está ocupada, permitir elegir otra de las conectadas.
    if (error.name === 'NotReadableError' || error.name === 'OverconstrainedError') listarCamaras();
  }

  async function iniciar(dispositivo = '') {
    liberarCamara();
    const turno = solicitud;
    foto = null;
    lienzo.width = 0;
    mostrar('cargando', 'Abriendo la cámara…');
    const opciones = {width: {ideal:1280}, height: {ideal:960}};
    if (!dispositivo) opciones.facingMode = {ideal:'environment'};
    else if (dispositivo.startsWith('modo:')) opciones.facingMode = {exact:dispositivo.slice(5)};
    else opciones.deviceId = {exact:dispositivo};

    try {
      const flujo = await navigator.mediaDevices.getUserMedia({video:opciones, audio:false});
      if (turno !== solicitud) {
        detener(flujo);
        return;
      }
      video.srcObject = flujo;
      const pista = flujo.getVideoTracks()[0];
      pista.addEventListener('ended', () => {
        if (turno === solicitud) mostrarError({name:'NotReadableError'});
      }, {once:true});
      await video.play();
      if (turno !== solicitud) return;
      mostrar('listo');
      listarCamaras();
    } catch (error) {
      if (turno === solicitud) mostrarError(error);
    }
  }

  function tomarFoto() {
    const ancho = video.videoWidth, alto = video.videoHeight;
    const lado = Math.min(ancho, alto);
    if (!lado || video.readyState < 2) {
      mostrarError({name:'NotReadableError'});
      return;
    }
    // El recorte coincide con el visor cuadrado y con el avatar del expediente.
    lienzo.width = lienzo.height = Math.min(lado, 960);
    try {
      const contexto = lienzo.getContext('2d');
      contexto.drawImage(video, (ancho - lado)/2, (alto - lado)/2, lado, lado, 0, 0, lienzo.width, lienzo.height);
    } catch {
      liberarCamara();
      mostrar('error', 'No se pudo capturar la foto. Vuelve a intentarlo.');
      return;
    }
    liberarCamara();
    const turno = solicitud;
    mostrar('revision');
    lienzo.toBlob(blob => {
      if (turno !== solicitud) return;
      if (!blob) {
        mostrar('error', 'No se pudo preparar la foto. Vuelve a tomarla.');
        return;
      }
      foto = new File([blob], 'foto-paciente.jpg', {type:blob.type});
      usar.disabled = false;
      usar.focus();
    }, 'image/jpeg', 0.9);
  }

  function abrir() {
    if (dialogo.open) return;
    if (!dialogo.showModal || !navigator.mediaDevices?.getUserMedia) {
      // En navegadores móviles sin vídeo en línea, usar la aplicación de cámara del teléfono.
      const nativa = document.getElementById('p-foto-nativa');
      if ('capture' in nativa) {
        nativa.click();
        return;
      }
      if (!dialogo.showModal) {
        document.getElementById('p-foto').click();
        return;
      }
    }
    dialogo.showModal();
    dialogo.addEventListener('close', limpiar);
    if (!navigator.mediaDevices?.getUserMedia) {
      mostrar('error', window.isSecureContext ? 'Tu navegador no admite la cámara. Puedes subir una imagen.' :
        'Abre el sistema con HTTPS para usar la cámara o sube una imagen.');
      reintentar.hidden = true;
      return;
    }
    navigator.mediaDevices.addEventListener?.('devicechange', listarCamaras);
    iniciar();
  }

  selector.addEventListener('change', () => iniciar(selector.value));
  tomar.addEventListener('click', tomarFoto);
  repetir.addEventListener('click', () => iniciar(selector.value));
  reintentar.addEventListener('click', () => iniciar());
  usar.addEventListener('click', () => {
    if (foto) adjuntarFotoPaciente(foto);
    cerrar();
  });
  archivo.addEventListener('click', () => {
    cerrar();
    document.getElementById('p-foto').click();
  });
  cancelar.addEventListener('click', cerrar);
  dialogo.querySelector('.camara-cerrar').addEventListener('click', cerrar);
  dialogo.addEventListener('cancel', event => {
    event.preventDefault();
    cerrar();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cerrar();
  });
  window.addEventListener('pagehide', cerrar);
  return {abrir, cerrar};
})();
