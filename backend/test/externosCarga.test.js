const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { createExternosAdapter } = require('../src/adapters/externos');

const commonConfig = {
  EXTERNAL_TIMEOUT_MS: 5000,
  CARGA_API_URL: 'https://asignacion.campus.dpdns.org:8443',
  CARGA_STUB_API_URL: 'http://127.0.0.1:4000',
  CARGA_API_TOKEN: 'test-service-token',
  CARGA_CICLO_ACTIVO: '2026-02'
};

test('real Carga adapter reads oferta envelope, sends Bearer, and maps eligibility', async () => {
  const originalGet = axios.get;
  const calls = [];
  axios.get = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/oferta-academica/2026-02')) {
      return { data: { ciclo_id: '2026-02', total_grupos: 2, oferta: [{ docente_carnet: 'D-001' }, { docente_carnet: 'D-002' }] } };
    }
    const carnet = decodeURIComponent(url.split('/docentes/')[1].split('/carga')[0]);
    return {
      data: {
        total_horas_aprobadas: carnet === 'D-001' ? 9 : 5,
        regla_institucional: {
          tope_efectivo_horas_clase: 14,
          horas_disponibles_clase: carnet === 'D-001' ? 5 : 9,
          puede_asesorar_nueva_tesis: carnet === 'D-001'
        },
        docente: { carnet }
      }
    };
  };

  try {
    const adapter = createExternosAdapter({ ...commonConfig, EXTERNAL_APIS_MODE: 'REAL' });
    const docentes = await adapter.consultarDocentesElegibles(1, 14);

    assert.equal(calls.length, 3);
    assert.equal(calls[0].url, 'https://asignacion.campus.dpdns.org:8443/api/v1/integraciones/oferta-academica/2026-02');
    assert.equal(calls[1].url, 'https://asignacion.campus.dpdns.org:8443/api/v1/integraciones/docentes/D-001/carga');
    assert.deepEqual(calls[1].options.params, { ciclo_id: '2026-02' });
    assert.ok(calls.every((call) => call.options.headers.Authorization === 'Bearer test-service-token'));
    assert.deepEqual(docentes, [{
      codigo: 'D-001',
      horasClase: 9,
      topeEfectivoHorasClase: 14,
      horasDisponiblesClase: 5,
      puedeAsesorarNuevaTesis: true
    }]);
  } finally {
    axios.get = originalGet;
  }
});

test('real Carga adapter looks up provided local identifiers and treats unknown docentes as unavailable', async () => {
  const originalGet = axios.get;
  const calls = [];
  axios.get = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/UNKNOWN/')) {
      const error = new Error('not found');
      error.response = { status: 404 };
      throw error;
    }
    return {
      data: {
        total_horas_aprobadas: 6,
        regla_institucional: {
          tope_efectivo_horas_clase: 14,
          horas_disponibles_clase: 8,
          puede_asesorar_nueva_tesis: true
        },
        docente: { carnet: 'D-003' }
      }
    };
  };

  try {
    const adapter = createExternosAdapter({ ...commonConfig, EXTERNAL_APIS_MODE: 'REAL' });
    const docentes = await adapter.consultarDocentesElegibles(1, 14, ['D-003', 'UNKNOWN']);

    assert.equal(calls.length, 2);
    assert.ok(calls.every((call) => call.url.includes('/api/v1/integraciones/docentes/')));
    assert.ok(calls.every((call) => call.options.headers.Authorization === 'Bearer test-service-token'));
    assert.ok(calls.every((call) => call.options.params.ciclo_id === '2026-02'));
    assert.deepEqual(docentes, [{
      codigo: 'D-003',
      horasClase: 6,
      topeEfectivoHorasClase: 14,
      horasDisponiblesClase: 8,
      puedeAsesorarNuevaTesis: true
    }]);
  } finally {
    axios.get = originalGet;
  }
});

test('STUB mode keeps using the local stub URL and does not send the live token', async () => {
  const originalGet = axios.get;
  let call;
  axios.get = async (url, options) => {
    call = { url, options };
    return { data: [] };
  };

  try {
    const adapter = createExternosAdapter({ ...commonConfig, EXTERNAL_APIS_MODE: 'STUB' });
    assert.deepEqual(await adapter.consultarDocentesElegibles(3, 14), []);
    assert.equal(call.url, 'http://127.0.0.1:4000/api/v1/escuelas/3/docentes-elegibles');
    assert.equal(call.options.headers, undefined);
  } finally {
    axios.get = originalGet;
  }
});
