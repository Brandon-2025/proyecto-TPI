#!/usr/bin/env python3
"""Poblado determinista de base de datos para pruebas automatizadas (Fase 2)."""
import os
import sys
import random
from datetime import datetime, timezone
import psycopg2
import bcrypt

SEMILLA = 2026
CLAVE_PRUEBA = "ClaveGrado2026!"

def main():
    if os.getenv("APP_ENTORNO", "PRUEBAS").upper() == "PRODUCCION":
        print("ABORTADO: Prohibido ejecutar seed_data.py sobre PRODUCCION.", file=sys.stderr)
        sys.exit(1)

    db_url = os.getenv(
        "ADMIN_DATABASE_URL",
        "postgresql://migrador:cambiar_clave_migrador_segura_2026@localhost:5432/proceso_grado",
    )
    rng = random.Random(SEMILLA)
    pw_hash = bcrypt.hashpw(CLAVE_PRUEBA.encode("utf-8"), bcrypt.gensalt(rounds=10)).decode("utf-8")

    conn = psycopg2.connect(db_url)
    conn.autocommit = False
    try:
        with conn.cursor() as cur:
            cur.execute("""
                TRUNCATE TABLE bitacora_eventos, cartas_egresado, evaluaciones_etapa,
                               miembros_grupo, grupos_trabajo_grado, inscripciones_grado,
                               usuarios, periodos_grado, escuelas
                RESTART IDENTITY CASCADE;
            """)
            cur.execute("ALTER SEQUENCE seq_codigo_inscripcion RESTART WITH 1;")
            cur.execute("ALTER SEQUENCE seq_codigo_grupo RESTART WITH 1;")

            cur.execute("""
                INSERT INTO escuelas (codigo, nombre, activa) VALUES
                    ('EISI', 'Escuela de Ingenieria de Sistemas Informaticos', TRUE),
                    ('EII',  'Escuela de Ingenieria Industrial', TRUE)
                RETURNING id, codigo;
            """)
            escuelas = {codigo: eid for eid, codigo in cur.fetchall()}

            cur.execute("""
                INSERT INTO periodos_grado (codigo, fecha_inicio_inscripcion, fecha_fin_inscripcion, estado)
                VALUES ('PG-2026-II', '2026-01-01T00:00:00Z', '2026-12-31T23:59:59Z', 'ABIERTO')
                RETURNING id;
            """)
            periodo_id = cur.fetchone()[0]

            usuarios_seed = [
                ('sub-admin-01',   'ADM001',  'Admin Sistema Prueba',      'admin@ues.edu.sv',      'ADMINISTRADOR',       'EISI', True),
                ('sub-dir-eisi',   'DOC001',  'Director EISI Prueba',      'dir.eisi@ues.edu.sv',   'DIRECTOR',            'EISI', True),
                ('sub-coord-eisi', 'DOC002',  'Coord General EISI Prueba', 'coord.eisi@ues.edu.sv', 'COORDINADOR_GENERAL', 'EISI', True),
                ('sub-asesor-01',  'DOC003',  'Asesor Libre Uno EISI',     'asesor1@ues.edu.sv',    'DOCENTE_ASESOR',      'EISI', True),
                ('sub-asesor-02',  'DOC004',  'Asesor Libre Dos EISI',     'asesor2@ues.edu.sv',    'DOCENTE_ASESOR',      'EISI', True),
                ('sub-asesor-03',  'DOC005',  'Asesor Ocupado EISI',       'asesor3@ues.edu.sv',    'DOCENTE_ASESOR',      'EISI', True),
                ('sub-doc-eii',    'DOC201',  'Docente Otra Escuela EII',  'doc.eii@ues.edu.sv',    'DOCENTE_ASESOR',      'EII',  True),
                ('sub-est-01',     'ER21001', 'Estudiante Prueba 01 EISI', 'er21001@ues.edu.sv',    'ESTUDIANTE',          'EISI', True),
                ('sub-est-02',     'ER21002', 'Estudiante Prueba 02 EISI', 'er21002@ues.edu.sv',    'ESTUDIANTE',          'EISI', True),
                ('sub-est-03',     'ER21003', 'Estudiante Prueba 03 EISI', 'er21003@ues.edu.sv',    'ESTUDIANTE',          'EISI', True),
                ('sub-est-04',     'ER21004', 'Estudiante Prueba 04 EISI', 'er21004@ues.edu.sv',    'ESTUDIANTE',          'EISI', True),
                ('sub-est-05',     'ER21005', 'Estudiante Prueba 05 EISI', 'er21005@ues.edu.sv',    'ESTUDIANTE',          'EISI', True),
                ('sub-est-06',     'ER21006', 'Estudiante Prueba 06 EISI', 'er21006@ues.edu.sv',    'ESTUDIANTE',          'EISI', True),
                ('sub-est-07',     'IN21007', 'Estudiante Prueba 07 EII',  'in21007@ues.edu.sv',    'ESTUDIANTE',          'EII',  True),
                ('sub-est-08',     'ER21008', 'Estudiante Prueba 08 EISI', 'er21008@ues.edu.sv',    'ESTUDIANTE',          'EISI', True),
            ]
            usuarios_ids = {}
            for sub, ident, nombre, correo, rol, esc_cod, activo in usuarios_seed:
                cur.execute("""
                    INSERT INTO usuarios (sub_idp, identificador_institucional, nombre_completo, correo, password_hash, rol, escuela_id, activo)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id;
                """, (sub, ident, nombre, correo, pw_hash, rol, escuelas[esc_cod], activo))
                usuarios_ids[ident] = cur.fetchone()[0]

            inscripciones_ids = {}
            for carnet in ['ER21001', 'ER21002', 'ER21003', 'ER21004', 'ER21005', 'ER21006', 'IN21007']:
                cur.execute("""
                    INSERT INTO inscripciones_grado (estudiante_id, periodo_id, estado, solvencia_economica, solvencia_biblioteca)
                    VALUES (%s, %s, 'INSCRITO', TRUE, TRUE) RETURNING id;
                """, (usuarios_ids[carnet], periodo_id))
                inscripciones_ids[carnet] = cur.fetchone()[0]

            cur.execute("""
                INSERT INTO grupos_trabajo_grado (tema_tentativo, periodo_id, escuela_id, estado)
                VALUES ('Plataforma Web Distribuida para Gestion Academica', %s, %s, 'OFICIALIZADO')
                RETURNING id;
            """, (periodo_id, escuelas['EISI']))
            grupo1_id = cur.fetchone()[0]
            cur.execute("""
                INSERT INTO miembros_grupo (grupo_id, inscripcion_id, es_coordinador, estado_invitacion, fecha_respuesta)
                VALUES (%s, %s, TRUE,  'ACEPTADO', now()),
                       (%s, %s, FALSE, 'ACEPTADO', now());
            """, (grupo1_id, inscripciones_ids['ER21001'], grupo1_id, inscripciones_ids['ER21002']))

            cur.execute("""
                INSERT INTO grupos_trabajo_grado (tema_tentativo, periodo_id, escuela_id, asesor_id, estado)
                VALUES ('Sistema de Auditoria Distribuida en Redes Universitarias', %s, %s, %s, 'EN_EJECUCION')
                RETURNING id;
            """, (periodo_id, escuelas['EISI'], usuarios_ids['DOC005']))
            grupo2_id = cur.fetchone()[0]
            cur.execute("""
                INSERT INTO miembros_grupo (grupo_id, inscripcion_id, es_coordinador, estado_invitacion, fecha_respuesta)
                VALUES (%s, %s, TRUE, 'ACEPTADO', now());
            """, (grupo2_id, inscripciones_ids['ER21003']))

            cur.execute("""
                INSERT INTO bitacora_eventos (usuario_id, evento, entidad, entidad_id, detalle)
                VALUES (%s, 'SEED_INICIAL', 'periodos_grado', %s, %s::jsonb);
            """, (usuarios_ids['ADM001'], periodo_id, f'{{"semilla": {SEMILLA}, "timestamp": "{datetime.now(timezone.utc).isoformat()}"}}'))

        conn.commit()
        print(f"OK: Base de datos poblada con semilla determinista {SEMILLA}.")
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

if __name__ == "__main__":
    main()
