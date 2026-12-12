# Guía de Configuración VPN e Integración Distribuida — Grupo 06

Esta guía establece los pasos necesarios para que los **4 integrantes del Grupo 06** (Coordinador y 3 desarrolladores/nodos) configuren sus equipos en **SoftEther VPN Client**, eviten conflictos de red con su salida a Internet (*Split-Tunneling*) y participen en las pruebas distribuidas sobre la subred `10.77.0.0/16`.

## 1. Asignación de Red del Grupo 06

* **Servidor VPN:** `vpn-ues.vpnazure.net` (IP pública directa de referencia: `140.84.162.54`)

* **Virtual Hub:** `HUB_GRUPO6`

* **Subred del ecosistema:** `10.77.0.0` — Máscara `255.255.0.0` (`/16`)

* **Puerta de enlace (Default Gateway):** **DEJAR EN BLANCO** *(Obligatorio para no perder conexión a Internet)*

### Plan de Direccionamiento Interno (`10.77.6.X`)

Cada integrante debe utilizar exclusivamente la IP estática asignada por el coordinador dentro del rango de servidores/nodos (`2` a `99`) para evitar colisiones ARP:

| Rol en el Equipo | IP Estática Asignada | Función / Servicio Principal | Puerto Expuesto |
| ----- | ----- | ----- | ----- |
| **Integrante 1 (Coordinador)** | `10.77.6.65` | Balanceador de Carga (Nginx) + Clúster Base | `8080` (HTTPS) |
| **Integrante 2** | `10.77.6.61` *(o asignada)* | Nodo de Desarrollo / Pruebas de Integración | `3001` / Cliente |
| **Integrante 3** | `10.77.6.62` *(o asignada)* | Nodo de Desarrollo / Pruebas de Integración | `3002` / Cliente |
| **Integrante 4** | `10.77.6.63` *(o asignada)* | Nodo de Desarrollo / Pruebas de Integración | `3003` / Cliente |

## 2. Configuración del Cliente SoftEther VPN

1. Abrir **SoftEther VPN Client Manager**.

2. Si aún no existe un adaptador virtual activo:

   * Ir a **Virtual Adapter** $\rightarrow$ **New Virtual Network Adapter** y crear uno con nombre `VPN`.

   * *Nota:* Si existen adaptadores antiguos (`VPN2`, `VPN7`, etc.), deshabilitarlos para evitar conflictos de enrutamiento.

3. Hacer clic en **Add VPN Connection** y completar:

   * **Setting Name:** `HubGrupo-6`

   * **Host Name:** `vpn-ues.vpnazure.net`

   * **Port Number:** `443`

   * **Virtual Hub Name:** `HUB_GRUPO6`

   * **Auth Type:** `Standard Password Authentication`

   * **User Name / Password:** Credenciales individuales entregadas por el coordinador.

   * **Virtual Network Adapter:** `VPN`

4. Hacer clic derecho sobre `HubGrupo-6` $\rightarrow$ **Connect** y verificar que el estado cambie a **`Connected`**.

## 3. Configuración de IP Estática y Split-Tunneling (Windows)

Para garantizar que el tráfico hacia `10.77.0.0/16` viaje por la VPN mientras el resto del tráfico continúa saliendo por Wi-Fi/Ethernet:

1. Presionar `Win + R`, escribir `ncpa.cpl` y presionar **Enter**.

2. Hacer clic derecho sobre el adaptador **`VPN - VPN Client`** $\rightarrow$ **Propiedades**.

3. Seleccionar **Protocolo de Internet versión 4 (TCP/IPv4)** $\rightarrow$ **Propiedades**.

4. Marcar **Usar la siguiente dirección IP** y completar:

   * **Dirección IP:** `10.77.6.XX` *(según la tabla de asignación del equipo)*

   * **Máscara de subred:** `255.255.0.0`

   * **Puerta de enlace predeterminada:** *(Dejar completamente vacío)*

5. En la sección DNS:

   * **Servidor DNS preferido:** *(Dejar vacío durante el desarrollo diario para evitar tiempos de espera si el DNS interno está apagado; configurar `10.77.0.2` únicamente durante las sesiones oficiales de prueba DNS).*

6. Hacer clic en **Aceptar** y cerrar las ventanas.

## 4. Reglas de Firewall de Windows (Obligatorio para Pruebas entre Pares)

Abrir **Símbolo del sistema (CMD) como Administrador** y ejecutar los siguientes comandos para permitir `ping` (ICMP) y el acceso al puerto del servicio (`8080` o el puerto del nodo correspondiente) en todos los perfiles de red:

```
netsh advfirewall firewall add rule name="VPN_Allow_ICMPv4" dir=in action=allow protocol=icmpv4:8,any profile=any
netsh advfirewall firewall add rule name="VPN_Allow_Nginx_8080" dir=in action=allow protocol=TCP localport=8080 profile=any

```

*(Si un integrante expone un servicio Node.js directamente en otro puerto, por ejemplo `3001`, sustituir `8080` por el puerto correspondiente).*

## 5. Verificación Rápida de Conectividad

Una vez conectado a `HUB_GRUPO6`, ejecutar en CMD para validar que la configuración funciona sin interferir con Internet:

1. **Comprobar IP estática sin puerta de enlace:**

   ```
   ipconfig | findstr /A:1 /B:2 "10.77.6."
   
   ```

2. **Comprobar acceso al balanceador del Grupo 06 (`10.77.6.65:8080`):**

   ```
   curl -i https://10.77.6.65:8080/api/v1/health
   ```

   *Debe responder `HTTP/1.1 200 OK` y mostrar el encabezado `X-Nodo-Id`.*

3. **Comprobar Split-Tunneling (Internet + VPN simultáneos):**

   ```
   ping -n 2 10.77.6.65 && ping -n 2 8.8.8.8
   
   ```

   *Ambos deben responder con `0% perdidos`.*

## 6. Variables de Integración con el Ecosistema (`HUB_GRUPOS#`)

Cuando los demás grupos enciendan sus servidores en `10.77.0.0/16`, actualizar en el archivo `.env` local (sin subirlo al repositorio Git) las URLs de los servicios externos:

```
# Proveedor de Identidad / SSO (JWKS)
IDP_JWKS_URL=http://10.77.X.Y:PUERTO/.well-known/jwks.json

# Servicios externos consumidos por Procesos de Grado
REGISTRO_API_URL=http://10.77.X.Y:PUERTO
COLECTURIA_API_URL=http://10.77.X.Y:PUERTO
BIBLIOTECA_API_URL=http://10.77.X.Y:PUERTO

# Carga Académica (Grupo 08)
EXTERNAL_APIS_MODE=STUB
CARGA_API_URL=https://asignacion.campus.dpdns.org:8443
CARGA_STUB_API_URL=http://127.0.0.1:4000
CARGA_API_TOKEN=<guardar_solo_en_.env_local>
CARGA_CICLO_ACTIVO=2026-02
EXTERNAL_TIMEOUT_MS=5000
```

`CARGA_API_URL` apunta a la raíz del servicio del Grupo 08; con `STUB`, el
adaptador usa exclusivamente `CARGA_STUB_API_URL` y no envía el token. Cuando
se active `REAL`, el adaptador usa Bearer. Para CU-03 consulta directamente la
carga de cada docente local usando su carnet/código; si no recibe la lista de
identificadores locales, obtiene primero la oferta académica del ciclo:

* `GET /api/v1/integraciones/oferta-academica/{cicloId}`
* `GET /api/v1/integraciones/docentes/{identificador}/carga?ciclo_id={cicloId}`

La respuesta de oferta puede ser un arreglo o un objeto con arreglo `oferta` o
`data`. Un `404 Docente no encontrado` para un identificador local se presenta
como carga sin dato y no como una carga supuestamente superior al límite. La
pantalla CU-03 indica si la fuente consultada es Grupo 08 en vivo o el stub local.

La respuesta de carga debe incluir `total_horas_aprobadas`,
`regla_institucional.tope_efectivo_horas_clase`,
`regla_institucional.horas_disponibles_clase`,
`regla_institucional.puede_asesorar_nueva_tesis` y un objeto `docente`.
El adaptador usa esos campos para aplicar la elegibilidad junto al límite local
de 14 horas. El token de Grupo 08 se guarda solo en `.env` local, nunca en los
archivos de ejemplo ni en Git.

La API HTTPS de G06 está configurada en `nginx/nginx-windows.conf` como
`https://10.77.6.65:8080`. La consulta acordada para G08 es
`GET https://10.77.6.65:8080/api/v1/docentes/{identificador}/tesis?ciclo_id=2026-02`;
el origen y la confianza de su certificado deben confirmarse desde el entorno
de G08 antes de la prueba distribuida. Acepta UUID del IdP, carnet o correo
para docentes activos. El ciclo externo `2026-02` se mapea al período local
`PG-2026-II`. Responde `docente`, `tesis_activas`, `total_tesis` y un arreglo
`tesis`.

Para el despliegue acordado, el validador Bearer M2M usa
`IDP_ISSUER_URL=https://10.77.1.10:8444`,
`IDP_JWKS_URL=https://10.77.1.10:8444/.well-known/jwks.json` y
`IDP_AUDIENCE=proceso-grado-api`. Configura también en cada nodo la CA pública
de Campus en el bundle indicado por `NODE_EXTRA_CA_CERTS`. Estos valores no
modifican el flujo humano `OIDC_*`. La lista local de clientes no registra ni
activa el grant de Campus; el documento de integración indica que el grant real
y el secreto aún no existen.

El JWT entrante debe usar RS256 y ser emitido por el IdP configurado en
`IDP_ISSUER_URL`, tener audiencia `IDP_AUDIENCE`, `exp`, `jti`, `client_id` y
scope tipo cadena; los tokens M2M no pueden contener `sub`, `role` ni `roles`.
Se verifica revocación en Redis. El scope se compara como elemento completo,
no como subcadena. El cliente `grupo-08-proceso-grado` solo está autorizado
para `GET /api/v1/docentes/{identificador}/tesis`; una barrera global devuelve
403 para cualquier otra ruta o método, incluidas rutas públicas como health y
sesión. También se rechaza explícitamente en
`GET /api/v1/procesos-grado/estudiantes/{carnet}` incluso con token y scope
válidos. Mantén otros consumidores M2M legítimos listándolos explícitamente
en `M2M_RESULTADOS_CLIENT_IDS`; autoriza consumidores de tesis adicionales en
`M2M_TESIS_CLIENT_IDS`. Ambas variables son listas separadas por comas y se
aplican a los tres nodos. El acceso de administrador humano se mantiene. El
endpoint no acepta `X-API-Key`.
`CARGA_API_TOKEN` es independiente: sirve al Grupo 06 para llamar a Grupo 08,
no para que Grupo 08 se autentique contra esta API.

El host DNS de Grupo 08 y `seminario.campus.dpdns.org:8443` presentan un
certificado público Let's Encrypt válido; no requieren `certs/carga-g08.crt`.
Ese archivo es el certificado autofirmado del endpoint interno `10.77.8.10`
(SAN `localhost` y `10.77.8.10`), no del nombre DNS público. `ssl/seminario.crt`
es un certificado local de desarrollo para `localhost`/el equipo y tampoco
corresponde a `seminario.campus.dpdns.org`.

Tras modificar el `.env`, reiniciar el entorno local ejecutando `detener.bat` seguido de `iniciar.bat`.

## Inicio de sesión humano con Campus

El inicio de sesión usa Authorization Code con PKCE S256, `state` y `nonce`. React solo recibe el perfil local; los tokens OIDC permanecen en Express. La sesión opaca vive en Redis compartido y se entrega en una cookie `HttpOnly`, `Secure`, `SameSite=Lax`. Los nodos deben compartir la misma base PostgreSQL, Redis y configuración OIDC.

Configura `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_REDIRECT_URI`, `OIDC_TOKEN_ENDPOINT_AUTH_METHOD`, `OIDC_SCOPE`, `OIDC_CLIENT_SECRET_FILE` y `NODE_EXTRA_CA_CERTS` en cada proceso Express. El hostname de `OIDC_REDIRECT_URI` debe ser el mismo hostname que usa el navegador para abrir la aplicación: la cookie de transacción `__Host-` no se comparte entre un nombre DNS y una IP. Usa, por ejemplo, `https://10.77.6.65:8080/api/v1/sesion/callback` cuando se acceda por esa IP, o `https://seminario.campus.dpdns.org:8443/api/v1/sesion/callback` cuando se acceda por ese dominio y puerto. Registra en el IdP la URI exacta configurada. El backend ahora rechaza el inicio antes de redirigir si los hostnames no coinciden. Guarda el secreto fuera del repositorio y limita su lectura al proceso del backend. La CA se instala desde `certs/campus-ca.crt`; el bundle `certs/campus-carga-ca-bundle.crt` conserva también la CA existente de Carga Académica. `NODE_EXTRA_CA_CERTS` debe apuntar a ese bundle antes de iniciar Node. El navegador debe confiar tanto en la CA de Campus como en el certificado HTTPS de la aplicación. La CA de Campus vence el 23 de diciembre de 2026 a las 05:13 UTC; reemplázala con el material vigente después de esa fecha y actualiza el bundle. No desactives la validación TLS.

En Docker, define `OIDC_CLIENT_SECRET_HOST_PATH` como la ruta local restringida del secreto y `OIDC_CA_BUNDLE_HOST_PATH` como la ruta del bundle. Compose los monta como solo lectura dentro de los tres nodos. El Compose incluido sirve HTTP en el puerto 8080 y no satisface el callback HTTPS ni el atributo `Secure`; el piloto requiere la configuración TLS de `nginx/nginx-windows.conf` o un proxy HTTPS equivalente. `TRUST_PROXY` debe enumerar únicamente el proxy conocido (por defecto `loopback`, válido para Nginx nativo en la misma máquina).

Ejecuta las pruebas sintéticas con `cd backend; npm test` y compila la interfaz con `cd frontend; npm run build`. Las pruebas usan claves y respuestas OIDC generadas localmente; no contactan Campus ni sustituyen la prueba real de VPN.

Aplica la migración aditiva con una cuenta de migración antes de iniciar el login:

```powershell
docker compose exec -T postgres psql -U migrador -d proceso_grado -v ON_ERROR_STOP=1 -f /migrations/20261210_campus_identity_links.sql
docker compose exec -T postgres psql -U migrador -d proceso_grado -v ON_ERROR_STOP=1 -f /migrations/20261211_verified_docente_identity_link.sql
docker compose exec -T postgres psql -U migrador -d proceso_grado -v ON_ERROR_STOP=1 -f /migrations/20261211_identity_claim_link.sql
```

En Windows nativo, ejecuta las migraciones con `psql` y `ADMIN_DATABASE_URL` en `.env`, en el mismo orden y sin mostrar la contraseña. La relación `campus_identity_links` vincula `(issuer, subject)` a `usuarios.id`. La última migración concede `EXECUTE` a `app_user` sobre una función restringida que busca un único usuario activo con rol local autorizado usando claims de identidad de Campus (`email`, `preferred_username`, `upn`, `carnet`, `identificador_institucional` o un `sub` con formato de correo institucional/carnet). Las comparaciones no distinguen mayúsculas; `email_verified` puede omitirse, pero un valor explícitamente `false` impide usar aliases de correo. La función no crea vínculos si hay ambigüedad, rol incompatible o un vínculo previo del usuario, y nunca reemplaza asociaciones existentes. La API sigue comprobando el vínculo, el estado activo, el rol local y la escuela válida antes de crear una sesión. No cambies `sub_idp`, la escuela ni el historial existentes.

Están habilitados los mapeos `ESTUDIANTE → ESTUDIANTE`, `DIRECTOR_ESCUELA → DIRECTOR`, `DOCENTE_ASESOR → DOCENTE_ASESOR` y `DOCENTE → DOCENTE_ASESOR`; el usuario local debe estar activo y tener el rol local correspondiente. El claim `DOCENTE` nunca concede acceso si el perfil enlazado no es `DOCENTE_ASESOR`. `G06_ADMIN` no otorga privilegios. Las escrituras con cookie requieren `X-CSRF-Token`, que React conserva solo en memoria. El cierre local elimina la sesión compartida y la cookie.

### Validación pendiente del piloto

La integración se puede verificar localmente con mocks y pruebas automatizadas; estas no prueban una autorización real de Campus. Desde la VPN aún deben probarse discovery/JWKS con la CA desde cada nodo, el ida y vuelta completo, callback entre nodos, persistencia de sesión tras conmutación, las cuentas activadas, los 403 de roles cruzados y los límites de escuela/grupo. El callback debe llegar a Express y no generar entradas de acceso con su query; ambas configuraciones Nginx desactivan el access log y los reintentos para esa ruta.

## 7. Solución de Problemas Frecuentes

* **No tengo Internet al conectar la VPN:** Revisar en `ncpa.cpl` que el campo *Puerta de enlace predeterminada* del adaptador `VPN - VPN Client` esté completamente vacío.

* **No puedo hacer `ping` a otro compañero:** Verificar que ambos estén conectados a `vpn-ues.vpnazure.net` y que el equipo destino haya ejecutado la regla `VPN_Allow_ICMPv4` con `profile=any`.

* **El servicio web responde `200` localmente pero da timeout desde otro equipo:** Confirmar que el servicio escuche en `0.0.0.0` (no solo en `127.0.0.1`) y que el puerto esté permitido en el Firewall de Windows.