# Cuidados y seguimiento por administración — CUIDARED-020

Estado: migración aplicada en Supabase el 30/11/2026, con autorización explícita del usuario. Versión: `20261130101256`. Evidencia en `docs/CAMBIOS-SCHEMA-CUIDARED-020.md`.

## Reglas acordadas

- El cuidador asignado al adulto y responsable de la necesidad registra cada administración. Debe indicar si se realizó y escribir una observación; si no se realizó, explica el motivo. No se permite confirmar una atención futura.
- Administrador y coordinador revisan posteriormente la constancia y sus imágenes. La revisión puede dejar observaciones y conserva la constancia original. No es un requisito para registrar la siguiente dosis. La validación obligatoria de evidencias de las tareas de agenda existentes se conserva.
- Completar una dosis no resuelve el plan. Cerrar o cancelar la necesidad cancela las ocurrencias pendientes y conserva las realizadas/omitidas. La agenda permite consultar ambos tipos de registro.
- El familiar autorizado puede registrar necesidades y solicitar una visita futura **a una organización** para sus adultos vinculados. No programa, autoriza ni registra visitas realizadas. Las cuentas de tipo Familia siguen sin módulo operativo de Visitas.
- Las invitaciones reutilizan la identidad de un correo registrado: se valida su cédula y se crea una membresía de la cuenta destino. El rol se resuelve por cuenta, nunca por un valor global guardado por el navegador.

## Necesidad y programación

Se conserva `POST /cuentas/:cuenta/envejecientes/:adulto/necesidades`. Además de los campos anteriores acepta:

```json
{
  "idempotencia": "UUID del intento",
  "medicamento": {
    "nombre": "Nombre transcrito de la indicación",
    "frecuencia_uso": "Frecuencia transcrita de la indicación"
  },
  "programacion": {
    "fecha_inicio": "2026-12-01",
    "frecuencia": "diaria",
    "horas": ["08:00", "20:00"],
    "fin": "ocurrencias",
    "ocurrencias": 10
  }
}
```

El ejemplo describe el contrato; no es una recomendación de dosis. Los identificadores de catálogo se obtienen de la API. Para medicamentos son obligatorios nombre, frecuencia, cantidad positiva, unidad, programación y cuidador con asignación vigente. No se precargan fármacos, cantidades ni horarios clínicos. También puede vincularse la indicación médica existente del adulto.

Programaciones: `unica`, `diaria`, `semanal` (`dias_semana`: lunes=1…domingo=7) y `por_horas` (`intervalo_horas`: entero 1…168, un único horario inicial). Hasta ocho horarios distintos. Fin: `nunca`, `fecha` (incluye ese día) u `ocurrencias` (1…10000; cada horario cuenta). Una atención única tiene una ocurrencia. La interfaz recoge fecha/hora dominicanas; PostgreSQL guarda instantes UTC. Se acepta un inicio de hasta 30 días atrás para captura pendiente.

La programación queda vinculada a la necesidad. Un cambio de tratamiento se registra cerrando el plan anterior con su motivo y creando el nuevo; no se reescriben dosis históricas. Cambiar el responsable exige otro cuidador asignado. Se generan ocurrencias en un horizonte de aproximadamente 30 días desde hoy o desde el inicio si este es posterior. Un trabajo de Supabase Cron amplía el horizonte cada diez minutos, sin duplicar horarios.

Reintentar el mismo alta con la misma clave y contenido devuelve el mismo registro. Reutilizar la clave con otros datos se rechaza. El alta sin conexión conserva la cola existente y se valida al sincronizar. Las imágenes necesitan conexión; no se guardan fotografías ni URLs firmadas en el almacenamiento offline.

## API conectada

Todas las rutas siguientes llevan el prefijo `/api/v1/cuentas/:cuenta`, sesión y contexto de membresía. Las RPC verifican de nuevo cuenta, permiso, adulto y asignación.

| Método y ruta | Resultado / permiso |
| --- | --- |
| `GET /cuidados/pendientes` | Conteos reales de alertas, avisos sin leer, necesidades sin programación, tareas para hoy/vencidas y cuidados cuyo horario ya llegó |
| `GET /cuidados/tipos-necesidad` | Catálogo con código y marcador de medicamento, sin depender de IDs fijos |
| `GET /cuidados/responsables/:adulto` | Cuidadores con perfil y asignación vigentes para ese adulto |
| `GET /cuidados/agenda` | Paginación y filtros `envejeciente_id`, `desde`, `hasta`, `estado`; orden por `fecha_programada` |
| `POST /cuidados/ocurrencias/:id/registrar` | Cuidador responsable: `resultado` (`realizada`/`omitida`), `observacion`, `idempotencia` |
| `POST /cuidados/ocurrencias/:id/revisar` | Coordinación/administración: `resultado` (`validada`/`observada`), `observacion` |
| `GET /cuidados/:tipo/:referencia/adjuntos` | Lista autorizada con enlaces de descarga por cinco minutos |
| `POST /cuidados/:tipo/:referencia/adjuntos/subida` | Reserva de subida privada; nombre, MIME y tamaño |
| `POST /cuidados/:tipo/:referencia/adjuntos` | Confirma reserva y existencia del archivo real en Storage |
| `POST /visitas-familiares/solicitudes` | Familiar de Organización: adulto autorizado, fecha, inicio/fin, motivo, correo, teléfono, asistentes e idempotencia |

`tipo` de adjunto: `necesidad`, `alerta` o `administracion`. Se admiten hasta cinco fotos JPG/PNG/WebP de 5 MB por referencia. No se admiten SVG ni nombres con rutas. Se confirma tamaño y MIME de Storage, además de la reserva y el autor. Las respuestas descartan columnas internas. Los reintentos de la imagen reutilizan su reserva mientras la pantalla conserva el archivo.

La solicitud familiar obtiene nombres y cédula de la sesión en la base; no admite sustituir la identidad ni el adulto desde otro ámbito. Devuelve un código `VIS-…` una vez; solo se almacena su huella. Usa la bandeja, agenda, avisos y seguimiento público de visitas existentes. El correo indicado es obligatorio. El visitante conserva el código para consultar y dejar observaciones cuando corresponda. No se inicia ni valida un envío real de correo en las pruebas automatizadas.

## Indicadores, alertas y auditoría

La aplicación actualiza los indicadores tras una escritura confirmada, al recuperar foco y cada 30 segundos con la pantalla visible. El cuidador dispone de avisos sin leer y pendientes al ingresar. Los casos prioritarios notifican a coordinación/administración y a los cuidadores que alcanzan al adulto. Se conservan los ajustes de notificación y el procesamiento Web Push existentes. Las alertas de necesidades muestran adulto, medicamento/apoyo, descripción y cantidad autorizados.

La agenda reúne cuidados, tareas, necesidades y alertas con filtro compartido del adulto. Los planes con horario se cuentan por sus atenciones pendientes para no duplicar el indicador de necesidades sin horario. Resolver una alerta puede incluir fotografías; si falla la subida, no se envía la resolución.

`GET /auditoria` incorpora filtros de fecha dominicana, acción, entidad y nombre de actor (2…80 caracteres), más referencia del registro. La consulta sin filtros incluye también las nuevas entidades. Solo se conserva auditoría por referencias para los cuidados; no se copian textos clínicos ni archivos al evento técnico. Las exportaciones mantienen su acción `exportacion` al filtrar.

## Activación y pruebas

En el proyecto `leghywixuasnptxvrijq`, CUIDARED-020 ya está aplicada. Para probar allí, continuar desde el paso 3 y volver a iniciar sesión; la sesión utilizada anteriormente ya no estaba vigente al verificar el despliegue. Los pasos 1 y 2 corresponden al despliegue en otros entornos.

1. Revisar y aprobar la migración `supabase/migrations/20261130101256_seguimiento_integral_cuidados_cuidared_020.sql` antes de aplicarla en otro entorno. La propuesta original se conserva en `docs/propuestas/cuidared-020-seguimiento-integral.sql`.
2. Aplicarla como una única migración transaccional con el backend actualizado. Verificar RLS, privilegios y el trabajo `cuidared-cuidados-horizonte`; comprobar que PostgREST reconoce las nuevas funciones.
3. Iniciar backend y frontend. Asignar un cuidador vigente al adulto antes de programar cuidados. Invitar al familiar y seleccionar sus adultos; el vínculo se activa al aceptar la invitación.
4. Verificar una necesidad programada, la agenda del cuidador, una constancia con imagen y su revisión. Verificar solicitud familiar, aprobación y código. Los correos de visitas requieren la configuración de correo ya documentada para el proyecto.

Pruebas HTTP: `npm test`. Base local con PostgreSQL y `psql`: `npm run validar:sql -- --solo=cuidados`. Usa únicamente localhost, crea una base desechable y ejecuta `pruebas-cuidados-020.sql` con datos sintéticos y rollback. Cron no se programa en esta validación local; debe verificarse en Supabase después de aprobar la migración. La propuesta también se comprobó con PostgreSQL embebido PGlite; esto no sustituye verificar políticas, Storage y Cron en el entorno remoto.
