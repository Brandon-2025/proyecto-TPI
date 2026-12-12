const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPair, SignJWT } = require('jose');
const { AppError } = require('../src/utils/errors');
const { getLinkedCampusUser } = require('../src/utils/campusIdentity');
const {
  createSesionService,
  consumeTransactionOnce,
  parseCallbackQuery,
  verifyCampusIdToken,
  getVerifiedCampusRoles,
  getVerifiedCampusEmail,
  getCampusIdentityValues
} = require('../src/services/sesion.svc');
const { createAuthMiddleware } = require('../src/middlewares/authJwtRbac');

const config = {
  OIDC_ISSUER: 'https://campus.example.test',
  OIDC_CLIENT_ID: 'grupo-06-app',
  OIDC_REDIRECT_URI: 'https://app.example.test/api/v1/sesion/callback',
  OIDC_SESSION_TTL_SECONDS: 28800,
  IDP_JWKS_URL: 'https://legacy.example.test/.well-known/jwks.json',
  IDP_ISSUER_URL: 'https://legacy.example.test',
  IDP_AUDIENCE: 'legacy-api',
  NODE_ID: 'nodo-test'
};

const usuario = {
  id: 21,
  sub_idp: 'legacy-user',
  identificador_institucional: 'LOCAL-21',
  nombre_completo: 'Usuario local',
  correo: 'local@example.test',
  rol: 'ESTUDIANTE',
  escuela_id: 3,
  activo: true,
  escuela_codigo: 'EISI',
  escuela_nombre: 'Ingeniería'
};

class MemoryRedis {
  constructor() {
    this.values = new Map();
  }

  async set(key, value, ...options) {
    if (options.includes('NX') && this.values.has(key)) return null;
    this.values.set(key, value);
    return 'OK';
  }

  async eval(_script, _keyCount, key) {
    const value = this.values.get(key) || null;
    this.values.delete(key);
    return value;
  }

  async get(key) {
    return this.values.get(key) || null;
  }

  async del(key) {
    return this.values.delete(key) ? 1 : 0;
  }
}

function createPool(account = usuario) {
  return {
    async query(sql) {
      if (sql.includes('FROM campus_identity_links')) {
        return { rows: account ? [account] : [] };
      }
      if (sql.includes('INSERT INTO bitacora_eventos')) {
        return { rows: [] };
      }
      throw new Error('Unexpected database query in test.');
    }
  };
}

async function signIdToken(privateKey, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    nonce: 'nonce-1',
    roles: ['ESTUDIANTE'],
    ...overrides.claims
  })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuer(overrides.issuer || config.OIDC_ISSUER)
    .setAudience(overrides.audience || config.OIDC_CLIENT_ID)
    .setSubject(overrides.subject || 'campus-subject')
    .setIssuedAt(now - 1)
    .setExpirationTime(overrides.expiration || now + 300)
    .sign(privateKey);
}

test('ID token verification rejects bad signature, issuer, audience, expiry, and nonce', async () => {
  const signing = await generateKeyPair('RS256');
  const other = await generateKeyPair('RS256');

  const valid = await signIdToken(signing.privateKey);
  const verified = await verifyCampusIdToken(valid, signing.publicKey, config, 'nonce-1');
  assert.equal(verified.sub, 'campus-subject');

  await assert.rejects(
    verifyCampusIdToken(valid, other.publicKey, config, 'nonce-1')
  );
  await assert.rejects(
    verifyCampusIdToken(await signIdToken(signing.privateKey, { issuer: 'https://attacker.test' }), signing.publicKey, config, 'nonce-1')
  );
  await assert.rejects(
    verifyCampusIdToken(await signIdToken(signing.privateKey, { audience: 'another-client' }), signing.publicKey, config, 'nonce-1')
  );
  await assert.rejects(
    verifyCampusIdToken(await signIdToken(signing.privateKey, { expiration: Math.floor(Date.now() / 1000) - 5 }), signing.publicKey, config, 'nonce-1')
  );
  await assert.rejects(verifyCampusIdToken(valid, signing.publicKey, config, 'different-nonce'));
});

test('Campus role mapping requires a local role match and never elevates unapproved roles', async () => {
  const pool = createPool();
  const student = await getLinkedCampusUser(pool, config.OIDC_ISSUER, 'sub-1', ['ESTUDIANTE', 'G06_ADMIN']);
  assert.equal(student.rol, 'ESTUDIANTE');
  const director = await getLinkedCampusUser(
    createPool({ ...usuario, rol: 'DIRECTOR' }),
    config.OIDC_ISSUER,
    'director-sub',
    ['DIRECTOR_ESCUELA']
  );
  assert.equal(director.rol, 'DIRECTOR');
  const docente = await getLinkedCampusUser(
    createPool({ ...usuario, rol: 'DOCENTE_ASESOR' }),
    config.OIDC_ISSUER,
    'docente-sub',
    ['DOCENTE']
  );
  assert.equal(docente.rol, 'DOCENTE_ASESOR');
  await assert.rejects(
    getLinkedCampusUser(pool, config.OIDC_ISSUER, 'student-sub', ['DOCENTE']),
    (err) => err instanceof AppError && err.errorCode === 'ERR_ROL_NO_HABILITADO'
  );
  await assert.rejects(
    getLinkedCampusUser(pool, config.OIDC_ISSUER, 'sub-1', ['G06_ADMIN']),
    (err) => err instanceof AppError && err.status === 403
  );
  await assert.rejects(
    getLinkedCampusUser(pool, config.OIDC_ISSUER, 'sub-1', ['DOCENTE']),
    (err) => err instanceof AppError && err.status === 403
  );
  await assert.rejects(
    getLinkedCampusUser(createPool(null), config.OIDC_ISSUER, 'unlinked-sub', ['ESTUDIANTE']),
    (err) => err instanceof AppError && err.status === 403
  );
  await assert.rejects(
    getLinkedCampusUser(createPool({ ...usuario, activo: false }), config.OIDC_ISSUER, 'inactive-sub', ['ESTUDIANTE']),
    (err) => err instanceof AppError && err.status === 403
  );
});

test('email can be used when email_verified is omitted, but explicit false or conflicting emails are rejected', () => {
  assert.equal(
    getVerifiedCampusEmail(
      { email: 'CS23027@ues.edu.sv' },
      { email: 'cs23027@ues.edu.sv' }
    ),
    'cs23027@ues.edu.sv'
  );
  assert.equal(
    getVerifiedCampusEmail(
      { email: 'CS23027@ues.edu.sv', email_verified: false },
      { email: 'CS23027@ues.edu.sv', email_verified: true }
    ),
    null
  );
  assert.equal(
    getVerifiedCampusEmail(
      { email: 'other@ues.edu.sv', email_verified: true },
      { email: 'CS23027@ues.edu.sv', email_verified: true }
    ),
    null
  );
  assert.equal(getVerifiedCampusEmail({}, { email: 'CS23027@ues.edu.sv' }), 'CS23027@ues.edu.sv');
});

test('identity extraction supports email aliases, UES local parts, carnet and formatted sub', () => {
  assert.deepEqual(
    getCampusIdentityValues(
      { sub: 'DOC001', email: 'CS23027@UES.EDU.SV', preferred_username: 'cs23027@ues.edu.sv' },
      { sub: 'DOC001', upn: 'CS23027@ues.edu.sv', carnet: 'DOC001' }
    ).sort(),
    ['cs23027', 'cs23027@ues.edu.sv', 'doc001']
  );
  assert.deepEqual(
    getCampusIdentityValues(
      { sub: 'subject-uuid', email: 'CS23027@ues.edu.sv', email_verified: false },
      { sub: 'subject-uuid', preferred_username: 'CS23027@ues.edu.sv' }
    ),
    []
  );
  assert.deepEqual(
    getCampusIdentityValues(
      { sub: 'MO23015@ues.edu.sv' },
      { sub: 'MO23015@ues.edu.sv' }
    ).sort(),
    ['mo23015', 'mo23015@ues.edu.sv']
  );
});

test('an unlinked account is auto-linked through the role-scoped identity database function', async () => {
  let linked = false;
  const docente = { ...usuario, id: 4, rol: 'DOCENTE_ASESOR' };
  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM campus_identity_links l')) {
        return { rows: linked ? [docente] : [] };
      }
      if (sql.includes('link_campus_identity_by_claims')) {
        linked = true;
        return { rows: [{ usuario_id: 4 }] };
      }
      throw new Error('Unexpected database query in auto-link test.');
    }
  };

  const result = await getLinkedCampusUser(
    pool,
    config.OIDC_ISSUER,
    'verified-docente-sub',
    ['DOCENTE'],
    ['cs23027@ues.edu.sv', 'cs23027']
  );
  assert.equal(result.id, 4);
  assert.equal(calls.filter((call) => call.sql.includes('link_campus_identity_by_claims')).length, 1);
  assert.deepEqual(
    calls.find((call) => call.sql.includes('link_campus_identity_by_claims')).params,
    [config.OIDC_ISSUER, 'verified-docente-sub', ['cs23027@ues.edu.sv', 'cs23027'], ['DOCENTE_ASESOR']]
  );
});

test('role claims are taken from verified ID token or matching UserInfo only', () => {
  assert.deepEqual(
    getVerifiedCampusRoles(
      { roles: ['ESTUDIANTE', 'G06_ADMIN'] },
      { sub: 'sub-1', roles: ['ESTUDIANTE'] }
    ),
    ['ESTUDIANTE']
  );
  assert.deepEqual(
    getVerifiedCampusRoles({}, { sub: 'sub-1', roles: ['DIRECTOR_ESCUELA'] }),
    ['DIRECTOR_ESCUELA']
  );
  assert.throws(() => getVerifiedCampusRoles({}, { sub: 'sub-1', roles: 'DOCENTE' }));
});

test('callback transaction is one-use and rejects state mismatch and duplicate parameters', async () => {
  const redis = new MemoryRedis();
  const sessionId = 'a'.repeat(43);
  redis.values.set(`oidc:transaccion:${sessionId}`, JSON.stringify({
    state: 'state-1',
    nonce: 'nonce-1',
    codeVerifier: 'verifier'
  }));

  const attempts = await Promise.allSettled([
    consumeTransactionOnce(redis, sessionId),
    consumeTransactionOnce(redis, sessionId)
  ]);
  assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  assert.equal(attempts.filter((attempt) => attempt.status === 'rejected' && attempt.reason.status === 401).length, 1);
  await assert.rejects(consumeTransactionOnce(redis, sessionId), (err) => err.status === 401);
  assert.doesNotThrow(() => parseCallbackQuery('/callback?code=code-1&state=state-1', 'state-1'));
  assert.throws(() => parseCallbackQuery('/callback?code=code-1&state=wrong', 'state-1'), { status: 401 });
  assert.throws(() => parseCallbackQuery('/callback?code=one&code=two&state=state-1', 'state-1'), { status: 401 });
});

test('login start rejects a browser hostname different from the OIDC callback hostname', async () => {
  const redis = new MemoryRedis();
  const service = createSesionService(config, createPool(), redis);

  await assert.rejects(
    service.iniciarSesionCampus('seminario.campus.dpdns.org'),
    (err) => err instanceof AppError &&
      err.status === 400 &&
      err.errorCode === 'ERR_CALLBACK_HOST_NO_COINCIDE'
  );
  assert.equal(redis.values.size, 0);
});

test('valid synthetic callback rotates to a Redis session and replay creates no second session', async () => {
  const signing = await generateKeyPair('RS256');
  const idToken = await signIdToken(signing.privateKey);
  const redis = new MemoryRedis();
  const sessionId = 'b'.repeat(43);
  redis.values.set(`oidc:transaccion:${sessionId}`, JSON.stringify({
    state: 'state-1',
    nonce: 'nonce-1',
    codeVerifier: 'verifier'
  }));
  const client = {
    async authorizationCodeGrant(_oidc, callbackUrl, checks) {
      assert.equal(callbackUrl.searchParams.get('code'), 'auth-code');
      assert.equal(checks.expectedState, 'state-1');
      assert.equal(checks.expectedNonce, 'nonce-1');
      assert.equal(checks.pkceCodeVerifier, 'verifier');
      return { id_token: idToken, access_token: 'synthetic-access-token' };
    },
    async fetchUserInfo(_oidc, accessToken, expectedSubject) {
      assert.equal(accessToken, 'synthetic-access-token');
      return { sub: expectedSubject };
    }
  };
  const service = createSesionService(config, createPool(), redis, {
    client,
    configuration: {},
    jwks: signing.publicKey
  });
  const callback = {
    sessionId,
    callbackQuery: '/api/v1/sesion/callback?code=auth-code&state=state-1'
  };

  const result = await service.completarInicioCampus(callback);
  assert.notEqual(result.sessionId, sessionId);
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'access_token'), false);
  assert.equal(redis.values.has(`app:sesion:${result.sessionId}`), true);
  const sessionCount = [...redis.values.keys()].filter((key) => key.startsWith('app:sesion:')).length;
  await assert.rejects(service.completarInicioCampus(callback), (err) => err.status === 401);
  assert.equal([...redis.values.keys()].filter((key) => key.startsWith('app:sesion:')).length, sessionCount);
});

test('invalid signature and unlinked identities do not create application sessions', async () => {
  const signing = await generateKeyPair('RS256');
  const wrongSigning = await generateKeyPair('RS256');

  for (const [privateKey, account] of [[wrongSigning.privateKey, usuario], [signing.privateKey, null]]) {
    const redis = new MemoryRedis();
    const sessionId = 'c'.repeat(43);
    redis.values.set(`oidc:transaccion:${sessionId}`, JSON.stringify({
      state: 'state-1',
      nonce: 'nonce-1',
      codeVerifier: 'verifier'
    }));
    const client = {
      async authorizationCodeGrant() {
        return {
          id_token: await signIdToken(privateKey),
          access_token: 'synthetic-access-token'
        };
      },
      async fetchUserInfo(_oidc, _accessToken, subject) {
        return { sub: subject };
      }
    };
    const service = createSesionService(config, createPool(account), redis, {
      client,
      configuration: {},
      jwks: signing.publicKey
    });

    await assert.rejects(
      service.completarInicioCampus({
        sessionId,
        callbackQuery: '/api/v1/sesion/callback?code=auth-code&state=state-1'
      })
    );
    assert.equal([...redis.values.keys()].some((key) => key.startsWith('app:sesion:')), false);
  }
});

test('callback state mismatch and UserInfo subject mismatch do not create sessions', async () => {
  const signing = await generateKeyPair('RS256');
  for (const mismatch of ['state', 'userinfo']) {
    const redis = new MemoryRedis();
    const sessionId = 'e'.repeat(43);
    redis.values.set(`oidc:transaccion:${sessionId}`, JSON.stringify({
      state: 'state-1',
      nonce: 'nonce-1',
      codeVerifier: 'verifier'
    }));
    const client = {
      async authorizationCodeGrant() {
        return { id_token: await signIdToken(signing.privateKey), access_token: 'synthetic-access-token' };
      },
      async fetchUserInfo(_oidc, _accessToken, subject) {
        return { sub: mismatch === 'userinfo' ? 'different-subject' : subject };
      }
    };
    const service = createSesionService(config, createPool(), redis, {
      client,
      configuration: {},
      jwks: signing.publicKey
    });

    await assert.rejects(
      service.completarInicioCampus({
        sessionId,
        callbackQuery: `/api/v1/sesion/callback?code=auth-code&state=${mismatch === 'state' ? 'wrong' : 'state-1'}`
      })
    );
    assert.equal([...redis.values.keys()].some((key) => key.startsWith('app:sesion:')), false);
  }
});

test('the same opaque session authorizes across nodes and write requests require CSRF', async () => {
  const redis = new MemoryRedis();
  const sessionId = 'd'.repeat(43);
  redis.values.set(`app:sesion:${sessionId}`, JSON.stringify({
    issuer: config.OIDC_ISSUER,
    subject: 'campus-subject',
    roles: ['ESTUDIANTE'],
    csrfToken: 'csrf-token'
  }));
  const pool = createPool();
  const authA = createAuthMiddleware({ ...config, NODE_ID: 'nodo-a' }, pool, redis);
  const authB = createAuthMiddleware({ ...config, NODE_ID: 'nodo-b' }, pool, redis);
  const req = { headers: { cookie: `__Host-proceso-grado.sid=${sessionId}` }, method: 'GET' };

  assert.equal((await authA.getCurrentSession(req)).usuario.rol, 'ESTUDIANTE');
  assert.equal((await authB.getCurrentSession(req)).usuario.id, usuario.id);

  const writeReq = { ...req, method: 'POST' };
  const withoutCsrf = await new Promise((resolve) => authA.requireAuth(writeReq, {}, resolve));
  assert.equal(withoutCsrf.status, 403);
  const csrfReq = {
    ...writeReq,
    headers: { ...writeReq.headers, 'x-csrf-token': 'csrf-token' }
  };
  const withCsrf = await new Promise((resolve) => authA.requireAuth(
    csrfReq,
    {},
    (err) => {
      if (err) return resolve(err);
      authA.requireRoles('ADMINISTRADOR')(csrfReq, {}, resolve);
    }
  ));
  assert.equal(withCsrf.status, 403);
});
