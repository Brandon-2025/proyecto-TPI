import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import AlertBanner from '../components/AlertBanner';

export default function EntornoAdminPage({ isOnline, onNodoUpdate }) {
  const [resumen, setResumen] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  async function cargarResumen() {
    setCargando(true);
    setError(null);
    try {
      const resp = await api.get('/admin/resumen');
      onNodoUpdate(resp.headers['x-nodo-id']);
      setResumen(resp.data);
    } catch (err) {
      setError(err);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarResumen();
  }, []);

  if (cargando) {
    return <div className="p-6 text-center text-sm text-slate-500">Consultando estado de nodos y bitácora de auditoría...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Parámetros del Entorno y Bitácora (Solo Lectura)</h2>
          <p className="text-xs text-slate-500">
            Cumplimiento RNF-07 y RNF-03: Vista de supervisión operativa sin exposición de secretos.
          </p>
        </div>
        <button
          onClick={cargarResumen}
          disabled={!isOnline}
          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold"
        >
          ↻ Refrescar
        </button>
      </div>

      <AlertBanner error={error} onClose={() => setError(null)} />

      {resumen?.entorno && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {Object.entries(resumen.entorno).map(([k, v]) => (
            <div key={k} className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
              <div className="text-xs text-slate-500 font-mono">{k}</div>
              <div className="text-sm font-bold text-slate-900 mt-1">{String(v)}</div>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm overflow-x-auto">
        <h3 className="text-xs font-bold uppercase text-slate-500 mb-3">Últimos Eventos en Bitácora</h3>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2 pr-3">ID</th>
              <th className="py-2 pr-3">Evento</th>
              <th className="py-2 pr-3">Usuario</th>
              <th className="py-2 pr-3">Entidad</th>
              <th className="py-2 pr-3">Fecha</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(resumen?.ultimosEventos || []).map((ev) => (
              <tr key={ev.id}>
                <td className="py-2 pr-3 font-mono">{ev.id}</td>
                <td className="py-2 pr-3 font-bold text-ues-red">{ev.evento}</td>
                <td className="py-2 pr-3 font-mono">{ev.usuario || 'SISTEMA'}</td>
                <td className="py-2 pr-3">{ev.entidad} #{ev.entidad_id}</td>
                <td className="py-2 pr-3 text-slate-500">{new Date(ev.creado_en).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
