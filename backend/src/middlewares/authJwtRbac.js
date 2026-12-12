const { createRemoteJWKSet, jwtVerify } = require('jose');
const crypto = require('node:crypto');
const { AppError } = require('../utils/errors');
const { getLinkedCampusUser } = require('../utils/campusIdentity');

const jwksResolvers = new Map();
const SESSION_COOKIE_NAME = '__Host-proceso-grado.sid';
const G08_M2M_CLIENT_ID = 'grupo-08-proceso-grado';
const G08_TESIS_PATH = /^\/api\/v1\/docentes\/[^/]+\/tesis$/;
const JWT_CLAIMS_FOR_DIAGNOSTICS = new Set(['iss', 'aud', 'exp', 'nbf', 'iat', 'jti', 'client_id', 'scope', 'sub', 'role', 'roles']);

function getJwtFailureReason(error) {
  switch (error?.code) {
    case 'ERR_JWT_EXPIRED':
      return 'token_expired';
    case 'ERR_JWT_CLAIM_VALIDATION_FAILED':
      if (error.claim === 'iss') return 'issuer_mismatch';
      if (error.claim === 'aud') return 'audience_mismatch';
      if (error.claim === 'exp') return 'expiration_invalid';
      if (error.claim === 'nbf') return 'token_not_yet_valid';
      return 'claim_validation_failed';
    case 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED':
      return 'signature_invalid';
    case 'ERR_JWKS_NO_MATCHING_KEY':
      return 'signing_key_not_found';
    case 'ERR_JWKS_MULTIPLE_MATCHING_KEYS':
      return 'signing_key_ambiguous';
    case 'ERR_JWKS_TIMEOUT':
      return 'jwks_timeout';
    case 'ERR_JWKS_INVALID':
      return 'jwks_invalid';
    case 'ERR_JOSE_ALG_NOT_ALLOWED':
      return 'algorithm_not_allowed';
    case 'ERR_JWT_INVALID':
    case 'ERR_JWS_INVALID':
      return 'malformed_token';
    default:
      return 'jwt_verification_failed';
  }
}

function logJwtRejection(req, config, error, details = {}) {
  const cause = error?.cause;
  const claim = details.claim || error?.claim || cause?.claim;
  const route = typeof req.route?.path === 'string' &&
    ['/docentes/:identificador/tesis', '/procesos-grado/estudiantes/:carnet'].includes(req.route.path)
    ? req.route.path
    : 'other';
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(error.code)
    ? error.code
    : 'ERR_JWT_VALIDATION_FAILED';
  const name = typeof error?.name === 'string' && /^[A-Za-z0-9]{1,80}$/.test(error.name)
    ? error.name
    : 'Error';
  const diagnostic = {
    event: 'AUTH_JWT_REJECTED',
    node: config.NODE_ID || 'unknown',
    method: req.method,
    route,
    name,
    code,
    reason: details.reason || getJwtFailureReason(error)
  };
  if (typeof claim === 'string' && JWT_CLAIMS_FOR_DIAGNOSTICS.has(claim)) {
    diagnostic.claim = claim;
  }
  const causeCode = typeof cause?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(cause.code)
    ? cause.code
    : null;
  if (causeCode) diagnostic.causeCode = causeCode;

  console.warn(`[AUTH_JWT_REJECTED] ${JSON.stringify(diagnostic)}`);
}

function getSessionId(req) {
  const cookieHeader = req.headers.cookie || '';
  const cookie = cookieHeader.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`));
  const value = cookie && cookie.slice(SESSION_COOKIE_NAME.length + 1);
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

function matchesCsrfToken(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false;
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && crypto.timingSafeEqual(actualBytes, expectedBytes);
}

function getJwks(config) {
  if (!jwksResolvers.has(config.IDP_JWKS_URL)) {
    jwksResolvers.set(config.IDP_JWKS_URL, createRemoteJWKSet(new URL(config.IDP_JWKS_URL)));
  }
  return jwksResolvers.get(config.IDP_JWKS_URL);
}

function createAuthMiddleware(config, pool, redis) {
  const jwks = getJwks(config);

  async function restrictG08Client(req, _res, next) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return next();

    let payload;
    try {
      const verified = await jwtVerify(authHeader.slice(7).trim(), jwks, {
        issuer: config.IDP_ISSUER_URL,
        audience: config.IDP_AUDIENCE,
        algorithms: ['RS256']
      });
      payload = verified.payload;
    } catch (_err) {
      return next();
    }

    if (payload.client_id !== G08_M2M_CLIENT_ID) return next();

    let pathname;
    try {
      pathname = new URL(req.originalUrl, 'http://localhost').pathname;
    } catch (_err) {
      pathname = '';
    }

    if (req.method !== 'GET' || !G08_TESIS_PATH.test(pathname)) {
      return next(new AppError(
        403,
        'ERR_SCOPE_INSUFICIENTE',
        'El cliente Grupo 08 solo está autorizado para consultar tesis de docentes.'
      ));
    }
    return next();
  }

  async function loadCookieSession(sessionId) {
    if (!sessionId) return null;

    let raw;
    try {
      raw = await redis.get(`app:sesion:${sessionId}`);
    } catch (_redisErr) {
      throw new AppError(
        503,
        'ERR_SESIONES_NO_DISPONIBLE',
        'El almacén de sesiones no está disponible temporalmente. Intente más tarde.'
      );
    }
    if (!raw) return null;

    let session;
    try {
      session = JSON.parse(raw);
    } catch (_err) {
      await redis.del(`app:sesion:${sessionId}`);
      return null;
    }
    if (
      session.issuer !== config.OIDC_ISSUER ||
      typeof session.subject !== 'string' ||
      !Array.isArray(session.roles) ||
      typeof session.csrfToken !== 'string'
    ) {
      await redis.del(`app:sesion:${sessionId}`);
      return null;
    }

    let usuario;
    try {
      usuario = await getLinkedCampusUser(pool, session.issuer, session.subject, session.roles);
    } catch (err) {
      if (err instanceof AppError && err.status === 403) return null;
      throw err;
    }
    return {
      tipo: 'USUARIO',
      exp: null,
      sessionId,
      csrfToken: session.csrfToken,
      usuario
    };
  }

  async function getCurrentSession(req) {
    const auth = await loadCookieSession(getSessionId(req));
    return auth
      ? { usuario: auth.usuario, csrfToken: auth.csrfToken }
      : { usuario: null, csrfToken: null };
  }

  async function requireAuth(req, _res, next) {
    try {
      const sessionId = getSessionId(req);
      if (sessionId) {
        const sessionAuth = await loadCookieSession(sessionId);
        if (!sessionAuth) {
          throw new AppError(401, 'ERR_SESION_INVALIDA', 'La sesión local no existe o ya expiró.');
        }
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
          const csrfHeader = req.headers['x-csrf-token'];
          if (!matchesCsrfToken(csrfHeader, sessionAuth.csrfToken)) {
            throw new AppError(403, 'ERR_CSRF_INVALIDO', 'La solicitud no superó la validación CSRF.');
          }
        }
        req.auth = sessionAuth;
        return next();
      }

      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw new AppError(401, 'ERR_TOKEN_AUSENTE', 'Se requiere un token Bearer institucional.');
      }

      const token = authHeader.slice(7).trim();
      if (!token) {
        throw new AppError(401, 'ERR_TOKEN_AUSENTE', 'El token Bearer está vacío.');
      }

      let payload;
      try {
        const verified = await jwtVerify(token, jwks, {
          issuer: config.IDP_ISSUER_URL,
          audience: config.IDP_AUDIENCE,
          algorithms: ['RS256']
        });
        payload = verified.payload;
      } catch (jwtErr) {
        logJwtRejection(req, config, jwtErr);
        const code = jwtErr.code === 'ERR_JWT_EXPIRED' ? 'ERR_TOKEN_EXPIRADO' : 'ERR_TOKEN_INVALIDO';
        throw new AppError(401, code, 'La sesión institucional es inválida o ha expirado.');
      }

      if (typeof payload.jti !== 'string' || !payload.jti) {
        logJwtRejection(req, config, {
          name: 'M2MClaimValidationError',
          code: 'ERR_M2M_CLAIM_INVALID'
        }, { claim: 'jti', reason: 'missing_or_invalid' });
        throw new AppError(401, 'ERR_TOKEN_INVALIDO', 'El token no contiene identificador único (jti).');
      }

      // Verificación obligatoria contra lista negra Redis (EF-10: fail-closed -> 503)
      let revocado;
      try {
        revocado = await redis.exists(`revocado:${payload.jti}`);
      } catch (_redisErr) {
        throw new AppError(
          503,
          'ERR_SESIONES_NO_DISPONIBLE',
          'El almacén de sesiones no está disponible temporalmente. Intente más tarde.'
        );
      }

      if (revocado === 1) {
        throw new AppError(401, 'ERR_TOKEN_REVOCADO', 'La sesión fue cerrada explícitamente.');
      }

      // Service tokens are identified by their client-only form or service scope.
      const hasClientId = Object.prototype.hasOwnProperty.call(payload, 'client_id');
      const hasSubject = Object.prototype.hasOwnProperty.call(payload, 'sub');
      const hasServiceScope = typeof payload.scope === 'string' &&
        payload.scope.split(/\s+/).includes('proceso-grado:read');
      const configuredM2MClients = [
        ...(config.M2M_TESIS_CLIENT_IDS || []),
        ...(config.M2M_RESULTADOS_CLIENT_IDS || [])
      ];
      const isConfiguredM2MClient = configuredM2MClients.includes(payload.client_id);
      if (hasClientId && (!hasSubject || hasServiceScope || isConfiguredM2MClient)) {
        let invalidClaim = null;
        if (typeof payload.client_id !== 'string' || !payload.client_id) {
          invalidClaim = 'client_id';
        } else if (hasSubject) {
          invalidClaim = 'sub';
        } else if (!Number.isInteger(payload.exp)) {
          invalidClaim = 'exp';
        } else if (typeof payload.scope !== 'string') {
          invalidClaim = 'scope';
        } else if (Object.prototype.hasOwnProperty.call(payload, 'role')) {
          invalidClaim = 'role';
        } else if (Object.prototype.hasOwnProperty.call(payload, 'roles')) {
          invalidClaim = 'roles';
        }
        if (invalidClaim) {
          logJwtRejection(req, config, {
            name: 'M2MClaimValidationError',
            code: 'ERR_M2M_CLAIM_INVALID'
          }, { claim: invalidClaim, reason: 'missing_or_invalid' });
          throw new AppError(401, 'ERR_TOKEN_INVALIDO', 'El token de servicio contiene claims inválidos.');
        }
        req.auth = {
          tipo: 'M2M',
          jti: payload.jti,
          exp: payload.exp,
          scope: payload.scope,
          clientId: payload.client_id
        };
        return next();
      }

      if (typeof payload.sub !== 'string' || !payload.sub) {
        logJwtRejection(req, config, {
          name: 'JWTClaimValidationError',
          code: 'ERR_JWT_CLAIM_VALIDATION_FAILED'
        }, { claim: 'sub', reason: 'missing_or_invalid' });
        throw new AppError(401, 'ERR_TOKEN_INVALIDO', 'El token no contiene un sujeto válido.');
      }

      // Cargar perfil local autorizado desde PostgreSQL
      const { rows } = await pool.query(
        `SELECT u.id, u.sub_idp, u.identificador_institucional, u.nombre_completo,
                u.correo, u.rol, u.escuela_id, u.activo, e.codigo AS escuela_codigo, e.nombre AS escuela_nombre
         FROM usuarios u
         JOIN escuelas e ON e.id = u.escuela_id
         WHERE u.sub_idp = $1`,
        [payload.sub]
      );

      if (rows.length === 0 || !rows[0].activo) {
        throw new AppError(403, 'ERR_USUARIO_NO_HABILITADO', 'El usuario no está registrado o se encuentra inactivo.');
      }

      req.auth = {
        tipo: 'USUARIO',
        jti: payload.jti,
        exp: payload.exp,
        rawToken: token,
        usuario: rows[0]
      };
      return next();
    } catch (err) {
      return next(err);
    }
  }

  function requireRoles(...rolesPermitidos) {
    return (req, _res, next) => {
      if (!req.auth || req.auth.tipo !== 'USUARIO') {
        return next(new AppError(403, 'ERR_ROL_NO_AUTORIZADO', 'Acceso restringido a usuarios autenticados.'));
      }
      if (!rolesPermitidos.includes(req.auth.usuario.rol)) {
        return next(
          new AppError(
            403,
            'ERR_ROL_NO_AUTORIZADO',
            `El rol ${req.auth.usuario.rol} no tiene permisos para realizar esta acción.`
          )
        );
      }
      return next();
    };
  }

  return {
    requireAuth,
    requireRoles,
    restrictG08Client,
    getCurrentSession,
    getSessionId,
    sessionCookieName: SESSION_COOKIE_NAME
  };
}

module.exports = { createAuthMiddleware };
