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
| **Integrante 1 (Coordinador)** | `10.77.6.60` | Balanceador de Carga (Nginx) + Clúster Base | `8080` (HTTP) | 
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

2. **Comprobar acceso al balanceador del Grupo 06 (`10.77.6.60:8080`):**

   ```
   curl -i http://10.77.6.60:8080/api/v1/health
   
   ```

   *Debe responder `HTTP/1.1 200 OK` y mostrar el encabezado `X-Nodo-Id`.*

3. **Comprobar Split-Tunneling (Internet + VPN simultáneos):**

   ```
   ping -n 2 10.77.6.60 && ping -n 2 8.8.8.8
   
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
EXTERNAL_APIS_MODE=REAL
CARGA_API_URL=https://10.77.8.10:9443
CARGA_API_TOKEN=<token_M2M_entregado_por_el_grupo_08>
CARGA_CICLO_ACTIVO=01-2026
EXTERNAL_TIMEOUT_MS=5000
```

Para Carga Académica, `CARGA_API_URL` debe apuntar a la raíz del servicio o a
`/api/v1/integraciones`; el adaptador usa estos recursos del Grupo 08:

* `GET /api/v1/integraciones/oferta-academica/{cicloId}`
* `GET /api/v1/integraciones/docentes/{carnet}/carga?ciclo_id={cicloId}`

El servicio debe aceptar el token Bearer configurado en `CARGA_API_TOKEN`, escuchar
en `0.0.0.0:<puerto>`, permitir el acceso desde la red VPN y tener un certificado
válido para la IP o el nombre utilizado en `CARGA_API_URL`. Cuando el entorno usa
Docker, el certificado de Grupo 08 debe estar en `certs/carga-g08.crt`.

Tras modificar el `.env`, reiniciar el entorno local ejecutando `detener.bat` seguido de `iniciar.bat`.

## 7. Solución de Problemas Frecuentes

* **No tengo Internet al conectar la VPN:** Revisar en `ncpa.cpl` que el campo *Puerta de enlace predeterminada* del adaptador `VPN - VPN Client` esté completamente vacío.

* **No puedo hacer `ping` a otro compañero:** Verificar que ambos estén conectados a `vpn-ues.vpnazure.net` y que el equipo destino haya ejecutado la regla `VPN_Allow_ICMPv4` con `profile=any`.

* **El servicio web responde `200` localmente pero da timeout desde otro equipo:** Confirmar que el servicio escuche en `0.0.0.0` (no solo en `127.0.0.1`) y que el puerto esté permitido en el Firewall de Windows.