-- db/schema.sql (PostgreSQL 16) - Idempotente.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
        RAISE EXCEPTION 'El rol app_user no existe';
    END IF;
END $$;

CREATE SEQUENCE IF NOT EXISTS seq_codigo_inscripcion;
CREATE SEQUENCE IF NOT EXISTS seq_codigo_grupo;

CREATE TABLE IF NOT EXISTS escuelas (
    id        INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo    VARCHAR(15)  NOT NULL UNIQUE,
    nombre    VARCHAR(120) NOT NULL,
    activa    BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS periodos_grado (
    id                       INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo                   VARCHAR(20) NOT NULL UNIQUE,
    fecha_inicio_inscripcion TIMESTAMPTZ NOT NULL,
    fecha_fin_inscripcion    TIMESTAMPTZ NOT NULL,
    estado                   VARCHAR(15) NOT NULL
                             CHECK (estado IN ('PLANIFICADO','ABIERTO','CERRADO')),
    creado_en                TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_periodo_fechas CHECK (fecha_fin_inscripcion > fecha_inicio_inscripcion)
);

CREATE TABLE IF NOT EXISTS usuarios (
    id                          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sub_idp                     VARCHAR(100) NOT NULL UNIQUE,
    identificador_institucional VARCHAR(20)  NOT NULL UNIQUE,
    nombre_completo             VARCHAR(150) NOT NULL,
    correo                      VARCHAR(150) NOT NULL UNIQUE,
    password_hash               VARCHAR(255),
    rol                         VARCHAR(25)  NOT NULL CHECK (rol IN (
                                  'ESTUDIANTE','DIRECTOR','COORDINADOR_GENERAL',
                                  'DOCENTE_ASESOR','ADMINISTRADOR'
                                )),
    escuela_id                  INTEGER      NOT NULL REFERENCES escuelas(id) ON DELETE RESTRICT,
    activo                      BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_en                   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    modificado_en               TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS inscripciones_grado (
    id                   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo_inscripcion   VARCHAR(20) NOT NULL UNIQUE
                         DEFAULT ('INS-' || lpad(nextval('seq_codigo_inscripcion')::text, 6, '0')),
    estudiante_id        INTEGER     NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    periodo_id           INTEGER     NOT NULL REFERENCES periodos_grado(id) ON DELETE RESTRICT,
    estado               VARCHAR(15) NOT NULL DEFAULT 'INSCRITO'
                         CHECK (estado IN ('INSCRITO','ANULADA')),
    solvencia_economica  BOOLEAN     NOT NULL CHECK (solvencia_economica = TRUE),
    solvencia_biblioteca BOOLEAN     NOT NULL CHECK (solvencia_biblioteca = TRUE),
    creado_en            TIMESTAMPTZ NOT NULL DEFAULT now(),
    modificado_por       INTEGER     REFERENCES usuarios(id) ON DELETE RESTRICT,
    modificado_en        TIMESTAMPTZ,
    ip_origen            INET
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inscripcion_activa_periodo
    ON inscripciones_grado (estudiante_id, periodo_id)
    WHERE estado = 'INSCRITO';

CREATE TABLE IF NOT EXISTS grupos_trabajo_grado (
    id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo_grupo   VARCHAR(20)  NOT NULL UNIQUE
                   DEFAULT ('GRP-' || lpad(nextval('seq_codigo_grupo')::text, 6, '0')),
    tema_tentativo VARCHAR(250) NOT NULL,
    periodo_id     INTEGER      NOT NULL REFERENCES periodos_grado(id) ON DELETE RESTRICT,
    escuela_id     INTEGER      NOT NULL REFERENCES escuelas(id) ON DELETE RESTRICT,
    asesor_id      INTEGER      REFERENCES usuarios(id) ON DELETE RESTRICT,
    estado         VARCHAR(20)  NOT NULL DEFAULT 'EN_FORMACION'
                   CHECK (estado IN ('EN_FORMACION','OFICIALIZADO','EN_EJECUCION','FINALIZADO')),
    nota_final     DECIMAL(4,2) CHECK (nota_final BETWEEN 0.00 AND 10.00),
    resultado      VARCHAR(15)  NOT NULL DEFAULT 'PENDIENTE'
                   CHECK (resultado IN ('PENDIENTE','APROBADO','REPROBADO')),
    creado_en      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    modificado_por INTEGER      REFERENCES usuarios(id) ON DELETE RESTRICT,
    modificado_en  TIMESTAMPTZ,
    ip_origen      INET,
    CONSTRAINT ck_asesor_requiere_ejecucion
        CHECK ((asesor_id IS NULL AND estado IN ('EN_FORMACION','OFICIALIZADO'))
            OR (asesor_id IS NOT NULL AND estado IN ('EN_EJECUCION','FINALIZADO')))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_asesor_unico_por_periodo
    ON grupos_trabajo_grado (asesor_id, periodo_id)
    WHERE asesor_id IS NOT NULL AND estado IN ('EN_EJECUCION', 'FINALIZADO');

CREATE TABLE IF NOT EXISTS miembros_grupo (
    id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    grupo_id          INTEGER     NOT NULL REFERENCES grupos_trabajo_grado(id) ON DELETE RESTRICT,
    inscripcion_id    INTEGER     NOT NULL REFERENCES inscripciones_grado(id) ON DELETE RESTRICT,
    es_coordinador    BOOLEAN     NOT NULL DEFAULT FALSE,
    estado_invitacion VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE'
                      CHECK (estado_invitacion IN ('PENDIENTE','ACEPTADO','RECHAZADO')),
    fecha_respuesta   TIMESTAMPTZ,
    creado_en         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_grupo_inscripcion UNIQUE (grupo_id, inscripcion_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_miembro_unico_grupo_activo
    ON miembros_grupo (inscripcion_id)
    WHERE estado_invitacion IN ('PENDIENTE', 'ACEPTADO');

CREATE UNIQUE INDEX IF NOT EXISTS uq_un_coordinador_por_grupo
    ON miembros_grupo (grupo_id)
    WHERE es_coordinador = TRUE AND estado_invitacion IN ('PENDIENTE', 'ACEPTADO');

CREATE TABLE IF NOT EXISTS evaluaciones_etapa (
    id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    grupo_id       INTEGER      NOT NULL REFERENCES grupos_trabajo_grado(id) ON DELETE RESTRICT,
    numero_etapa   SMALLINT     NOT NULL CHECK (numero_etapa IN (1, 2, 3)),
    porcentaje     DECIMAL(5,2) NOT NULL,
    calificacion   DECIMAL(4,2) NOT NULL CHECK (calificacion BETWEEN 0.00 AND 10.00),
    observaciones  TEXT,
    registrada_por INTEGER      NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    creado_en      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    modificado_por INTEGER      REFERENCES usuarios(id) ON DELETE RESTRICT,
    modificado_en  TIMESTAMPTZ,
    ip_origen      INET,
    CONSTRAINT uq_grupo_etapa UNIQUE (grupo_id, numero_etapa),
    CONSTRAINT ck_ponderacion_etapa CHECK (
        (numero_etapa = 1 AND porcentaje = 20.00) OR
        (numero_etapa = 2 AND porcentaje = 30.00) OR
        (numero_etapa = 3 AND porcentaje = 50.00)
    )
);

CREATE TABLE IF NOT EXISTS cartas_egresado (
    id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo_verificacion VARCHAR(32) NOT NULL UNIQUE,
    estudiante_id       INTEGER     NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    hash_integridad     VARCHAR(64) NOT NULL,
    emitida_en          TIMESTAMPTZ NOT NULL DEFAULT now(),
    ip_origen           INET
);

CREATE TABLE IF NOT EXISTS bitacora_eventos (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    usuario_id INTEGER     REFERENCES usuarios(id) ON DELETE RESTRICT,
    evento     VARCHAR(50) NOT NULL,
    entidad    VARCHAR(40),
    entidad_id INTEGER,
    detalle    JSONB,
    ip_origen  INET,
    creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usuarios_escuela_rol      ON usuarios(escuela_id, rol);
CREATE INDEX IF NOT EXISTS idx_grupos_escuela_estado     ON grupos_trabajo_grado(escuela_id, estado);
CREATE INDEX IF NOT EXISTS idx_miembros_grupo_id         ON miembros_grupo(grupo_id);
CREATE INDEX IF NOT EXISTS idx_evaluaciones_grupo_id     ON evaluaciones_etapa(grupo_id);
CREATE INDEX IF NOT EXISTS idx_bitacora_creado_en        ON bitacora_eventos(creado_en);

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT  USAGE  ON SCHEMA public TO app_user;
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM app_user;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM app_user;

GRANT SELECT, INSERT, UPDATE ON
    escuelas, periodos_grado, usuarios, inscripciones_grado,
    grupos_trabajo_grado, miembros_grupo, evaluaciones_etapa, cartas_egresado
TO app_user;

GRANT SELECT, INSERT ON bitacora_eventos TO app_user;
GRANT DELETE ON miembros_grupo TO app_user;
GRANT USAGE ON SEQUENCE seq_codigo_inscripcion, seq_codigo_grupo TO app_user;
