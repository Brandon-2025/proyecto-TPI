import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import AlertBanner from '../components/AlertBanner';

const ETAPAS_INFO = [
  { numero: 1, nombre: 'Etapa 1: Planificación / Perfil', peso: '20%' },
  { numero: 2, nombre: 'Etapa 2: Ejecución y Desarrollo', peso: '30%' },
  { numero: 3, nombre: 'Etapa 3: Informe Final y Defensa', peso: '50%' }
];

export default function EvaluacionGradoPage({ isOnline, onNodoUpdate }) {
  const [grupos, setGrupos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const [calificacion, setCalificacion] = useState('8.50');
  const [observaciones, setObservaciones] = useState('');

  async function cargarMisGrupos() {
    setCargando(true);
    setError(null);
    try {
      const resp = await api.get('/evaluaciones/mis-grupos');
      onNodoUpdate(resp.headers['x-nodo-id']);
      setGrupos(resp.data.grupos || []);
    } catch (err) {
      setError(err);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarMisGrupos();
  }, []);

  async function handleRegistrarEtapa(e, grupoId, numeroEtapa) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setEnviando(true);
    try {
      const resp = await api.post(`/grupos/${grupoId}/evaluaciones`, {
        numeroEtapa,
        calificacion: Number(calificacion),
        observaciones
      });
      onNodoUpdate(resp.headers['x-nodo-id']);
      const g = resp.data.grupo;
      if (g.estado === 'FINALIZADO') {
        setSuccess(
          `Etapa ${numeroEtapa} registrada. Proceso FINALIZADO con Nota Final: ${Number(g.nota_final).toFixed(2)} (${g.resultado}).`
        );
      } else {
        setSuccess(`Calificación de Etapa ${numeroEtapa} registrada correctamente.`);
      }
      setObservaciones('');
      await cargarMisGrupos();
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  }

  if (cargando) {
    return <div className="p-6 text-center text-sm text-slate-500">Cargando grupos asignados al docente asesor...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900">CU-04: Evaluación Ponderada por Etapas</h2>
          <p className="text-xs text-slate-500">
            Ponderación RN-08 (20% + 30% + 50% = 100%) · Nota mínima de aprobación RN-09: 7.00
          </p>
        </div>
        <button
          onClick={cargarMisGrupos}
          disabled={!isOnline}
          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold"
        >
          ↻ Actualizar
        </button>
      </div>

      <AlertBanner error={error} success={success} onClose={() => { setError(null); setSuccess(null); }} />

      {grupos.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-6 text-sm text-slate-600">
          No tiene grupos asignados como docente asesor en el período actual.
        </div>
      ) : (
        grupos.map((g) => {
          const siguienteEtapa = (g.evaluaciones?.length || 0) + 1;
          return (
            <div key={g.id} className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-lg text-ues-red">{g.codigo_grupo}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        g.estado === 'FINALIZADO' ? 'bg-slate-800 text-white' : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {g.estado}
                    </span>
                  </div>
                  <h3 className="font-bold text-slate-900 mt-1">{g.tema_tentativo}</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Integrantes: {(g.integrantes || []).map((i) => `${i.nombre} (${i.carnet})`).join(', ')}
                  </p>
                </div>

                {g.estado === 'FINALIZADO' && (
                  <div
                    className={`rounded-xl px-4 py-2.5 text-right border ${
                      g.resultado === 'APROBADO'
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                        : 'bg-red-50 border-red-400 text-red-950'
                    }`}
                  >
                    <div className="text-xs font-semibold">Nota Final Ponderada</div>
                    <div className="text-2xl font-extrabold">{Number(g.nota_final).toFixed(2)}</div>
                    <div className="text-xs font-bold">{g.resultado}</div>
                  </div>
                )}
              </div>

              {/* Resumen de las 3 etapas */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {ETAPAS_INFO.map((et) => {
                  const reg = g.evaluaciones?.find((e) => e.numero_etapa === et.numero);
                  return (
                    <div
                      key={et.numero}
                      className={`rounded-lg border p-3.5 ${
                        reg ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>{et.nombre}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800">{et.peso}</span>
                      </div>
                      {reg ? (
                        <div className="mt-2">
                          <div className="text-lg font-extrabold text-emerald-900">
                            {Number(reg.calificacion).toFixed(2)} / 10.00
                          </div>
                          {reg.observaciones && (
                            <p className="text-xs text-slate-600 mt-1">"{reg.observaciones}"</p>
                          )}
                        </div>
                      ) : (
                        <div className="mt-2 text-xs text-slate-400 italic">Pendiente de evaluar</div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Formulario para registrar la siguiente etapa pendiente */}
              {g.estado === 'EN_EJECUCION' && siguienteEtapa <= 3 && (
                <form
                  onSubmit={(e) => handleRegistrarEtapa(e, g.id, siguienteEtapa)}
                  className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3"
                >
                  <h4 className="font-bold text-sm text-slate-900">
                    Registrar Calificación: {ETAPAS_INFO[siguienteEtapa - 1].nombre} ({ETAPAS_INFO[siguienteEtapa - 1].peso})
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nota (0.00 a 10.00)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="10"
                        required
                        value={calificacion}
                        onChange={(e) => setCalificacion(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Observaciones Académicas
                      </label>
                      <input
                        type="text"
                        value={observaciones}
                        onChange={(e) => setObservaciones(e.target.value)}
                        placeholder="Comentarios de retroalimentación para el grupo..."
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={enviando || !isOnline}
                    className="px-4 py-2 rounded-lg bg-ues-red hover:bg-ues-dark disabled:bg-slate-400 text-white text-xs font-bold shadow"
                  >
                    {enviando ? 'Guardando calificación...' : `Guardar Calificación Etapa ${siguienteEtapa}`}
                  </button>
                </form>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
