import axios from 'axios';

let csrfTokenMem = null;
let onUnauthorizedCallback = null;

export function setCsrfToken(token) {
  csrfTokenMem = token || null;
}

export function clearSessionMemory() {
  csrfTokenMem = null;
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
  if (csrfTokenMem && !['get', 'head', 'options'].includes((config.method || 'get').toLowerCase())) {
    config.headers['X-CSRF-Token'] = csrfTokenMem;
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
