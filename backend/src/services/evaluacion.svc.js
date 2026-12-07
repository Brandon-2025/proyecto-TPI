const { AppError } = require('../utils/errors');
const { registrarBitacora } = require('../db/pool');

const PONDERACIONES = {
  1: 20.0,
  2: 30.0,
  3: 50.0
};

function createEvaluacionService(pool) {
  // Lista de grupos asignados al docente autenticado (para Wireframe CU-04)
  async function listarGruposDocente(usuario) {
    const { rows } = await pool.query(
      `SELECT g.id, g.codigo_grupo, g.tema_tentativo, g.estado, g.nota_final, g.resultado,
              p.codigo AS periodo_codigo,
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
       JOIN periodos_grado p ON p.id = g.periodo_id
       LEFT JOIN miembros_grupo mg ON mg.grupo_id = g.id
       LEFT JOIN inscripciones_grado i ON i.id = mg.inscripcion_id
       LEFT JOIN usuarios u ON u.id = i.estudiante_id
       WHERE g.asesor_id = $1
       GROUP BY g.id, p.codigo
       ORDER BY g.id ASC`,
      [usuario.id]
    );

    const grupos = [];
    for (const g of rows) {
      const evRes = await pool.query(
        `SELECT id, numero_etapa, porcentaje, calificacion, observaciones, creado_en
         FROM evaluaciones_etapa
         WHERE grupo_id = $1
         ORDER BY numero_etapa ASC`,
        [g.id]
      );
      grupos.push({
        ...g,
        evaluaciones: evRes.rows.map((e) => ({
          ...e,
          porcentaje: Number(e.porcentaje),
          calificacion: Number(e.calificacion)
        }))
      });
    }

    return { grupos };
  }

  // POST /api/v1/grupos/:grupoId/evaluaciones (CU-04, RN-08, RN-09, RN-10)
  async function registrarEvaluacion(usuario, grupoId, { numeroEtapa, calificacion, observaciones = '' }, ipOrigen) {
    const etapa = Number(numeroEtapa);
    const nota = Number(calificacion);

    if (![1, 2, 3].includes(etapa)) {
      throw new AppError(400, 'ERR_ETAPA_INVALIDA', 'El número de etapa debe ser 1, 2 o 3.');
    }
    if (Number.isNaN(nota) || nota < 0 || nota > 10) {
      throw new AppError(422, 'ERR_CALIFICACION_FUERA_RANGO', 'La calificación debe estar entre 0.00 y 10.00.');
    }

    const porcentaje = PONDERACIONES[etapa];

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const gRes = await client.query(
        `SELECT id, codigo_grupo, asesor_id, estado, nota_final, resultado
         FROM grupos_trabajo_grado
         WHERE id = $1
         FOR UPDATE`,
        [grupoId]
      );
      if (gRes.rows.length === 0) {
        throw new AppError(404, 'ERR_GRUPO_NO_ENCONTRADO', 'El grupo de trabajo de grado no existe.');
      }

      const grupo = gRes.rows[0];
      if (grupo.asesor_id !== usuario.id) {
        throw new AppError(
          403,
          'ERR_NO_ES_ASESOR_DEL_GRUPO',
          'Solo el docente asesor asignado a este grupo puede registrar calificaciones.'
        );
      }

      if (grupo.estado === 'FINALIZADO') {
        throw new AppError(409, 'ERR_GRUPO_YA_FINALIZADO', 'El grupo ya finalizó su evaluación y no admite cambios.');
      }

      if (grupo.estado !== 'EN_EJECUCION') {
        throw new AppError(
          422,
          'ERR_ESTADO_GRUPO_INVALIDO',
          'El grupo debe estar en estado EN_EJECUCION para registrar evaluaciones.'
        );
      }

      const prevRes = await client.query(
        `SELECT id, numero_etapa, porcentaje, calificacion
         FROM evaluaciones_etapa
         WHERE grupo_id = $1
         ORDER BY numero_etapa ASC
         FOR UPDATE`,
        [grupoId]
      );

      // Verificar duplicado de etapa (RN-10)
      if (prevRes.rows.some((e) => Number(e.numero_etapa) === etapa)) {
        throw new AppError(
          409,
          'ERR_ETAPA_YA_EVALUADA',
          `La etapa ${etapa} ya fue calificada para este grupo (RN-10).`
        );
      }

      // Verificar orden secuencial de etapas (1 -> 2 -> 3)
      const etapaEsperada = prevRes.rows.length + 1;
      if (etapa !== etapaEsperada) {
        throw new AppError(
          422,
          'ERR_SECUENCIA_ETAPA_INVALIDA',
          `Debe registrar primero la etapa ${etapaEsperada} antes de calificar la etapa ${etapa}.`,
          { etapaEsperada, etapaRecibida: etapa }
        );
      }

      const insEv = await client.query(
        `INSERT INTO evaluaciones_etapa (
           grupo_id, numero_etapa, porcentaje, calificacion, observaciones, registrada_por, ip_origen
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::inet)
         RETURNING id, grupo_id, numero_etapa, porcentaje, calificacion, observaciones, creado_en`,
        [grupoId, etapa, porcentaje, nota.toFixed(2), observaciones || null, usuario.id, ipOrigen]
      );

      const todasEtapas = [
        ...prevRes.rows.map((r) => ({
          numero_etapa: Number(r.numero_etapa),
          porcentaje: Number(r.porcentaje),
          calificacion: Number(r.calificacion)
        })),
        {
          numero_etapa: etapa,
          porcentaje,
          calificacion: Number(nota.toFixed(2))
        }
      ];

      let estadoGrupo = grupo.estado;
      let notaFinal = null;
      let resultado = 'PENDIENTE';

      // Al completar las 3 etapas (20% + 30% + 50% = 100%), calcular nota final y dictamen (RN-08, RN-09)
      if (todasEtapas.length === 3) {
        const sumaPonderada = todasEtapas.reduce((acc, item) => acc + item.calificacion * (item.porcentaje / 100), 0);
        notaFinal = Number(sumaPonderada.toFixed(2));
        resultado = notaFinal >= 7.0 ? 'APROBADO' : 'REPROBADO';
        estadoGrupo = 'FINALIZADO';

        await client.query(
          `UPDATE grupos_trabajo_grado
           SET estado = 'FINALIZADO',
               nota_final = $1,
               resultado = $2,
               modificado_por = $3,
               modificado_en = now(),
               ip_origen = $4::inet
           WHERE id = $5`,
          [notaFinal.toFixed(2), resultado, usuario.id, ipOrigen, grupoId]
        );
      }

      await registrarBitacora(client, {
        usuarioId: usuario.id,
        evento: 'EVALUACION_ETAPA_REGISTRADA',
        entidad: 'evaluaciones_etapa',
        entidadId: insEv.rows[0].id,
        detalle: {
          codigoGrupo: grupo.codigo_grupo,
          numeroEtapa: etapa,
          calificacion: Number(nota.toFixed(2)),
          estadoGrupo,
          notaFinal,
          resultado
        },
        ipOrigen
      });

      await client.query('COMMIT');
      return {
        evaluacion: {
          ...insEv.rows[0],
          porcentaje: Number(insEv.rows[0].porcentaje),
          calificacion: Number(insEv.rows[0].calificacion)
        },
        grupo: {
          id: grupo.id,
          codigo_grupo: grupo.codigo_grupo,
          estado: estadoGrupo,
          nota_final: notaFinal,
          resultado
        }
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return { listarGruposDocente, registrarEvaluacion };
}

module.exports = { createEvaluacionService };
