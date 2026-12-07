@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==============================================================================
echo  INSTALANDO DEPENDENCIAS NATIVAS Y COMPILANDO FRONTEND PWA (SIN DOCKER)
echo ==============================================================================

if not exist ".env" (
    copy ".env.native.example" ".env" >nul
    echo [OK] Archivo .env creado desde .env.native.example
)

echo.
echo [1/4] Instalando dependencias de stub-ecosistema...
cd stub-ecosistema
call npm install --omit=dev
if errorlevel 1 goto :error
cd ..

echo.
echo [2/4] Instalando dependencias del backend (Nodos API)...
cd backend
call npm install --omit=dev
if errorlevel 1 goto :error
cd ..

echo.
echo [3/4] Instalando dependencias y compilando frontend PWA...
cd frontend
call npm install
if errorlevel 1 goto :error
call npm run build
if errorlevel 1 goto :error
cd ..

echo.
echo [4/4] Creando entorno virtual Python para seed_data.py y pruebas...
if not exist ".venv" (
    python -m venv .venv
)
call .venv\Scriptsctivate.bat
pip install -r scriptsequirements.txt

echo.
echo ==============================================================================
echo  [EXITO] Todo compilado e instalado correctamente.
echo  Asegurate de haber creado la BD PostgreSQL y ejecutado seed_data.py,
echo  luego ejecuta: iniciar.bat
echo ==============================================================================
pause
exit /b 0

:error
echo.
echo [ERROR] Fallo un paso durante la preparacion. Revisa el mensaje anterior.
pause
exit /b 1
