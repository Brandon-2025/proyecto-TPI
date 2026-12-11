import React, { useState } from 'react';
import AlertBanner from '../components/AlertBanner';

export default function LoginPage({ avisoExterno, isOnline }) {
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);

  function iniciarSesionCampus() {
    setError(null);
    setCargando(true);
    window.location.assign('/api/v1/sesion/campus');
  }

  return (
    <div className="max-w-md mx-auto mt-8 px-4">
      <div className="bg-white rounded-xl shadow-md border border-slate-200 p-6">
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-ues-red text-white font-extrabold flex items-center justify-center text-xl shadow">
            UES
          </div>
          <h2 className="mt-3 text-xl font-bold text-slate-900">Acceso Institucional</h2>
          <p className="text-xs text-slate-500 mt-1">
            Autenticación federada segura con Campus
          </p>
        </div>

        {avisoExterno && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            {avisoExterno}
          </div>
        )}

        <AlertBanner error={error} onClose={() => setError(null)} />

        <div className="space-y-4">
          <button
            type="button"
            onClick={iniciarSesionCampus}
            disabled={cargando || !isOnline}
            className="w-full py-2.5 px-4 rounded-lg bg-ues-red hover:bg-ues-dark disabled:bg-slate-400 text-white font-semibold text-sm transition shadow"
          >
            {cargando ? 'Conectando con Campus...' : 'Iniciar sesión con Campus'}
          </button>
          <p className="text-center text-xs text-slate-500">
            Las credenciales se ingresan únicamente en el portal de Campus.
          </p>
        </div>
      </div>
    </div>
  );
}
