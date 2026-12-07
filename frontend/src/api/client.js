import axios from 'axios';

// Almacenamiento EXCLUSIVO en memoria RAM (RESTR-05 / RNF-03: prohibido localStorage/sessionStorage para tokens)
let accessTokenMem = null;
let onUnauthorizedCallback = null;

export function setAccessToken(token) {
  accessTokenMem = token || null;
}

export function getAccessToken() {
  return accessTokenMem;
}

export function clearSessionMemory() {
  accessTokenMem = null;
}

export function registerUnauthorizedHandler(cb) {
  onUnauthorizedCallback = cb;
}

export const api = axios.create({
  baseURL: '/api/v1',
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json'
  }
});

api.interceptors.request.use((config) => {
  if (accessTokenMem) {
    config.headers.Authorization = `Bearer ${accessTokenMem}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const data = error?.response?.data;

    if (status === 401 && onUnauthorizedCallback) {
      clearSessionMemory();
      onUnauthorizedCallback(data?.mensaje || 'Su sesión expiró o fue revocada. Inicie sesión nuevamente.');
    }

    const normalized = {
      status: status || 0,
      errorCode: data?.error_code || (error.code === 'ERR_NETWORK' ? 'ERR_SIN_CONEXION' : 'ERR_RED'),
      mensaje:
        data?.mensaje ||
        (error.code === 'ERR_NETWORK'
          ? 'No hay conexión con el servidor institucional. Verifique su red.'
          : 'Error inesperado al comunicarse con el servidor.'),
      detalle: data?.detalle || null,
      nodo: error?.response?.headers?.['x-nodo-id'] || null
    };

    return Promise.reject(normalized);
  }
);
