/* Errores públicos del seguimiento de cuidados. © 2026 Equipo CuidaRed – INTEC. */
import { registerBusinessErrors } from '../../lib/business-errors.js';
registerBusinessErrors({
  CR_FAMILIAR_AUTORIZACION_PENDIENTE: {
    status: 409,
    publicCode: 'FAMILY_AUTHORIZATION_REVIEW_REQUIRED',
    message: 'La organización debe revisar el vínculo familiar antes de activar esta invitación.',
  },
  CR_CUIDADO_MEDICAMENTO_INCOMPLETO: {
    status: 422,
    publicCode: 'MEDICATION_DETAILS_REQUIRED',
    message: 'Completa el medicamento, cantidad, unidad, frecuencia y horario.',
  },
  CR_CUIDADO_SIN_ASIGNACION: {
    status: 422,
    publicCode: 'ASSIGNED_CAREGIVER_REQUIRED',
    message: 'Asigna un cuidador vigente a este adulto antes de programar el cuidado.',
  },
  CR_CUIDADO_PROGRAMACION_INVALIDA: {
    status: 422,
    publicCode: 'INVALID_CARE_SCHEDULE',
    message: 'Revisa los horarios, la fecha de inicio y el fin de la recurrencia.',
  },
  CR_CUIDADO_NO_CORRESPONDE: {
    status: 403,
    publicCode: 'CARE_ASSIGNEE_REQUIRED',
    message: 'Solo el cuidador responsable puede registrar esta administración.',
  },
  CR_CUIDADO_YA_REGISTRADO: {
    status: 409,
    publicCode: 'CARE_ALREADY_RECORDED',
    message: 'Esta administración ya tiene una constancia. Actualiza la agenda para consultarla.',
  },
  CR_CUIDADO_AUN_NO_INICIA: {
    status: 409,
    publicCode: 'CARE_NOT_DUE',
    message: 'La hora de este cuidado todavía no ha llegado.',
  },
  CR_CUIDADO_ADJUNTO_INVALIDO: {
    status: 422,
    publicCode: 'INVALID_CARE_ATTACHMENT',
    message: 'Revisa el archivo. Usa una imagen JPG, PNG o WebP de hasta 5 MB.',
  },
});
