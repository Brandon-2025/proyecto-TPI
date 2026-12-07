import React from 'react';

export default function AlertBanner({ error, success, onClose }) {
  if (!error && !success) return null;

  if (success) {
    return (
      <div className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-emerald-900 flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-sm">Operación exitosa</p>
          <p className="text-sm mt-0.5">{success}</p>
        </div>
        {onClose && (
          <button onClick={onClose} className="text-emerald-700 hover:text-emerald-950 font-bold text-sm">
            ✕
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mb-4 rounded-lg border border-red-300 bg-red-50 p-4 text-red-900 flex items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 text-xs font-mono font-bold rounded bg-red-200 text-red-900">
            HTTP {error.status || 'RED'} · {error.errorCode}
          </span>
        </div>
        <p className="font-semibold text-sm mt-1">{error.mensaje}</p>
        {error.detalle && (
          <pre className="mt-2 text-xs bg-white/80 border border-red-200 rounded p-2 overflow-x-auto">
            {JSON.stringify(error.detalle, null, 2)}
          </pre>
        )}
      </div>
      {onClose && (
        <button onClick={onClose} className="text-red-700 hover:text-red-950 font-bold text-sm">
          ✕
        </button>
      )}
    </div>
  );
}
