import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import AlertBanner from '../components/AlertBanner';

export default function InscripcionPage({ isOnline, onNodoUpdate }) {
  const [estado, setEstado] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  async function cargarEstado() {
    setCargando(true);
    setError(null);
    try {
      const resp = await api.get('/inscripciones/me');
      onNodoUpdate(resp.headers['x-nodo-id']);
      setEstado(resp.data);
    } catch (err) {
      setError(err);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarEstado();
  }, []);

  async function handleInscribir() {
    setError(null);
    setSuccess(null);
    setEnviando(true);
    try {
      const resp = await api.post('/inscripciones');
      onNodoUpdate(resp.headers['x-nodo-id']);
      setSuccess(`Inscripción formalizada con código ${resp.data.codigo_inscripcion}.`);
      await cargarEstado();
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  }

  if (cargando) {
    return <div className="p-6 text-center text-sm text-slate-500">Consultando solvencias institucionales en tiempo real...</div>;
  }

  const reg = estado?.verificacion?.registro;
  const col = estado?.verificacion?.colecturia;
  const bib = estado?.verificacion?.biblioteca;
  const cumpleTodo =
    reg?.estado === 'ACTIVO' &&
    reg?.calidad === 'EGRESADO' &&
    col?.solvente === true &&
    bib?.solvente === true;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900">CU-01: Inscripción al Proceso de Grado</h2>
          <p className="text-xs text-slate-500">
            Período activo: <span className="font-semibold text-slate-800">{estado?.periodo?.codigo || 'Sin período abierto'}</span>
          </p>
        </div>
        <button
          onClick={cargarEstado}
          disabled={!isOnline}
          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold"
        >
          ↻ Revalidar solvencias
        </button>
      </div>

      <AlertBanner error={error} success={success} onClose={() => { setError(null); setSuccess(null); }} />

      {/* Si ya está inscrito, mostrar comprobante */}
      {estado?.inscripcion ? (
        <div className="bg-emerald-50 border-2 border-emerald-400 rounded-xl p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-xs font-bold">
                INSCRIPCIÓN ACTIVA
              </span>
              <h3 className="text-2xl font-extrabold text-emerald-950 mt-2">
                {estado.inscripcion.codigo_inscripcion}
              </h3>
              <p className="text-sm text-emerald-800 mt-1">
                Su inscripción al proceso de grado está formalizada. Ya puede pasar a la pestaña <strong>Mi Grupo (CU-02)</strong>.
              </p>
            </div>
            <div className="text-xs text-emerald-900 bg-white/80 rounded-lg p-3 border border-emerald-200 space-y-1">
              <div><strong>Solvencia Económica:</strong> Verificada (TRUE)</div>
              <div><strong>Solvencia Biblioteca:</strong> Verificada (TRUE)</div>
              <div><strong>Fecha registro:</strong> {new Date(estado.inscripcion.creado_en).toLocaleString()}</div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Tarjetas de verificación en tiempo real (INT-02, INT-03, INT-04) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* INT-02 Registro Académico */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-500">Registro Académico (INT-02)</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                    reg?.estado === 'ACTIVO' && reg?.calidad === 'EGRESADO'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-red-100 text-red-800'
                  }`}
                >
                  {reg?.calidad || 'N/D'} · {reg?.estado || 'N/D'}
                </span>
              </div>
              <p className="text-sm font-semibold text-slate-800 mt-3">
                {reg?.nombres} {reg?.apellidos}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Requisito RN-01: Estudiante ACTIVO con calidad EGRESADO.
              </p>
            </div>

            {/* INT-03 Colecturía */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-500">Colecturía (INT-03)</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                    col?.solvente ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                  }`}
                >
                  {col?.solvente ? 'SOLVENTE' : 'CON MORA'}
                </span>
              </div>
              {col?.solvente ? (
                <p className="text-sm text-slate-700 mt-3">Sin aranceles ni matrículas vencidas.</p>
              ) : (
                <ul className="mt-2 text-xs text-red-700 space-y-1">
                  {(col?.moras || []).map((m, idx) => (
                    <li key={idx}>• {m.concepto}: ${m.monto}</li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-slate-500 mt-2">Requisito RN-02: Solvencia económica obligatoria.</p>
            </div>

            {/* INT-04 Biblioteca */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-500">Biblioteca (INT-04)</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                    bib?.solvente ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                  }`}
                >
                  {bib?.solvente ? 'SOLVENTE' : 'PENDIENTE'}
                </span>
              </div>
              {bib?.solvente ? (
                <p className="text-sm text-slate-700 mt-3">Sin préstamos vencidos ni multas pendientes.</p>
              ) : (
                <p className="text-xs text-red-700 mt-2">Posee préstamos o multas pendientes en biblioteca.</p>
              )}
              <p className="text-xs text-slate-500 mt-2">Requisito RN-02: Solvencia bibliotecaria obligatoria.</p>
            </div>
          </div>

          {/* Botón de formalización */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Formalizar Inscripción en Período {estado?.periodo?.codigo}</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {cumpleTodo
                  ? 'Todas las validaciones institucionales se cumplen. Puede confirmar su inscripción.'
                  : 'Debe solventar los requisitos marcados en rojo antes de inscribirse.'}
              </p>
            </div>
            <button
              onClick={handleInscribir}
              disabled={!cumpleTodo || enviando || !isOnline}
              className="px-5 py-2.5 rounded-lg bg-ues-red hover:bg-ues-dark disabled:bg-slate-300 disabled:text-slate-500 text-white font-semibold text-sm transition shadow"
            >
              {enviando ? 'Registrando inscripción...' : 'Confirmar Inscripción al Proceso de Grado'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
