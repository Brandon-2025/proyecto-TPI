@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==============================================================================
echo  INICIANDO CLUSTER DISTRIBUIDO PROCESO DE GRADO - UES (MODO NATIVO WINDOWS)
echo ==============================================================================

if not exist ".env" (
    echo [ERROR] No existe el archivo .env. Ejecuta primero preparar_entorno.bat
    pause
    exit /b 1
)

if not exist "frontend\dist\index.html" (
    echo [ERROR] No existe frontend\dist. Ejecuta primero preparar_entorno.bat
    pause
    exit /b 1
)

:: Cargar variables de .env en el entorno de este script
for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
    set "line=%%A"
    if not "!line!"=="" if not "!line:~0,1!"=="#" (
        set "%%A=%%B"
    )
)

echo [1/5] Iniciando Stub del Ecosistema Universitario (Puerto 4000)...
start "UES-Stub-Ecosistema-4000" /min cmd /c "cd /d "%~dp0stub-ecosistema" && node server.js"
timeout /t 2 /nobreak >nul

echo [2/5] Iniciando Nodo de Aplicacion 1 (Puerto 3001)...
start "UES-API-Nodo-1-3001" /min cmd /c "cd /d "%~dp0backend" && set NODE_ID=nodo-1&& set PORT=3001&& node src/index.js"

echo [3/5] Iniciando Nodo de Aplicacion 2 (Puerto 3002)...
start "UES-API-Nodo-2-3002" /min cmd /c "cd /d "%~dp0backend" && set NODE_ID=nodo-2&& set PORT=3002&& node src/index.js"

echo [4/5] Iniciando Nodo de Aplicacion 3 (Puerto 3003)...
start "UES-API-Nodo-3-3003" /min cmd /c "cd /d "%~dp0backend" && set NODE_ID=nodo-3&& set PORT=3003&& node src/index.js"
timeout /t 2 /nobreak >nul

echo [5/5] Iniciando Balanceador Nginx en Puerto 8080...
where nginx >nul 2>&1
if %errorlevel%==0 (
    if not exist "nginx\logs" mkdir "nginx\logs"
    if not exist "nginx	emp" mkdir "nginx	emp"
    start "UES-Nginx-Balanceador-8080" /min nginx -p "%~dp0nginx" -c "%~dp0nginx
ginx-windows.conf"
    echo [OK] Nginx iniciado en http://localhost:8080 y http://10.77.6.60:8080
) else (
    echo [AVISO] No se encontro nginx.exe en el PATH de Windows.
    echo         Si tienes nginx.exe en C:
ginx, copialo o agregalo al PATH,
    echo         o ejecuta: C:
ginx
ginx.exe -p "%~dp0nginx" -c "%~dp0nginx
ginx-windows.conf"
)

echo.
echo ==============================================================================
echo  CLUSTER ACTIVO:
echo   - Portal Web y API Balanceada : http://localhost:8080/
echo   - IP Estatica SoftEther VPN   : http://10.77.6.60:8080/
echo   - Nodo 1 / Nodo 2 / Nodo 3    : Puertos 3001, 3002, 3003
echo   - Stub Ecosistema UES         : Puerto 4000
echo  Para detener todo ejecuta: detener.bat
echo ==============================================================================
pause
