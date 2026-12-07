import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import AlertBanner from '../components/AlertBanner';

export default function GrupoAfinidadPage({ usuario, isOnline, onNodoUpdate }) {
  const [data, setData] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const [temaTentativo, setTemaTentativo] = useState('');
  const [companeros, setCompaneros] = useState(['']);

  async function cargarGrupo() {
    setCargando(true);
    setError(null);
    try {
      const resp = await api.get('/grupos/me');
      onNodoUpdate(resp.headers['x-nodo-id']);
      setData(resp.data);
    } catch (err) {
      setError(err);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarGrupo();
  }, []);

  function actualizarCompanero(idx, valor) {
    const copia = [...companeros];
    copia[idx] = valor.toUpperCase();
    setCompaneros(copia);
  }

  function agregarCampoCompanero() {
    if (companeros.length < 3) {
      setCompaneros([...companeros, '']);
    }
  }

  function quitarCampoCompanero(idx) {
    if (companeros.length > 1) {
      setCompaneros(companeros.filter((_, i) => i !== idx));
    }
  }

  async function handleCrearGrupo(e) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setEnviando(true);
    try {
      const resp = await api.post('/grupos', {
        temaTentativo,
        carnetsCompaneros: companeros.filter((c) => c.trim() !== '')
      });
      onNodoUpdate(resp.headers['x-nodo-id']);
      setSuccess(`Grupo ${resp.data.codigo_grupo} creado en estado EN_FORMACION. Esperando aceptación de compañeros.`);
      await cargarGrupo();
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  }

  async function handleResponderInvitacion(grupoId, decision) {
    setError(null);
    setSuccess(null);
    setEnviando(true);
    try {
      const resp = await api.patch(`/grupos/${grupoId}/miembros/me`, { decision });
      onNodoUpdate(resp.headers['x-nodo-id']);
      setSuccess(
        decision === 'ACEPTAR'
          ? `Invitación aceptada. Estado actual del grupo: ${resp.data.estado}.`
          : 'Has rechazado la invitación al grupo.'
      );
      await cargarGrupo();
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  }

  if (cargando) {
    return <div className="p-6 text-center text-sm text-slate-500">Cargando información de grupo de trabajo de grado...</div>;
  }

  const grupo = data?.grupo;
  const miRegistro = grupo?.miembros?.find((m) => m.usuario_id === usuario.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900">CU-02: Conformación de Grupo por Afinidad</h2>
          <p className="text-xs text-slate-500">
            Reglas RN-03 a RN-05: 2 a 4 integrantes de la misma escuela ({usuario.escuela_codigo}), aceptación unánime.
          </p>
        </div>
        <button
          onClick={cargarGrupo}
          disabled={!isOnline}
          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold"
        >
          ↻ Actualizar estado
        </button>
      </div>

      <AlertBanner error={error} success={success} onClose={() => { setError(null); setSuccess(null); }} />

      {!data?.inscripcionActiva ? (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-5 text-sm text-amber-900">
          Debe formalizar primero su inscripción en la pestaña <strong>Inscripción (CU-01)</strong> antes de conformar o unirse a un grupo.
        </div>
      ) : grupo ? (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-extrabold text-lg text-ues-red">{grupo.codigo_grupo}</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    grupo.estado === 'OFICIALIZADO' || grupo.estado === 'EN_EJECUCION'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {grupo.estado}
                </span>
              </div>
              <h3 className="font-bold text-slate-900 mt-1">{grupo.tema_tentativo}</h3>
              {grupo.asesor_nombre && (
                <p className="text-xs text-slate-600 mt-1">
                  <strong>Docente Asesor Asignado:</strong> {grupo.asesor_nombre} ({grupo.asesor_codigo})
                </p>
              )}
            </div>
            {grupo.nota_final !== null && (
              <div className="bg-slate-900 text-white rounded-lg px-4 py-2 text-right">
                <div className="text-xs text-slate-300">Nota Final</div>
                <div className="text-xl font-extrabold">{Number(grupo.nota_final).toFixed(2)}</div>
                <div className="text-xs font-bold text-emerald-400">{grupo.resultado}</div>
              </div>
            )}
          </div>

          {/* Alerta de invitación pendiente para el usuario actual */}
          {miRegistro?.estado_invitacion === 'PENDIENTE' && (
            <div className="bg-blue-50 border-2 border-blue-400 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h4 className="font-bold text-blue-950 text-sm">Tienes una invitación pendiente a este grupo</h4>
                <p className="text-xs text-blue-800 mt-0.5">
                  Cuando todos los integrantes acepten, el grupo pasará automáticamente a estado <strong>OFICIALIZADO</strong>.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleResponderInvitacion(grupo.id, 'ACEPTAR')}
                  disabled={enviando || !isOnline}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow"
                >
                  ✓ Aceptar Invitación
                </button>
                <button
                  onClick={() => handleResponderInvitacion(grupo.id, 'RECHAZAR')}
                  disabled={enviando || !isOnline}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow"
                >
                  ✕ Rechazar
                </button>
              </div>
            </div>
          )}

          {/* Lista de integrantes */}
          <div>
            <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Integrantes del Grupo</h4>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {grupo.miembros.map((m) => (
                <div key={m.id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <span className="font-mono font-bold text-slate-800 mr-2">{m.carnet}</span>
                    <span className="font-medium text-slate-900">{m.nombre_completo}</span>
                    {m.es_coordinador && (
                      <span className="ml-2 px-2 py-0.5 rounded bg-slate-800 text-white text-xs font-semibold">
                        Coordinador
                      </span>
                    )}
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      m.estado_invitacion === 'ACEPTADO'
                        ? 'bg-emerald-100 text-emerald-800'
                        : m.estado_invitacion === 'PENDIENTE'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {m.estado_invitacion}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* Formulario para crear grupo nuevo */
        <form onSubmit={handleCrearGrupo} className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4">
          <h3 className="font-bold text-slate-900">Crear Nuevo Grupo de Trabajo de Grado</h3>
          <p className="text-xs text-slate-500">
            Usted quedará registrado como <strong>Coordinador</strong> (1er integrante). Agregue entre 1 y 3 compañeros inscritos de su misma escuela.
          </p>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tema Tentativo de Investigación (mínimo 10 caracteres)
            </label>
            <input
              type="text"
              required
              minLength={10}
              value={temaTentativo}
              onChange={(e) => setTemaTentativo(e.target.value)}
              placeholder="Ej. Arquitectura Distribuida Tolerante a Fallos para Servicios Académicos"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ues-red"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">
                Carnets de Compañeros a Invitar (1 a 3 compañeros)
              </label>
              {companeros.length < 3 && (
                <button
                  type="button"
                  onClick={agregarCampoCompanero}
                  className="text-xs font-semibold text-ues-red hover:underline"
                >
                  + Agregar otro compañero
                </button>
              )}
            </div>

            {companeros.map((c, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  value={c}
                  onChange={(e) => actualizarCompanero(idx, e.target.value)}
                  placeholder={`Carnet compañero #${idx + 1} (Ej. ER21005)`}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-ues-red"
                />
                {companeros.length > 1 && (
                  <button
                    type="button"
                    onClick={() => quitarCampoCompanero(idx)}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-600 hover:bg-slate-100"
                  >
                    Quitar
                  </button>
                )}
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={enviando || !isOnline}
            className="px-5 py-2.5 rounded-lg bg-ues-red hover:bg-ues-dark disabled:bg-slate-400 text-white font-semibold text-sm transition shadow"
          >
            {enviando ? 'Creando grupo...' : 'Crear Grupo y Enviar Invitaciones'}
          </button>
        </form>
      )}
    </div>
  );
}
