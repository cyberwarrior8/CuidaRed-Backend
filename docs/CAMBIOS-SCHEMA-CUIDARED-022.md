# CUIDARED-022 · Catálogos de datos desde Seguimiento de módulos

Fecha: 05/12/2026. Estado: **aplicado en Supabase con autorización expresa del usuario**; verificado en local y por metadatos remotos.

Fuente SQL: `supabase/migrations/20261206015859_gestion_catalogos_cuidared_022.sql`.

La activación remota fue autorizada expresamente mediante «Sí, aplicar CUIDARED-022». La aprobación se solicitó conforme a `AGENTS.md`: “Do not change database schema, data, permissions, policies, or apply migrations without prior approval.” No se crea un commit ni se eliminan datos existentes.

## Uso en Backoffice

Dentro de **Seguimiento de módulos → Catálogos de datos**, se consultan las listas por módulo, se busca por nombre/código, se filtra por estado y categoría/provincia padre y se recorren las páginas. Superadministrador con MFA puede crear, editar, activar y desactivar con un motivo. Soporte y Auditor consultan.

| Catálogos editables | Datos gestionados |
| --- | --- |
| Categorías de necesidad | Nombre, código estable al crear y estado |
| Necesidades del catálogo | Nombre, categoría padre al crear, descripción y estado |
| Tipos de cuidado e indicación | Nombre y estado |
| Factores de riesgo | Nombre, descripción, código inicial y estado; el factor del cuestionario está reservado |
| Categorías de cuenta | Nombre, tipo Familia/Organización al crear y estado |
| Provincias y municipios | Nombre, código territorial inicial, provincia inicial y estado |
| Unidades y parentescos | Sugerencias de contenido administrables; los registros conservan su texto histórico |
| Condiciones generales | Códigos y etiquetas consultados por la ficha del adulto; conserva la opción libre «Otra condición» |

Son once listas editables. Otras ocho se consultan como protegidas: roles, tipos de cuenta/vínculo, prioridades, niveles de riesgo, tipos de alerta, planes y métodos de pago. Tienen reglas de seguridad, cálculo o integración; agregarles una etiqueta no implementaría esas reglas. Los planes remiten a la gestión existente. Estados automáticos, recurrencias y opciones de navegación siguen definidos por sus procesos. Adultos, cuidadores y miembros son entidades operativas y conservan sus pantallas y permisos.

## Persistencia y publicación

- Se añaden columnas `activo` a seis catálogos que no tenían baja lógica: `tipo_necesidad`, `tipo_cuidado`, `tipo_indicacion`, `riesgo`, `provincia` y `municipio`. Las filas existentes quedan activas.
- Nueva tabla privada `cuidared.catalogo_opcion` para unidades, parentescos y condiciones; se inicializa con las opciones que ya ofrecía la PWA, sin información de personas.
- RPC privadas `api_bo_catalogos_definiciones`, `api_bo_catalogo_listar` y `api_bo_catalogo_guardar`: sesión admitida, rol, MFA, campos permitidos, relaciones, unicidad, motivo y versión comprobados en PostgreSQL. Solo `service_role` puede invocarlas; no recibe acceso directo a la tabla.
- Los IDs y los códigos/asociaciones existentes permanecen estables. Las identidades de BD reservan su siguiente valor sin reusar claves históricas. No hay operación de borrado físico.
- La versión de cada fila impide sobrescribir una edición concurrente. Una categoría o provincia con hijos activos requiere retirar primero esos hijos. Una opción histórica inactiva no se puede añadir a un registro nuevo.
- `api_catalogo` conserva la validación/filtros existentes y publica solo opciones activas. Se actualizan además la fuente enriquecida de necesidades y los catálogos del alta asistida.
- Las condiciones pasan de un enum fijo a la tabla de referencia. Los códigos nuevos se comprueban en la BD; retirar uno no impide editar un adulto que ya lo tiene, pero sí asignarlo a otro adulto. Autonomía y puntuaciones de riesgo conservan sus reglas.
- La escritura y la señal `catalogos` se confirman en la misma transacción. La API invalida su caché local y la de otras instancias mediante las señales existentes. El navegador recibe `no-store`.
- La PWA renueva los catálogos de formularios al recuperar conexión/foco y cada treinta segundos mientras está visible y conectada. Conserva los borradores y la última lectura del formulario abierto ante fallos o desconexión. El autorregistro recibe novedades al abrir el flujo o cambiar su tipo/provincia.

## Contrato HTTP

Base: `/api/admin`, también disponible bajo `/api/v1/backoffice`. Requiere sesión Backoffice.

| Método y ruta | Uso |
| --- | --- |
| GET `/catalogos` | Definiciones de catálogos/campos/permisos |
| GET `/catalogos/:catalogo` | `search`, `estado`, `page`, `limit`, `padre` |
| POST `/catalogos/:catalogo` | `{ datos, motivo }` |
| PATCH `/catalogos/:catalogo/:id` | `{ datos, version, motivo }` |
| POST `/catalogos/:catalogo/:id/estado` | `{ activo, version, motivo }` |

Respuesta de lista: `{ data: [{ id, version, datos, protegido? }], meta }`. Alta/edición devuelve `{ data: fila }`. Errores: `CATALOG_DUPLICATE`, `CATALOG_VERSION_CONFLICT`, `CATALOG_DEPENDENCY`, `CATALOG_PROTECTED`, `INVALID_INPUT` y los errores de sesión/permisos existentes. Una mutación ambigua no se reintenta automáticamente.

## Validación y activación

- Backend: batería completa de 1.537 pruebas aprobada, incluidas 39 del gestor HTTP y tres de publicación PWA/caché entre instancias.
- PostgreSQL local PGlite: 37 migraciones y la suite `docs/verificacion/local/pruebas-catalogos-022.sql` aprobadas; cubre altas, edición, versiones, historial, relaciones, condiciones dinámicas, MFA, roles y ejecución con `authenticated`/`anon`. También pasan las suites de correcciones 021 y alertas Backoffice. Auth/Storage están simulados; esto no sustituye una comprobación alojada.
- Frontend: 236 pruebas de componentes, 36 recorridos de navegador, tipos y compilación PWA aprobados. Backoffice: 82 recorridos completos en escritorio/móvil aprobados, incluidos 26 de catálogos, pestañas, reservas, referencias, selección conservada y SSE; tipos y compilación correctos.
- No se escribieron catálogos, personas ni cuentas de prueba en Supabase remoto durante la preparación. No requiere claves o variables nuevas.

Aplicada mediante MCP como `20261206015859_gestion_catalogos_cuidared_022`. Verificados diecinueve catálogos (once editables), seis columnas activo, veintiocho opciones iniciales y las tres RPC exclusivas de service_role con search_path vacío. RLS activa y sin acceso directo de anon, authenticated o service_role a la tabla nueva. Los asesores no muestran nuevos avisos WARN; el aviso INFO adicional corresponde a esta tabla privada sin políticas de acceso directo. Salud sin avisos. No se crearon personas, cuentas ni opciones sintéticas en remoto. Reiniciar el inicio conjunto carga los endpoints nuevos; las pruebas de escritura sintéticas se mantienen locales.

Reversión operativa: desactivar una opción desde la misma gestión conserva el historial. No retirar columnas ni borrar códigos si ya se han utilizado; un cambio de esquema se revierte mediante una migración revisada.
