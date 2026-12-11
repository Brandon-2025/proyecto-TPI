const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { buildApiRouter, mapExternalCycleToPeriod } = require('../src/routes/api.routes');
const { AppError, errorHandler } = require('../src/utils/errors');

function createTestApp(auth, pool) {
  const app = express();
  const authMiddleware = {
    restrictG08Client(_req, _res, next) {
      next();
    },
    requireAuth(req, _res, next) {
      req.auth = auth;
      next();
    },
    requireRoles() {
      return (_req, _res, next) => next();
    },
    getSessionId: () => null,
    sessionCookieName: 'test-session'
  };
  app.use('/api/v1', buildApiRouter({
    config: {
      OIDC_ISSUER: 'https://campus.example.test',
      M2M_TESIS_CLIENT_IDS: ['grupo-08-proceso-grado'],
      M2M_RESULTADOS_CLIENT_IDS: ['consumidor-resultados-existente']
    },
    pool,
    redis: {},
    authMiddleware,
    services: {}
  }));
  app.use(errorHandler);
  return app;
}

async function getJson(server, path) {
  return new Promise((resolve, reject) => {
    http.get({
      host: '127.0.0.1',
      port: server.address().port,
      path
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
    }).on('error', reject);
  });
}

test('cycle ids map to local process-period codes', () => {
  assert.equal(mapExternalCycleToPeriod('2026-01'), 'PG-2026-I');
  assert.equal(mapExternalCycleToPeriod('2026-02'), 'PG-2026-II');
  assert.throws(() => mapExternalCycleToPeriod('2026-03'), (err) =>
    err instanceof AppError && err.status === 400
  );
});

test('M2M thesis endpoint returns active theses for the resolved docente and cycle', async (t) => {
  const queries = [];
  const pool = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('FROM usuarios u')) {
        return { rows: [{ id: 8, identificador_institucional: 'D-001', nombre_completo: 'Docente Ejemplo' }] };
      }
      return {
        rows: [{ id: 42, codigo_grupo: 'GRP-000042', tema_tentativo: 'Tesis de ejemplo', estado: 'EN_EJECUCION' }]
      };
    }
  };
  const server = createTestApp({
    tipo: 'M2M',
    scope: 'proceso-grado:read',
    clientId: 'grupo-08-proceso-grado'
  }, pool)
    .listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await getJson(server, '/api/v1/docentes/D-001/tesis?ciclo_id=2026-02');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    ciclo_id: '2026-02',
    docente: { identificador: 'D-001', nombre: 'Docente Ejemplo' },
    tesis_activas: 1,
    total_tesis: 1,
    tesis: [{
      id: 42,
      codigo: 'GRP-000042',
      titulo: 'Tesis de ejemplo',
      estado: 'EN_EJECUCION'
    }]
  });
  assert.deepEqual(queries[0].params, ['D-001', 'https://campus.example.test']);
  assert.deepEqual(queries[1].params, [8, 'PG-2026-II']);
});

test('M2M thesis endpoint rejects users without the exact read scope', async (t) => {
  let queried = false;
  const pool = {
    async query() {
      queried = true;
      return { rows: [] };
    }
  };
  const server = createTestApp({ tipo: 'M2M', scope: 'not-proceso-grado:read' }, pool)
    .listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await getJson(server, '/api/v1/docentes/D-001/tesis?ciclo_id=2026-02');
  assert.equal(response.status, 403);
  assert.equal(response.body.error_code, 'ERR_SCOPE_INSUFICIENTE');
  assert.equal(queried, false);
});

test('G08 can query theses but is forbidden from querying results by student ID', async (t) => {
  let queried = false;
  const pool = {
    async query() {
      queried = true;
      return { rows: [] };
    }
  };
  const server = createTestApp({
    tipo: 'M2M',
    scope: 'proceso-grado:read',
    clientId: 'grupo-08-proceso-grado'
  }, pool).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await getJson(server, '/api/v1/procesos-grado/estudiantes/AA00000');
  assert.equal(response.status, 403);
  assert.equal(response.body.error_code, 'ERR_SCOPE_INSUFICIENTE');
  assert.equal(queried, false);
});

test('an explicitly authorized existing M2M client retains results-by-student access', async (t) => {
  const pool = {
    async query() {
      return {
        rows: [{
          carnet: 'AA00000',
          nombre_completo: 'Estudiante Sintetico',
          codigo_grupo: 'GRP-000042',
          tema_tentativo: 'Tesis sintetica',
          estado_grupo: 'EN_EJECUCION',
          nota_final: null,
          resultado: null,
          periodo: 'PG-2026-II'
        }]
      };
    }
  };
  const server = createTestApp({
    tipo: 'M2M',
    scope: 'other:scope proceso-grado:read',
    clientId: 'consumidor-resultados-existente'
  }, pool).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await getJson(server, '/api/v1/procesos-grado/estudiantes/AA00000');
  assert.equal(response.status, 200);
  assert.equal(response.body.carnet, 'AA00000');
});
