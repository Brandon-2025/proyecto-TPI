@echo off
chcp 65001 >nul
echo Deteniendo procesos del cluster Proceso de Grado UES...

taskkill /FI "WINDOWTITLE eq UES-Nginx-Balanceador-8080*" /T /F >nul 2>&1
taskkill /IM nginx.exe /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq UES-API-Nodo-1-3001*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq UES-API-Nodo-2-3002*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq UES-API-Nodo-3-3003*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq UES-Stub-Ecosistema-4000*" /T /F >nul 2>&1

echo [OK] Todos los nodos, stub y Nginx han sido detenidos.
pause
