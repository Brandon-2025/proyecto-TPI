const { z } = require('zod');

const EnvSchema = z.object({
  NODE_ID: z.string().min(1).default('nodo-local'),
  PORT: z.coerce.number().int().min(1024).max(65535),
  APP_ENV_MODE: z.enum(['INTRANET', 'INTERNET']),
  APP_ENTORNO: z.enum(['DESARROLLO', 'PRUEBAS', 'PRODUCCION']).default('PRUEBAS'),

  DATABASE_URL: z.string().min(1).refine(
    (url) => !url.includes('migrador:') && !url.includes('postgres:'),
    { message: 'Seguridad (RESTR-02): Los nodos de aplicación no pueden conectarse como migrador ni superusuario.' }
  ),
  DB_SSLMODE: z.enum(['require', 'verify-full', 'disable']).default('require'),

  REDIS_URL: z.string().min(1),
  REDIS_PASSWORD: z.string().min(32, 'REDIS_PASSWORD debe tener al menos 32 caracteres'),

  IDP_ISSUER_URL: z.string().url(),
  IDP_JWKS_URL: z.string().url(),
  IDP_CLIENT_ID: z.string().min(1),
  IDP_CLIENT_SECRET: z.string().min(1),
  IDP_AUDIENCE: z.string().min(1),

  AUTH_ACCESS_TTL_MIN: z.coerce.number().int().min(5).max(30),
  AUTH_REFRESH_TTL_HOURS: z.coerce.number().int().min(1).max(24),

  EXTERNAL_APIS_MODE: z.enum(['REAL', 'STUB']),
  REGISTRO_API_URL: z.string().url(),
  COLECTURIA_API_URL: z.string().url(),
  BIBLIOTECA_API_URL: z.string().url(),
  CARGA_API_URL: z.string().url(),

  COLECTURIA_API_KEY: z.string().min(1),
  BIBLIOTECA_API_KEY: z.string().min(1),
  CARGA_API_TOKEN: z.string().optional().default(''),
  CARGA_CICLO_ACTIVO: z.string().min(1).default('01-2026'),
  EXTERNAL_TIMEOUT_MS: z.coerce.number().int().min(1000).max(15000).default(5000),

  CORS_ALLOWED_ORIGINS: z.string().min(1),
  API_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(10).max(1000).default(60),
}).superRefine((env, ctx) => {
  if (env.EXTERNAL_APIS_MODE === 'REAL') {
    if (!env.CARGA_API_TOKEN || !env.CARGA_API_TOKEN.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CARGA_API_TOKEN'],
        message: 'CARGA_API_TOKEN es requerido cuando EXTERNAL_APIS_MODE=REAL.'
      });
    }
  }

  if (env.APP_ENV_MODE === 'INTERNET') {
    if (env.EXTERNAL_APIS_MODE !== 'REAL') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['EXTERNAL_APIS_MODE'],
        message: 'En modo INTERNET no se permite EXTERNAL_APIS_MODE=STUB.'
      });
    }
    const urls = [env.IDP_ISSUER_URL, env.REGISTRO_API_URL, env.COLECTURIA_API_URL, env.BIBLIOTECA_API_URL, env.CARGA_API_URL];
    for (const u of urls) {
      if (!u.startsWith('https://')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['IDP_ISSUER_URL'],
          message: `En modo INTERNET todas las URLs externas deben usar HTTPS (${u}).`
        });
      }
    }
  }
});

function loadAndValidateEnv() {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('[FATAL][EF-08] Error de configuración en variables de entorno:');
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(78); // EX_CONFIG (fail-fast)
  }
  return parsed.data;
}

module.exports = { loadAndValidateEnv };
