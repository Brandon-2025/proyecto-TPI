import React, { useEffect, useState } from 'react';
import { api, clearSessionMemory, registerUnauthorizedHandler, setCsrfToken } from './api/client';
import HeaderUes from './components/HeaderUes';
import LoginPage from './pages/LoginPage';
import InscripcionPage from './pages/InscripcionPage';
import GrupoAfinidadPage from './pages/GrupoAfinidadPage';
import AsignacionAsesorPage from './pages/AsignacionAsesorPage';
import EvaluacionGradoPage from './pages/EvaluacionGradoPage';
import EntornoAdminPage from './pages/EntornoAdminPage';

function getTabsPorRol(rol) {
  switch (rol) {
    case 'ESTUDIANTE':
      return [
        { id: 'inscripcion', label: '1. Inscripción (CU-01)' },
        { id: 'grupo', label: '2. Mi Grupo (CU-02)' }
      ];
    case 'DIRECTOR':
      return [{ id: 'asignacion', label: 'Asignar Asesor (CU-03)' }];
    case 'COORDINADOR_GENERAL':
      return [
        { id: 'asignacion', label: 'Asignar Asesor (CU-03)' },
        { id: 'evaluacion', label: 'Mis Evaluaciones (CU-04)' }
      ];
    case 'DOCENTE_ASESOR':
      return [{ id: 'evaluacion', label: 'Evaluar Etapas (CU-04)' }];
    case 'ADMINISTRADOR':
      return [{ id: 'admin', label: 'Entorno y Bitácora' }];
    default:
      return [];
  }
}

export default function App() {
  const [runtimeConfig, setRuntimeConfig] = useState(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [usuario, setUsuario] = useState(null);
  const [activeTab, setActiveTab] = useState('');
  const [ultimoNodo, setUltimoNodo] = useState(null);
  const [avisoSesion, setAvisoSesion] = useState(null);
  const [sesionInicializada, setSesionInicializada] = useState(false);

  // Cargar configuración en tiempo de ejecución (/config.json sin caché - RNF-07)
  useEffect(() => {
    fetch('/config.json', { cache: 'no-store' })
      .then((r) => r.json())
      .then((cfg) => setRuntimeConfig(cfg))
      .catch(() => setRuntimeConfig({ appEnvMode: 'INTRANET', entorno: 'OFFLINE' }));
  }, []);

  // Detección de conectividad del navegador (RNF-05)
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Interceptor global 401 (expiración o revocación distribuida en Redis)
  useEffect(() => {
    registerUnauthorizedHandler((mensaje) => {
      clearSessionMemory();
      setUsuario(null);
      setActiveTab('');
      setAvisoSesion(mensaje);
    });

    api.get('/sesion/actual')
      .then((resp) => {
        setCsrfToken(resp.data.csrfToken);
        if (resp.data.usuario) {
          setUsuario(resp.data.usuario);
          const tabs = getTabsPorRol(resp.data.usuario.rol);
          if (tabs.length > 0) setActiveTab(tabs[0].id);
          setAvisoSesion(null);
        }
        setUltimoNodo(resp.data.nodo || null);
      })
      .catch((err) => setAvisoSesion(err.mensaje || 'No se pudo consultar la sesión actual.'))
      .finally(() => setSesionInicializada(true));
  }, []);

  async function handleLogout() {
    let logoutMessage = 'Sesión cerrada correctamente en todos los nodos.';
    try {
      await api.post('/sesion/cierre');
    } catch (err) {
      logoutMessage = err.mensaje || 'No se pudo confirmar el cierre de sesión en el servidor.';
    } finally {
      clearSessionMemory();
      setUsuario(null);
      setActiveTab('');
      setAvisoSesion(logoutMessage);
    }
  }

  const tabsDisponibles = usuario ? getTabsPorRol(usuario.rol) : [];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <HeaderUes
        usuario={usuario}
        runtimeConfig={runtimeConfig}
        isOnline={isOnline}
        ultimoNodo={ultimoNodo}
        onLogout={handleLogout}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        tabsDisponibles={tabsDisponibles}
      />

      {!isOnline && (
        <div className="bg-amber-600 text-white text-center text-xs py-2 px-4 font-semibold">
          Modo Sin Conexión (PWA): Se muestra el cascarón de la aplicación. Las operaciones transaccionales requieren conexión con el servidor UES.
        </div>
      )}

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
        {!sesionInicializada ? (
          <div className="text-center text-sm text-slate-500 py-12">Consultando sesión...</div>
        ) : !usuario ? (
          <LoginPage avisoExterno={avisoSesion} isOnline={isOnline} />
        ) : (
          <>
            {activeTab === 'inscripcion' && (
              <InscripcionPage isOnline={isOnline} onNodoUpdate={(n) => n && setUltimoNodo(n)} />
            )}
            {activeTab === 'grupo' && (
              <GrupoAfinidadPage usuario={usuario} isOnline={isOnline} onNodoUpdate={(n) => n && setUltimoNodo(n)} />
            )}
            {activeTab === 'asignacion' && (
              <AsignacionAsesorPage isOnline={isOnline} onNodoUpdate={(n) => n && setUltimoNodo(n)} />
            )}
            {activeTab === 'evaluacion' && (
              <EvaluacionGradoPage isOnline={isOnline} onNodoUpdate={(n) => n && setUltimoNodo(n)} />
            )}
            {activeTab === 'admin' && (
              <EntornoAdminPage isOnline={isOnline} onNodoUpdate={(n) => n && setUltimoNodo(n)} />
            )}
          </>
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 py-3 px-4 text-center text-xs text-slate-500">
        Universidad de El Salvador · Sistema de Gestión de Proceso de Grado · Clúster Balanceado (Nginx + 3 Nodos API + PostgreSQL + Redis)
      </footer>
    </div>
  );
}
