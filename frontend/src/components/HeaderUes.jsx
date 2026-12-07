import React from 'react';

export default function HeaderUes({
  usuario,
  runtimeConfig,
  isOnline,
  ultimoNodo,
  onLogout,
  activeTab,
  setActiveTab,
  tabsDisponibles
}) {
  const rolLabels = {
    ESTUDIANTE: 'Estudiante Egresado',
    DIRECTOR: 'Director de Escuela',
    COORDINADOR_GENERAL: 'Coordinador General',
    DOCENTE_ASESOR: 'Docente Asesor',
    ADMINISTRADOR: 'Administrador'
  };

  return (
    <header className="bg-ues-red text-white shadow-md">
      <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-white text-ues-red font-extrabold flex items-center justify-center text-sm shadow">
            UES
          </div>
          <div>
            <h1 className="font-bold text-base sm:text-lg leading-tight">
              Sistema de Proceso de Grado
            </h1>
            <p className="text-xs text-red-100">
              {runtimeConfig?.facultad || 'Facultad de Ingeniería y Arquitectura'}
            </p>
          </div>
        </div>

        {/* Indicadores de Modo, Red (RNF-05) y Nodo Balanceado */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-full bg-red-950/60 border border-red-400/30 font-semibold">
            Modo: {runtimeConfig?.appEnvMode || 'INTRANET'} ({runtimeConfig?.entorno || 'PRUEBAS'})
          </span>

          <span
            className={`px-2.5 py-1 rounded-full font-semibold flex items-center gap-1.5 ${
              isOnline
                ? 'bg-emerald-900/70 text-emerald-100 border border-emerald-400/40'
                : 'bg-amber-900/80 text-amber-100 border border-amber-400/50'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
            {isOnline ? 'En línea' : 'Sin conexión'}
          </span>

          {ultimoNodo && (
            <span className="px-2.5 py-1 rounded-full bg-slate-900/50 border border-white/20 font-mono">
              Atendido por: {ultimoNodo}
            </span>
          )}
        </div>
      </div>

      {/* Barra de usuario y navegación por rol */}
      {usuario && (
        <div className="bg-ues-dark border-t border-red-900/60">
          <div className="max-w-6xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-3">
            <nav className="flex flex-wrap items-center gap-1.5">
              {tabsDisponibles.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition ${
                    activeTab === tab.id
                      ? 'bg-white text-ues-red shadow-sm font-semibold'
                      : 'text-red-100 hover:bg-red-900/60'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>

            <div className="flex items-center gap-3 text-xs">
              <div className="text-right">
                <div className="font-semibold text-white">
                  {usuario.nombre_completo} ({usuario.identificador_institucional})
                </div>
                <div className="text-red-200">
                  {rolLabels[usuario.rol] || usuario.rol} · Escuela {usuario.escuela_codigo}
                </div>
              </div>
              <button
                onClick={onLogout}
                className="px-3 py-1.5 rounded bg-red-950 hover:bg-black text-white font-semibold border border-red-400/30 transition"
              >
                Cerrar sesión
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
