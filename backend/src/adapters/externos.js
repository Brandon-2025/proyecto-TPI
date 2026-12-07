const axios = require('axios');
const { AppError } = require('../utils/errors');

function createExternosAdapter(config) {
  const timeout = config.EXTERNAL_TIMEOUT_MS;

  function mapExternalError(servicioNombre, err) {
    if (err instanceof AppError) return err;
    const isTimeout = err.code === 'ECONNABORTED' || (err.message && err.message.includes('timeout'));
    return new AppError(
      503,
      'ERR_SERVICIO_EXTERNO_NO_DISPONIBLE',
      `El servicio institucional de ${servicioNombre} no responde o tardó más de ${timeout} ms.`,
      { servicio: servicioNombre, causa: isTimeout ? 'TIMEOUT' : 'ERROR_CONEXION_O_5XX' }
    );
  }

  async function consultarPersona(carnet) {
    try {
      const resp = await axios.get(`${config.REGISTRO_API_URL}/api/v1/personas/${encodeURIComponent(carnet)}`, {
        timeout
      });
      const d = resp.data;
      if (!d || typeof d.estado !== 'string' || typeof d.calidad !== 'string' || typeof d.escuelaId !== 'number') {
        throw new AppError(503, 'ERR_SERVICIO_EXTERNO_NO_DISPONIBLE', 'Respuesta inválida de Registro de Personas.', {
          servicio: 'REGISTRO_PERSONAS',
          causa: 'CONTRATO_INVALIDO'
        });
      }
      return d;
    } catch (err) {
      throw mapExternalError('Registro de Personas (INT-02)', err);
    }
  }

  async function consultarSolvenciaColecturia(carnet) {
    try {
      const resp = await axios.get(`${config.COLECTURIA_API_URL}/api/v1/solvencias/${encodeURIComponent(carnet)}`, {
        timeout,
        headers: { 'X-Api-Key': config.COLECTURIA_API_KEY }
      });
      const d = resp.data;
      if (!d || typeof d.solvente !== 'boolean') {
        throw new AppError(503, 'ERR_SERVICIO_EXTERNO_NO_DISPONIBLE', 'Respuesta inválida de Colecturía.', {
          servicio: 'COLECTURIA',
          causa: 'CONTRATO_INVALIDO'
        });
      }
      return d;
    } catch (err) {
      throw mapExternalError('Colecturía (INT-03)', err);
    }
  }

  async function consultarSolvenciaBiblioteca(carnet) {
    try {
      const resp = await axios.get(
        `${config.BIBLIOTECA_API_URL}/api/v1/usuarios/${encodeURIComponent(carnet)}/solvencia`,
        {
          timeout,
          headers: { 'X-Api-Key': config.BIBLIOTECA_API_KEY }
        }
      );
      const d = resp.data;
      if (!d || typeof d.solvente !== 'boolean') {
        throw new AppError(503, 'ERR_SERVICIO_EXTERNO_NO_DISPONIBLE', 'Respuesta inválida de Biblioteca.', {
          servicio: 'BIBLIOTECA',
          causa: 'CONTRATO_INVALIDO'
        });
      }
      return d;
    } catch (err) {
      throw mapExternalError('Biblioteca (INT-04)', err);
    }
  }

  async function consultarDocentesElegibles(escuelaId, maxHoras = 14) {
    try {
      const resp = await axios.get(
        `${config.CARGA_API_URL}/api/v1/escuelas/${encodeURIComponent(escuelaId)}/docentes-elegibles`,
        {
          timeout,
          params: { maxHoras }
        }
      );
      if (!Array.isArray(resp.data)) {
        throw new AppError(503, 'ERR_SERVICIO_EXTERNO_NO_DISPONIBLE', 'Respuesta inválida de Carga Académica.', {
          servicio: 'CARGA_ACADEMICA',
          causa: 'CONTRATO_INVALIDO'
        });
      }
      return resp.data;
    } catch (err) {
      throw mapExternalError('Carga Académica (INT-06)', err);
    }
  }

  return {
    consultarPersona,
    consultarSolvenciaColecturia,
    consultarSolvenciaBiblioteca,
    consultarDocentesElegibles
  };
}

module.exports = { createExternosAdapter };
