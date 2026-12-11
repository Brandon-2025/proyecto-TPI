import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import AlertBanner from '../components/AlertBanner';

export default function AsignacionAsesorPage({ isOnline, onNodoUpdate }) {
  const [data, setData] = useState({ periodo: null, grupos: [], docentes: [], fuenteCarga: 'STUB' });
  const [seleccionDocente, setSeleccionDocente] = useState({});
  const [cargando, setCargando] = useState(true);
  const [enviandoId, setEnviandoId] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  async function cargarCandidatos() {
    setCargando(true);
    setError(null);
    try {
      const resp = await api.get('/asignaciones/candidatos');
      onNodoUpdate(resp.headers['x-nodo-id']);
      setData(resp.data);
    } catch (err) {
      setError(err);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarCandidatos();
  }, []);

  async function handleAsignar(grupoId) {
    const asesorId = Number(seleccionDocente[grupoId]);
    if (!asesorId) {
      setError({ status: 400, errorCode: 'ERR_SELECCION_REQUERIDA', mensaje: 'Seleccione un docente asesor de la lista.' });
      return;
    }
    setError(null);
    setSuccess(null);
    setEnviandoId(grupoId);
    try {
      const resp = await api.post(`/grupos/${grupoId}/asignar-asesor`, { asesorId });
      onNodoUpdate(resp.headers['x-nodo-id']);
      setSuccess(
        `Asesor ${resp.data.asesor.nombre} (${resp.data.asesor.horasClase}h/sem) asignado al grupo ${resp.data.codigo_grupo}. Estado: EN_EJECUCION.`
      );
      await cargarCandidatos();
    } catch (err) {
      setError(err);
    } finally {
      setEnviandoId(null);
    }
  }

  if (cargando) {
    return <div className="p-6 text-center text-sm text-slate-500">Consultando grupos oficializados y carga docente (INT-06)...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900">CU-03: Asignación de Docente Asesor</h2>
          <p className="text-xs text-slate-500">
            Reglas RN-06 y RN-07: Solo grupos OFICIALIZADOS, docentes con &lt; 14 horas de clase (INT-06) y máximo 1 grupo por período.
          </p>
        </div>
        <button
          onClick={cargarCandidatos}
          disabled={!isOnline}
          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold"
        >
          ↻ Actualizar listas
        </button>
      </div>

      <AlertBanner error={error} success={success} onClose={() => { setError(null); setSuccess(null); }} />

      {/* Resumen de Docentes de la Escuela */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
        <h3 className="text-xs font-bold uppercase text-slate-500 mb-3">
          Disponibilidad Docente en Escuela (Carga Académica INT-06)
          <span className="ml-2 normal-case font-semibold text-slate-400">
            Fuente: {data.fuenteCarga === 'GRUPO_08' ? 'Grupo 08 en vivo' : 'Stub local'}
          </span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          {data.docentes.map((d) => (
            <div
              key={d.id}
              className={`rounded-lg border p-3 text-xs ${
                d.disponible ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-slate-50 opacity-75'
              }`}
            >
              <div className="font-mono font-bold text-slate-800">{d.codigo}</div>
              <div className="font-semibold text-slate-900 truncate">{d.nombre}</div>
              <div className="mt-1 text-slate-600">
                Carga: <strong>{d.horasClase !== null ? `${d.horasClase}h / 14h` : 'Sin dato de Grupo 08'}</strong>
              </div>
              <div className="mt-1">
                {d.ya_asignado ? (
                  <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-900 font-bold">Ya tiene grupo (RN-06)</span>
                ) : d.disponible ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-200 text-emerald-900 font-bold">Disponible</span>
                ) : d.horasClase === null ? (
                  <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-bold">Sin dato de carga</span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-red-200 text-red-900 font-bold">Carga excedida (RN-07)</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Tabla / Tarjetas de Grupos */}
      <div className="space-y-4">
        {data.grupos.map((g) => (
          <div key={g.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1 max-w-xl">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-extrabold text-ues-red">{g.codigo_grupo}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      g.estado === 'OFICIALIZADO'
                        ? 'bg-blue-100 text-blue-800'
                        : g.estado === 'EN_EJECUCION'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {g.estado}
                  </span>
                </div>
                <h4 className="font-bold text-slate-900 text-sm">{g.tema_tentativo}</h4>
                <p className="text-xs text-slate-500">
                  Integrantes: {(g.integrantes || []).map((i) => `${i.nombre} (${i.carnet})`).join(', ')}
                </p>
              </div>

              {g.estado === 'OFICIALIZADO' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={seleccionDocente[g.id] || ''}
                    onChange={(e) => setSeleccionDocente({ ...seleccionDocente, [g.id]: e.target.value })}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-ues-red"
                  >
                    <option value="">-- Seleccionar docente elegible --</option>
                    {data.docentes
                      .filter((d) => d.disponible)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.codigo} - {d.nombre} ({d.horasClase}h)
                        </option>
                      ))}
                  </select>
                  <button
                    onClick={() => handleAsignar(g.id)}
                    disabled={enviandoId === g.id || !isOnline}
                    className="px-4 py-2 rounded-lg bg-ues-red hover:bg-ues-dark disabled:bg-slate-400 text-white text-xs font-bold shadow"
                  >
                    {enviandoId === g.id ? 'Asignando...' : 'Asignar Asesor'}
                  </button>
                </div>
              ) : (
                <div className="text-xs text-slate-500 italic">
                  {g.estado === 'EN_FORMACION'
                    ? 'Pendiente de aceptación de todos los integrantes.'
                    : 'Grupo ya cuenta con asesor asignado.'}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
