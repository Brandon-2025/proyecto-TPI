const { AppError } = require('../utils/errors');
const { registrarBitacora } = require('../db/pool');

function createAsignacionService(pool, externos) {
  // GET /api/v1/asignaciones/candidatos (grupos OFICIALIZADOS + docentes elegibles < 14h y libres)
  async function listarCandidatos(usuario) {
    const periodoRes = await pool.query(
      `SELECT id, codigo FROM periodos_grado WHERE estado = 'ABIERTO' ORDER BY id DESC LIMIT 1`
    );
    const periodo = periodoRes.rows[0] || null;
    if (!periodo) {
      return { periodo: null, grupos: [], docentes: [] };
    }

    const gruposRes = await pool.query(
      `SELECT g.id, g.codigo_grupo, g.tema_tentativo, g.estado, g.escuela_id,
              e.codigo AS escuela_codigo,
              COALESCE(
                json_agg(
                  json_build_object(
                    'carnet', u.identificador_institucional,
                    'nombre', u.nombre_completo,
                    'esCoordinador', mg.es_coordinador
                  ) ORDER BY mg.es_coordinador DESC, mg.id ASC
                ) FILTER (WHERE mg.estado_invitacion = 'ACEPTADO'),
                '[]'::json
              ) AS integrantes
       FROM grupos_trabajo_grado g
       JOIN escuelas e ON e.id = g.escuela_id
       LEFT JOIN miembros_grupo mg ON mg.grupo_id = g.id
       LEFT JOIN inscripciones_grado i ON i.id = mg.inscripcion_id
       LEFT JOIN usuarios u ON u.id = i.estudiante_id
       WHERE g.periodo_id = $1 AND g.escuela_id = $2
       GROUP BY g.id, e.codigo
       ORDER BY g.id ASC`,
      [periodo.id, usuario.escuela_id]
    );

    // Docentes locales activos de la misma escuela sin grupo asignado en el período (RN-06)
    const docentesRes = await pool.query(
      `SELECT u.id, u.identificador_institucional AS codigo, u.nombre_completo AS nombre, u.correo, u.rol,
              EXISTS (
                SELECT 1 FROM grupos_trabajo_grado g
                WHERE g.asesor_id = u.id
                  AND g.periodo_id = $1
                  AND g.estado IN ('EN_EJECUCION', 'FINALIZADO')
              ) AS ya_asignado
       FROM usuarios u
       WHERE u.escuela_id = $2
         AND u.activo = TRUE
         AND u.rol IN ('DOCENTE_ASESOR', 'COORDINADOR_GENERAL')
       ORDER BY u.nombre_completo ASC`,
      [periodo.id, usuario.escuela_id]
    );

    // Consultar Grupo 08 por los identificadores locales que el endpoint acepta.
    const elegiblesExternos = await externos.consultarDocentesElegibles(
      usuario.escuela_id,
      14,
      docentesRes.rows.map((docente) => docente.codigo)
    );
    const mapaCarga = new Map(elegiblesExternos.map((d) => [d.codigo, d]));

    const docentes = docentesRes.rows.map((d) => {
      const carga = mapaCarga.get(d.codigo);
      const horasClase = carga?.horasClase ?? null;
      const elegiblePorCarga = Boolean(
        carga &&
        carga.puedeAsesorarNuevaTesis &&
        horasClase < 14
      );
      return {
        ...d,
        horasClase,
        horasDisponiblesClase: carga?.horasDisponiblesClase ?? null,
        topeEfectivoHorasClase: carga?.topeEfectivoHorasClase ?? null,
        puedeAsesorarNuevaTesis: carga?.puedeAsesorarNuevaTesis ?? false,
        elegiblePorCarga,
        disponible: !d.ya_asignado && elegiblePorCarga
      };
    });

    return {
      periodo,
      grupos: gruposRes.rows,
      docentes,
      fuenteCarga: externos.fuenteCarga || 'STUB'
    };
  }

  // POST /api/v1/grupos/:grupoId/asignar-asesor (CU-03, RN-06, RN-07)
  async function asignarAsesor(usuario, grupoId, { asesorId }, ipOrigen) {
    if (!asesorId) {
      throw new AppError(400, 'ERR_DATOS_INVALIDOS', 'Debe seleccionar un docente asesor.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const gRes = await client.query(
        `SELECT id, codigo_grupo, tema_tentativo, periodo_id, escuela_id, asesor_id, estado
         FROM grupos_trabajo_grado
         WHERE id = $1
         FOR UPDATE`,
        [grupoId]
      );
      if (gRes.rows.length === 0) {
        throw new AppError(404, 'ERR_GRUPO_NO_ENCONTRADO', 'El grupo de trabajo de grado no existe.');
      }

      const grupo = gRes.rows[0];
      if (grupo.escuela_id !== usuario.escuela_id) {
        throw new AppError(403, 'ERR_ESCUELA_NO_AUTORIZADA', 'No puede gestionar grupos de otra escuela académica.');
      }

      if (grupo.estado !== 'OFICIALIZADO') {
        throw new AppError(
          422,
          'ERR_GRUPO_NO_OFICIALIZADO',
          'Solo se puede asignar asesor a grupos en estado OFICIALIZADO.',
          { estadoActual: grupo.estado }
        );
      }

      const docRes = await client.query(
        `SELECT id, identificador_institucional AS codigo, nombre_completo, rol, escuela_id, activo
         FROM usuarios
         WHERE id = $1
         FOR UPDATE`,
        [asesorId]
      );
      if (docRes.rows.length === 0 || !docRes.rows[0].activo) {
        throw new AppError(404, 'ERR_DOCENTE_NO_ENCONTRADO', 'El docente seleccionado no existe o está inactivo.');
      }

      const docente = docRes.rows[0];
      if (!['DOCENTE_ASESOR', 'COORDINADOR_GENERAL'].includes(docente.rol)) {
        throw new AppError(422, 'ERR_ROL_DOCENTE_INVALIDO', 'El usuario seleccionado no tiene rol docente elegible.');
      }
      if (docente.escuela_id !== grupo.escuela_id) {
        throw new AppError(422, 'ERR_DOCENTE_OTRA_ESCUELA', 'El docente asesor debe pertenecer a la misma escuela del grupo.');
      }

      // RN-06: Máximo 1 grupo por docente en el mismo período
      const ocupadoRes = await client.query(
        `SELECT id, codigo_grupo FROM grupos_trabajo_grado
         WHERE asesor_id = $1 AND periodo_id = $2 AND estado IN ('EN_EJECUCION', 'FINALIZADO')
         FOR UPDATE`,
        [docente.id, grupo.periodo_id]
      );
      if (ocupadoRes.rows.length > 0) {
        throw new AppError(
          409,
          'ERR_ASESOR_YA_ASIGNADO',
          'El docente seleccionado ya asesora otro grupo en este período (RN-06).',
          { grupoAsignado: ocupadoRes.rows[0].codigo_grupo }
        );
      }

      // RN-07: Validar carga horaria < 14 horas en INT-06
      const elegibles = await externos.consultarDocentesElegibles(grupo.escuela_id, 14, [docente.codigo]);
      const matchCarga = elegibles.find((d) => d.codigo === docente.codigo);
      if (!matchCarga || !matchCarga.puedeAsesorarNuevaTesis || matchCarga.horasClase >= 14) {
        throw new AppError(
          422,
          'ERR_CARGA_HORARIA_EXCEDIDA',
          'El docente tiene 14 o más horas de carga académica y no es elegible como asesor (RN-07).',
          { codigoDocente: docente.codigo }
        );
      }

      const updRes = await client.query(
        `UPDATE grupos_trabajo_grado
         SET asesor_id = $1,
             estado = 'EN_EJECUCION',
             modificado_por = $2,
             modificado_en = now(),
             ip_origen = $3::inet
         WHERE id = $4
         RETURNING id, codigo_grupo, tema_tentativo, periodo_id, escuela_id, asesor_id, estado`,
        [docente.id, usuario.id, ipOrigen, grupoId]
      );

      await registrarBitacora(client, {
        usuarioId: usuario.id,
        evento: 'ASESOR_ASIGNADO',
        entidad: 'grupos_trabajo_grado',
        entidadId: grupoId,
        detalle: {
          codigoGrupo: grupo.codigo_grupo,
          asesorCodigo: docente.codigo,
          asesorNombre: docente.nombre_completo,
          horasClase: matchCarga.horasClase
        },
        ipOrigen
      });

      await client.query('COMMIT');
      return {
        ...updRes.rows[0],
        asesor: {
          id: docente.id,
          codigo: docente.codigo,
          nombre: docente.nombre_completo,
          horasClase: matchCarga.horasClase
        }
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return { listarCandidatos, asignarAsesor };
}

module.exports = { createAsignacionService };
