/* BO-09: alta asistida con identidad reutilizable y reintentos idempotentes. © 2026 Equipo CuidaRed – INTEC. */
import { AppError, unavailable } from '../../lib/errors.js';

export async function registrarOrganizacion(
  { repository, adminGateway },
  context,
  datos,
  motivo,
  req,
) {
  const previa = await repository.prepararRegistro(context, datos);
  if (previa.cuenta_id) return { ...previa, invitacion: 'ya_registrada' };
  let invitacion = 'en_app';
  if (!previa.usuario_existe) {
    if (!adminGateway?.inviteUser) throw unavailable();
    const { correo: email, ...perfil } = datos.titular;
    await adminGateway.inviteUser({ email, ...perfil });
    invitacion = 'enviada';
  } else if (!previa.confirmado) {
    if (!previa.invitado) {
      throw new AppError(
        409,
        'OWNER_EMAIL_UNVERIFIED',
        'El titular debe confirmar su correo antes de registrar la organización. Puede continuar desde el acceso de CuidaRed.',
      );
    }
    if (!adminGateway?.resendInvitation) throw unavailable();
    await adminGateway.resendInvitation({ id: previa.usuario_id, email: datos.titular.correo });
    invitacion = 'enviada';
  }
  const creada = await repository.crearRegistro(context, datos, motivo, req);
  return { ...creada, titular_existente: previa.usuario_existe, invitacion };
}
