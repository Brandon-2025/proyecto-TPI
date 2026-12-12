const fs = require('node:fs');
const crypto = require('node:crypto');
const { createRemoteJWKSet, jwtVerify } = require('jose');
const { registrarBitacora } = require('../db/pool');
const { AppError } = require('../utils/errors');
const { getLinkedCampusUser } = require('../utils/campusIdentity');

const TRANSACTION_TTL_SECONDS = 300;

function constantTimeEqual(left, right) {
  const leftBuffer = Buffer.from(left || '');
  const rightBuffer = Buffer.from(right || '');
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

async function consumeTransactionOnce(redis, sessionId) {
  if (!sessionId || !/^[A-Za-z0-9_-]{43}$/.test(sessionId)) {
    throw new AppError(401, 'ERR_CALLBACK_INVALIDO', 'La respuesta de autenticación no es válida o ya fue utilizada.');
  }

  try {
    const raw = await redis.eval(
      "local value = redis.call('GET', KEYS[1]); if value then redis.call('DEL', KEYS[1]); end; return value",
      1,
      `oidc:transaccion:${sessionId}`
    );
    if (!raw) {
      throw new AppError(401, 'ERR_CALLBACK_INVALIDO', 'La respuesta de autenticación no es válida o ya fue utilizada.');
    }
    return JSON.parse(raw);
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof SyntaxError) {
      throw new AppError(401, 'ERR_CALLBACK_INVALIDO', 'La respuesta de autenticación no es válida o ya fue utilizada.');
    }
    throw new AppError(503, 'ERR_SESIONES_NO_DISPONIBLE', 'No fue posible consultar la transacción de autenticación.');
  }
}

function parseCallbackQuery(callbackQuery, expectedState) {
  const queryString = String(callbackQuery || '').split('?')[1] || '';
  const query = new URLSearchParams(queryString);
  if (
    query.getAll('state').length !== 1 ||
    query.getAll('code').length !== 1 ||
    !query.get('code') ||
    query.has('error') ||
    !constantTimeEqual(query.get('state'), expectedState)
  ) {
    throw new AppError(401, 'ERR_CALLBACK_INVALIDO', 'La respuesta de autenticación no es válida o ya fue utilizada.');
  }
  return { queryString, query };
}

async function verifyCampusIdToken(token, jwks, config, expectedNonce) {
  const verified = await jwtVerify(token, jwks, {
    issuer: config.OIDC_ISSUER,
    audience: config.OIDC_CLIENT_ID,
    algorithms: ['RS256'],
    requiredClaims: ['sub', 'iss', 'aud', 'exp', 'iat', 'nonce']
  });
  const claims = verified.payload;
  if (
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    typeof claims.nonce !== 'string' ||
    !constantTimeEqual(claims.nonce, expectedNonce) ||
    (Array.isArray(claims.aud) &&
      claims.aud.length > 1 &&
      claims.azp !== config.OIDC_CLIENT_ID) ||
    (claims.azp && claims.azp !== config.OIDC_CLIENT_ID)
  ) {
    throw new Error('Los claims del ID token no son válidos.');
  }
  return claims;
}

function getVerifiedCampusRoles(idTokenClaims, userInfo) {
  const tokenHasRoles = Object.prototype.hasOwnProperty.call(idTokenClaims, 'roles');
  const userInfoHasRoles = Object.prototype.hasOwnProperty.call(userInfo, 'roles');
  const readRoles = (claims) => {
    if (!Array.isArray(claims) || claims.length > 20 || claims.some((role) => typeof role !== 'string')) {
      throw new Error('El claim roles de Campus tiene un formato no válido.');
    }
    return claims;
  };

  const tokenRoles = tokenHasRoles ? readRoles(idTokenClaims.roles) : null;
  const userInfoRoles = userInfoHasRoles ? readRoles(userInfo.roles) : null;
  if (tokenRoles && userInfoRoles) {
    const userInfoRoleSet = new Set(userInfoRoles);
    return tokenRoles.filter((role) => userInfoRoleSet.has(role));
  }
  return tokenRoles || userInfoRoles || [];
}

function getVerifiedCampusEmail(idTokenClaims, userInfo) {
  if (idTokenClaims.email_verified === false || userInfo.email_verified === false) return null;
  const tokenEmail = idTokenClaims.email_verified === false ? null : idTokenClaims.email;
  const userInfoEmail = userInfo.email_verified === false ? null : userInfo.email;
  const emails = [tokenEmail, userInfoEmail].filter((email) =>
    typeof email === 'string' && email.trim()
  );
  if (emails.length === 0) return null;

  const normalizedEmails = new Set(emails.map((email) => email.trim().toLowerCase()));
  if (normalizedEmails.size !== 1) return null;

  return (userInfoEmail || tokenEmail).trim();
}

function getCampusIdentityValues(idTokenClaims, userInfo) {
  const identityValues = new Set();
  const allowEmailAliases = idTokenClaims.email_verified !== false &&
    userInfo.email_verified !== false;
  const isCampusEmail = (value) => /^[^@\s]+@ues\.edu\.sv$/i.test(value);
  const isInstitutionalCode = (value) => /^[a-z]{2,4}\d{2,8}$/i.test(value);
  const addIdentity = (value, allowEmail = allowEmailAliases) => {
    if (typeof value !== 'string') return;
    const normalized = value.trim().toLowerCase();
    if (!normalized || normalized.length > 255) return;
    if (isCampusEmail(normalized)) {
      if (!allowEmail) return;
      identityValues.add(normalized);
      identityValues.add(normalized.split('@')[0]);
    } else if (isInstitutionalCode(normalized)) {
      identityValues.add(normalized);
    }
  };

  for (const claims of [idTokenClaims, userInfo]) {
    addIdentity(claims.email);
    addIdentity(claims.preferred_username);
    addIdentity(claims.upn);
    addIdentity(claims.carnet);
    addIdentity(claims.identificador_institucional);
  }
  addIdentity(idTokenClaims.sub);

  return [...identityValues];
}

function isTemporaryOidcError(err) {
  return err?.name === 'TypeError' ||
    err?.cause?.code === 'ECONNRESET' ||
    err?.cause?.code === 'ETIMEDOUT' ||
    err?.response?.status >= 500 ||
    err?.status >= 500;
}

function createSesionService(config, pool, redis, oidcOverride = null) {
  let oidcConfigurationPromise;
  let campusJwks;

  async function getOidcConfiguration() {
    if (!oidcConfigurationPromise) {
      const discoveryPromise = (async () => {
        if (oidcOverride) {
          campusJwks = oidcOverride.jwks;
          return { client: oidcOverride.client, oidc: oidcOverride.configuration };
        }

        const clientSecret = fs.readFileSync(config.OIDC_CLIENT_SECRET_FILE, 'utf8').trim();
        if (!clientSecret) {
          throw new Error('El archivo del secreto OIDC está vacío.');
        }

        const client = await import('openid-client');
        const oidc = await client.discovery(
          new URL(config.OIDC_ISSUER),
          config.OIDC_CLIENT_ID,
          clientSecret,
          client.ClientSecretBasic(clientSecret),
          { execute: [client.enableNonRepudiationChecks] }
        );
        const metadata = oidc.serverMetadata();
        if (
          metadata.issuer !== config.OIDC_ISSUER ||
          !metadata.jwks_uri ||
          !metadata.authorization_endpoint ||
          !metadata.token_endpoint ||
          !metadata.userinfo_endpoint ||
          [
            metadata.authorization_endpoint,
            metadata.token_endpoint,
            metadata.userinfo_endpoint,
            metadata.jwks_uri
          ].some((endpoint) => !endpoint.startsWith('https://')) ||
          (metadata.token_endpoint_auth_methods_supported &&
            !metadata.token_endpoint_auth_methods_supported.includes(config.OIDC_TOKEN_ENDPOINT_AUTH_METHOD)) ||
          (metadata.id_token_signing_alg_values_supported &&
            !metadata.id_token_signing_alg_values_supported.includes('RS256'))
        ) {
          throw new Error('Los metadatos OIDC no cumplen la configuración esperada.');
        }

        campusJwks = createRemoteJWKSet(new URL(metadata.jwks_uri));
        return { client, oidc };
      })();
      oidcConfigurationPromise = discoveryPromise.catch((err) => {
        oidcConfigurationPromise = null;
        throw err;
      });
    }
    return oidcConfigurationPromise;
  }

  async function iniciarSesionCampus(requestHostname) {
    const callbackHostname = new URL(config.OIDC_REDIRECT_URI).hostname;
    if (
      typeof requestHostname !== 'string' ||
      callbackHostname.toLowerCase() !== requestHostname.toLowerCase()
    ) {
      throw new AppError(
        400,
        'ERR_CALLBACK_HOST_NO_COINCIDE',
        'Abre la aplicación usando el mismo dominio configurado en el callback OIDC.'
      );
    }

    let client;
    let oidc;
    try {
      ({ client, oidc } = await getOidcConfiguration());
    } catch (_err) {
      throw new AppError(503, 'ERR_CAMPUS_NO_DISPONIBLE', 'No fue posible preparar el inicio de sesión con Campus.');
    }

    const sessionId = crypto.randomBytes(32).toString('base64url');
    const state = client.randomState();
    const nonce = client.randomNonce();
    const codeVerifier = client.randomPKCECodeVerifier();
    const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
    const transaction = JSON.stringify({ state, nonce, codeVerifier });

    try {
      const saved = await redis.set(`oidc:transaccion:${sessionId}`, transaction, 'EX', TRANSACTION_TTL_SECONDS, 'NX');
      if (saved !== 'OK') {
        throw new Error('No se pudo reservar el identificador de sesión temporal.');
      }
    } catch (_err) {
      throw new AppError(503, 'ERR_SESIONES_NO_DISPONIBLE', 'No fue posible guardar la transacción de inicio de sesión.');
    }

    const authorizationUrl = client.buildAuthorizationUrl(oidc, {
      redirect_uri: config.OIDC_REDIRECT_URI,
      response_type: 'code',
      scope: config.OIDC_SCOPE,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      nonce
    });

    return { sessionId, authorizationUrl: authorizationUrl.href };
  }

  async function completarInicioCampus({ sessionId, callbackQuery }) {
    const transaction = await consumeTransactionOnce(redis, sessionId);
    if (!transaction.state || !transaction.nonce || !transaction.codeVerifier) {
      throw new AppError(401, 'ERR_CALLBACK_INVALIDO', 'La respuesta de autenticación no es válida o ya fue utilizada.');
    }

    const { queryString } = parseCallbackQuery(callbackQuery, transaction.state);

    let client;
    let oidc;
    try {
      ({ client, oidc } = await getOidcConfiguration());
    } catch (_err) {
      throw new AppError(503, 'ERR_CAMPUS_NO_DISPONIBLE', 'Campus no está disponible temporalmente.');
    }

    const callbackUrl = new URL(config.OIDC_REDIRECT_URI);
    callbackUrl.search = queryString;

    let claims;
    let userInfo;
    let roles;
    let identityValues;
    try {
      const tokens = await client.authorizationCodeGrant(oidc, callbackUrl, {
        pkceCodeVerifier: transaction.codeVerifier,
        expectedState: transaction.state,
        expectedNonce: transaction.nonce,
        idTokenExpected: true
      });
      if (typeof tokens.id_token !== 'string' || typeof tokens.access_token !== 'string') {
        throw new Error('La respuesta del endpoint de tokens está incompleta.');
      }

      claims = await verifyCampusIdToken(tokens.id_token, campusJwks, config, transaction.nonce);

      userInfo = await client.fetchUserInfo(oidc, tokens.access_token, claims.sub);
      if (!userInfo || userInfo.sub !== claims.sub) {
        throw new Error('El subject de UserInfo no coincide.');
      }
      roles = getVerifiedCampusRoles(claims, userInfo);
      identityValues = getCampusIdentityValues(claims, userInfo);
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (isTemporaryOidcError(err)) {
        throw new AppError(503, 'ERR_CAMPUS_NO_DISPONIBLE', 'Campus no está disponible temporalmente.');
      }
      throw new AppError(401, 'ERR_CALLBACK_INVALIDO', 'No se pudo validar la respuesta de autenticación de Campus.');
    }

    const usuario = await getLinkedCampusUser(
      pool,
      config.OIDC_ISSUER,
      claims.sub,
      roles,
      identityValues
    );
    const csrfToken = crypto.randomBytes(32).toString('base64url');
    const newSessionId = crypto.randomBytes(32).toString('base64url');
    const sessionKey = `app:sesion:${newSessionId}`;
    const session = JSON.stringify({
      issuer: config.OIDC_ISSUER,
      subject: claims.sub,
      roles,
      csrfToken
    });

    try {
      const saved = await redis.set(sessionKey, session, 'EX', config.OIDC_SESSION_TTL_SECONDS, 'NX');
      if (saved !== 'OK') {
        throw new Error('No se pudo reservar la sesión local.');
      }
    } catch (_err) {
      throw new AppError(503, 'ERR_SESIONES_NO_DISPONIBLE', 'No fue posible guardar la sesión en el almacén compartido.');
    }

    try {
      await registrarBitacora(pool, {
        usuarioId: usuario.id,
        evento: 'INICIO_SESION_CAMPUS',
        entidad: 'usuarios',
        entidadId: usuario.id,
        detalle: { nodo: config.NODE_ID },
        ipOrigen: null
      });
    } catch (err) {
      try {
        await redis.del(sessionKey);
      } catch (_cleanupError) {
        throw new AppError(503, 'ERR_SESIONES_NO_DISPONIBLE', 'No fue posible completar la sesión de forma segura.');
      }
      throw err;
    }

    return {
      sessionId: newSessionId,
      sessionMaxAge: config.OIDC_SESSION_TTL_SECONDS * 1000
    };
  }

  async function sincronizarSesion(auth, ipOrigen) {
    await registrarBitacora(pool, {
      usuarioId: auth.usuario.id,
      evento: 'SESION_SINCRONIZADA',
      entidad: 'usuarios',
      entidadId: auth.usuario.id,
      detalle: { nodo: config.NODE_ID },
      ipOrigen
    });

    return {
      usuario: auth.usuario,
      nodo: config.NODE_ID,
      modoOperacion: config.APP_ENV_MODE
    };
  }

  async function cerrarSesion(auth, ipOrigen) {
    if (auth.sessionId) {
      try {
        await redis.del(`app:sesion:${auth.sessionId}`);
      } catch (_err) {
        throw new AppError(503, 'ERR_SESIONES_NO_DISPONIBLE', 'No fue posible cerrar la sesión en el almacén compartido.');
      }
      await registrarBitacora(pool, {
        usuarioId: auth.usuario.id,
        evento: 'CIERRE_SESION_CAMPUS',
        entidad: 'usuarios',
        entidadId: auth.usuario.id,
        detalle: { nodo: config.NODE_ID },
        ipOrigen
      });
      return { mensaje: 'Sesión cerrada en todos los nodos.' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const ttlRestante = Math.max(1, (auth.exp || nowSec + 900) - nowSec);
    try {
      await redis.set(`revocado:${auth.jti}`, '1', 'EX', ttlRestante);
    } catch (_err) {
      throw new AppError(503, 'ERR_SESIONES_NO_DISPONIBLE', 'No fue posible revocar la sesión en el almacén compartido.');
    }

    await registrarBitacora(pool, {
      usuarioId: auth.usuario.id,
      evento: 'CIERRE_SESION',
      entidad: 'usuarios',
      entidadId: auth.usuario.id,
      detalle: { jti: auth.jti, ttlRestante, nodo: config.NODE_ID },
      ipOrigen
    });

    return { mensaje: 'Sesión cerrada y revocada en todos los nodos.' };
  }

  return { iniciarSesionCampus, completarInicioCampus, sincronizarSesion, cerrarSesion };
}

module.exports = {
  createSesionService,
  TRANSACTION_TTL_SECONDS,
  consumeTransactionOnce,
  parseCallbackQuery,
  verifyCampusIdToken,
  getVerifiedCampusRoles,
  getVerifiedCampusEmail,
  getCampusIdentityValues
};
