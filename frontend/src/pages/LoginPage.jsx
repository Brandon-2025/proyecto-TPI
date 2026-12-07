import React, { useState } from 'react';
import { api, setAccessToken } from '../api/client';
import AlertBanner from '../components/AlertBanner';

const CUENTAS_DEMO = [
  { carnet: 'ER21008', rol: 'Estudiante Libre (Para probar Inscripción CU-01)' },
  { carnet: 'ER21004', rol: 'Estudiante Inscrito (Para crear Grupo CU-02)' },
  { carnet: 'ER21005', rol: 'Estudiante Inscrito (Para aceptar invitación CU-02)' },
  { carnet: 'DOC001', rol: 'Director EISI (Para asignar Asesor CU-03)' },
  { carnet: 'DOC005', rol: 'Docente Asesor (Para evaluar Grupo GRP-000002 CU-04)' },
  { carnet: 'ADM001', rol: 'Administrador (Auditoría y Entorno)' }
];

export default function LoginPage({ onLoginSuccess, avisoExterno, isOnline }) {
  const [identificador, setIdentificador] = useState('ER21008');
  const [password, setPassword] = useState('ClaveGrado2026!');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setCargando(true);
    try {
      const resp = await api.post('/sesion/login', { identificador, password });
      const nodo = resp.headers['x-nodo-id'] || null;
      setAccessToken(resp.data.access_token);
      onLoginSuccess(resp.data.usuario, nodo);
    } catch (err) {
      setError(err);
    } finally {
      setCargando(false);
    }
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
            Autenticación Federada (INT-01 / JWT RS256 · Sesión en memoria)
          </p>
        </div>

        {avisoExterno && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            {avisoExterno}
          </div>
        )}

        <AlertBanner error={error} onClose={() => setError(null)} />

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Carnet o Código Institucional
            </label>
            <input
              type="text"
              required
              value={identificador}
              onChange={(e) => setIdentificador(e.target.value)}
              placeholder="Ej. ER21008 o DOC001"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-ues-red"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Contraseña Institucional
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ues-red"
            />
          </div>

          <button
            type="submit"
            disabled={cargando || !isOnline}
            className="w-full py-2.5 px-4 rounded-lg bg-ues-red hover:bg-ues-dark disabled:bg-slate-400 text-white font-semibold text-sm transition shadow"
          >
            {cargando ? 'Verificando credenciales...' : 'Iniciar Sesión Institucional'}
          </button>
        </form>

        {/* Selector rápido de perfiles de prueba (seed_data.py) */}
        <div className="mt-6 pt-4 border-t border-slate-200">
          <p className="text-xs font-semibold text-slate-600 mb-2">
            Accesos rápidos de prueba (Contraseña: <code className="bg-slate-100 px-1 rounded">ClaveGrado2026!</code>):
          </p>
          <div className="space-y-1.5">
            {CUENTAS_DEMO.map((c) => (
              <button
                key={c.carnet}
                type="button"
                onClick={() => {
                  setIdentificador(c.carnet);
                  setPassword('ClaveGrado2026!');
                }}
                className="w-full text-left px-2.5 py-1.5 rounded border border-slate-200 hover:border-ues-red hover:bg-red-50/40 text-xs flex items-center justify-between transition"
              >
                <span className="font-mono font-bold text-ues-red">{c.carnet}</span>
                <span className="text-slate-600 truncate ml-2">{c.rol}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
