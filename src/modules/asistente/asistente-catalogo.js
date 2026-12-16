/* Temas públicos y permisos del asistente de solo consulta. © 2026 Equipo CuidaRed – INTEC. */
export const TEMAS = {
  alertas: {
    permiso: 'alertas:ver',
    modulo: 'alertas',
    es: '¿Qué alertas activas hay?',
    en: 'Which alerts are active?',
  },
  tareas: {
    permiso: 'agenda:ver',
    modulo: 'agenda',
    es: 'Mis tareas pendientes',
    en: 'My pending tasks',
  },
  cuidados: {
    permiso: 'agenda:ver',
    modulo: 'agenda',
    es: 'Cuidados que debo registrar',
    en: 'Care I need to record',
  },
  visitas: {
    permiso: 'visitas:ver',
    modulo: 'visitas',
    organizacion: true,
    es: 'Visitas programadas hoy',
    en: 'Visits scheduled today',
  },
  visitas_recientes: {
    permiso: 'visitas:ver',
    modulo: 'visitas',
    organizacion: true,
    es: 'Últimas visitas realizadas',
    en: 'Recent completed visits',
  },
  adultos: {
    permiso: 'adultos:ver',
    modulo: 'envejecientes',
    es: 'Mis adultos asignados',
    en: 'My assigned older adults',
  },
  sin_visita: {
    permiso: 'resumen:ver',
    modulo: 'resumen',
    organizacion: true,
    es: 'Adultos sin visita reciente',
    en: 'Older adults without a recent visit',
  },
  necesidades: {
    permiso: 'necesidades:ver',
    modulo: 'necesidades',
    es: 'Necesidades pendientes',
    en: 'Pending needs',
  },
  indicaciones: {
    permiso: 'indicaciones:ver',
    modulo: 'envejecientes',
    es: 'Indicaciones vigentes',
    en: 'Current care instructions',
  },
  offline: {
    permiso: 'sync:usar',
    modulo: 'conexion',
    es: '¿Cómo registrar una visita offline?',
    en: 'How do I record a visit offline?',
  },
  ayuda: {
    modulo: 'aprende',
    es: '¿Cómo me puede ayudar CuidaRed?',
    en: 'How can CuidaRed help me?',
  },
};
export const CLAVES_TEMAS = Object.keys(TEMAS);
export const PISTAS_PUBLICAS = [
  ...CLAVES_TEMAS,
  'recientes',
  'accion',
  'clinica',
  'hoy',
  'proximas',
];
export function temasPermitidos(cuenta) {
  return CLAVES_TEMAS.filter((t) => {
    const dato = TEMAS[t];
    return (
      (!dato.permiso || cuenta.permisos.has(dato.permiso)) &&
      (!dato.organizacion || cuenta.tipo === 'organizacion')
    );
  });
}
export function sugerencias(cuenta, idioma = 'es') {
  const preferencias = {
    administrador: ['alertas', 'tareas', 'visitas', 'sin_visita', 'necesidades'],
    coordinador: ['alertas', 'tareas', 'visitas', 'sin_visita', 'necesidades'],
    cuidador: ['tareas', 'adultos', 'alertas', 'cuidados', 'indicaciones'],
    voluntario: ['visitas', 'offline', 'adultos'],
    familiar: ['adultos', 'visitas_recientes', 'necesidades'],
  };
  const permitidos = temasPermitidos(cuenta);
  return [...(preferencias[cuenta.rol] ?? []), 'ayuda']
    .filter((t) => permitidos.includes(t))
    .map((tema) => ({
      tema,
      pregunta:
        tema === 'adultos' && cuenta.rol === 'familiar'
          ? idioma === 'en'
            ? 'My family member’s status'
            : 'Estado de mi familiar'
          : tema === 'tareas' && ['administrador', 'coordinador'].includes(cuenta.rol)
            ? idioma === 'en'
              ? 'Upcoming agenda tasks'
              : 'Tareas próximas de agenda'
            : TEMAS[tema][idioma],
    }));
}

// Solo estas señales constantes salen del servidor. Nunca se envía el texto original, datos de BD ni imágenes.
export function pistasPublicas(mensaje) {
  const texto = mensaje.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const reglas = {
    alertas: /\b(alertas?|alerts?|riesgos?|risks?|casos?|cases?)\b/,
    tareas: /\b(tareas?|tasks?|agenda|pendientes?|pending|to.?do)\b/,
    cuidados:
      /\b(cuidados?|cuidador(?:a|es|as)?|caregivers?|carers?|care|dosis|dose|administraciones?|administrations?)\b/,
    visitas: /\b(visitas?|visits?|visitar|visit)\b/,
    recientes: /\b(ultim[ao]s?|recent|recientes?|realizadas?|completed|past)\b/,
    adultos: /\b(adultos?|older|asignad[oa]s?|assigned|familiares?|family|envejecientes?)\b/,
    sin_visita: /sin visita|without.*visit|no.*recent.*visit|sin contacto/,
    necesidades: /\b(necesidades?|needs?|alimentacion|medicamentos?|medication)\b/,
    indicaciones: /\b(indicaciones?|instructions?|pautas?)\b/,
    offline: /\b(offline|desconexion)\b|sin conexion|without.*internet/,
    ayuda: /\b(ayuda|help|usar|use|funciona|works)\b/,
    accion:
      /\b(elimina|borra|cancela|crea|edita|resuelve|delete|remove|cancel|create|edit|resolve)\b/,
    clinica:
      /diagnostic|prescrib|recetame|que (medicamento|dosis)|what (medicine|dose)|recomiend.*(dosis|medicamento)|sintomas?|symptoms?/,
    hoy: /\b(hoy|today)\b/,
    proximas: /\b(proxim[ao]s?|upcoming|next)\b/,
  };
  return Object.entries(reglas)
    .filter(([, patron]) => patron.test(texto))
    .map(([pista]) => pista);
}
export function temaLocal(pistas, anterior) {
  if (pistas.includes('offline')) return 'offline';
  if (pistas.includes('sin_visita')) return 'sin_visita';
  if (pistas.includes('visitas') && pistas.includes('recientes')) return 'visitas_recientes';
  for (const tema of [
    'indicaciones',
    'alertas',
    'necesidades',
    'cuidados',
    'visitas',
    'tareas',
    'adultos',
  ]) {
    if (pistas.includes(tema)) return tema;
  }
  return anterior || 'ayuda';
}
