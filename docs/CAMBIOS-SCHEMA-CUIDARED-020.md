# Registro de esquema — CUIDARED-020

Preparación: 29/11/2026. Aplicación: 30/11/2026. Proyecto: `leghywixuasnptxvrijq`.

**Estado: aplicada y verificada en Supabase.** Autorización explícita del usuario: «aplica Cuidared-020». Versión remota: `20261130101256`, nombre `seguimiento_integral_cuidados_cuidared_020`. Se registra este alcance por separado sin restaurar el archivo histórico de esquema que ya estaba eliminado en el espacio de trabajo.

Fuente revisable: `docs/propuestas/cuidared-020-seguimiento-integral.sql`. Contrato: `docs/contratos/cuidados.md`.

Migración aplicada: `supabase/migrations/20261130101256_seguimiento_integral_cuidados_cuidared_020.sql`. Se generó el archivo con Supabase CLI y se alineó su versión con la registrada por Supabase. La propuesta aprobada y la migración conservan contenido idéntico: SHA-256 `a5244c75577a7fc09b125ef09de3f04d30cb65cdbfb70a9b9dab4a9a463732ef`.

## Alcance

- `cuidared.plan_cuidado`, `cuidado_ocurrencia`, `adjunto_cuidado` e `invitacion_familiar_adulto`: tablas privadas, RLS habilitado, sin acceso directo para anon/authenticated. Índices para cuenta/adulto, pendientes, fuente y claves de repetición.
- Clave y huella de idempotencia en necesidad. Programación y constancias por horario, revisión posterior de coordinación, cancelación de pendientes al cerrar el plan. No convierte ni inventa pautas de necesidades históricas.
- Reservas y confirmaciones privadas en el bucket `evidencias` existente. Dos políticas limitadas de Storage y una función de acceso por reserva, actor, cuenta y adulto. No se publica un bucket ni se permiten sobrescrituras.
- Catálogo: 16 opciones adicionales por códigos existentes, sin fijar identificadores ni fármacos/dosis. Conserva las opciones previas.
- Familiar: permiso de registrar necesidades en su alcance; invitación con adultos autorizados y aceptación transaccional. Solicitudes futuras a organizaciones ligadas al adulto/identidad, utilizando la revisión y correos existentes. Las cuentas Familia continúan sin permisos de visitas operativas.
- Avisos al cuidador con alcance, además de coordinación/administración. Descripción contextual y adjuntos en alertas, sin modificar la regla clínica que genera cada tipo de alerta.
- Auditoría filtrada con referencias y entidades de cuidado, sin copiar contenido clínico. Permisos de funciones internas revocados; RPC públicas solo para sesiones autorizadas.
- Cron `cuidared-cuidados-horizonte`, cada diez minutos, para ampliar horarios. No envía correos, no confirma dosis automáticamente y no recomienda tratamientos.

## Conservación y despliegue

La propuesta usa una transacción. No borra usuarios, pacientes, necesidades, archivos ni constancias. Reemplaza funciones de negocio enumeradas en el SQL conservando contratos existentes y añade RPC específicas. Desplegar la migración antes de habilitar la nueva versión del frontend; las nuevas rutas no tienen una alternativa con datos inventados si falta el esquema.

Una reversión posterior no debe eliminar tablas con registros de atención. Si fuera necesaria, retirar primero el uso del nuevo frontend y diseñar una migración compensatoria que conserve las constancias, además de desprogramar el trabajo correspondiente. No ejecutar SQL de rollback destructivo por defecto.

## Validación local

- Carga de las migraciones actuales hasta CUIDARED-019 y de la propuesta en PostgreSQL local desechable.
- `docs/verificacion/local/pruebas-cuidados-020.sql`: alcance por adulto/cuenta, reutilización de identidad con roles diferentes, invitación y aceptación familiar, solicitud futura, idempotencia, administración individual, revisión, imágenes confirmadas, notificaciones y auditoría. Generación diaria, semanal, por intervalo y fines por fecha/cantidad/sin fin.
- Pruebas HTTP con dependencias interceptadas y pruebas de interfaz con datos sintéticos. Ningún correo ni paciente real se usa como fixture.

## Verificación del despliegue

- Supabase confirmó la aplicación transaccional y registró la versión indicada. La migración aplicada también aprobó `pruebas-cuidados-020.sql` en PostgreSQL embebido PGlite, con datos sintéticos locales.
- Las cuatro tablas nuevas tienen RLS activo. `anon` y `authenticated` no tienen lectura directa; `authenticated` tampoco tiene inserción directa. Las 13 RPC públicas de cuidados, invitaciones, auditoría y solicitud familiar permiten ejecución a `authenticated`, la rechazan a `anon` y fijan `search_path` vacío. Las funciones internas nuevas no se exponen, salvo el auxiliar limitado utilizado por Storage.
- El bucket `evidencias` continúa privado. Existen las políticas limitadas `cuidado_archivo_lectura` y `cuidado_archivo_subida` para usuarios autenticados, sujetas a reserva y alcance.
- `cuidared-cuidados-horizonte` está activo con horario `*/10 * * * *`. La ejecución manual de mantenimiento finalizó con cero ocurrencias nuevas, al no existir planes registrados. Al revisar el despliegue todavía no había una ejecución automática registrada; no se presenta como validada una ejecución programada pendiente.
- PostgREST reconoce las nuevas RPC: las consultas anónimas a pendientes y tipos de necesidad reciben HTTP 401 / `42501` por permisos, sin `PGRST202` por función ausente.
- Los avisos de seguridad de nivel WARN preexistentes permanecieron sin cambios. Las cuatro tablas privadas añaden cuatro avisos informativos de RLS sin políticas de tabla; el acceso directo está revocado y se mantiene denegado por diseño.
- La cuenta asociada a los errores anteriores no tenía una sesión vigente durante la comprobación. No se crearon ni reactivaron sesiones, ni se omitió su validación. Queda pendiente la prueba interactiva con un nuevo inicio de sesión; no se crearon pacientes, cuidados ni archivos ficticios en Supabase.

Para probar la aplicación, iniciar el backend y frontend actualizados, iniciar sesión nuevamente y recargar la PWA. No se requieren nuevas claves de entorno para CUIDARED-020.
