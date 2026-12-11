const { AppError } = require('./errors');

const CAMPUS_ROLE_MAP = Object.freeze({
  ESTUDIANTE: 'ESTUDIANTE',
  DIRECTOR_ESCUELA: 'DIRECTOR',
  DOCENTE_ASESOR: 'DOCENTE_ASESOR',
  DOCENTE: 'DOCENTE_ASESOR'
});

async function findLinkedCampusUser(pool, issuer, subject) {
  const { rows } = await pool.query(
    `SELECT u.id, u.sub_idp, u.identificador_institucional, u.nombre_completo,
            u.correo, u.rol, u.escuela_id, u.activo,
            e.codigo AS escuela_codigo, e.nombre AS escuela_nombre
     FROM campus_identity_links l
     JOIN usuarios u ON u.id = l.usuario_id
     JOIN escuelas e ON e.id = u.escuela_id
     WHERE l.issuer = $1 AND l.subject = $2`,
    [issuer, subject]
  );
  return rows;
}

async function getLinkedCampusUser(pool, issuer, subject, campusRoles, verifiedEmail = null) {
  let rows = await findLinkedCampusUser(pool, issuer, subject);

  const rolesLocales = new Set(
    campusRoles
      .filter((role) => Object.prototype.hasOwnProperty.call(CAMPUS_ROLE_MAP, role))
      .map((role) => CAMPUS_ROLE_MAP[role])
  );

  if (
    rows.length === 0 &&
    rolesLocales.has('DOCENTE_ASESOR') &&
    typeof verifiedEmail === 'string' &&
    verifiedEmail
  ) {
    await pool.query(
      'SELECT public.link_verified_docente_campus_identity($1, $2, $3)',
      [issuer, subject, verifiedEmail]
    );
    rows = await findLinkedCampusUser(pool, issuer, subject);
  }

  if (rows.length !== 1 || !rows[0].activo) {
    throw new AppError(403, 'ERR_USUARIO_NO_HABILITADO', 'La cuenta local no está vinculada o está inactiva.');
  }

  if (!rolesLocales.has(rows[0].rol)) {
    throw new AppError(403, 'ERR_ROL_NO_HABILITADO', 'La cuenta no tiene un rol de Campus habilitado para este sistema.');
  }

  return rows[0];
}

module.exports = { CAMPUS_ROLE_MAP, getLinkedCampusUser };
