/* Tono conversacional y orden operativo, basados únicamente en información registrada. © 2026 Equipo CuidaRed – INTEC. */
export const normalizarConversacion = (s) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export function respuestaSocial(mensaje, en) {
  const t = normalizarConversacion(mensaje)
    .replace(/[¡!¿?.;,]/g, '')
    .trim();
  if (
    /^(hola|holi|buenos dias|buenas tardes|buenas noches|buenas|hello|hi|hey)( cuidared| asistente)?$/.test(
      t,
    )
  )
    return en
      ? 'Hi! I’m here to help. What would you like to check today?'
      : '¡Hola! Estoy aquí para ayudarte. ¿Qué necesitas revisar hoy?';
  if (
    /^(muchas gracias|gracias|mil gracias|thanks|thank you|perfecto|excelente|ok|okay|vale)$/.test(
      t,
    )
  )
    return en
      ? 'You’re welcome! Is there anything else you would like to check?'
      : '¡Con gusto! ¿Hay algo más que quieras revisar?';
  return null;
}
export function prioridadRegistrada(i) {
  const prioridad = typeof i.prioridad === 'string' ? i.prioridad : i.prioridad?.nombre;
  return i.es_prioritaria === true || /^(alta|high|urgente|urgent)$/i.test(prioridad ?? '');
}
export function introduccionConversacional(tema, total, tarjetas, en, adulto) {
  const sujeto = adulto ? (en ? ` for ${adulto}` : ` de ${adulto}`) : '';
  const sustantivos = {
    alertas: ['alerta activa', 'alertas activas', 'active alert', 'active alerts'],
    tareas: ['tarea pendiente', 'tareas pendientes', 'pending task', 'pending tasks'],
    cuidados: [
      'cuidado por registrar',
      'cuidados por registrar',
      'care occurrence to record',
      'care occurrences to record',
    ],
    necesidades: ['necesidad pendiente', 'necesidades pendientes', 'pending need', 'pending needs'],
    visitas: [
      'visita programada hoy',
      'visitas programadas hoy',
      'visit scheduled today',
      'visits scheduled today',
    ],
    visitas_recientes: [
      'visita realizada',
      'visitas realizadas',
      'completed visit',
      'completed visits',
    ],
    indicaciones: [
      'indicación vigente',
      'indicaciones vigentes',
      'current instruction',
      'current instructions',
    ],
  };
  if (!sustantivos[tema]) return null;
  const [singular, plural, singularEn, pluralEn] = sustantivos[tema];
  if (!total)
    return en
      ? `I couldn’t find any ${pluralEn}${sujeto} right now. Would you like to check something else?`
      : `Por ahora no encuentro ${plural}${sujeto}. ¿Quieres que revisemos algo más?`;
  let mensaje = en
    ? `I found ${total} ${total === 1 ? singularEn : pluralEn}${sujeto}.`
    : `Encontré ${total} ${total === 1 ? singular : plural}${sujeto}.`;
  const destacada = tarjetas.find((t) => t.destacada);
  if (destacada) {
    const quien = destacada.subtitulo
      ? en
        ? ` for ${destacada.subtitulo}`
        : ` de ${destacada.subtitulo}`
      : '';
    const razon =
      destacada.prioridad === 'Alta' || destacada.prioridad === 'High'
        ? en
          ? 'it is marked as high priority'
          : 'está marcada con prioridad alta'
        : en
          ? 'it is marked as a priority'
          : 'está marcada como prioritaria';
    mensaje += en
      ? ` Of the items shown here, I would review “${destacada.titulo}”${quien} first: ${razon}${destacada.estado === 'pendiente' ? ' and is still pending' : ''}.`
      : ` De las que te muestro, conviene revisar primero “${destacada.titulo}”${quien}: ${razon}${destacada.estado === 'pendiente' ? ' y sigue pendiente' : ''}.`;
  } else if (tema === 'alertas')
    mensaje += en
      ? ' You can open each one to see what happened and follow up.'
      : ' Puedes abrir cada una para ver lo ocurrido y darle seguimiento.';
  else if (tema === 'tareas' || tema === 'cuidados')
    mensaje += en
      ? ' You can open Agenda to record what you have done.'
      : ' Puedes abrir Agenda para registrar lo que hayas realizado.';
  else if (tema === 'indicaciones')
    mensaje += en
      ? ' These are the recorded instructions; check with the responsible professional if you have questions.'
      : ' Estas son las indicaciones registradas; confirma cualquier duda con el profesional responsable.';
  return mensaje;
}
