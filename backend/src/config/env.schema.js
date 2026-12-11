const { z } = require('zod');

const EnvSchema = z.object({
  NODE_ID: z.string().min(1).default('nodo-local'),
  PORT: z.coerce.number().int().min(1024).max(65535),
  APP_ENV_MODE: z.enum(['INTRANET', 'INTERNET']),
  APP_ENTORNO: z.enum(['DESARROLLO', 'PRUEBAS', 'PRODUCCION']).default('PRUEBAS'),

  DATABASE_URL: z.string().url().refine(
    (url) => {
      try {
        return !['migrador', 'postgres'].includes(decodeURIComponent(new URL(url).username));
      } catch (_err) {
        return false;
      }
    },
    { message: 'Seguridad (RESTR-02): Los nodos de aplicación no pueden conectarse como migrador ni superusuario.' }
  ),
  DB_SSLMODE: z.enum(['require', 'verify-full', 'disable']).default('require'),

  REDIS_URL: z.string().min(1),
  REDIS_PASSWORD: z.string().min(32, 'REDIS_PASSWORD debe tener al menos 32 caracteres'),

  IDP_ISSUER_URL: z.string().url(),
  IDP_JWKS_URL: z.string().url(),
  IDP_CLIENT_ID: z.string().min(1),
  IDP_AUDIENCE: z.string().min(1),
  M2M_TESIS_CLIENT_IDS: z.string().default('grupo-08-proceso-grado')
    .transform((value) => value.split(',').map((clientId) => clientId.trim()).filter(Boolean)),
  M2M_RESULTADOS_CLIENT_IDS: z.string().default('')
    .transform((value) => value.split(',').map((clientId) => clientId.trim()).filter(Boolean)),

  OIDC_ISSUER: z.string().url().refine((value) => value.startsWith('https://'), {
    message: 'OIDC_ISSUER debe usar HTTPS.'
  }),
  OIDC_CLIENT_ID: z.string().min(1),
  OIDC_REDIRECT_URI: z.string().url().refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.pathname === '/api/v1/sesion/callback' &&
      !url.search &&
      !url.hash;
  }, { message: 'OIDC_REDIRECT_URI debe ser el callback HTTPS sin query ni barra final.' }),
  OIDC_TOKEN_ENDPOINT_AUTH_METHOD: z.literal('client_secret_basic'),
  OIDC_SCOPE: z.literal('openid profile email'),
  OIDC_CLIENT_SECRET_FILE: z.string().min(1),
  OIDC_SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(86400).default(28800),
  TRUST_PROXY: z.string().min(1).default('loopback'),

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
  CARGA_STUB_API_URL: z.string().url(),
  CARGA_CICLO_ACTIVO: z.string().min(1).default('2026-02'),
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
    const urls = [
      env.IDP_ISSUER_URL,
      env.OIDC_ISSUER,
      env.OIDC_REDIRECT_URI,
      env.REGISTRO_API_URL,
      env.COLECTURIA_API_URL,
      env.BIBLIOTECA_API_URL,
      env.CARGA_API_URL
    ];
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
