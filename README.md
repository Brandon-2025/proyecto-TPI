# Sistema de Gestión del Proceso de Grado — Grupo 06, TPI115

Arquitectura: Nginx Round-Robin, 3 nodos Node.js, PostgreSQL 16, Redis y frontend PWA.

## 1. Variables de entorno

En CMD, desde la raíz:

```cmd
copy .env.example .env
```

Ajuste credenciales de PostgreSQL/Redis, URLs del IdP y la Intranet, y `EXTERNAL_APIS_MODE` (`STUB` para pruebas). Para el clúster nativo, use hosts `127.0.0.1` en `DATABASE_URL`, `REDIS_URL` y las URLs del stub/IdP, `DB_SSLMODE=disable` y configure la ruta real de `OIDC_CLIENT_SECRET_FILE`. Consulte `.env.native.example`.

## 2. Base de datos y semilla

Inicie PostgreSQL y Redis con Docker Compose:

```powershell
docker compose up -d --wait postgres redis
docker compose exec -T postgres psql -U migrador -d proceso_grado -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/01_schema.sql
docker compose exec -T postgres psql -U migrador -d proceso_grado -v ON_ERROR_STOP=1 -f /migrations/20261210_campus_identity_links.sql
docker compose exec -T postgres psql -U migrador -d proceso_grado -v ON_ERROR_STOP=1 -f /migrations/20261211_verified_docente_identity_link.sql
docker compose exec -T postgres psql -U migrador -d proceso_grado -v ON_ERROR_STOP=1 -f /migrations/20261211_identity_claim_link.sql
```

Instale dependencias y ejecute el poblado en PowerShell. La semilla borra y vuelve a crear los datos de las tablas del sistema; úsela solo en pruebas:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r scripts\requirements.txt pytest requests
$password = ((Get-Content .env | Where-Object { $_ -match '^MIGRADOR_PASSWORD=' } | Select-Object -First 1) -replace '^MIGRADOR_PASSWORD=', '')
$env:ADMIN_DATABASE_URL = "postgresql://migrador:$([uri]::EscapeDataString($password))@127.0.0.1:5432/proceso_grado"
$env:APP_ENTORNO = 'PRUEBAS'
.\.venv\Scripts\python.exe scripts\seed_data.py
```

## 3. Clúster local

Instale dependencias y compile la PWA:

```cmd
npm --prefix stub-ecosistema install --omit=dev
npm --prefix backend install --omit=dev
npm --prefix frontend install
npm --prefix frontend run build
```

Desde la raíz, ejecute cada comando por separado:

```cmd
iniciar.bat
```

Para detenerlo, en otra ejecución desde la raíz:

```cmd
detener.bat
```

`iniciar.bat` levanta el stub (`4000`), los nodos (`3001`, `3002`, `3003`) y Nginx Round-Robin (`8080`). Nginx sirve también el frontend compilado:

- PWA: `https://localhost:8080/` o `https://10.77.6.65:8080/` (el certificado incluye la IP; use esa URL si está asignada al equipo)
- API balanceada: `https://localhost:8080/api/v1/`
- Nodos directos: `http://localhost:3001`, `:3002`, `:3003`
- Stub: `http://localhost:4000/health`

## 4. Pruebas automatizadas

Pruebas funcionales del clúster y pruebas Node.js:

```powershell
$env:TEST_BASE_URL = 'https://10.77.6.65:8080'
$env:REQUESTS_CA_BUNDLE = 'ssl\seminario.crt'
.\.venv\Scripts\python.exe -m pytest -v tests\test_sistema_grado.py
Push-Location backend
npm test
Pop-Location
```

Prueba de carga disponible (k6; perfil de 15 a 30 usuarios virtuales):

```cmd
k6 run --insecure-skip-tls-verify --env BASE_URL=https://10.77.6.65:8080 tests\k6_carga.js
```

`test_sistema_grado.py` contiene cuatro casos funcionales (salud/balanceo, RBAC de estudiante, rutas admin/ecosistema y login inválido); el código no los etiqueta ST-01…ST-04. El repositorio solo incluye `k6_carga.js`, sin casos o selectores separados para PNF-01, PNF-06 y PNF-02; ese escenario verifica salud, RBAC y umbrales de carga, pero no permite afirmar que ejecute esos tres IDs por separado.
