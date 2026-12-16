# Asistente operativo de CuidaRed

Implementación: 02/12/2026; interacción conversacional revisada el 03/12/2026. Modo privado elegido por la responsable del proyecto.

## Qué hace

Desde **Ayuda → Asistente operativo**, permite consultar registros actuales y abrir los módulos existentes. Es una función de lectura: no crea, modifica, elimina, autoriza ni completa registros. Conserva el aviso: **Asistente operativo de CuidaRed. No emite diagnósticos ni prescripciones médicas.**

| Tema | Permiso | Lectura existente |
|---|---|---|
| Alertas pendientes/en atención | `alertas:ver` | `api_alertas_listar` |
| Tareas pendientes/en progreso | `agenda:ver` | `api_tareas_listar` |
| Cuidados pendientes hasta hoy | `agenda:ver` | `api_cuidados_agenda` |
| Visitas de hoy o últimas completadas | `visitas:ver`, Organización | `api_listar_visitas` |
| Adultos activos del alcance del usuario | `adultos:ver` | `api_listar_envejecientes` / `api_ver_envejeciente` |
| Necesidades activas | `necesidades:ver` | `api_necesidades_listar` |
| Indicaciones activas de un adulto seleccionado | `indicaciones:ver` | `api_indicaciones_listar` |
| Casos clasificados con seguimiento de visitas vencido | `resumen:ver`, Organización | `api_resumen_casos_listar` |
| Ayuda de captura offline | `sync:usar` | Guía de las funciones existentes |

Las sugerencias se adaptan al rol **y** a los permisos actuales. La cuenta Familia no adquiere Visitas. El alcance de Cuidador, Voluntario o Familiar lo vuelve a comprobar cada RPC con el JWT del usuario; el asistente no utiliza la clave administrativa de Supabase. La selección de adulto exige comprobar primero su acceso al expediente. Los casos de seguimiento vencido son un resumen de la organización: con un adulto seleccionado se explica cómo preguntar por todos para consultar el resumen.

## Interacción conversacional

Mensajes de la persona a la derecha y respuestas con el logo oficial a la izquierda. No hay selector permanente de contexto ni explicaciones técnicas sobre Gemini en el panel. Se mantienen las sugerencias desplegables, el aviso médico y los enlaces reales a los módulos. Las respuestas extensas conservan visible el inicio del último intercambio; el panel permite desplazarse sin mover el fondo.

Los saludos y agradecimientos se contestan localmente. Un tema anterior permitido permite continuar con preguntas como «¿y cuál debería revisar primero?». Se destacan únicamente prioridades registradas en los elementos de la muestra; no se inventa una urgencia ni se afirma haber revisado todo el listado. Si se necesita una persona, el servidor ofrece opciones del alcance autorizado, de cuatro en cuatro. Un nombre escrito como respuesta solo se resuelve automáticamente si la lista está completa y coincide de forma única; los nombres ambiguos requieren selección explícita. Cada UUID elegido se valida nuevamente antes de consultar información.

El adulto seleccionado se recuerda de forma efímera para las siguientes consultas. «Otra persona» vuelve a preguntar; «todas las alertas» o «toda la cuenta» elimina ese alcance. Mencionar otra persona no aplica silenciosamente el adulto anterior. No hay memoria compartida entre cuentas. Las preguntas sin un tema operativo reconocible reciben orientación general o continúan el tema previo; no se promete comprensión ilimitada ni se envían conversaciones libres al proveedor.

## Configuración y arranque

En el archivo privado `CuidaRed-Backend/.env`:

```dotenv
ASISTENTE_ENABLED=true
GEMINI_API_KEY=CONFIGURAR_LA_CLAVE_PRIVADA
GEMINI_MODEL=gemini-2.5-flash-lite
```

La configuración local del proyecto quedó preparada. Reinicia el backend si ya estaba iniciado antes de configurar el entorno. En otra instalación deben configurarse estas variables, junto al entorno normal de CuidaRed.

1. En Backend ejecuta `npm run dev`.
2. En Frontend ejecuta `npm run dev` y comprueba que `VITE_API_URL` apunta a ese backend.
3. Inicia sesión, selecciona una cuenta con acceso operativo y abre **Ayuda → Asistente operativo**.

No se necesita otra migración, tabla o bucket. Se requieren las RPC de los módulos ya instalados, incluyendo CUIDARED-020 para cuidados. No repitas migraciones registradas.

La clave nunca debe colocarse en una variable `VITE_*`, código del cliente, ejemplos, capturas o commits. `.env` ya está ignorado por Git. Si `ASISTENTE_ENABLED=false`, el backend responde 404 y el chat explica que no está habilitado. Si Gemini falla o no tiene cuota, las consultas directas permitidas siguen funcionando. No se afirma que una respuesta proceda de Gemini cuando se usó el respaldo local.

## Modo privado y límites de Gemini

Gemini se utiliza para **clasificar señales públicas predefinidas**, no para leer expedientes ni generar datos sobre las personas. El servidor convierte la pregunta a etiquetas de una lista cerrada, por ejemplo `alertas`, `hoy` o `offline`. A Gemini solo se envían esas etiquetas, los temas permitidos y un tema anterior validado; **no se envían el mensaje original, nombres, identificadores, notas, resultados de consultas o imágenes**. Los chips seleccionan directamente un tema y no necesitan llamar al proveedor.

La respuesta de Gemini debe ser un JSON con un tema permitido. No tiene herramientas, SQL ni capacidad de emitir enlaces o ejecutar acciones. La autorización se valida antes y después de la clasificación. Los datos y el texto de resultados se construyen dentro de CuidaRed. Una referencia nominal solicita identificar a la persona dentro de la conversación, sin hacer una búsqueda global ni enviar el nombre al proveedor.

La elección evita enviar información sensible a los servicios gratuitos. Google indica que no debe enviarse información personal, confidencial o sensible a esa modalidad. Consultar los [términos oficiales de Gemini](https://ai.google.dev/gemini-api/terms). El transporte REST y JSON estructurado se basan en la [API de generación](https://ai.google.dev/api/generate-content) y [salidas estructuradas](https://ai.google.dev/gemini-api/docs/structured-output). La disponibilidad y cuota del modelo dependen del proyecto de Google.

**Imágenes:** este modo no permite adjuntar fotografías médicas al chat ni enviarlas a Gemini. Las imágenes de una indicación se siguen cargando y consultando desde **Adultos → expediente → Indicaciones**, según los permisos existentes. No se incorpora un botón de subida que prometa una función deshabilitada.

## Contrato HTTP

Las rutas quedan bajo la sesión y el contexto de cuenta existentes:

- `GET /api/v1/cuentas/:cuentaId/asistente?idioma=es|en`: modo, estado de configuración y sugerencias autorizadas.
- `POST /api/v1/cuentas/:cuentaId/asistente/consulta`: `{mensaje, idioma?, tema?, anterior?, adulto_id?, seleccion_adulto?, pagina_adultos?, cuidador_id?, seleccion_cuidador?, pagina_cuidadores?, contexto?}`. Máximo 800 caracteres; idioma `es` o `en`; temas de lista cerrada y selecciones UUID. Las banderas de selección continúan las aclaraciones; las páginas admiten enteros de 1 a 10.000. `contexto` es un objeto cerrado de filtros y alcance calculado por el servidor, sin historial ni nombres. Rechaza campos adicionales, archivos, roles y consultas SQL como campos del protocolo.

La respuesta `data` contiene `respuesta`, `tema`, `origen` (`directo`/`gemini`), `modo: privado`, `generado_en`, tarjetas, enlaces, sugerencias y, cuando corresponde, total y nota de paginación. `requiere_adulto`, `pagina_adultos` y `adulto_actual` describen la aclaración y el alcance vigente; las tarjetas pueden incluir `destacada` y `prioridad`. Los enlaces usan módulos y UUID conocidos; el modelo no proporciona URLs. El frontend también comprueba módulos y permisos antes de crear un `Link`.

Cada consulta muestra una selección acotada de hasta ocho tarjetas. Las lecturas originales usan hasta cuatro elementos por colección/estado y su total autorizado; las nuevas consultas filtradas recorren todas las páginas necesarias (100 registros por RPC) para calcular los totales completos. Si las páginas son inconsistentes o falla una lectura, no se presenta un resultado parcial como completo. Las fechas operativas se calculan en `America/Santo_Domingo`.

Desde el 07/12/2026 se admiten estados y períodos de alertas, cambios como «¿Y la semana pasada?» y resúmenes por cuidador con aclaraciones. No se requiere otra migración: `fecha_atencion` ya registra el cierre de la alerta y la agenda de cuidados ya incluye fechas, estados y responsables. Reglas de cómputo, alcance y verificación: [Consultas naturales y seguimiento](ASISTENTE-CONSULTAS-Y-SEGUIMIENTO.md).

## Seguridad y funcionamiento

- Sesión vigente, membresía y acceso operativo por petición; permiso por tema y aislamiento de cuenta/adulto en las RPC existentes.
- Solo consultas; no existe una ruta de escritura de registros desde el asistente.
- Límite de 15 consultas/minuto por usuario y cuenta y una consulta simultánea por esa pareja. El almacén del límite es de proceso, igual que los límites existentes: en despliegues con varias instancias debe coordinarse un almacén compartido o el proxy.
- Timeout de Gemini de 6,5 segundos, sin reintentos automáticos. Error o salida inválida usa la consulta local autorizada.
- HTTP `no-store`, API excluida de la caché PWA. No se encolan preguntas offline ni se persisten conversaciones en BD, IndexedDB o localStorage.
- Historial efímero de hasta doce intercambios en memoria, disponible al minimizar en esa vista. Se pierde al recargar, cerrar sesión o abandonar el contexto; el cambio de cuenta/rol/permisos desmonta ese historial.
- Auditoría limitada a actor, acción y resultado. No se registran preguntas, respuestas, imágenes ni claves.

## Verificación

Cierre del 07/12/2026: 1.590 pruebas del backend (91 del asistente), 236 de componentes y 24 recorridos del chat móvil/escritorio aprobados. Seis consultas adicionales desde la PWA se conectaron a Express real con Auth/RPC/Gemini sintéticos, incluido proveedor sin cuota. Tipos, lint sin errores, compilación y caché PWA correctos; permanecen advertencias previas. No se repitió la batería completa de acceso conectado ni se certificó una sesión real por rol o la cuota real del proveedor. Reglas, archivos y límites en [Consultas naturales y seguimiento](ASISTENTE-CONSULTAS-Y-SEGUIMIENTO.md).

Cierre del 03/12/2026: 1.473 pruebas del backend (48 del asistente), 222 de componentes y 24 escenarios del navegador aprobados. Los 14 casos adicionales omitidos corresponden a variantes móviles que la suite anterior de Ayuda excluye por diseño; el chat sí se verifica en ambos tamaños. Compilación, caché PWA y lint correctos (el lint del frontend conserva avisos anteriores ajenos al asistente). Clave configurada solo en el entorno ignorado del backend; su valor no aparece en los 662 archivos revisados de código, pruebas, documentación nueva y distribución del cliente.

Las pruebas de backend usan Auth/RPC interceptadas; comprueban permisos, aislamiento, tipos de cuenta, validación, consultas de solo lectura, fallo del proveedor y que ninguna pregunta original o dato privado salga a Gemini. Las pruebas del navegador usan datos sintéticos e incluyen consulta, filtro de adulto, reintento, prevención de doble envío, enlaces, foco, minimizar/reabrir, ausencia de cola offline, inglés y oscuro a 320 px.

También se comprobó la clave contra el listado de modelos y una clasificación real con las etiquetas públicas `alertas` y `ayuda`, sin datos del sistema. Estas verificaciones no sustituyen el recorrido con una sesión real de cada rol ni certifican por sí solas las políticas remotas de Supabase.
