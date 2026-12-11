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

  async function consultarDocentesElegibles(escuelaId, maxHoras = 14, identificadoresDocentes = []) {
    try {
      // STUB: llamada intacta al ecosistema de prueba (sin Bearer ni rutas del Grupo 08)
      if (config.EXTERNAL_APIS_MODE === 'STUB') {
        const resp = await axios.get(
          `${config.CARGA_STUB_API_URL}/api/v1/escuelas/${encodeURIComponent(escuelaId)}/docentes-elegibles`,
          { timeout, params: { maxHoras } }
        );
        if (!Array.isArray(resp.data)) {
          throw new AppError(503, 'ERR_SERVICIO_EXTERNO_NO_DISPONIBLE', 'Respuesta inválida de Carga Académica.', {
            servicio: 'CARGA_ACADEMICA',
            causa: 'CONTRATO_INVALIDO'
          });
        }
        return resp.data;
      }

      // REAL: integración directa con Carga Académica (Grupo 08)
      const cicloId = config.CARGA_CICLO_ACTIVO;
      if (!cicloId) {
        throw new AppError(503, 'ERR_SERVICIO_EXTERNO_NO_DISPONIBLE', 'CARGA_CICLO_ACTIVO no está configurado.', {
          servicio: 'CARGA_ACADEMICA',
          causa: 'CONFIGURACION_INVALIDA'
        });
      }

      // Normalizar baseUrl: quitar sufijo /api/v1/integraciones y slashes finales
      let baseUrl = String(config.CARGA_API_URL).replace(/\/+$/, '');
      if (baseUrl.endsWith('/api/v1/integraciones')) {
        baseUrl = baseUrl.slice(0, -'/api/v1/integraciones'.length);
      }
      baseUrl = baseUrl.replace(/\/+$/, '');

      const headers = {
        Authorization: `Bearer ${config.CARGA_API_TOKEN}`,
        Accept: 'application/json'
      };

      async function consultarCargaDocente(identificador) {
        let response;
        try {
          response = await axios.get(
            `${baseUrl}/api/v1/integraciones/docentes/${encodeURIComponent(identificador)}/carga`,
            { timeout, headers, params: { ciclo_id: cicloId } }
          );
        } catch (err) {
          if (err.response?.status === 404) return null;
          throw err;
        }

        const d = response.data || {};
        const totalHoras = Number(d.total_horas_aprobadas);
        const regla = d.regla_institucional;
        const topeEfectivo = Number(regla?.tope_efectivo_horas_clase);
        const horasDisponibles = Number(regla?.horas_disponibles_clase);
        if (
          d.total_horas_aprobadas === null ||
          d.total_horas_aprobadas === '' ||
          regla?.tope_efectivo_horas_clase === null ||
          regla?.horas_disponibles_clase === null ||
          !Number.isFinite(totalHoras) ||
          !Number.isFinite(topeEfectivo) ||
          !Number.isFinite(horasDisponibles) ||
          topeEfectivo < 0 ||
          horasDisponibles < 0 ||
          typeof regla?.puede_asesorar_nueva_tesis !== 'boolean' ||
          !d.docente ||
          typeof d.docente !== 'object' ||
          Array.isArray(d.docente)
        ) {
          throw new AppError(503, 'ERR_SERVICIO_EXTERNO_NO_DISPONIBLE', 'Respuesta inválida de Carga Académica.', {
            servicio: 'CARGA_ACADEMICA',
            causa: 'CONTRATO_INVALIDO'
          });
        }
        return {
          codigo: identificador,
          horasClase: totalHoras,
          topeEfectivoHorasClase: topeEfectivo,
          horasDisponiblesClase: horasDisponibles,
          puedeAsesorarNuevaTesis: regla.puede_asesorar_nueva_tesis
        };
      }

      let identificadores = [...new Set(
        identificadoresDocentes.filter((identificador) =>
          typeof identificador === 'string' && identificador.trim()
        ).map((identificador) => identificador.trim())
      )];

      if (identificadores.length === 0) {
        const ofertaResp = await axios.get(
          `${baseUrl}/api/v1/integraciones/oferta-academica/${encodeURIComponent(cicloId)}`,
          { timeout, headers }
        );
        const payload = ofertaResp.data;
        const oferta = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.oferta)
            ? payload.oferta
            : Array.isArray(payload?.data)
              ? payload.data
              : null;
        if (!oferta) {
          throw new AppError(503, 'ERR_SERVICIO_EXTERNO_NO_DISPONIBLE', 'Respuesta inválida de Carga Académica.', {
            servicio: 'CARGA_ACADEMICA',
            causa: 'CONTRATO_INVALIDO'
          });
        }
        identificadores = [...new Set(oferta.map((docente) =>
          docente.docente_carnet ||
          docente.carnet_empleado ||
          docente.docente?.carnet ||
          docente.docente_identificador
        ).filter((identificador) => typeof identificador === 'string' && identificador.trim()))];
      }

      const resultado = (await Promise.all(identificadores.map(consultarCargaDocente)))
        .filter((docente) => docente !== null);

      const elegibles = resultado.filter((docente) =>
        docente.puedeAsesorarNuevaTesis &&
        docente.horasDisponiblesClase > 0 &&
        docente.horasClase < docente.topeEfectivoHorasClase
      );
      return maxHoras === undefined
        ? elegibles
        : elegibles.filter((docente) => docente.horasClase < maxHoras);
    } catch (err) {
      throw mapExternalError('Carga Académica (INT-04/INT-05)', err);
    }
  }

  return {
    fuenteCarga: config.EXTERNAL_APIS_MODE === 'REAL' ? 'GRUPO_08' : 'STUB',
    consultarPersona,
    consultarSolvenciaColecturia,
    consultarSolvenciaBiblioteca,
    consultarDocentesElegibles
  };
}

module.exports = { createExternosAdapter };
