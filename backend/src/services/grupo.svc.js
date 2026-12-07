const { AppError } = require('../utils/errors');
const { registrarBitacora } = require('../db/pool');

function createGrupoService(pool) {
  async function obtenerGrupoDetalle(client, grupoId) {
    const gRes = await client.query(
      `SELECT g.id, g.codigo_grupo, g.tema_tentativo, g.periodo_id, g.escuela_id,
              g.asesor_id, g.estado, g.nota_final, g.resultado, g.creado_en,
              e.codigo AS escuela_codigo, e.nombre AS escuela_nombre,
              a.nombre_completo AS asesor_nombre, a.identificador_institucional AS asesor_codigo
       FROM grupos_trabajo_grado g
       JOIN escuelas e ON e.id = g.escuela_id
       LEFT JOIN usuarios a ON a.id = g.asesor_id
       WHERE g.id = $1`,
      [grupoId]
    );
    if (gRes.rows.length === 0) return null;

    const mRes = await client.query(
      `SELECT mg.id, mg.es_coordinador, mg.estado_invitacion, mg.fecha_respuesta,
              i.id AS inscripcion_id, i.codigo_inscripcion,
              u.id AS usuario_id, u.identificador_institucional AS carnet, u.nombre_completo, u.correo
       FROM miembros_grupo mg
       JOIN inscripciones_grado i ON i.id = mg.inscripcion_id
       JOIN usuarios u ON u.id = i.estudiante_id
       WHERE mg.grupo_id = $1
       ORDER BY mg.es_coordinador DESC, mg.id ASC`,
      [grupoId]
    );

    return { ...gRes.rows[0], miembros: mRes.rows };
  }

  async function obtenerMiGrupoActual(usuario) {
    const res = await pool.query(
      `SELECT mg.grupo_id
       FROM miembros_grupo mg
       JOIN inscripciones_grado i ON i.id = mg.inscripcion_id
       JOIN periodos_grado p ON p.id = i.periodo_id
       WHERE i.estudiante_id = $1
         AND i.estado = 'INSCRITO'
         AND p.estado = 'ABIERTO'
         AND mg.estado_invitacion IN ('PENDIENTE', 'ACEPTADO')
       ORDER BY mg.id DESC
       LIMIT 1`,
      [usuario.id]
    );

    const insRes = await pool.query(
      `SELECT i.id, i.codigo_inscripcion, p.id AS periodo_id, p.codigo AS periodo_codigo
       FROM inscripciones_grado i
       JOIN periodos_grado p ON p.id = i.periodo_id
       WHERE i.estudiante_id = $1 AND i.estado = 'INSCRITO' AND p.estado = 'ABIERTO'
       LIMIT 1`,
      [usuario.id]
    );

    const grupo = res.rows.length > 0 ? await obtenerGrupoDetalle(pool, res.rows[0].grupo_id) : null;
    return {
      inscripcionActiva: insRes.rows[0] || null,
      grupo
    };
  }

  // POST /api/v1/grupos (CU-02, RN-03, RN-04, RN-05)
  async function crearGrupo(usuario, { temaTentativo, carnetsCompaneros = [] }, ipOrigen) {
    if (!temaTentativo || temaTentativo.trim().length < 10) {
      throw new AppError(400, 'ERR_DATOS_INVALIDOS', 'El tema tentativo debe tener al menos 10 caracteres.');
    }

    const companerosLimpios = [...new Set(
      carnetsCompaneros
        .map((c) => String(c || '').trim().toUpperCase())
        .filter((c) => c.length > 0)
    )];

    if (companerosLimpios.includes(usuario.identificador_institucional)) {
      throw new AppError(422, 'ERR_AUTOINVITACION', 'No puede agregarse a sí mismo como compañero invitado.');
    }

    // RN-03: Mínimo 2 y máximo 4 integrantes (coordinador + 1 a 3 compañeros)
    const totalIntegrantes = 1 + companerosLimpios.length;
    if (totalIntegrantes < 2 || totalIntegrantes > 4) {
      throw new AppError(
        422,
        'ERR_TAMANO_GRUPO_INVALIDO',
        'Un grupo de trabajo de grado debe conformarse con entre 2 y 4 integrantes.',
        { totalPropuesto: totalIntegrantes, minimo: 2, maximo: 4 }
      );
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Verificar inscripción activa del coordinador
      const coordInsRes = await client.query(
        `SELECT i.id AS inscripcion_id, i.periodo_id, u.escuela_id
         FROM inscripciones_grado i
         JOIN periodos_grado p ON p.id = i.periodo_id
         JOIN usuarios u ON u.id = i.estudiante_id
         WHERE i.estudiante_id = $1 AND i.estado = 'INSCRITO' AND p.estado = 'ABIERTO'
         FOR UPDATE`,
        [usuario.id]
      );

      if (coordInsRes.rows.length === 0) {
        throw new AppError(422, 'ERR_NO_INSCRITO', 'Debe estar inscrito en el período abierto antes de crear un grupo.');
      }

      const { inscripcion_id: coordInsId, periodo_id: periodoId, escuela_id: escuelaCoordinador } = coordInsRes.rows[0];

      // Verificar que el coordinador no tenga ya grupo activo
      const coordGrupoActivo = await client.query(
        `SELECT id FROM miembros_grupo
         WHERE inscripcion_id = $1 AND estado_invitacion IN ('PENDIENTE', 'ACEPTADO')
         FOR UPDATE`,
        [coordInsId]
      );
      if (coordGrupoActivo.rows.length > 0) {
        throw new AppError(409, 'ERR_ESTUDIANTE_YA_EN_GRUPO', 'Ya pertenece a un grupo de trabajo de grado activo.');
      }

      // Validar cada compañero invitado (RN-04 misma escuela, inscrito, sin otro grupo activo)
      const companerosValidados = [];
      for (const carnet of companerosLimpios) {
        const compRes = await client.query(
          `SELECT u.id AS usuario_id, u.identificador_institucional AS carnet, u.escuela_id,
                  i.id AS inscripcion_id
           FROM usuarios u
           LEFT JOIN inscripciones_grado i
             ON i.estudiante_id = u.id AND i.periodo_id = $1 AND i.estado = 'INSCRITO'
           WHERE u.identificador_institucional = $2 AND u.rol = 'ESTUDIANTE' AND u.activo = TRUE`,
          [periodoId, carnet]
        );

        if (compRes.rows.length === 0 || !compRes.rows[0].inscripcion_id) {
          throw new AppError(
            422,
            'ERR_COMPANERO_NO_INSCRITO',
            `El estudiante ${carnet} no existe o no cuenta con inscripción activa en el período.`,
            { carnet }
          );
        }

        const comp = compRes.rows[0];
        if (comp.escuela_id !== escuelaCoordinador) {
          throw new AppError(
            422,
            'ERR_ESCUELA_DISTINTA',
            `El estudiante ${carnet} pertenece a una escuela académica diferente (RN-04).`,
            { carnet, escuelaEsperada: escuelaCoordinador, escuelaEncontrada: comp.escuela_id }
          );
        }

        const yaEnGrupo = await client.query(
          `SELECT id FROM miembros_grupo
           WHERE inscripcion_id = $1 AND estado_invitacion IN ('PENDIENTE', 'ACEPTADO')
           FOR UPDATE`,
          [comp.inscripcion_id]
        );
        if (yaEnGrupo.rows.length > 0) {
          throw new AppError(
            409,
            'ERR_COMPANERO_YA_EN_GRUPO',
            `El estudiante ${carnet} ya forma parte de otro grupo o tiene una invitación pendiente.`,
            { carnet }
          );
        }

        companerosValidados.push(comp);
      }

      // Crear grupo en estado EN_FORMACION
      const grupoIns = await client.query(
        `INSERT INTO grupos_trabajo_grado (tema_tentativo, periodo_id, escuela_id, estado, ip_origen)
         VALUES ($1, $2, $3, 'EN_FORMACION', $4::inet)
         RETURNING id, codigo_grupo`,
        [temaTentativo.trim(), periodoId, escuelaCoordinador, ipOrigen]
      );
      const grupoId = grupoIns.rows[0].id;

      // Insertar coordinador (ACEPTADO)
      await client.query(
        `INSERT INTO miembros_grupo (grupo_id, inscripcion_id, es_coordinador, estado_invitacion, fecha_respuesta)
         VALUES ($1, $2, TRUE, 'ACEPTADO', now())`,
        [grupoId, coordInsId]
      );

      // Insertar compañeros invitados (PENDIENTE)
      for (const comp of companerosValidados) {
        await client.query(
          `INSERT INTO miembros_grupo (grupo_id, inscripcion_id, es_coordinador, estado_invitacion)
           VALUES ($1, $2, FALSE, 'PENDIENTE')`,
          [grupoId, comp.inscripcion_id]
        );
      }

      await registrarBitacora(client, {
        usuarioId: usuario.id,
        evento: 'GRUPO_CREADO',
        entidad: 'grupos_trabajo_grado',
        entidadId: grupoId,
        detalle: { codigoGrupo: grupoIns.rows[0].codigo_grupo, invitados: companerosLimpios },
        ipOrigen
      });

      const detalle = await obtenerGrupoDetalle(client, grupoId);
      await client.query('COMMIT');
      return detalle;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // PATCH /api/v1/grupos/:grupoId/miembros/me (Aceptación / Rechazo con bloqueo FOR UPDATE - PNF-01.3)
  async function responderInvitacion(usuario, grupoId, { decision }, ipOrigen) {
    if (!['ACEPTAR', 'RECHAZAR'].includes(decision)) {
      throw new AppError(400, 'ERR_DATOS_INVALIDOS', 'La decisión debe ser ACEPTAR o RECHAZAR.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Bloqueo pesimista de fila de grupo para evitar condiciones de carrera en oficialización
      const gRes = await client.query(
        `SELECT id, codigo_grupo, estado FROM grupos_trabajo_grado WHERE id = $1 FOR UPDATE`,
        [grupoId]
      );
      if (gRes.rows.length === 0) {
        throw new AppError(404, 'ERR_GRUPO_NO_ENCONTRADO', 'El grupo de trabajo de grado no existe.');
      }

      const grupo = gRes.rows[0];
      if (grupo.estado !== 'EN_FORMACION') {
        throw new AppError(409, 'ERR_ESTADO_GRUPO_INVALIDO', 'El grupo ya no se encuentra en etapa de formación.');
      }

      const mRes = await client.query(
        `SELECT mg.id, mg.estado_invitacion, mg.es_coordinador
         FROM miembros_grupo mg
         JOIN inscripciones_grado i ON i.id = mg.inscripcion_id
         WHERE mg.grupo_id = $1 AND i.estudiante_id = $2
         FOR UPDATE`,
        [grupoId, usuario.id]
      );

      if (mRes.rows.length === 0) {
        throw new AppError(403, 'ERR_NO_ES_MIEMBRO', 'No tiene ninguna invitación asociada a este grupo.');
      }

      const miembro = mRes.rows[0];
      if (miembro.estado_invitacion !== 'PENDIENTE') {
        throw new AppError(409, 'ERR_INVITACION_YA_RESPONDIDA', 'Esta invitación ya fue respondida previamente.');
      }

      const nuevoEstadoInv = decision === 'ACEPTAR' ? 'ACEPTADO' : 'RECHAZADO';
      await client.query(
        `UPDATE miembros_grupo
         SET estado_invitacion = $1, fecha_respuesta = now()
         WHERE id = $2`,
        [nuevoEstadoInv, miembro.id]
      );

      // Evaluar si todos los miembros no rechazados ya aceptaron (RN-03 y RN-05)
      const conteoRes = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE estado_invitacion = 'PENDIENTE') AS pendientes,
           COUNT(*) FILTER (WHERE estado_invitacion = 'ACEPTADO') AS aceptados
         FROM miembros_grupo
         WHERE grupo_id = $1`,
        [grupoId]
      );

      const pendientes = Number(conteoRes.rows[0].pendientes);
      const aceptados = Number(conteoRes.rows[0].aceptados);

      if (pendientes === 0 && aceptados >= 2 && aceptados <= 4) {
        await client.query(
          `UPDATE grupos_trabajo_grado
           SET estado = 'OFICIALIZADO', modificado_por = $1, modificado_en = now(), ip_origen = $2::inet
           WHERE id = $3`,
          [usuario.id, ipOrigen, grupoId]
        );
      }

      await registrarBitacora(client, {
        usuarioId: usuario.id,
        evento: `INVITACION_${nuevoEstadoInv}`,
        entidad: 'grupos_trabajo_grado',
        entidadId: grupoId,
        detalle: { pendientes, aceptados },
        ipOrigen
      });

      const detalle = await obtenerGrupoDetalle(client, grupoId);
      await client.query('COMMIT');
      return detalle;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return { obtenerMiGrupoActual, crearGrupo, responderInvitacion };
}

module.exports = { createGrupoService };
