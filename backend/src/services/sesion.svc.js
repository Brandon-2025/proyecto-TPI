const axios = require('axios');
const { AppError } = require('../utils/errors');
const { registrarBitacora } = require('../db/pool');

function createSesionService(config, pool, redis) {
  // Login directo mediante IdP (facilitador para SPA + sincronización de sesión)
  async function iniciarSesion({ identificador, password, ipOrigen }) {
    if (!identificador || !password) {
      throw new AppError(400, 'ERR_DATOS_INCOMPLETOS', 'Debe ingresar su identificador institucional y contraseña.');
    }

    let tokenData;
    try {
      const resp = await axios.post(
        `${config.IDP_ISSUER_URL}/token`,
        {
          grant_type: 'password',
          identificador: identificador.trim().toUpperCase(),
          password
        },
        { timeout: config.EXTERNAL_TIMEOUT_MS }
      );
      tokenData = resp.data;
    } catch (err) {
      if (err.response && err.response.status === 401) {
        throw new AppError(401, 'ERR_CREDENCIALES_INVALIDAS', 'Identificador institucional o contraseña incorrectos.');
      }
      throw new AppError(503, 'ERR_IDP_NO_DISPONIBLE', 'El Proveedor de Identidad institucional no responde.');
    }

    const { rows } = await pool.query(
      `SELECT u.id, u.sub_idp, u.identificador_institucional, u.nombre_completo,
              u.correo, u.rol, u.escuela_id, u.activo, e.codigo AS escuela_codigo, e.nombre AS escuela_nombre
       FROM usuarios u
       JOIN escuelas e ON e.id = u.escuela_id
       WHERE u.sub_idp = $1`,
      [tokenData.user.sub]
    );

    if (rows.length === 0 || !rows[0].activo) {
      throw new AppError(403, 'ERR_USUARIO_NO_HABILITADO', 'El usuario no está habilitado en el sistema de Proceso de Grado.');
    }

    await registrarBitacora(pool, {
      usuarioId: rows[0].id,
      evento: 'INICIO_SESION',
      entidad: 'usuarios',
      entidadId: rows[0].id,
      detalle: { nodo: config.NODE_ID, modo: config.APP_ENV_MODE },
      ipOrigen
    });

    return {
      access_token: tokenData.access_token,
      token_type: 'Bearer',
      expires_in: tokenData.expires_in,
      usuario: rows[0]
    };
  }

  // POST /api/v1/sesion/sincronizar (contrato OpenAPI cuando el frontend ya posee el JWT)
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

  // POST /api/v1/sesion/cierre (revoca jti en Redis con TTL restante - PNF-06.4)
  async function cerrarSesion(auth, ipOrigen) {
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

  return { iniciarSesion, sincronizarSesion, cerrarSesion };
}

module.exports = { createSesionService };
