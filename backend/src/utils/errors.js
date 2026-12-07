class AppError extends Error {
  constructor(status, errorCode, mensaje, detalle = null) {
    super(mensaje);
    this.status = status;
    this.errorCode = errorCode;
    this.mensaje = mensaje;
    this.detalle = detalle;
  }
}

function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error_code: err.errorCode,
      mensaje: err.mensaje,
      detalle: err.detalle
    });
  }

  // Errores de integridad PostgreSQL mapeados a contratos REST
  if (err && err.code) {
    if (err.code === '23505') {
      return res.status(409).json({
        error_code: 'ERR_CONFLICTO_UNICIDAD',
        mensaje: 'El registro entra en conflicto con una restricción de unicidad del sistema.',
        detalle: { constraint: err.constraint || null }
      });
    }
    if (err.code === '23514' || err.code === '22P02') {
      return res.status(422).json({
        error_code: 'ERR_REGLA_NEGOCIO',
        mensaje: 'Los datos incumplen una restricción de dominio institucional.',
        detalle: { constraint: err.constraint || null }
      });
    }
  }

  console.error(`[ERROR_NO_CONTROLADO][${req.headers['x-request-id'] || 'sin-id'}]`, err);
  return res.status(500).json({
    error_code: 'ERR_INTERNO_SERVIDOR',
    mensaje: 'Ocurrió un error interno al procesar la solicitud.',
    detalle: null
  });
}

module.exports = { AppError, errorHandler };
