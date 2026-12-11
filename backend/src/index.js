const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { loadAndValidateEnv } = require('./config/env.schema');
const { getPool } = require('./db/pool');
const { getRedis } = require('./db/redis');
const { createAuthMiddleware } = require('./middlewares/authJwtRbac');
const { createExternosAdapter } = require('./adapters/externos');
const { createSesionService } = require('./services/sesion.svc');
const { createInscripcionService } = require('./services/inscripcion.svc');
const { createGrupoService } = require('./services/grupo.svc');
const { createAsignacionService } = require('./services/asignacion.svc');
const { createEvaluacionService } = require('./services/evaluacion.svc');
const { buildApiRouter } = require('./routes/api.routes');
const { errorHandler, AppError } = require('./utils/errors');

// 1. Validación fail-fast al arrancar (EF-08 -> exit 78 si falta o falla algo)
const config = loadAndValidateEnv();

const app = express();
app.set('trust proxy', config.TRUST_PROXY.split(',').map((proxy) => proxy.trim()));

// 2. Cabeceras de seguridad HTTP y CORS estricto
app.use(helmet());
const allowedOrigins = config.CORS_ALLOWED_ORIGINS.split(',').map((o) => o.trim());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new AppError(403, 'ERR_CORS_NO_PERMITIDO', 'Origen no autorizado por política CORS.'));
    },
    exposedHeaders: ['X-Nodo-Id']
  })
);

app.use(express.json({ limit: '100kb' }));

// Trazabilidad del nodo que atiende cada petición (demostración Round-Robin y failover)
app.use((_req, res, next) => {
  res.setHeader('X-Nodo-Id', config.NODE_ID);
  next();
});

// 3. Inicializar clientes compartidos (PostgreSQL + Redis) y servicios de dominio
const pool = getPool(config);
const redis = getRedis(config);
const authMiddleware = createAuthMiddleware(config, pool, redis);
const externos = createExternosAdapter(config);

const services = {
  sesion: createSesionService(config, pool, redis),
  inscripcion: createInscripcionService(pool, externos),
  grupo: createGrupoService(pool),
  asignacion: createAsignacionService(pool, externos),
  evaluacion: createEvaluacionService(pool)
};

// 4. Montar API RESTful v1
app.use('/api/v1', buildApiRouter({ config, pool, redis, authMiddleware, services }));

// Ruta no encontrada
app.use((_req, _res, next) => {
  next(new AppError(404, 'ERR_RUTA_NO_ENCONTRADA', 'El recurso solicitado no existe en la API v1.'));
});

// 5. Manejador global estandarizado (sin trazas internas)
app.use(errorHandler);

app.listen(config.PORT, '0.0.0.0', () => {
  console.log(`[${config.NODE_ID}] API Proceso de Grado escuchando en puerto ${config.PORT} (${config.APP_ENV_MODE}/${config.APP_ENTORNO})`);
});
