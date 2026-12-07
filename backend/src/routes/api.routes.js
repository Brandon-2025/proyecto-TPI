const express = require('express');
const { AppError } = require('../utils/errors');

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

function buildApiRouter({ config, pool, redis, authMiddleware, services }) {
  const router = express.Router();
  const { requireAuth, requireRoles } = authMiddleware;

  // Healthcheck público para Nginx y Docker
  router.get('/health', async (_req, res) => {
    let dbOk = false;
    let redisOk = false;
    try {
      await pool.query('SELECT 1');
      dbOk = true;
    } catch (_) {}
    try {
      const pong = await redis.ping();
      redisOk = pong === 'PONG';
    } catch (_) {}

    const healthy = dbOk && redisOk;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'OK' : 'DEGRADED',
      nodo: config.NODE_ID,
      modo: config.APP_ENV_MODE,
      entorno: config.APP_ENTORNO,
      dependencias: { postgres: dbOk, redis: redisOk },
      timestamp: new Date().toISOString()
    });
  });

  // --- CU-05: Autenticación y Gestión de Sesión ---
  router.post('/sesion/login', async (req, res, next) => {
    try {
      const data = await services.sesion.iniciarSesion({
        identificador: req.body?.identificador,
        password: req.body?.password,
        ipOrigen: getClientIp(req)
      });
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/sesion/sincronizar', requireAuth, async (req, res, next) => {
    try {
      if (req.auth.tipo !== 'USUARIO') {
        throw new AppError(403, 'ERR_ROL_NO_AUTORIZADO', 'Endpoint exclusivo para usuarios institucionales.');
      }
      const data = await services.sesion.sincronizarSesion(req.auth, getClientIp(req));
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/sesion/cierre', requireAuth, async (req, res, next) => {
    try {
      if (req.auth.tipo !== 'USUARIO') {
        throw new AppError(403, 'ERR_ROL_NO_AUTORIZADO', 'Endpoint exclusivo para usuarios institucionales.');
      }
      const data = await services.sesion.cerrarSesion(req.auth, getClientIp(req));
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  // --- CU-01: Inscripción al Proceso de Grado ---
  router.get('/inscripciones/me', requireAuth, requireRoles('ESTUDIANTE'), async (req, res, next) => {
    try {
      const data = await services.inscripcion.obtenerEstadoInscripcion(req.auth.usuario);
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/inscripciones', requireAuth, requireRoles('ESTUDIANTE'), async (req, res, next) => {
    try {
      const data = await services.inscripcion.inscribirEstudiante(req.auth.usuario, getClientIp(req));
      res.status(201).json(data);
    } catch (err) {
      next(err);
    }
  });

  // --- CU-02: Conformación de Grupos por Afinidad ---
  router.get('/grupos/me', requireAuth, requireRoles('ESTUDIANTE'), async (req, res, next) => {
    try {
      const data = await services.grupo.obtenerMiGrupoActual(req.auth.usuario);
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/grupos', requireAuth, requireRoles('ESTUDIANTE'), async (req, res, next) => {
    try {
      const data = await services.grupo.crearGrupo(
        req.auth.usuario,
        {
          temaTentativo: req.body?.temaTentativo,
          carnetsCompaneros: req.body?.carnetsCompaneros
        },
        getClientIp(req)
      );
      res.status(201).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/grupos/:grupoId/miembros/me', requireAuth, requireRoles('ESTUDIANTE'), async (req, res, next) => {
    try {
      const grupoId = Number(req.params.grupoId);
      if (!Number.isInteger(grupoId) || grupoId <= 0) {
        throw new AppError(400, 'ERR_PARAMETRO_INVALIDO', 'El identificador de grupo es inválido.');
      }
      const data = await services.grupo.responderInvitacion(
        req.auth.usuario,
        grupoId,
        { decision: req.body?.decision },
        getClientIp(req)
      );
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  // --- CU-03: Asignación de Docente Asesor ---
  router.get(
    '/asignaciones/candidatos',
    requireAuth,
    requireRoles('DIRECTOR', 'COORDINADOR_GENERAL'),
    async (req, res, next) => {
      try {
        const data = await services.asignacion.listarCandidatos(req.auth.usuario);
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/grupos/:grupoId/asignar-asesor',
    requireAuth,
    requireRoles('DIRECTOR', 'COORDINADOR_GENERAL'),
    async (req, res, next) => {
      try {
        const grupoId = Number(req.params.grupoId);
        if (!Number.isInteger(grupoId) || grupoId <= 0) {
          throw new AppError(400, 'ERR_PARAMETRO_INVALIDO', 'El identificador de grupo es inválido.');
        }
        const data = await services.asignacion.asignarAsesor(
          req.auth.usuario,
          grupoId,
          { asesorId: req.body?.asesorId },
          getClientIp(req)
        );
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  // --- CU-04: Evaluación de Etapas ---
  router.get(
    '/evaluaciones/mis-grupos',
    requireAuth,
    requireRoles('DOCENTE_ASESOR', 'COORDINADOR_GENERAL'),
    async (req, res, next) => {
      try {
        const data = await services.evaluacion.listarGruposDocente(req.auth.usuario);
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/grupos/:grupoId/evaluaciones',
    requireAuth,
    requireRoles('DOCENTE_ASESOR', 'COORDINADOR_GENERAL'),
    async (req, res, next) => {
      try {
        const grupoId = Number(req.params.grupoId);
        if (!Number.isInteger(grupoId) || grupoId <= 0) {
          throw new AppError(400, 'ERR_PARAMETRO_INVALIDO', 'El identificador de grupo es inválido.');
        }
        const data = await services.evaluacion.registrarEvaluacion(
          req.auth.usuario,
          grupoId,
          {
            numeroEtapa: req.body?.numeroEtapa,
            calificacion: req.body?.calificacion,
            observaciones: req.body?.observaciones
          },
          getClientIp(req)
        );
        res.status(201).json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Vista de Entorno / Auditoría (Solo lectura para ADMINISTRADOR) ---
  router.get('/admin/resumen', requireAuth, requireRoles('ADMINISTRADOR'), async (_req, res, next) => {
    try {
      const bitacoraRes = await pool.query(
        `SELECT b.id, b.evento, b.entidad, b.entidad_id, b.detalle, b.ip_origen, b.creado_en,
                u.identificador_institucional AS usuario
         FROM bitacora_eventos b
         LEFT JOIN usuarios u ON u.id = b.usuario_id
         ORDER BY b.id DESC
         LIMIT 25`
      );
      res.status(200).json({
        entorno: {
          nodo: config.NODE_ID,
          modoOperacion: config.APP_ENV_MODE,
          entorno: config.APP_ENTORNO,
          externalApisMode: config.EXTERNAL_APIS_MODE,
          dbSslMode: config.DB_SSLMODE,
          accessTtlMin: config.AUTH_ACCESS_TTL_MIN,
          externalTimeoutMs: config.EXTERNAL_TIMEOUT_MS
        },
        ultimosEventos: bitacoraRes.rows
      });
    } catch (err) {
      next(err);
    }
  });

  // --- INT-05: Consulta M2M de resultado académico por Registro Académico ---
  router.get('/procesos-grado/estudiantes/:carnet', requireAuth, async (req, res, next) => {
    try {
      const esM2MValido = req.auth.tipo === 'M2M' && req.auth.scope.includes('proceso-grado:read');
      const esAdmin = req.auth.tipo === 'USUARIO' && req.auth.usuario.rol === 'ADMINISTRADOR';
      if (!esM2MValido && !esAdmin) {
        throw new AppError(403, 'ERR_SCOPE_INSUFICIENTE', 'Se requiere scope M2M proceso-grado:read.');
      }

      const carnet = req.params.carnet.trim().toUpperCase();
      const { rows } = await pool.query(
        `SELECT u.identificador_institucional AS carnet, u.nombre_completo,
                g.codigo_grupo, g.tema_tentativo, g.estado AS estado_grupo,
                g.nota_final, g.resultado, p.codigo AS periodo
         FROM usuarios u
         JOIN inscripciones_grado i ON i.estudiante_id = u.id AND i.estado = 'INSCRITO'
         JOIN periodos_grado p ON p.id = i.periodo_id
         JOIN miembros_grupo mg ON mg.inscripcion_id = i.id AND mg.estado_invitacion = 'ACEPTADO'
         JOIN grupos_trabajo_grado g ON g.id = mg.grupo_id
         WHERE u.identificador_institucional = $1
         ORDER BY g.id DESC
         LIMIT 1`,
        [carnet]
      );

      if (rows.length === 0) {
        throw new AppError(404, 'ERR_REGISTRO_NO_ENCONTRADO', 'No se encontró proceso de grado para el carnet indicado.');
      }

      res.status(200).json(rows[0]);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { buildApiRouter };
