const { Pool } = require('pg');

let pool;

function getPool(config) {
  if (!pool) {
    pool = new Pool({
      connectionString: config.DATABASE_URL,
      max: 15,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000
    });
  }
  return pool;
}

async function registrarBitacora(client, { usuarioId = null, evento, entidad = null, entidadId = null, detalle = {}, ipOrigen = null }) {
  await client.query(
    `INSERT INTO bitacora_eventos (usuario_id, evento, entidad, entidad_id, detalle, ip_origen)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::inet)`,
    [usuarioId, evento, entidad, entidadId, JSON.stringify(detalle), ipOrigen]
  );
}

module.exports = { getPool, registrarBitacora };
