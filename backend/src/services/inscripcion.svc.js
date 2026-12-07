const { AppError } = require('../utils/errors');
const { registrarBitacora } = require('../db/pool');

function createInscripcionService(pool, externos) {
  async function obtenerPeriodoAbierto(client) {
    const { rows } = await client.query(
      `SELECT id, codigo, fecha_inicio_inscripcion, fecha_fin_inscripcion, estado
       FROM periodos_grado
       WHERE estado = 'ABIERTO'
       ORDER BY id DESC
       LIMIT 1`
    );
    if (rows.length === 0) {
      throw new AppError(422, 'ERR_PERIODO_CERRADO', 'No existe un período de proceso de grado abierto actualmente.');
    }
    const periodo = rows[0];
    const ahora = new Date();
    if (ahora < new Date(periodo.fecha_inicio_inscripcion) || ahora > new Date(periodo.fecha_fin_inscripcion)) {
      throw new AppError(422, 'ERR_PERIODO_FUERA_DE_FECHA', 'La fecha actual está fuera de la ventana de inscripción.');
    }
    return periodo;
  }

  // Vista previa en tiempo real para el Wireframe CU-01
  async function obtenerEstadoInscripcion(usuario) {
    const periodoRes = await pool.query(
      `SELECT id, codigo, fecha_inicio_inscripcion, fecha_fin_inscripcion, estado
       FROM periodos_grado WHERE estado = 'ABIERTO' ORDER BY id DESC LIMIT 1`
    );
    const periodo = periodoRes.rows[0] || null;

    let inscripcionActual = null;
    if (periodo) {
      const insRes = await pool.query(
        `SELECT id, codigo_inscripcion, estado, solvencia_economica, solvencia_biblioteca, creado_en
         FROM inscripciones_grado
         WHERE estudiante_id = $1 AND periodo_id = $2 AND estado = 'INSCRITO'`,
        [usuario.id, periodo.id]
      );
      inscripcionActual = insRes.rows[0] || null;
    }

    const [persona, colecturia, biblioteca] = await Promise.all([
      externos.consultarPersona(usuario.identificador_institucional),
      externos.consultarSolvenciaColecturia(usuario.identificador_institucional),
      externos.consultarSolvenciaBiblioteca(usuario.identificador_institucional)
    ]);

    return {
      periodo,
      inscripcion: inscripcionActual,
      verificacion: {
        registro: persona,
        colecturia,
        biblioteca
      }
    };
  }

  // POST /api/v1/inscripciones (CU-01, RN-01, RN-02)
  async function inscribirEstudiante(usuario, ipOrigen) {
    const carnet = usuario.identificador_institucional;

    // 1. Verificar existencia y condición de egresado activo en INT-02
    const persona = await externos.consultarPersona(carnet);
    if (persona.estado !== 'ACTIVO' || persona.calidad !== 'EGRESADO') {
      throw new AppError(
        422,
        'ERR_ESTUDIANTE_NO_EGRESADO',
        'El estudiante debe poseer estado ACTIVO y calidad EGRESADO en Registro Académico.',
        { estado: persona.estado, calidad: persona.calidad }
      );
    }

    // 2. Consultar solvencias en paralelo (INT-03 e INT-04) antes de abrir transacción
    const [colecturia, biblioteca] = await Promise.all([
      externos.consultarSolvenciaColecturia(carnet),
      externos.consultarSolvenciaBiblioteca(carnet)
    ]);

    if (!colecturia.solvente || !biblioteca.solvente) {
      throw new AppError(
        422,
        'ERR_SOLVENCIA_PENDIENTE',
        'No es posible formalizar la inscripción porque existen solvencias pendientes.',
        {
          colecturia: {
            solvente: colecturia.solvente,
            moras: colecturia.moras || []
          },
          biblioteca: {
            solvente: biblioteca.solvente,
            multas: biblioteca.multas || [],
            prestamosVencidos: biblioteca.prestamosVencidos || []
          }
        }
      );
    }

    // 3. Transacción atómica en PostgreSQL
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const periodo = await obtenerPeriodoAbierto(client);

      const dupRes = await client.query(
        `SELECT id, codigo_inscripcion FROM inscripciones_grado
         WHERE estudiante_id = $1 AND periodo_id = $2 AND estado = 'INSCRITO'
         FOR UPDATE`,
        [usuario.id, periodo.id]
      );
      if (dupRes.rows.length > 0) {
        throw new AppError(
          409,
          'ERR_INSCRIPCION_DUPLICADA',
          'El estudiante ya cuenta con una inscripción activa en el período actual.',
          { codigoInscripcion: dupRes.rows[0].codigo_inscripcion }
        );
      }

      const insInsert = await client.query(
        `INSERT INTO inscripciones_grado (
           estudiante_id, periodo_id, estado, solvencia_economica, solvencia_biblioteca, ip_origen
         ) VALUES ($1, $2, 'INSCRITO', TRUE, TRUE, $3::inet)
         RETURNING id, codigo_inscripcion, estudiante_id, periodo_id, estado,
                   solvencia_economica, solvencia_biblioteca, creado_en`,
        [usuario.id, periodo.id, ipOrigen]
      );
      const inscripcion = insInsert.rows[0];

      await registrarBitacora(client, {
        usuarioId: usuario.id,
        evento: 'INSCRIPCION_GRADO_CREADA',
        entidad: 'inscripciones_grado',
        entidadId: inscripcion.id,
        detalle: { codigoInscripcion: inscripcion.codigo_inscripcion, periodo: periodo.codigo },
        ipOrigen
      });

      await client.query('COMMIT');
      return inscripcion;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return { obtenerEstadoInscripcion, inscribirEstudiante };
}

module.exports = { createInscripcionService };
