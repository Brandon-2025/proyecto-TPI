const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { exportJWK, generateKeyPair, SignJWT } = require('jose');
const { createAuthMiddleware } = require('../src/middlewares/authJwtRbac');

const issuer = 'https://campus.example.test';
const audience = 'proceso-grado-api';

async function signServiceToken(privateKey, claims = {}, options = {}) {
  const now = Math.floor(Date.now() / 1000);
  const token = new SignJWT({
    client_id: 'grupo-08-proceso-grado',
    scope: 'proceso-grado:read',
    jti: 'synthetic-jti',
    ...claims
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'm2m-test-key' })
    .setIssuer(options.issuer || issuer)
    .setAudience(options.audience || audience)
    .setIssuedAt(now);
  if (options.expiration !== null) {
    token.setExpirationTime(options.expiration || now + 60);
  }
  return token.sign(privateKey);
}

async function authenticate(auth, token) {
  const req = { headers: { authorization: `Bearer ${token}` }, method: 'GET' };
  const err = await new Promise((resolve) => auth.requireAuth(req, {}, resolve));
  return { err, req };
}

test('M2M auth requires valid RS256 claims, rejects invalid tokens, and checks revocation', async (t) => {
  const signing = await generateKeyPair('RS256');
  const otherSigning = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(signing.publicKey);
  const jwks = http.createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({
      keys: [{ ...publicJwk, alg: 'RS256', use: 'sig', kid: 'm2m-test-key' }]
    }));
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => jwks.close(resolve)));
  await new Promise((resolve) => jwks.once('listening', resolve));

  const config = {
    IDP_ISSUER_URL: issuer,
    IDP_JWKS_URL: `http://127.0.0.1:${jwks.address().port}/.well-known/jwks.json`,
    IDP_AUDIENCE: audience,
    OIDC_ISSUER: issuer,
    NODE_ID: 'nodo-test',
    M2M_TESIS_CLIENT_IDS: ['grupo-08-proceso-grado'],
    M2M_RESULTADOS_CLIENT_IDS: []
  };
  const pool = {
    async query() {
      return {
        rows: [{
          id: 21,
          sub_idp: 'human-subject',
          identificador_institucional: 'LOCAL-21',
          nombre_completo: 'Usuario local',
          correo: 'local@example.test',
          rol: 'ESTUDIANTE',
          escuela_id: 3,
          activo: true,
          escuela_codigo: 'EISI',
          escuela_nombre: 'Ingeniería'
        }]
      };
    }
  };
  let revoked = false;
  const auth = createAuthMiddleware(config, pool, {
    async exists(key) {
      return revoked && key === 'revocado:synthetic-jti' ? 1 : 0;
    }
  });

  const valid = await authenticate(auth, await signServiceToken(signing.privateKey));
  assert.equal(valid.err, undefined);
  assert.equal(valid.req.auth.tipo, 'M2M');
  assert.equal(valid.req.auth.clientId, 'grupo-08-proceso-grado');

  const humanToken = await signServiceToken(signing.privateKey, {
    client_id: 'grupo-06-app',
    scope: 'openid profile email',
    sub: 'human-subject',
    roles: ['ESTUDIANTE']
  });
  const human = await authenticate(auth, humanToken);
  assert.equal(human.err, undefined);
  assert.equal(human.req.auth.tipo, 'USUARIO');
  assert.equal(human.req.auth.usuario.rol, 'ESTUDIANTE');

  const invalidCases = [
    {
      token: await signServiceToken(signing.privateKey, {}, { expiration: null }),
      code: 'ERR_M2M_CLAIM_INVALID',
      claim: 'exp',
      reason: 'missing_or_invalid'
    },
    {
      token: await signServiceToken(signing.privateKey, { jti: 42 }),
      code: 'ERR_M2M_CLAIM_INVALID',
      claim: 'jti',
      reason: 'missing_or_invalid'
    },
    {
      token: await signServiceToken(signing.privateKey, { client_id: 42 }),
      code: 'ERR_M2M_CLAIM_INVALID',
      claim: 'client_id',
      reason: 'missing_or_invalid'
    },
    {
      token: await signServiceToken(signing.privateKey, { sub: 'unexpected-sub' }),
      code: 'ERR_M2M_CLAIM_INVALID',
      claim: 'sub',
      reason: 'missing_or_invalid'
    },
    {
      token: await signServiceToken(signing.privateKey, {
        sub: 'unexpected-sub',
        scope: 'different:scope'
      }),
      code: 'ERR_M2M_CLAIM_INVALID',
      claim: 'sub',
      reason: 'missing_or_invalid'
    },
    {
      token: await signServiceToken(signing.privateKey, { roles: ['ADMINISTRADOR'] }),
      code: 'ERR_M2M_CLAIM_INVALID',
      claim: 'roles',
      reason: 'missing_or_invalid'
    },
    {
      token: await signServiceToken(signing.privateKey, { scope: ['proceso-grado:read'] }),
      code: 'ERR_M2M_CLAIM_INVALID',
      claim: 'scope',
      reason: 'missing_or_invalid'
    },
    {
      token: await signServiceToken(signing.privateKey, {}, {
        expiration: Math.floor(Date.now() / 1000) - 1
      }),
      code: 'ERR_JWT_EXPIRED',
      claim: 'exp',
      reason: 'token_expired'
    },
    {
      token: await signServiceToken(signing.privateKey, {}, { audience: 'another-api' }),
      code: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
      claim: 'aud',
      reason: 'audience_mismatch'
    },
    {
      token: await signServiceToken(signing.privateKey, {}, {
        issuer: 'https://another-issuer.test'
      }),
      code: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
      claim: 'iss',
      reason: 'issuer_mismatch'
    },
    {
      token: await signServiceToken(otherSigning.privateKey),
      code: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
      claim: undefined,
      reason: 'signature_invalid'
    }
  ];
  const diagnostics = [];
  const originalWarn = console.warn;
  console.warn = (line) => diagnostics.push(line);
  try {
    for (const testCase of invalidCases) {
      const result = await authenticate(auth, testCase.token);
      assert.equal(result.err.status, 401);
    }
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(diagnostics.length, invalidCases.length);
  for (const [index, line] of diagnostics.entries()) {
    const record = JSON.parse(line.slice('[AUTH_JWT_REJECTED] '.length));
    assert.equal(record.node, 'nodo-test');
    assert.equal(record.event, 'AUTH_JWT_REJECTED');
    assert.equal(record.code, invalidCases[index].code);
    assert.equal(record.reason, invalidCases[index].reason);
    assert.equal(record.claim, invalidCases[index].claim);
    assert.equal(line.includes(invalidCases[index].token), false);
    assert.equal(Object.prototype.hasOwnProperty.call(record, 'token'), false);
  }

  const noToken = await new Promise((resolve) => auth.requireAuth(
    { headers: {}, method: 'GET' },
    {},
    resolve
  ));
  assert.equal(noToken.status, 401);

  revoked = true;
  const revokedToken = await authenticate(auth, await signServiceToken(signing.privateKey));
  assert.equal(revokedToken.err.status, 401);
  assert.equal(revokedToken.err.errorCode, 'ERR_TOKEN_REVOCADO');
});
