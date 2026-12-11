const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { exportJWK, generateKeyPair, SignJWT } = require('jose');
const { createAuthMiddleware } = require('../src/middlewares/authJwtRbac');
const { buildApiRouter } = require('../src/routes/api.routes');
const { errorHandler } = require('../src/utils/errors');

const issuer = 'https://campus.example.test';
const audience = 'proceso-grado-api';

async function requestJson(server, method, path, token) {
  return new Promise((resolve, reject) => {
    const request = http.request({
      host: '127.0.0.1',
      port: server.address().port,
      method,
      path,
      headers: { Authorization: `Bearer ${token}` }
    }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({
        status: response.statusCode,
        body: JSON.parse(body)
      }));
    });
    request.on('error', reject);
    request.end();
  });
}

test('Grupo 08 M2M is authorized only for GET docente theses endpoint', async (t) => {
  const signing = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(signing.publicKey);
  const jwks = http.createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({
      keys: [{ ...publicJwk, alg: 'RS256', use: 'sig', kid: 'g08-boundary-key' }]
    }));
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => jwks.close(resolve)));
  await new Promise((resolve) => jwks.once('listening', resolve));

  const config = {
    IDP_ISSUER_URL: issuer,
    IDP_JWKS_URL: `http://127.0.0.1:${jwks.address().port}/.well-known/jwks.json`,
    IDP_AUDIENCE: audience,
    OIDC_ISSUER: issuer,
    M2M_TESIS_CLIENT_IDS: ['grupo-08-proceso-grado'],
    M2M_RESULTADOS_CLIENT_IDS: ['grupo-08-proceso-grado']
  };
  let queries = 0;
  const pool = {
    async query(sql) {
      queries += 1;
      if (sql.includes('FROM usuarios u')) {
        return {
          rows: [{
            id: 8,
            identificador_institucional: 'D-001',
            nombre_completo: 'Docente Ejemplo'
          }]
        };
      }
      if (sql.includes('FROM grupos_trabajo_grado')) return { rows: [] };
      throw new Error('Unexpected database query.');
    }
  };
  const redis = {
    async exists() {
      return 0;
    },
    async ping() {
      return 'PONG';
    }
  };
  const app = express();
  app.use('/api/v1', buildApiRouter({
    config,
    pool,
    redis,
    authMiddleware: createAuthMiddleware(config, pool, redis),
    services: {}
  }));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    client_id: 'grupo-08-proceso-grado',
    scope: 'proceso-grado:read',
    jti: 'g08-boundary-jti'
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'g08-boundary-key' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(signing.privateKey);

  const allowed = await requestJson(
    server,
    'GET',
    '/api/v1/docentes/D-001/tesis?ciclo_id=2026-02',
    token
  );
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.total_tesis, 0);
  assert.equal(queries, 2);

  for (const [method, path] of [
    ['GET', '/api/v1/procesos-grado/estudiantes/AA00000'],
    ['GET', '/api/v1/health'],
    ['GET', '/api/v1/sesion/actual'],
    ['POST', '/api/v1/docentes/D-001/tesis?ciclo_id=2026-02'],
    ['GET', '/api/v1/docentes/D-001/tesis/']
  ]) {
    const denied = await requestJson(server, method, path, token);
    assert.equal(denied.status, 403, `${method} ${path} should be forbidden`);
    assert.equal(denied.body.error_code, 'ERR_SCOPE_INSUFICIENTE');
    assert.equal(typeof denied.body.mensaje, 'string');
    assert.equal(denied.body.detalle, null);
  }
  assert.equal(queries, 2, 'forbidden requests must not reach route database queries');
});
