# Consultas naturales y seguimiento del asistente

Implementación del 07/12/2026. Se amplía el servicio existente de solo lectura, sin cambiar el modelo configurado de Gemini, reescribir el chat ni crear rutas de escritura. La PWA conserva sugerencias, tarjetas, enlaces y la advertencia médica.

## Preguntas y aclaraciones

- «¿Cómo están las alertas?» mantiene pendientes y en atención, total autorizado y muestra de tarjetas.
- «¿Cuántas alertas se resolvieron esta semana?» y «¿Y la semana pasada?» mantienen el estado y cambian el período.
- «Alertas pendientes hoy», «Alertas en atención este mes», «Alertas cerradas del 01/12/2026 al 07/12/2026».
- «¿Qué seguimiento ha dado mi cuidador esta semana?» identifica a un único responsable autorizado o pregunta cuál. Se puede escribir el nombre o utilizar su tarjeta.
- «¿Cuántos cuidados quedaron pendientes?», «Cuidados completados esta semana», «¿Y la semana pasada?».
- También se reconocen preguntas equivalentes en English. Si el período no se reconoce o es inválido, se pide aclaración en lugar de inventar otro rango.

Una pregunta nueva no hereda silenciosamente a la persona anterior. La continuación explícita, una respuesta a la aclaración o un cambio de período reutilizan el contexto mínimo válido. Una tarjeta anterior conserva sus propios filtros aunque después se haya consultado otro tema.

## Fechas y totales de alertas

- Zona `America/Santo_Domingo`. Semana de lunes a domingo; inicio inclusivo y fin exclusivo en el lunes siguiente a las 00:00 locales. Se contemplan cambios de mes/año y años bisiestos.
- Períodos: hoy, ayer, mañana, esta semana, semana pasada/antepasada, este mes/mes pasado, últimos siete/treinta días, fechas ISO o DD/MM/AAAA y todo el historial.
- Estados abiertos: `pendiente` y `en_proceso`. El período se aplica a `fecha_alerta` (generación); no representa la fecha de entrada a atención.
- Estado `resuelta`: se usa **`fecha_atencion`**, que las transiciones manuales y cierres automáticos existentes escriben al cerrar. Nunca se sustituye por la creación.
- Si una alerta no tiene la fecha necesaria o esta no es válida/con zona, se informa cuántas no pueden situarse. `total` describe solo coincidencias comprobables y `total_exacto: false` advierte que el total completo del período no puede asegurarse.
- Las consultas filtradas leen todas las páginas autorizadas con `api_alertas_listar`. Se validan total, cardinalidad e identidad de filas; un fallo, cambio de total o duplicación no se convierte en un listado vacío o total exacto. Las tarjetas son una muestra de hasta ocho; no se usan para estimar el total.

## Cómputo de cuidados

Se reutiliza `api_cuidados_agenda`, con el JWT del usuario y filtros de adulto/fechas. No se consulta un directorio global de cuidadores. Las opciones provienen únicamente de los responsables presentes en los registros autorizados; se consulta su historial visible para validar a un responsable aunque el período elegido no tenga ocurrencias.

Los cuidados se agrupan por **fecha programada y responsable actual**. Su estado es el consultado ahora; no se reconstruye cómo estaban al terminar una semana pasada ni qué asignación tenían entonces. La respuesta y su nota explican este alcance.

| Métrica | Regla |
| --- | --- |
| Programados | Todas las ocurrencias del período y responsable consultados |
| Completados | Estado registrado `realizada` |
| Pendientes | Estado `pendiente` y hora programada igual o posterior al instante de consulta |
| Vencidos | Estado `pendiente` y hora programada anterior al instante de consulta |
| Omitidos | Estado registrado `omitida` |
| Cancelados | Estado registrado `cancelada` |

Las seis métricas forman una partición: `completados + pendientes + vencidos + omitidos + cancelados = programados`. Los vencidos **no se vuelven a sumar** en pendientes. Si existen omitidos/cancelados, se explicitan. Se devuelve `resumen_cuidados`; `total` corresponde al filtro de estado de las tarjetas.

Completar una ocurrencia conserva las demás. No se calculan dosis, valoraciones o calidad de cuidado. Si una ocurrencia completada no consta registrada por el cuidador consultado, se indica y no se le atribuye su realización. El sistema no conserva una asignación histórica por ocurrencia: no se inventa que un responsable actual fuera también el responsable original. La consulta original «Cuidados que debo registrar» conserva su listado de ocurrencias abiertas hasta hoy; su texto las denomina «por registrar» para distinguirlas del desglose nuevo.

## Permisos y conversación privada

- Sesión, membresía activa, acceso operativo y permisos vuelven a comprobarse en cada POST. Las RPC revalidan cuenta y alcance de los adultos con el JWT existente; no se utiliza la clave administrativa.
- Se mantiene `agenda:ver` para cuidados y `alertas:ver` para alertas. El rol Familiar sin `agenda:ver` mantiene la denegación; esta entrega no concede permisos nuevos.
- En una cuenta Familia, o cuando corresponda el rol Familiar, los cuidados se limitan a **un adulto autorizado**. Si hay varios, se pregunta cuál; si solo hay uno, se valida su expediente. Todas las lecturas de cuidados, incluso la búsqueda de responsables, llevan ese filtro. Nunca se muestra el historial global de un cuidador desde una familia.
- Cuidador consulta sus propias atenciones; no puede elegir a otro. Coordinación solo obtiene registros y responsables de su alcance autorizado.
- `contexto` solo conserva tema, estado, período, IDs de selecciones y una huella de usuario/cuenta/tipo/rol/permisos. La huella sirve para descartar contexto obsoleto; **no es una credencial ni sustituye autorización**. Los IDs se vuelven a validar mediante lecturas autorizadas.
- La PWA mantiene el contexto en memoria, lo pierde al iniciar otra conversación o cambiar de usuario/cuenta/rol/permisos y no lo añade a URLs, localStorage o IndexedDB.
- Gemini sigue recibiendo únicamente pistas y temas predefinidos. Su transporte también rechaza etiquetas desconocidas. No recibe mensajes originales, nombres, identificadores, períodos individuales ni resultados. Las fechas, filtros, totales y redacción se resuelven en CuidaRed. El respaldo local continúa si Gemini falla, no tiene cuota o devuelve otro tema incompatible con la intención reconocida.

## Archivos

- Backend: `asistente-filtros.js` (interpretación/calendario/contexto), `asistente-consultas.js` (lecturas completas, selección y cómputos), servicio/rutas/esquemas existentes (integración), catálogo/Gemini (señales cerradas) y conversación (texto de la consulta original).
- PWA: `asistente.tsx` y `asistente-modelo.ts` (contexto efímero, selección dentro del chat, paginación y notas con total cero), `en.json` (acciones nuevas).
- Pruebas: `tests/asistente-seguimiento.test.js`, `tests/access/asistente-seguimiento.spec.ts` y ajuste de la regresión anterior del chat para no arrastrar una persona a una pregunta nueva.

## Verificación y límites

Los tests usan datos sintéticos. Se comprueban consultas escritas, otra semana, límites horarios y de calendario, 205 alertas con tres páginas, cuidadores ambiguos/homónimos, selección por nombre e ID, opciones paginadas, cero registros, datos incompletos, fallos de dependencia/Gemini, límites por rol y aislamiento de cuenta/rol/permisos.

Resultados locales de esta entrega:

- Backend: `npm test`, **1.590 pruebas / 40 archivos aprobados**. Incluye las 48 pruebas anteriores del asistente y 43 nuevas de seguimiento. `npm run lint` y Prettier del módulo y su suite, correctos.
- PWA: **24 recorridos del chat** aprobados en móvil/escritorio (14 nuevos y diez de regresión). **236 pruebas de componentes** aprobadas. `npm run typecheck`, lint sin errores, compilación y `npm run verificar:cache`, correctos; caché 4,01 MB de 50 MB. Permanecen advertencias previas de lint y tamaño de fragmentos.
- No se volvió a ejecutar toda la batería de acceso conectado de la PWA; las cifras de las entregas anteriores en el historial no corresponden a esta ejecución.

La prueba integrada local conecta el chat PWA al servicio Express real y reemplaza solo Auth/RPC/Gemini: 137 resueltas frente a doce de la semana anterior, aclaración de cuidador, diez programados = ocho completados + un pendiente + un vencido, período sin registros y retorno a la semana actual. Se bloquean los servicios externos y se revisan capturas móvil/escritorio.

No se aplican cambios de base de datos. No se certifican una sesión real de cada rol contra Supabase, su política remota actual, la cuota/respuesta real de Gemini ni el rendimiento con un volumen representativo. La lectura exhaustiva favorece reutilizar los contratos existentes; con historiales muy grandes deben medirse latencia/cancelación y considerarse agregaciones autorizadas en BD antes de prometer tiempos. Una colección que cambia entre páginas se rechaza al detectar inconsistencia; estas lecturas no constituyen una instantánea transaccional de toda la cuenta.
