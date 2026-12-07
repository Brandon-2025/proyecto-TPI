const { createRemoteJWKSet, jwtVerify } = require('jose');
const { AppError } = require('../utils/errors');

let jwksResolver;

function getJwks(config) {
  if (!jwksResolver) {
    jwksResolver = createRemoteJWKSet(new URL(config.IDP_JWKS_URL));
  }
  return jwksResolver;
}

function createAuthMiddleware(config, pool, redis) {
  const jwks = getJwks(config);

  async function requireAuth(req, _res, next) {
    try {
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
        const code = jwtErr.code === 'ERR_JWT_EXPIRED' ? 'ERR_TOKEN_EXPIRADO' : 'ERR_TOKEN_INVALIDO';
        throw new AppError(401, code, 'La sesión institucional es inválida o ha expirado.');
      }

      if (!payload.jti) {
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

      // Token M2M (client_credentials) para INT-05
      if (payload.client_id && !payload.sub) {
        req.auth = {
          tipo: 'M2M',
          jti: payload.jti,
          exp: payload.exp,
          scope: payload.scope || '',
          clientId: payload.client_id
        };
        return next();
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

  return { requireAuth, requireRoles };
}

module.exports = { createAuthMiddleware };
