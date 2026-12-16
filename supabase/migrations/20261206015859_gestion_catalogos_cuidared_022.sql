-- CUIDARED-022 · Catálogos de plataforma administrables y auditados.
-- Propuesta lista para revisión. No aplicar sin la aprobación requerida por AGENTS.md.
-- IDs/códigos y asociaciones conservados; no borra filas ni altera permisos operativos.
begin;
alter table cuidared.tipo_necesidad add column activo boolean not null default true;
alter table cuidared.tipo_cuidado add column activo boolean not null default true;
alter table cuidared.tipo_indicacion add column activo boolean not null default true;
alter table cuidared.riesgo add column activo boolean not null default true;
alter table cuidared.provincia add column activo boolean not null default true;
alter table cuidared.municipio add column activo boolean not null default true;

create table cuidared.catalogo_opcion (
  id integer generated always as identity primary key,
  catalogo text not null check(catalogo in ('unidades','parentescos','condiciones-generales')),
  codigo varchar(40) not null check(codigo ~ '^[a-z]+(_[a-z]+)*$'),
  nombre varchar(80) not null check(char_length(btrim(nombre)) between 2 and 80),
  activo boolean not null default true,
  unique(catalogo,codigo)
);
create unique index catalogo_opcion_nombre on cuidared.catalogo_opcion(catalogo,lower(btrim(nombre)));
alter table cuidared.catalogo_opcion enable row level security;
revoke all on cuidared.catalogo_opcion from public,anon,authenticated,service_role;
revoke all on sequence cuidared.catalogo_opcion_id_seq from public,anon,authenticated,service_role;
insert into cuidared.catalogo_opcion(catalogo,codigo,nombre) values
('unidades','unidades','unidades'),('unidades','tabletas','tabletas'),('unidades','cajas','cajas'),
('unidades','frascos','frascos'),('unidades','libras','libras'),('unidades','canastas','canastas'),
('unidades','latas','latas'),('unidades','paquetes','paquetes'),('unidades','viajes','viajes'),
('unidades','horas','horas'),('unidades','visitas','visitas'),
('parentescos','hijo','Hijo/a'),('parentescos','esposo','Esposo/a'),('parentescos','hermano','Hermano/a'),
('parentescos','nieto','Nieto/a'),('parentescos','sobrino','Sobrino/a'),('parentescos','otro_familiar','Otro familiar'),
('parentescos','vecino','Vecino/a'),('parentescos','amigo','Amigo/a'),('parentescos','otro','Otro'),
('condiciones-generales','cronica','Enfermedad crónica'),('condiciones-generales','movilidad','Movilidad reducida'),
('condiciones-generales','cognitivo','Deterioro de memoria'),('condiciones-generales','sensorial','Dificultad visual o auditiva'),
('condiciones-generales','vive_solo','Vive solo/a'),('condiciones-generales','sin_ingresos','Sin ingresos fijos'),
('condiciones-generales','vivienda','Vivienda precaria'),('condiciones-generales','aislamiento','Aislamiento social');

-- Definición cerrada del contrato. Nunca se acepta un nombre de tabla/columna aportado por el cliente.
create function cuidared_interno.bo_catalogos_config() returns jsonb
language sql immutable set search_path='' as $f$
select $json$[
  {
    "codigo": "tipos-necesidad",
    "nombre": "Categorías de necesidad",
    "modulo": "Necesidades",
    "tabla": "tipo_necesidad",
    "pk": "tipo_necesidad_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 60,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial."
  },
  {
    "codigo": "necesidades",
    "nombre": "Necesidades del catálogo",
    "modulo": "Necesidades",
    "tabla": "necesidad",
    "pk": "necesidad_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 100,
        "editable": true
      },
      {
        "clave": "tipo_necesidad_id",
        "etiqueta": "Categoría",
        "tipo": "referencia",
        "requerido": true,
        "max_length": 80,
        "editable": false,
        "catalogo": "tipos-necesidad"
      },
      {
        "clave": "descripcion",
        "etiqueta": "Descripción",
        "tipo": "texto",
        "requerido": false,
        "max_length": 250,
        "editable": true
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial.",
    "padre": "tipo_necesidad_id"
  },
  {
    "codigo": "tipos-cuidado",
    "nombre": "Tipos de cuidado",
    "modulo": "Cuidados",
    "tabla": "tipo_cuidado",
    "pk": "tipo_cuidado_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 60,
        "editable": true
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial."
  },
  {
    "codigo": "tipos-indicacion",
    "nombre": "Tipos de indicación",
    "modulo": "Cuidados",
    "tabla": "tipo_indicacion",
    "pk": "tipo_indicacion_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 60,
        "editable": true
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial."
  },
  {
    "codigo": "riesgos",
    "nombre": "Factores de riesgo",
    "modulo": "Adultos mayores",
    "tabla": "riesgo",
    "pk": "riesgo_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": false,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      },
      {
        "clave": "descripcion",
        "etiqueta": "Descripción",
        "tipo": "texto",
        "requerido": false,
        "max_length": 250,
        "editable": true
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial."
  },
  {
    "codigo": "categorias-cuenta",
    "nombre": "Categorías de cuenta",
    "modulo": "Cuentas",
    "tabla": "categoria_cuenta",
    "pk": "categoria_cuenta_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      },
      {
        "clave": "tipo_cuenta_id",
        "etiqueta": "Tipo de cuenta",
        "tipo": "referencia",
        "requerido": true,
        "max_length": 80,
        "editable": false,
        "catalogo": "tipos-cuenta"
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial.",
    "padre": "tipo_cuenta_id"
  },
  {
    "codigo": "provincias",
    "nombre": "Provincias",
    "modulo": "Territorio",
    "tabla": "provincia",
    "pk": "provincia_cod",
    "campos": [
      {
        "clave": "provincia_cod",
        "etiqueta": "Código de provincia",
        "tipo": "texto",
        "requerido": true,
        "max_length": 2,
        "editable": false,
        "ayuda": "Código territorial oficial de dos dígitos."
      },
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial."
  },
  {
    "codigo": "municipios",
    "nombre": "Municipios",
    "modulo": "Territorio",
    "tabla": "municipio",
    "pk": "municipio_cod",
    "campos": [
      {
        "clave": "municipio_cod",
        "etiqueta": "Código de municipio",
        "tipo": "texto",
        "requerido": true,
        "max_length": 6,
        "editable": false,
        "ayuda": "Código territorial oficial de cuatro a seis dígitos."
      },
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 100,
        "editable": true
      },
      {
        "clave": "provincia_cod",
        "etiqueta": "Provincia",
        "tipo": "referencia",
        "requerido": true,
        "max_length": 80,
        "editable": false,
        "catalogo": "provincias"
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial.",
    "padre": "provincia_cod"
  },
  {
    "codigo": "unidades",
    "nombre": "Unidades de medida",
    "modulo": "Necesidades",
    "tabla": "catalogo_opcion",
    "pk": "id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 64,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial.",
    "grupo": "unidades"
  },
  {
    "codigo": "parentescos",
    "nombre": "Parentescos sugeridos",
    "modulo": "Adultos mayores",
    "tabla": "catalogo_opcion",
    "pk": "id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial.",
    "grupo": "parentescos"
  },
  {
    "codigo": "condiciones-generales",
    "nombre": "Condiciones generales",
    "modulo": "Adultos mayores",
    "tabla": "catalogo_opcion",
    "pk": "id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "editable",
    "permite_crear": true,
    "permite_estado": true,
    "descripcion": "Opciones compartidas por las cuentas. Desactivar conserva el historial.",
    "grupo": "condiciones-generales"
  },
  {
    "codigo": "roles",
    "nombre": "Roles",
    "modulo": "Seguridad",
    "tabla": "rol",
    "pk": "rol_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "protegido",
    "permite_crear": false,
    "permite_estado": false,
    "descripcion": "Estos valores tienen reglas de permisos, cálculo o integración asociadas. Se consultan aquí y se gestionan en su módulo correspondiente."
  },
  {
    "codigo": "tipos-cuenta",
    "nombre": "Tipos de cuenta",
    "modulo": "Cuentas",
    "tabla": "tipo_cuenta",
    "pk": "tipo_cuenta_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "protegido",
    "permite_crear": false,
    "permite_estado": false,
    "descripcion": "Estos valores tienen reglas de permisos, cálculo o integración asociadas. Se consultan aquí y se gestionan en su módulo correspondiente."
  },
  {
    "codigo": "tipos-vinculo",
    "nombre": "Tipos de vínculo",
    "modulo": "Seguridad",
    "tabla": "tipo_vinculo",
    "pk": "tipo_vinculo_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "protegido",
    "permite_crear": false,
    "permite_estado": false,
    "descripcion": "Estos valores tienen reglas de permisos, cálculo o integración asociadas. Se consultan aquí y se gestionan en su módulo correspondiente."
  },
  {
    "codigo": "prioridades",
    "nombre": "Prioridades",
    "modulo": "Seguimiento",
    "tabla": "prioridad",
    "pk": "prioridad_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "protegido",
    "permite_crear": false,
    "permite_estado": false,
    "descripcion": "Estos valores tienen reglas de permisos, cálculo o integración asociadas. Se consultan aquí y se gestionan en su módulo correspondiente."
  },
  {
    "codigo": "niveles-riesgo",
    "nombre": "Niveles de riesgo",
    "modulo": "Seguimiento",
    "tabla": "nivel_riesgo",
    "pk": "nivel_riesgo_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "protegido",
    "permite_crear": false,
    "permite_estado": false,
    "descripcion": "Estos valores tienen reglas de permisos, cálculo o integración asociadas. Se consultan aquí y se gestionan en su módulo correspondiente."
  },
  {
    "codigo": "tipos-alerta",
    "nombre": "Tipos de alerta",
    "modulo": "Alertas",
    "tabla": "tipo_alerta",
    "pk": "tipo_alerta_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      },
      {
        "clave": "codigo",
        "etiqueta": "Código estable",
        "tipo": "texto",
        "requerido": true,
        "max_length": 40,
        "editable": false,
        "ayuda": "Letras minúsculas sin acentos ni números; separa las palabras con guion bajo. El código permanece estable."
      }
    ],
    "modo": "protegido",
    "permite_crear": false,
    "permite_estado": false,
    "descripcion": "Estos valores tienen reglas de permisos, cálculo o integración asociadas. Se consultan aquí y se gestionan en su módulo correspondiente."
  },
  {
    "codigo": "metodos-pago",
    "nombre": "Métodos de pago",
    "modulo": "Suscripciones",
    "tabla": "metodo_pago",
    "pk": "metodo_pago_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      }
    ],
    "modo": "protegido",
    "permite_crear": false,
    "permite_estado": false,
    "descripcion": "Estos valores tienen reglas de permisos, cálculo o integración asociadas. Se consultan aquí y se gestionan en su módulo correspondiente.",
    "ruta_gestion": "/configuracion"
  },
  {
    "codigo": "planes",
    "nombre": "Planes",
    "modulo": "Suscripciones",
    "tabla": "plan",
    "pk": "plan_id",
    "campos": [
      {
        "clave": "nombre",
        "etiqueta": "Nombre",
        "tipo": "texto",
        "requerido": true,
        "max_length": 80,
        "editable": true
      }
    ],
    "modo": "protegido",
    "permite_crear": false,
    "permite_estado": false,
    "descripcion": "Estos valores tienen reglas de permisos, cálculo o integración asociadas. Se consultan aquí y se gestionan en su módulo correspondiente.",
    "ruta_gestion": "/configuracion"
  }
]$json$::jsonb
$f$;
create function cuidared_interno.bo_catalogo_config(p_catalogo text) returns jsonb
language plpgsql immutable set search_path='' as $$
declare v jsonb;
begin
 select x into v from jsonb_array_elements(cuidared_interno.bo_catalogos_config()) x where x->>'codigo'=p_catalogo;
 if v is null then raise no_data_found; end if;
 return v;
end $$;
create function cuidared_interno.bo_catalogo_fila(p_catalogo text,p_fila jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare c jsonb:=cuidared_interno.bo_catalogo_config(p_catalogo); datos jsonb; claves text[];
begin
 select array_agg(x->>'clave') into claves from jsonb_array_elements(c->'campos') x;
 select coalesce(jsonb_object_agg(k,v),'{}') into datos from jsonb_each(p_fila) e(k,v)
 where k=any(claves) or k='activo';
 return jsonb_build_object('id',p_fila->>(c->>'pk'),'version',md5(p_fila::text),'datos',datos,
  'protegido',p_catalogo='riesgos' and p_fila->>'codigo'='evaluacion');
end $$;
create function cuidared_interno.bo_catalogo_filas(p_catalogo text) returns setof jsonb
language plpgsql stable set search_path='' as $$
declare c jsonb:=cuidared_interno.bo_catalogo_config(p_catalogo);
begin
 return query execute format('select to_jsonb(t) from cuidared.%I t where ($1 is null or to_jsonb(t)->>''catalogo''=$1)',c->>'tabla') using c->>'grupo';
end $$;
create function cuidared_api.api_bo_catalogos_definiciones(p_actor uuid,p_sesion uuid,p_aal text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r text:=cuidared_interno.bo_rol(p_actor,p_sesion);
begin
 if r is null or (r='super_admin' and p_aal is distinct from 'aal2') then raise insufficient_privilege; end if;
 return jsonb_build_object('catalogos',(select jsonb_agg(x-array['tabla','pk','grupo'] order by x->>'modulo',x->>'nombre') from jsonb_array_elements(cuidared_interno.bo_catalogos_config()) x));
end $$;
create function cuidared_api.api_bo_catalogo_listar(p_actor uuid,p_sesion uuid,p_aal text,p_catalogo text,p_filtros jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r text:=cuidared_interno.bo_rol(p_actor,p_sesion); c jsonb:=cuidared_interno.bo_catalogo_config(p_catalogo);
 f jsonb:=coalesce(p_filtros,'{}'); n integer; pagina integer; limite integer; resultado jsonb;
begin
 if r is null or (r='super_admin' and p_aal is distinct from 'aal2') then raise insufficient_privilege; end if;
 if jsonb_typeof(f) is distinct from 'object' or f-array['search','estado','page','limit','padre']<>'{}'
 or coalesce(f->>'estado','todos') not in ('todos','activo','inactivo')
 or coalesce(f->>'page','1')!~'^[1-9][0-9]{0,6}$' or coalesce(f->>'limit','25')!~'^[1-9][0-9]{0,2}$'
 or coalesce(char_length(f->>'search'),0)>120 or coalesce(char_length(f->>'padre'),0)>80 then raise invalid_parameter_value; end if;
 pagina:=coalesce(f->>'page','1')::integer; limite:=coalesce(f->>'limit','25')::integer;
 if limite>100 or pagina>1000000 then raise invalid_parameter_value; end if;
 with filas as (select v from cuidared_interno.bo_catalogo_filas(p_catalogo) v
  where (not f?'search' or strpos(lower(coalesce(v->>'nombre','')||' '||coalesce(v->>'codigo','')),lower(f->>'search'))>0)
  and (coalesce(f->>'estado','todos')='todos' or coalesce((v->>'activo')::boolean,true)=(f->>'estado'='activo'))
  and (not f?'padre' or (c?'padre' and v->>(c->>'padre')=f->>'padre'))),
 pag as (select v from filas order by lower(v->>'nombre'),v->>(c->>'pk') limit limite offset (pagina-1)*limite)
 select (select count(*) from filas),coalesce(jsonb_agg(cuidared_interno.bo_catalogo_fila(p_catalogo,v) order by lower(v->>'nombre'),v->>(c->>'pk')),'[]') into n,resultado from pag;
 return jsonb_build_object('data',resultado,'meta',jsonb_build_object('page',pagina,'limit',limite,'total',n,'totalPages',greatest(1,ceil(n::numeric/limite)::integer)));
end $$;

create function cuidared_api.api_bo_catalogo_guardar(p_actor uuid,p_sesion uuid,p_aal text,p_catalogo text,p_id text,
 p_datos jsonb,p_version text,p_motivo text,p_ip inet default null,p_agente text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c jsonb:=cuidared_interno.bo_catalogo_config(p_catalogo); anterior jsonb; siguiente jsonb; campo jsonb; k text; v jsonb;
 columnas text[]:=array[]::text[]; expresiones text[]:=array[]::text[]; cambios text[]:=array[]::text[]; permitidas text[];
 v_id text; duplicado boolean; sql text; secuencia text; tabla text:=c->>'tabla'; pk text:=c->>'pk';
begin
 if cuidared_interno.bo_rol(p_actor,p_sesion) is distinct from 'super_admin' or p_aal is distinct from 'aal2' then raise insufficient_privilege; end if;
 if c->>'modo'<>'editable' then raise exception 'CR_BO_CATALOGO_PROTEGIDO'; end if;
 if p_motivo is null or char_length(btrim(p_motivo)) not between 5 and 400
 or jsonb_typeof(p_datos) is distinct from 'object' or p_datos='{}' then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended('cuidared.catalogo.'||tabla,0));
 select array_agg(x->>'clave')||array['activo'] into permitidas from jsonb_array_elements(c->'campos') x;
 if p_datos-permitidas<>'{}' then raise invalid_parameter_value; end if;
 if p_id is not null then
  select x into anterior from cuidared_interno.bo_catalogo_filas(p_catalogo) x where x->>pk=p_id;
  if anterior is null then raise no_data_found; end if;
  if p_version is null or p_version<>md5(anterior::text) then raise exception 'CR_BO_CATALOGO_VERSION'; end if;
  if p_catalogo='riesgos' and anterior->>'codigo'='evaluacion' then raise exception 'CR_BO_CATALOGO_PROTEGIDO'; end if;
 elsif p_version is not null then raise invalid_parameter_value; end if;
 siguiente:=coalesce(anterior,'{}')||p_datos;
 if p_datos?'activo' and jsonb_typeof(p_datos->'activo') is distinct from 'boolean' then raise invalid_parameter_value; end if;
 for campo in select x from jsonb_array_elements(c->'campos') x loop
  k:=campo->>'clave'; v:=siguiente->k;
  if p_id is not null and campo->>'editable'='false' and p_datos?k and siguiente->>k is distinct from anterior->>k then raise exception 'CR_BO_CATALOGO_PROTEGIDO'; end if;
  if campo->>'requerido'='true' and (v is null or v='null'::jsonb or btrim(siguiente->>k)='') then raise invalid_parameter_value; end if;
  if v is not null and v<>'null'::jsonb then
   if campo->>'tipo'='referencia' then
    if siguiente->>k!~'^[0-9]{1,6}$' then raise invalid_parameter_value; end if;
   elsif jsonb_typeof(v) is distinct from 'string' or char_length(btrim(siguiente->>k))> (campo->>'max_length')::integer
    or (siguiente->>k) ~ '[[:cntrl:]]' then raise invalid_parameter_value; end if;
  end if;
  if p_datos?k then
   columnas:=columnas||k; expresiones:=expresiones||format('r.%I',k); cambios:=cambios||format('%I=r.%I',k,k);
  end if;
 end loop;
 if char_length(btrim(siguiente->>'nombre'))<2 then raise invalid_parameter_value; end if;
 if siguiente?'codigo' and siguiente->>'codigo'!~'^[a-z]+(_[a-z]+)*$' then raise invalid_parameter_value; end if;
 if p_id is not null and p_datos->>'activo'='false' and (
  (p_catalogo='tipos-necesidad' and exists(select from cuidared.necesidad where tipo_necesidad_id=p_id::smallint and activo))
  or (p_catalogo='provincias' and exists(select from cuidared.municipio where provincia_cod=p_id and activo))) then raise exception 'CR_BO_CATALOGO_DEPENDENCIA';end if;
 if p_datos?'activo' then columnas:=array_append(columnas,'activo');expresiones:=array_append(expresiones,'r.activo');cambios:=array_append(cambios,'activo=r.activo');end if;
 -- Relaciones estables. La categoría de un ítem o la provincia no se cambian al editar su nombre.
 if p_catalogo='necesidades' and (p_id is null or p_datos->>'activo'='true') and not exists(select from cuidared.tipo_necesidad where tipo_necesidad_id=(siguiente->>'tipo_necesidad_id')::smallint and activo)
 or p_catalogo='categorias-cuenta' and (p_id is null or p_datos->>'activo'='true') and not exists(select from cuidared.tipo_cuenta where tipo_cuenta_id=(siguiente->>'tipo_cuenta_id')::smallint and activo)
 or p_catalogo='municipios' and (p_id is null or p_datos->>'activo'='true') and not exists(select from cuidared.provincia where provincia_cod=siguiente->>'provincia_cod' and activo)
 then raise exception 'CR_BO_CATALOGO_DEPENDENCIA'; end if;
 if p_catalogo='provincias' and siguiente->>'provincia_cod'!~'^[0-9]{2}$'
 or p_catalogo='municipios' and siguiente->>'municipio_cod'!~'^[0-9]{4,6}$' then raise invalid_parameter_value; end if;
 -- Comparación literal de nombres, sin LIKE ni expresiones construidas con texto del usuario.
 select exists(select from cuidared_interno.bo_catalogo_filas(p_catalogo) x
  where lower(btrim(x->>'nombre'))=lower(btrim(siguiente->>'nombre')) and (p_id is null or x->>pk<>p_id)
  and (p_catalogo<>'municipios' or x->>'provincia_cod'=siguiente->>'provincia_cod')) into duplicado;
 if duplicado then raise exception 'CR_BO_CATALOGO_DUPLICADO'; end if;
 siguiente:=jsonb_set(siguiente,'{nombre}',to_jsonb(btrim(siguiente->>'nombre')));
 if p_id is null then
  if tabla='catalogo_opcion' then
   siguiente:=siguiente||jsonb_build_object('catalogo',c->>'grupo'); columnas:=array_append(columnas,'catalogo');expresiones:=array_append(expresiones,'r.catalogo');
  elsif pk not in ('provincia_cod','municipio_cod') then
   secuencia:=pg_get_serial_sequence('cuidared.'||tabla,pk);
   if secuencia is null then
    execute format('select coalesce(max(%I),0)+1 from cuidared.%I',pk,tabla) into v_id;
   else
    loop
     select nextval(secuencia::regclass)::text into v_id;
     execute format('select exists(select from cuidared.%I where %I::text=$1)',tabla,pk) into duplicado using v_id;
     exit when not duplicado;
    end loop;
   end if;
   if v_id::integer>32767 then raise exception 'CR_BO_CATALOGO_INVALIDO'; end if;
   siguiente:=siguiente||jsonb_build_object(pk,v_id::integer);columnas:=columnas||pk;expresiones:=expresiones||format('r.%I',pk);
  end if;
  sql:=format('insert into cuidared.%I as t (%s) overriding system value select %s from jsonb_populate_record(null::cuidared.%I,$1) r returning to_jsonb(t)',tabla,array_to_string(array(select format('%I',x) from unnest(columnas) x),','),array_to_string(expresiones,','),tabla);
  execute sql into siguiente using siguiente;
 else
  sql:=format('update cuidared.%I t set %s from jsonb_populate_record(null::cuidared.%I,$1) r where t.%I::text=$2 returning to_jsonb(t)',tabla,array_to_string(cambios,','),tabla,pk);
  execute sql into siguiente using siguiente,p_id;
 end if;
 perform cuidared_interno.bo_auditar(p_actor,'super_admin',null,'catalogo.'||case when p_id is null then 'crear' else 'editar' end,
  p_catalogo,siguiente->>pk,anterior,siguiente,btrim(p_motivo),p_ip,p_agente);
 return cuidared_interno.bo_catalogo_fila(p_catalogo,siguiente);
exception when unique_violation then raise exception 'CR_BO_CATALOGO_DUPLICADO';
 when numeric_value_out_of_range or invalid_text_representation or string_data_right_truncation then raise invalid_parameter_value using detail=sqlerrm;
end $$;

-- Publicación: la misma transacción emite únicamente una señal sin datos de negocio.
do $$ declare t text; begin
 foreach t in array array['tipo_necesidad','necesidad','tipo_cuidado','tipo_indicacion','riesgo','categoria_cuenta','provincia','municipio','catalogo_opcion'] loop
 execute format('create trigger bo_catalogos_evento after insert or update or delete on cuidared.%I for each statement execute function cuidared_interno.bo_eventos(''catalogos'')',t);
 end loop;
end $$;

-- Referencia de lectura existente conservada para los catálogos estructurales.
alter function cuidared_api.api_catalogo(text,jsonb) rename to api_catalogo_base_022;
revoke all on function cuidared_api.api_catalogo_base_022(text,jsonb) from public,anon,authenticated,service_role;
create function cuidared_api.api_catalogo(p_nombre text,p_filtro jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c jsonb; resultado jsonb; items jsonb; n integer; f jsonb:=coalesce(p_filtro,'{}'); activos jsonb; orden text;
begin
 perform cuidared_interno.exigir_sesion();
 if p_nombre in ('unidades','parentescos','condiciones-generales') then
  if f<>'{}' then raise invalid_parameter_value; end if;
  select coalesce(jsonb_agg(jsonb_build_object('codigo',codigo,'nombre',nombre) order by nombre),'[]'),count(*) into items,n
  from cuidared.catalogo_opcion where catalogo=p_nombre and activo;
  return jsonb_build_object('items',items,'total',n);
 end if;
 resultado:=cuidared_api.api_catalogo_base_022(p_nombre,f);
 if p_nombre in ('tipos-necesidad','necesidades','tipos-cuidado','tipos-indicacion','riesgos','categorias-cuenta','provincias','municipios') then
  c:=cuidared_interno.bo_catalogo_config(p_nombre);
  select coalesce(jsonb_object_agg(r->>(c->>'pk'),true),'{}') into activos
  from cuidared_interno.bo_catalogo_filas(p_nombre) r where (r->>'activo')::boolean
   and (p_nombre<>'necesidades' or exists(select from cuidared.tipo_necesidad t where t.tipo_necesidad_id=(r->>'tipo_necesidad_id')::smallint and t.activo))
   and (p_nombre<>'municipios' or exists(select from cuidared.provincia p where p.provincia_cod=r->>'provincia_cod' and p.activo));
  select coalesce(jsonb_agg(x order by ord),'[]') into items from jsonb_array_elements(resultado->'items') with ordinality e(x,ord) where activos?(x->>(c->>'pk'));
  -- Municipios requiere filtrar antes de paginar, para conservar total y páginas correctos.
  if p_nombre='municipios' then
   select count(*) into n from cuidared.municipio m join cuidared.provincia p using(provincia_cod) where m.activo and p.activo and (not f?'provincia_cod' or m.provincia_cod=f->>'provincia_cod');
   select coalesce(string_agg(format('m.%I %s',s->>'field',s->>'direction'),','),'m.nombre asc')||',m.municipio_cod asc' into orden from jsonb_array_elements(coalesce(f->'sort','[]')) s;
   execute format('select coalesce(jsonb_agg(jsonb_build_object(''municipio_cod'',m.municipio_cod,''nombre'',m.nombre,''provincia_cod'',m.provincia_cod) order by %s),''[]'') from (select m.* from cuidared.municipio m join cuidared.provincia p using(provincia_cod) where m.activo and p.activo and ($1 is null or m.provincia_cod=$1) order by %s limit $2 offset $3) m',orden,orden)
    into items using f->>'provincia_cod',coalesce((f->>'limit')::integer,100),coalesce((f->>'offset')::integer,0);
  else n:=jsonb_array_length(items);end if;
  return jsonb_build_object('items',items,'total',n);
 end if;
 return resultado;
end $$;
grant execute on function cuidared_api.api_catalogo(text,jsonb) to authenticated;
revoke all on function cuidared_api.api_catalogo(text,jsonb) from public,anon;

create or replace function cuidared_api.api_bo_registro_catalogos(p_actor uuid,p_sesion uuid,p_aal text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if cuidared_interno.bo_rol(p_actor,p_sesion) is distinct from 'super_admin' or p_aal is distinct from 'aal2' then raise insufficient_privilege;end if;
 return jsonb_build_object(
 'categorias',coalesce((select jsonb_agg(jsonb_build_object('id',k.categoria_cuenta_id,'nombre',k.nombre) order by k.nombre) from cuidared.categoria_cuenta k join cuidared.tipo_cuenta t using(tipo_cuenta_id) where k.activo and t.activo and t.codigo='organizacion'),'[]'),
 'provincias',coalesce((select jsonb_agg(jsonb_build_object('codigo',provincia_cod,'nombre',nombre) order by nombre) from cuidared.provincia where activo),'[]'),
 'municipios',coalesce((select jsonb_agg(jsonb_build_object('codigo',m.municipio_cod,'provincia',m.provincia_cod,'nombre',m.nombre) order by m.nombre) from cuidared.municipio m join cuidared.provincia p using(provincia_cod) where m.activo and p.activo),'[]'),
 'duracion_prueba_dias',cuidared_interno.bo_parametro('prueba_duracion_dias'));
end $$;

create or replace function cuidared_api.api_cuidados_tipos_necesidad(p_cuenta_id bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb;
begin
 perform cuidared_interno.exigir(p_cuenta_id,'necesidades:ver');
 select coalesce(jsonb_agg(jsonb_build_object('tipo_necesidad_id',t.tipo_necesidad_id,'nombre',t.nombre,'codigo',t.codigo,'medicamento',t.codigo='medicamentos') order by t.tipo_necesidad_id),'[]') into resultado from cuidared.tipo_necesidad t where t.activo;
 return resultado;
end $$;

-- Las opciones históricas inactivas siguen reconocidas. Un alta o una condición añadida requiere opción activa.
alter table cuidared.envejeciente drop constraint envejeciente_condiciones_check;
alter table cuidared.envejeciente add constraint envejeciente_condiciones_forma check(cardinality(condiciones)<=50 and array_position(condiciones,null) is null);
create or replace function cuidared_interno.env_condiciones(p_valor jsonb) returns text[]
language plpgsql stable set search_path='' as $$
declare v text[];
begin
 if jsonb_typeof(p_valor) is distinct from 'array' or jsonb_array_length(p_valor)>50
 or exists(select from jsonb_array_elements(p_valor) x where jsonb_typeof(x) is distinct from 'string') then raise invalid_parameter_value;end if;
 select coalesce(array_agg(distinct x order by x),'{}') into v from jsonb_array_elements_text(p_valor) x;
 if exists(select from unnest(v) x where not exists(select from cuidared.catalogo_opcion where catalogo='condiciones-generales' and codigo=x)) then raise invalid_parameter_value;end if;
 return v;
end $$;
alter function cuidared_interno.env_perfil_normalizar(jsonb,boolean) stable;
create function cuidared_interno.catalogo_validar_referencias() returns trigger
language plpgsql security definer set search_path='' as $$
declare anterior jsonb:=case when tg_op='UPDATE' then to_jsonb(old) else '{}' end; nuevo jsonb:=to_jsonb(new); k text; valor text; cat text; c jsonb;
begin
 if tg_table_name='envejeciente' then
 if tg_op='INSERT' or new.condiciones is distinct from old.condiciones then
  foreach valor in array new.condiciones loop
   if not exists(select from cuidared.catalogo_opcion where catalogo='condiciones-generales' and codigo=valor and (activo or (tg_op='UPDATE' and valor=any(old.condiciones)))) then raise invalid_parameter_value;end if;
  end loop;
 end if;
 end if;
 foreach k in array array['municipio_cod','categoria_cuenta_id','necesidad_id','tipo_cuidado_id','tipo_indicacion_id','riesgo_id'] loop
  if not nuevo?k or nuevo->k='null' or nuevo->k is not distinct from anterior->k then continue;end if;
  cat:=case k when 'municipio_cod' then 'municipios' when 'categoria_cuenta_id' then 'categorias-cuenta' when 'necesidad_id' then 'necesidades' when 'tipo_cuidado_id' then 'tipos-cuidado' when 'tipo_indicacion_id' then 'tipos-indicacion' when 'riesgo_id' then 'riesgos' end;
  c:=cuidared_interno.bo_catalogo_config(cat);valor:=nuevo->>k;
  if not exists(select from cuidared_interno.bo_catalogo_filas(cat) r where r->>(c->>'pk')=valor and (r->>'activo')::boolean
   and (cat<>'necesidades' or exists(select from cuidared.tipo_necesidad where tipo_necesidad_id=(r->>'tipo_necesidad_id')::smallint and activo))
   and (cat<>'municipios' or exists(select from cuidared.provincia where provincia_cod=r->>'provincia_cod' and activo))) then raise exception 'CR_BO_CATALOGO_DEPENDENCIA';end if;
 end loop;
 return new;
end $$;
do $$ declare t text;begin
 foreach t in array array['envejeciente','cuenta','envejeciente_necesidad','cuidador','indicacion_medica','envejeciente_riesgo'] loop
 execute format('create trigger catalogo_referencia_vigente before insert or update on cuidared.%I for each row execute function cuidared_interno.catalogo_validar_referencias()',t);
 end loop;
end $$;

revoke all on function cuidared_interno.bo_catalogos_config(),cuidared_interno.bo_catalogo_config(text),
 cuidared_interno.bo_catalogo_fila(text,jsonb),cuidared_interno.bo_catalogo_filas(text),cuidared_interno.catalogo_validar_referencias() from public,anon,authenticated,service_role;
revoke all on function cuidared_api.api_bo_catalogos_definiciones(uuid,uuid,text),cuidared_api.api_bo_catalogo_listar(uuid,uuid,text,text,jsonb),
 cuidared_api.api_bo_catalogo_guardar(uuid,uuid,text,text,text,jsonb,text,text,inet,text) from public,anon,authenticated;
grant execute on function cuidared_api.api_bo_catalogos_definiciones(uuid,uuid,text),cuidared_api.api_bo_catalogo_listar(uuid,uuid,text,text,jsonb),
 cuidared_api.api_bo_catalogo_guardar(uuid,uuid,text,text,text,jsonb,text,text,inet,text) to service_role;
notify pgrst,'reload schema';
commit;
