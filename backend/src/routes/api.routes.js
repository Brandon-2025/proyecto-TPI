const express = require('express');
const { AppError } = require('../utils/errors');
const { TRANSACTION_TTL_SECONDS } = require('../services/sesion.svc');

function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

function hasScope(auth, expectedScope) {
  return typeof auth?.scope === 'string' && auth.scope.split(/\s+/).includes(expectedScope);
}

function isAuthorizedM2M(auth, authorizedClientIds) {
  return auth?.tipo === 'M2M' &&
    hasScope(auth, 'proceso-grado:read') &&
    authorizedClientIds.includes(auth.clientId);
}

function mapExternalCycleToPeriod(cycleId) {
  const match = /^(\d{4})-(01|02)$/.exec(cycleId);
  if (!match) {
    throw new AppError(400, 'ERR_CICLO_INVALIDO', 'ciclo_id debe usar el formato YYYY-01 o YYYY-02.');
  }
  return `PG-${match[1]}-${match[2] === '01' ? 'I' : 'II'}`;
}

function buildApiRouter({ config, pool, redis, authMiddleware, services }) {
  const router = express.Router();
  const { requireAuth, requireRoles } = authMiddleware;
  router.use(authMiddleware.restrictG08Client);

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

  // --- CU-05: Autenticación federada y Gestión de Sesión ---
  router.get('/sesion/campus', async (req, res, next) => {
    try {
      const { sessionId, authorizationUrl } = await services.sesion.iniciarSesionCampus(req.hostname);
      res.set('Cache-Control', 'no-store');
      res.cookie(authMiddleware.sessionCookieName, sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: TRANSACTION_TTL_SECONDS * 1000
      });
      res.redirect(302, authorizationUrl);
    } catch (err) {
      next(err);
    }
  });

  router.get('/sesion/callback', async (req, res, next) => {
    try {
      const sessionId = authMiddleware.getSessionId(req);
      const data = await services.sesion.completarInicioCampus({
        sessionId,
        callbackQuery: req.originalUrl
      });
      res.set('Cache-Control', 'no-store');
      res.cookie(authMiddleware.sessionCookieName, data.sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: data.sessionMaxAge
      });
      res.redirect(303, '/');
    } catch (err) {
      next(err);
    }
  });

  router.get('/sesion/actual', async (req, res, next) => {
    try {
      const data = await authMiddleware.getCurrentSession(req);
      res.set('Cache-Control', 'no-store');
      res.status(200).json({ ...data, nodo: config.NODE_ID });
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
      if (req.auth.sessionId) {
        res.clearCookie(authMiddleware.sessionCookieName, {
          httpOnly: true,
          secure: true,
          sameSite: 'lax',
          path: '/'
        });
      }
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
      const esM2MValido = isAuthorizedM2M(req.auth, config.M2M_RESULTADOS_CLIENT_IDS || []);
      const esAdmin = req.auth.tipo === 'USUARIO' && req.auth.usuario.rol === 'ADMINISTRADOR';
      if (!esM2MValido && !esAdmin) {
        throw new AppError(403, 'ERR_SCOPE_INSUFICIENTE', 'El cliente no está autorizado para consultar resultados por carnet.');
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

  router.get('/docentes/:identificador/tesis', requireAuth, async (req, res, next) => {
    try {
      const esM2MValido = isAuthorizedM2M(req.auth, config.M2M_TESIS_CLIENT_IDS || []);
      const esAdmin = req.auth.tipo === 'USUARIO' && req.auth.usuario.rol === 'ADMINISTRADOR';
      if (!esM2MValido && !esAdmin) {
        throw new AppError(403, 'ERR_SCOPE_INSUFICIENTE', 'El cliente no está autorizado para consultar tesis.');
      }

      const identificador = String(req.params.identificador || '').trim();
      const cicloId = req.query.ciclo_id;
      if (!identificador || identificador.length > 255 || typeof cicloId !== 'string') {
        throw new AppError(400, 'ERR_PARAMETRO_INVALIDO', 'Debe indicar identificador y ciclo_id.');
      }
      const codigoPeriodo = mapExternalCycleToPeriod(cicloId);
      const docenteRes = await pool.query(
        `SELECT u.id, u.identificador_institucional, u.nombre_completo
         FROM usuarios u
         WHERE u.activo = TRUE
           AND u.rol IN ('DOCENTE_ASESOR', 'COORDINADOR_GENERAL')
           AND (
             u.sub_idp = $1
             OR upper(u.identificador_institucional) = upper($1)
             OR lower(u.correo) = lower($1)
             OR EXISTS (
               SELECT 1 FROM campus_identity_links l
               WHERE l.usuario_id = u.id AND l.issuer = $2 AND l.subject = $1
             )
           )
         LIMIT 2`,
        [identificador, config.OIDC_ISSUER]
      );
      if (docenteRes.rows.length !== 1) {
        throw new AppError(404, 'ERR_DOCENTE_NO_ENCONTRADO', 'No se encontró un docente activo para el identificador.');
      }

      const docente = docenteRes.rows[0];
      const tesisRes = await pool.query(
        `SELECT g.id, g.codigo_grupo, g.tema_tentativo, g.estado
         FROM grupos_trabajo_grado g
         JOIN periodos_grado p ON p.id = g.periodo_id
         WHERE g.asesor_id = $1
           AND p.codigo = $2
           AND g.estado = 'EN_EJECUCION'
         ORDER BY g.codigo_grupo`,
        [docente.id, codigoPeriodo]
      );
      const tesis = tesisRes.rows.map((row) => ({
        id: row.id,
        codigo: row.codigo_grupo,
        titulo: row.tema_tentativo,
        estado: row.estado
      }));

      res.status(200).json({
        ciclo_id: cicloId,
        docente: {
          identificador: docente.identificador_institucional,
          nombre: docente.nombre_completo
        },
        tesis_activas: tesis.length,
        total_tesis: tesis.length,
        tesis
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { buildApiRouter, mapExternalCycleToPeriod };
