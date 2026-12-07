const Redis = require('ioredis');

let redisClient;

function getRedis(config) {
  if (!redisClient) {
    redisClient = new Redis(config.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      commandTimeout: 2000,
      enableOfflineQueue: false
    });
    redisClient.on('error', (err) => {
      console.error(`[REDIS][${config.NODE_ID}] Error de conexión:`, err.message);
    });
  }
  return redisClient;
}

module.exports = { getRedis };
