-- CUIDARED-022 / CR-165 / RF-21: gestor de catálogos en base local desechable.
-- Requiere pruebas-00-ayudas.sql y todas las migraciones. Sin servicios externos ni datos reales.
-- Cada cambio y cada ayuda de este archivo se revierten mediante ROLLBACK.
begin;

create function pruebas.catalogo_guardar_022(p_actor uuid, p_sesion uuid, p_catalogo text, p_datos jsonb,
                                           p_id text default null, p_version text default null)
returns jsonb language sql as $$
  select cuidared_api.api_bo_catalogo_guardar(p_actor,p_sesion,'aal2',p_catalogo,p_id,p_datos,p_version,
    'Gestión de catálogo en prueba 022','127.0.0.1'::inet,'CuidaRed SQL local 022')
$$;

-- Una categoría nueva alimenta el selector público autenticado sin alterar claves ni el historial.
do $$
declare
  actor uuid := pruebas.usuario('bo-catalogos-022@example.test','00100007901');
  sesion uuid := pruebas.como(actor);
  usuario_pwa uuid := pruebas.usuario('pwa-catalogos-022@example.test','00100007911');
  cuenta bigint := pruebas.cuenta('familia',usuario_pwa);
  adulto uuid := pruebas.envejeciente(cuenta);
  manifiesto jsonb;
  categoria jsonb;
  categoria_original jsonb;
  categoria_otra jsonb;
  necesidad jsonb;
  necesidad_original jsonb;
  lista jsonb;
  pwa jsonb;
  ocurrencia uuid;
  prioridad smallint;
  audit_inicio bigint;
begin
  insert into cuidared.usuario_backoffice(usuario_id,rol) values(actor,'super_admin');
  insert into cuidared.bo_sesion_admitida(sesion_id) values(sesion);
  -- Backoffice y PWA son dominios de acceso distintos. Sus llamadas nunca comparten identidad.
  perform pruebas.como(usuario_pwa);
  select count(*) into audit_inicio from cuidared.auditoria_backoffice where usuario_id=actor;

  manifiesto := cuidared_api.api_bo_catalogos_definiciones(actor,sesion,'aal2');
  perform pruebas.afirmar(jsonb_typeof(manifiesto->'catalogos')='array',
    'la definición es un catálogo de formularios y permisos, no datos inventados por el cliente');
  perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(manifiesto->'catalogos') x
    where x->>'codigo'='tipos-necesidad' and (x->>'permite_crear')::boolean),
    'las categorías de necesidad permiten alta desde Backoffice');
  perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(manifiesto->'catalogos') x
    where x->>'codigo'='roles' and x->>'modo'='protegido'),
    'roles y permisos se identifican como opciones protegidas');

  categoria := pruebas.catalogo_guardar_022(actor,sesion,'tipos-necesidad',
    '{"nombre":"Categoría de prueba 022","codigo":"categoria_prueba"}'::jsonb);
  categoria_original := categoria;
  perform pruebas.afirmar(categoria->>'id' ~ '^[1-9][0-9]*$' and categoria->>'version' ~ '^[a-f0-9]{32}$',
    'el servidor asigna el identificador y una versión para detectar cambios concurrentes');
  perform pruebas.afirmar(exists(select 1 from cuidared.tipo_necesidad
    where tipo_necesidad_id=(categoria->>'id')::smallint and nombre='Categoría de prueba 022'),
    'el alta se guarda en el catálogo utilizado por los módulos');

  categoria_otra := pruebas.catalogo_guardar_022(actor,sesion,'tipos-necesidad',
    '{"nombre":"Otra categoría de prueba 022","codigo":"otra_categoria_prueba"}'::jsonb);
  necesidad := pruebas.catalogo_guardar_022(actor,sesion,'necesidades',jsonb_build_object(
    'nombre','Alimentación de prueba 022','tipo_necesidad_id',(categoria->>'id')::integer,
    'descripcion','Alimentos indicados en el plan de cuidado.'));
  necesidad_original := necesidad;

  lista := cuidared_api.api_bo_catalogo_listar(actor,sesion,'aal2','necesidades',
    jsonb_build_object('search','Alimentación de prueba 022','estado','activo','page',1,'limit',25,'padre',categoria->>'id'));
  perform pruebas.afirmar((lista->'meta'->>'total')::integer=1 and lista->'data'->0->>'id'=necesidad->>'id',
    'búsqueda, estado, paginación y categoría padre seleccionan el registro correcto');
  pwa := cuidared_api.api_catalogo('tipos-necesidad','{}'::jsonb);
  perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'tipo_necesidad_id'=categoria->>'id' and x->>'nombre'='Categoría de prueba 022'),
    'la categoría creada está disponible en la API de la PWA');
  pwa := cuidared_api.api_catalogo('necesidades',jsonb_build_object('tipo_necesidad_id',(categoria->>'id')::integer));
  perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'necesidad_id'=necesidad->>'id'),'la nueva necesidad aparece en el combo de su categoría');

  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb)',actor,sesion,'tipos-necesidad',
    '{"nombre":"  CATEGORÍA DE PRUEBA 022  ","codigo":"otro_codigo_prueba"}'),'P0001','CR_BO_CATALOGO_DUPLICADO');
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb,%L,%L)',actor,sesion,'tipos-necesidad',
    '{"codigo":"codigo_cambiado_prueba"}',categoria->>'id',categoria->>'version'),'P0001','CR_BO_CATALOGO_PROTEGIDO');
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb,%L,%L)',actor,sesion,'necesidades',
    jsonb_build_object('tipo_necesidad_id',(categoria_otra->>'id')::integer),necesidad->>'id',necesidad->>'version'),
    'P0001','CR_BO_CATALOGO_PROTEGIDO');
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb,%L,%L)',actor,sesion,'tipos-necesidad',
    '{"activo":false}',categoria->>'id',categoria->>'version'),'P0001','CR_BO_CATALOGO_DEPENDENCIA');

  necesidad := pruebas.catalogo_guardar_022(actor,sesion,'necesidades',
    '{"nombre":"Alimentación adaptada de prueba 022"}'::jsonb,necesidad->>'id',necesidad->>'version');
  perform pruebas.afirmar(necesidad->>'id'=necesidad_original->>'id'
    and necesidad->>'version'<>necesidad_original->>'version','editar conserva la clave y cambia la versión');
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb,%L,%L)',actor,sesion,'necesidades',
    '{"descripcion":"Escritura obsoleta"}',necesidad->>'id',necesidad_original->>'version'),
    'P0001','CR_BO_CATALOGO_VERSION');

  select prioridad_id into strict prioridad from cuidared.prioridad order by orden desc limit 1;
  insert into cuidared.envejeciente_necesidad(envejeciente_id,necesidad_id,prioridad_id,descripcion,estado)
    values(adulto,(necesidad->>'id')::smallint,prioridad,'Historial que debe conservarse al retirar una opción.','pendiente')
    returning envejeciente_necesidad_id into ocurrencia;
  necesidad := pruebas.catalogo_guardar_022(actor,sesion,'necesidades','{"activo":false}'::jsonb,
    necesidad->>'id',necesidad->>'version');
  pwa := cuidared_api.api_catalogo('necesidades',jsonb_build_object('tipo_necesidad_id',(categoria->>'id')::integer));
  perform pruebas.afirmar(not exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'necesidad_id'=necesidad->>'id'),'inactivar retira la necesidad de nuevas selecciones en la PWA');
  perform pruebas.afirmar(exists(select 1 from cuidared.envejeciente_necesidad n join cuidared.necesidad c using(necesidad_id)
    where n.envejeciente_necesidad_id=ocurrencia and c.necesidad_id=(necesidad->>'id')::smallint),
    'retirar una opción no elimina ni deja huérfanos los registros históricos');

  categoria := pruebas.catalogo_guardar_022(actor,sesion,'tipos-necesidad','{"activo":false}'::jsonb,
    categoria->>'id',categoria->>'version');
  pwa := cuidared_api.api_catalogo('tipos-necesidad','{}'::jsonb);
  perform pruebas.afirmar(not exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'tipo_necesidad_id'=categoria->>'id'),'las categorías inactivas dejan de ofrecerse en la PWA');
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb,%L,%L)',actor,sesion,'necesidades',
    '{"activo":true}',necesidad->>'id',necesidad->>'version'),'P0001','CR_BO_CATALOGO_DEPENDENCIA');
  categoria := pruebas.catalogo_guardar_022(actor,sesion,'tipos-necesidad','{"activo":true}'::jsonb,
    categoria->>'id',categoria->>'version');
  necesidad := pruebas.catalogo_guardar_022(actor,sesion,'necesidades','{"activo":true}'::jsonb,
    necesidad->>'id',necesidad->>'version');
  pwa := cuidared_api.api_catalogo('necesidades',jsonb_build_object('tipo_necesidad_id',(categoria->>'id')::integer));
  perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'necesidad_id'=necesidad->>'id'),'reactivar permite nuevas selecciones sin crear otro identificador');

  perform pruebas.afirmar((select count(*) from cuidared.auditoria_backoffice where usuario_id=actor)>audit_inicio,
    'las mutaciones tienen auditoría de Backoffice');
  perform pruebas.afirmar(exists(select 1 from cuidared.auditoria_backoffice
    where usuario_id=actor and motivo='Gestión de catálogo en prueba 022'
      and valor_anterior is not null and valor_nuevo is not null and ip='127.0.0.1'::inet),
    'la auditoría conserva motivo, actor, valores anterior/nuevo y procedencia');
  perform pruebas.afirmar(exists(select 1 from cuidared.tipo_necesidad
    where tipo_necesidad_id=(categoria_original->>'id')::smallint),'ninguna operación elimina físicamente la categoría');
end $$;

-- La defensa existe en la RPC, además de la interfaz y los handlers HTTP.
do $$
declare
  actor uuid := pruebas.usuario('bo-permisos-catalogos-022@example.test','00100007902');
  sesion uuid := pruebas.como(actor);
  v_row jsonb;
  v_rol text;
  datos jsonb;
begin
  insert into cuidared.usuario_backoffice(usuario_id,rol) values(actor,'super_admin');
  insert into cuidared.bo_sesion_admitida(sesion_id) values(sesion);
  perform pruebas.error(format('select cuidared_api.api_bo_catalogo_guardar(%L,%L,%L,%L,null,%L::jsonb,null,%L,null,null)',
    actor,sesion,'aal1','tipos-cuidado','{"nombre":"Sin MFA 022"}','Intento sin segundo factor'),'42501');
  foreach v_rol in array array['soporte','auditor'] loop
    update cuidared.usuario_backoffice set rol=v_rol where usuario_id=actor;
    perform pruebas.afirmar(jsonb_typeof(cuidared_api.api_bo_catalogos_definiciones(actor,sesion,'aal2')->'catalogos')='array',
      'el rol lector puede consultar definiciones');
    perform pruebas.afirmar(jsonb_typeof(cuidared_api.api_bo_catalogo_listar(actor,sesion,'aal2','tipos-cuidado','{}'::jsonb)->'data')='array',
      'el rol lector puede consultar opciones');
    perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb)',actor,sesion,
      'tipos-cuidado','{"nombre":"Alta denegada 022"}'),'42501');
  end loop;
  update cuidared.usuario_backoffice set rol='super_admin' where usuario_id=actor;
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb)',actor,sesion,
    'roles','{"nombre":"Rol no permitido 022","codigo":"superusuario_022"}'),'P0001','CR_BO_CATALOGO_PROTEGIDO');

  foreach datos in array array[
    '{"nombre":"Campo arbitrario 022","rol":"super_admin"}'::jsonb,
    '{"nombre":{"texto":"Objeto en un campo conocido"}}'::jsonb,
    '{"nombre":["Lista en un campo conocido"]}'::jsonb,
    '{"nombre":"Objeto arbitrario 022","descripcion":{"sql":"select 1"}}'::jsonb,
    '{"nombre":"Lista arbitraria 022","descripcion":["select 1"]}'::jsonb,
    '{"nombre":""}'::jsonb,
    '{}'::jsonb
  ] loop
    perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb)',actor,sesion,
      'tipos-cuidado',datos),'22023');
  end loop;

  v_row := pruebas.catalogo_guardar_022(actor,sesion,'tipos-cuidado','{"nombre":"Cuidado de prueba 022"}'::jsonb);
  perform pruebas.error(format('select cuidared_api.api_bo_catalogo_guardar(%L,%L,%L,%L,%L,%L::jsonb,%L,%L,null,null)',
    actor,sesion,'aal2','tipos-cuidado',v_row->>'id','{"nombre":"Motivo insuficiente 022"}',v_row->>'version','abc'),
    '22023');
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb,%L,%L)',actor,sesion,
    'tipos-cuidado','{"nombre":"Sin versión 022"}',v_row->>'id',null),'P0001','CR_BO_CATALOGO_VERSION');

  delete from cuidared.bo_sesion_admitida where sesion_id=sesion;
  perform pruebas.error(format('select cuidared_api.api_bo_catalogos_definiciones(%L,%L,%L)',actor,sesion,'aal2'),'42501');
  perform pruebas.afirmar(not has_function_privilege('anon',
    'cuidared_api.api_bo_catalogos_definiciones(uuid,uuid,text)','EXECUTE')
    and not has_function_privilege('authenticated',
      'cuidared_api.api_bo_catalogo_listar(uuid,uuid,text,text,jsonb)','EXECUTE')
    and not has_function_privilege('authenticated',
      'cuidared_api.api_bo_catalogo_guardar(uuid,uuid,text,text,text,jsonb,text,text,inet,text)','EXECUTE')
    and has_function_privilege('service_role',
      'cuidared_api.api_bo_catalogo_guardar(uuid,uuid,text,text,text,jsonb,text,text,inet,text)','EXECUTE'),
    'solo el servicio puede invocar estas RPC, que además comprueban al actor');
  perform pruebas.afirmar((select relrowsecurity from pg_class where oid='cuidared.catalogo_opcion'::regclass)
    and not has_table_privilege('anon','cuidared.catalogo_opcion','SELECT')
    and not has_table_privilege('authenticated','cuidared.catalogo_opcion','INSERT')
    and not has_table_privilege('service_role','cuidared.catalogo_opcion','UPDATE'),
    'el catálogo extensible está protegido por RLS y sin escritura directa desde los clientes');
end $$;

-- Unidades, parentescos y condiciones utilizan el mismo origen de datos que sus combos en la PWA.
do $$
declare
  actor uuid := pruebas.usuario('bo-opciones-catalogos-022@example.test','00100007903');
  sesion uuid := pruebas.como(actor);
  usuario_pwa uuid := pruebas.usuario('pwa-opciones-catalogos-022@example.test','00100007913');
  cuenta bigint := pruebas.cuenta('familia',usuario_pwa);
  adulto_uno uuid := pruebas.envejeciente(cuenta);
  adulto_dos uuid := pruebas.envejeciente(cuenta);
  v_catalogo text;
  opcion jsonb;
  pwa jsonb;
begin
  insert into cuidared.usuario_backoffice(usuario_id,rol) values(actor,'super_admin');
  insert into cuidared.bo_sesion_admitida(sesion_id) values(sesion);
  perform pruebas.como(usuario_pwa);
  foreach v_catalogo in array array['unidades','parentescos','condiciones-generales'] loop
    opcion := pruebas.catalogo_guardar_022(actor,sesion,v_catalogo,jsonb_build_object(
      'codigo','opcion_prueba','nombre','Opción de prueba 022','activo',true));
    pwa := cuidared_api.api_catalogo(v_catalogo,'{}'::jsonb);
    perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(pwa->'items') x
      where x->>'nombre'='Opción de prueba 022'),'la opción nueva llega al selector de '||v_catalogo);
    perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb)',actor,sesion,v_catalogo,
      '{"codigo":"otra_opcion_prueba","nombre":"OPCIÓN DE PRUEBA 022"}'),'P0001','CR_BO_CATALOGO_DUPLICADO');
    if v_catalogo='condiciones-generales' then
      update cuidared.envejeciente set condiciones=cuidared_interno.env_condiciones('["opcion_prueba"]'::jsonb)
        where envejeciente_id=adulto_uno;
      perform pruebas.afirmar((select condiciones=array['opcion_prueba'] from cuidared.envejeciente where envejeciente_id=adulto_uno),
        'env_condiciones y el trigger aceptan una condición personalizada activa');
    end if;
    opcion := pruebas.catalogo_guardar_022(actor,sesion,v_catalogo,'{"activo":false}'::jsonb,
      opcion->>'id',opcion->>'version');
    pwa := cuidared_api.api_catalogo(v_catalogo,'{}'::jsonb);
    perform pruebas.afirmar(not exists(select 1 from jsonb_array_elements(pwa->'items') x
      where x->>'nombre'='Opción de prueba 022'),'las opciones inactivas no aparecen para registros nuevos en '||v_catalogo);
    if v_catalogo='condiciones-generales' then
      update cuidared.envejeciente set nombres='Adulto con condición histórica',
        condiciones=cuidared_interno.env_condiciones('["opcion_prueba"]'::jsonb)
        where envejeciente_id=adulto_uno;
      perform pruebas.afirmar((select condiciones=array['opcion_prueba'] from cuidared.envejeciente where envejeciente_id=adulto_uno),
        'una condición inactiva puede conservarse al editar el adulto que ya la tenía');
      perform pruebas.error(format('update cuidared.envejeciente set condiciones=cuidared_interno.env_condiciones(%L::jsonb) where envejeciente_id=%L',
        '["opcion_prueba"]',adulto_dos),'22023');
      perform pruebas.error('select cuidared_interno.env_condiciones(''["condicion_inventada"]''::jsonb)','22023');
    end if;
    opcion := pruebas.catalogo_guardar_022(actor,sesion,v_catalogo,'{"activo":true}'::jsonb,
      opcion->>'id',opcion->>'version');
    perform pruebas.afirmar(exists(select 1 from cuidared.catalogo_opcion where catalogo=v_catalogo and id=(opcion->>'id')::integer and activo),
      'reactivar reutiliza la fila almacenada, sin borrar el historial');
    if v_catalogo='condiciones-generales' then
      update cuidared.envejeciente set condiciones=cuidared_interno.env_condiciones('["opcion_prueba"]'::jsonb)
        where envejeciente_id=adulto_dos;
      perform pruebas.afirmar((select condiciones=array['opcion_prueba'] from cuidared.envejeciente where envejeciente_id=adulto_dos),
        'reactivar la condición vuelve a permitir su asignación a otros adultos');
    end if;
  end loop;
end $$;

-- Los catálogos restantes usan los mismos controles y respetan su tipo y territorio padre.
do $$
declare
  actor uuid := pruebas.usuario('bo-otros-catalogos-022@example.test','00100007904');
  sesion uuid := pruebas.como(actor);
  usuario_pwa uuid := pruebas.usuario('pwa-otros-catalogos-022@example.test','00100007914');
  cuenta bigint := pruebas.cuenta('familia',usuario_pwa);
  tipo_org smallint;
  indicacion jsonb;
  riesgo jsonb;
  categoria jsonb;
  provincia jsonb;
  otra_provincia jsonb;
  municipio jsonb;
  otro_municipio jsonb;
  pwa jsonb;
  evaluacion jsonb;
begin
  insert into cuidared.usuario_backoffice(usuario_id,rol) values(actor,'super_admin');
  insert into cuidared.bo_sesion_admitida(sesion_id) values(sesion);
  perform pruebas.como(usuario_pwa);
  indicacion := pruebas.catalogo_guardar_022(actor,sesion,'tipos-indicacion','{"nombre":"Indicación de prueba 022"}'::jsonb);
  pwa := cuidared_api.api_catalogo('tipos-indicacion','{}'::jsonb);
  perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'tipo_indicacion_id'=indicacion->>'id'),'los nuevos tipos de indicación aparecen en los formularios conectados');
  riesgo := pruebas.catalogo_guardar_022(actor,sesion,'riesgos',
    '{"nombre":"Factor de prueba 022","codigo":"factor_prueba","descripcion":"Factor configurable sin alterar el cálculo de niveles."}'::jsonb);
  pwa := cuidared_api.api_catalogo('riesgos','{}'::jsonb);
  perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'riesgo_id'=riesgo->>'id'),'los factores de riesgo usan el catálogo gestionado');
  select x into strict evaluacion from jsonb_array_elements(
    cuidared_api.api_bo_catalogo_listar(actor,sesion,'aal2','riesgos','{"limit":100}'::jsonb)->'data') x
    where x->'datos'->>'codigo'='evaluacion';
  perform pruebas.afirmar((evaluacion->>'protegido')::boolean,'el factor de evaluación se identifica como protegido');
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb,%L,%L)',actor,sesion,
    'riesgos','{"nombre":"No cambiar evaluación"}',evaluacion->>'id',evaluacion->>'version'),
    'P0001','CR_BO_CATALOGO_PROTEGIDO');

  select tipo_cuenta_id into strict tipo_org from cuidared.tipo_cuenta where codigo='organizacion';
  categoria := pruebas.catalogo_guardar_022(actor,sesion,'categorias-cuenta',
    jsonb_build_object('nombre','Organización de prueba 022','tipo_cuenta_id',tipo_org));
  pwa := cuidared_api.api_catalogo('categorias-cuenta','{"tipo":"organizacion"}'::jsonb);
  perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'categoria_cuenta_id'=categoria->>'id'),'la categoría de organización aparece en la selección de cuentas');
  pwa := cuidared_api.api_catalogo('categorias-cuenta','{"tipo":"familia"}'::jsonb);
  perform pruebas.afirmar(not exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'categoria_cuenta_id'=categoria->>'id'),'la categoría de organización no se ofrece como Familia');

  provincia := pruebas.catalogo_guardar_022(actor,sesion,'provincias',
    '{"provincia_cod":"98","nombre":"Provincia de prueba 022"}'::jsonb);
  otra_provincia := pruebas.catalogo_guardar_022(actor,sesion,'provincias',
    '{"provincia_cod":"97","nombre":"Otra provincia de prueba 022"}'::jsonb);
  municipio := pruebas.catalogo_guardar_022(actor,sesion,'municipios',
    '{"municipio_cod":"9801","nombre":"Municipio de prueba 022","provincia_cod":"98"}'::jsonb);
  otro_municipio := pruebas.catalogo_guardar_022(actor,sesion,'municipios',
    '{"municipio_cod":"9701","nombre":"Municipio de prueba 022","provincia_cod":"97"}'::jsonb);
  perform pruebas.afirmar(otro_municipio->>'id'<>municipio->>'id',
    'un mismo nombre de municipio en provincias distintas no se considera duplicado');
  pwa := cuidared_api.api_catalogo('municipios','{"provincia_cod":"98"}'::jsonb);
  perform pruebas.afirmar(exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'municipio_cod'='9801') and not exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'municipio_cod'='9701'),'la PWA recibe los municipios de la provincia elegida');
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb,%L,%L)',actor,sesion,
    'provincias','{"activo":false}',provincia->>'id',provincia->>'version'),
    'P0001','CR_BO_CATALOGO_DEPENDENCIA');
  perform pruebas.error(format('select pruebas.catalogo_guardar_022(%L,%L,%L,%L::jsonb,%L,%L)',actor,sesion,
    'municipios','{"provincia_cod":"97"}',municipio->>'id',municipio->>'version'),
    'P0001','CR_BO_CATALOGO_PROTEGIDO');
  municipio := pruebas.catalogo_guardar_022(actor,sesion,'municipios','{"activo":false}'::jsonb,
    municipio->>'id',municipio->>'version');
  provincia := pruebas.catalogo_guardar_022(actor,sesion,'provincias','{"activo":false}'::jsonb,
    provincia->>'id',provincia->>'version');
  pwa := cuidared_api.api_catalogo('provincias','{}'::jsonb);
  perform pruebas.afirmar(not exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'provincia_cod'='98'),'la provincia inactiva deja de aparecer en nuevas selecciones');
  pwa := cuidared_api.api_catalogo('municipios','{"provincia_cod":"98"}'::jsonb);
  perform pruebas.afirmar(not exists(select 1 from jsonb_array_elements(pwa->'items') x
    where x->>'municipio_cod'='9801'),'el municipio inactivo no se ofrece aunque siga en la base');
end $$;

-- Ejecución con los roles de PostgREST: la revocación no es solo información de metadatos.
set local role authenticated;
select pruebas.error('select * from cuidared.catalogo_opcion','42501');
select pruebas.error('insert into cuidared.catalogo_opcion(catalogo,codigo,nombre) values(''unidades'',''no_permitida'',''No permitida'')','42501');
select pruebas.error('select cuidared_api.api_bo_catalogos_definiciones(''00000000-0000-4000-8000-000000000001'',''00000000-0000-4000-8000-000000000002'',''aal2'')','42501');
reset role;
set local role anon;
select pruebas.error('select cuidared_api.api_bo_catalogo_listar(''00000000-0000-4000-8000-000000000001'',''00000000-0000-4000-8000-000000000002'',''aal2'',''necesidades'',''{}''::jsonb)','42501');
reset role;

rollback;
