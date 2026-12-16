# CUIDARED-021: correcciones de la matriz de pruebas

Autorizadas el 04/12/2026 («sí, lo apruebo»). Aplicadas en Supabase con la versión `20261205035647_correcciones_operativas_cuidared_021`. El nombre local coincide con el historial remoto. SHA-256: `BA2820696F43219129366C1FF9A30498C5DC847CCEAF9571E839AA15C7ED1B12`.

## Alta asistida de organizaciones

Solo Superadministrador con sesión de Backoffice admitida y MFA AAL2 puede registrar una organización. Soporte y Auditor conservan su alcance. La operación exige motivo y UUID de idempotencia, reutiliza los catálogos de ubicación/categoría y lee `prueba_duracion_dias`; no fija catorce días ni asigna un plan comercial.

- `GET /api/v1/backoffice/registro/catalogos`: categorías activas de Organización, provincias, municipios y duración configurada.
- `POST /api/v1/backoffice/cuentas`: nombre, categoría, municipio, contacto opcional, titular (correo, cédula, nombres y apellidos), idempotencia y motivo. Respuesta 201 con cuenta e invitación. Los identificadores bigint se serializan como texto.
- RPC de servicio: `api_bo_registro_catalogos`, `api_bo_registro_preparar`, `api_bo_registro_crear`. El servidor consulta la identidad antes de invocar Auth. Un correo confirmado se reutiliza con su cédula correcta y recibe una membresía pendiente dentro de CuidaRed. Una persona nueva recibe invitación por Auth; un invitado sin confirmar puede recibir el reenvío. Un autorregistro sin verificar debe confirmar primero su correo. No se duplica la identidad ni se alteran sus roles anteriores.
- Se rechazan identidad/cédula incompatible, usuario inactivo o bloqueado, correo no verificado del autorregistro y otra prueba vigente del mismo titular. Se conserva la regla de una prueba vigente por titular.
- La aceptación existente de membresías activa el nuevo rol. Cambiar de cuenta sigue resolviendo sus permisos de manera independiente. La cuenta nueva comienza su vigencia al registrarse.
- `cuidared.bo_alta_cuenta` conserva actor, UUID, huella SHA-256 y cuenta creada. RLS activo, sin acceso directo para anon/authenticated/service_role. Las RPC solo admiten service_role y comprueban rol, sesión y AAL internamente. Reintentar el mismo contenido devuelve la cuenta ya creada; cambiarlo con el mismo UUID produce conflicto.

El envío de correo ocurre antes del alta transaccional. Si Auth invita pero la escritura posterior falla, el reintento puede reutilizar/reinvitar la identidad pendiente; no se anuncia una cuenta creada sin confirmación de la BD. La entrega real depende del remitente de Auth existente y no se certificó con buzones reales en esta revisión.

## Reglas de pruebas gratuitas

`GET /api/v1/backoffice/pruebas/reglas?cuenta_id=…` (cuenta opcional) llama `api_bo_prueba_reglas`. Devuelve duración, máximos, ventana de reactivación y días permitidos (7/14/30 filtrados por el máximo). Con cuenta añade extensiones consumidas y motivo de bloqueo. Solo admite sesiones válidas del Backoffice; Superadministrador requiere AAL2.

La UI aplica esas reglas a listado y ficha. La función de mutación existente sigue siendo la autoridad: rechaza más días, tope agotado o reactivación fuera de plazo aunque se manipule el cliente.

## Alertas por ausencia de visitas

El mantenimiento antiguo recorría cuentas Familia, mientras el motor vigente desde CUIDARED-012 solo calcula ausencia de visitas para Organización. Se corrige ese alcance y se reutiliza `alertas_reconciliar_adulto`, con el mismo bloqueo transaccional, consentimiento, acceso operativo y deduplicación. No se habilita Visitas ni se generan alertas de ausencia en Familia. Cada organización conserva la precedencia de su umbral propio sobre el general.

## Comprobaciones y operación

- Pruebas SQL locales con rollback: alta asistida, aceptación multicuenta/roles, idempotencia, MFA/RBAC, RLS, días configurados, tope de extensiones, umbral general/propio y notificación sin duplicados. Auth/Storage son stubs locales.
- 1.492 pruebas del backend aprobadas y ESLint correcto. Las pruebas HTTP interceptan Auth/RPC, no envían invitaciones reales.
- Metadatos remotos: cuatro RPC presentes con `search_path=''`, anon/authenticated sin EXECUTE, service_role con EXECUTE; tabla privada con RLS y cero altas de prueba remotas. Función de mantenimiento con alcance Organización.
- Asesores remotos: sin nuevos avisos WARN respecto al estado previo. Continúan los avisos heredados de quince funciones con search_path mutable y protección de contraseñas filtradas desactivada. No se cambiaron esos ajustes ajenos a la corrección. El INFO nuevo de RLS sin políticas corresponde a la tabla privada inaccesible directamente.

No requiere nuevas variables de entorno. Reiniciar Backend y Backoffice con los archivos actualizados. Los trabajos programados existentes llaman la función corregida en su próxima ejecución; esta revisión no certifica su disparo real ni entrega externa de correo/push.

No ejecutar una reversión destructiva si ya existen altas asistidas: conservar las cuentas y su auditoría, deshabilitar primero la acción del cliente y preparar una migración posterior revisada. Esta migración no elimina cuentas ni membresías anteriores.
