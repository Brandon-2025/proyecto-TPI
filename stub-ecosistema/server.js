const express = require('express');
const crypto = require('crypto');
const { generateKeyPair, exportJWK, SignJWT } = require('jose');

const app = express();
app.use(express.json());

const ISSUER_URL = process.env.IDP_ISSUER_URL || 'http://127.0.0.1:4000';

let privateKey;
let publicJwk;

const defaultOverrides = () => ({
  personas: {
    ER21001: { carnet: 'ER21001', nombres: 'Estudiante Prueba 01', apellidos: 'EISI', estado: 'ACTIVO', calidad: 'EGRESADO', tipoPersona: 'ESTUDIANTE', escuelaId: 1, facultadId: 1 },
    ER21002: { carnet: 'ER21002', nombres: 'Estudiante Prueba 02', apellidos: 'EISI', estado: 'ACTIVO', calidad: 'EGRESADO', tipoPersona: 'ESTUDIANTE', escuelaId: 1, facultadId: 1 },
    ER21003: { carnet: 'ER21003', nombres: 'Estudiante Prueba 03', apellidos: 'EISI', estado: 'ACTIVO', calidad: 'EGRESADO', tipoPersona: 'ESTUDIANTE', escuelaId: 1, facultadId: 1 },
    ER21004: { carnet: 'ER21004', nombres: 'Estudiante Prueba 04', apellidos: 'EISI', estado: 'ACTIVO', calidad: 'EGRESADO', tipoPersona: 'ESTUDIANTE', escuelaId: 1, facultadId: 1 },
    ER21005: { carnet: 'ER21005', nombres: 'Estudiante Prueba 05', apellidos: 'EISI', estado: 'ACTIVO', calidad: 'EGRESADO', tipoPersona: 'ESTUDIANTE', escuelaId: 1, facultadId: 1 },
    ER21006: { carnet: 'ER21006', nombres: 'Estudiante Prueba 06', apellidos: 'EISI', estado: 'ACTIVO', calidad: 'EGRESADO', tipoPersona: 'ESTUDIANTE', escuelaId: 1, facultadId: 1 },
    IN21007: { carnet: 'IN21007', nombres: 'Estudiante Prueba 07', apellidos: 'EII',  estado: 'ACTIVO', calidad: 'EGRESADO', tipoPersona: 'ESTUDIANTE', escuelaId: 2, facultadId: 1 },
    ER21008: { carnet: 'ER21008', nombres: 'Estudiante Prueba 08', apellidos: 'EISI', estado: 'ACTIVO', calidad: 'EGRESADO', tipoPersona: 'ESTUDIANTE', escuelaId: 1, facultadId: 1 },
    JP21008: { carnet: 'JP21008', nombres: 'Jose', apellidos: 'Perez', estado: 'ACTIVO', calidad: 'EGRESADO', tipoPersona: 'ESTUDIANTE', escuelaId: 1, facultadId: 1 }
  },
  colecturia: {
    JP21008: {
      carnet: 'JP21008',
      solvente: false,
      fechaConsulta: new Date().toISOString(),
      moras: [{ concepto: 'Mora matrícula PG-2026-II', ciclo: 'II-2026', monto: 35.0, fechaVencimiento: '2026-08-15' }]
    }
  },
  biblioteca: {},
  cargaDocentes: {
    DOC002: 10,
    DOC003: 8,
    DOC004: 12,
    DOC005: 8,
    DOC201: 8
  },
  fallos: {
    INT02: 'NINGUNO',
    INT03: 'NINGUNO',
    INT04: 'NINGUNO',
    INT06: 'NINGUNO'
  }
});

let state = defaultOverrides();

const idpUsers = {
  ADM001:  { sub: 'sub-admin-01',   carnet: 'ADM001',  name: 'Admin Sistema Prueba',      email: 'admin@ues.edu.sv',      rol: 'ADMINISTRADOR',       escuelaId: 1 },
  DOC001:  { sub: 'sub-dir-eisi',   carnet: 'DOC001',  name: 'Director EISI Prueba',      email: 'dir.eisi@ues.edu.sv',   rol: 'DIRECTOR',            escuelaId: 1 },
  DOC002:  { sub: 'sub-coord-eisi', carnet: 'DOC002',  name: 'Coord General EISI Prueba', email: 'coord.eisi@ues.edu.sv', rol: 'COORDINADOR_GENERAL', escuelaId: 1 },
  DOC003:  { sub: 'sub-asesor-01',  carnet: 'DOC003',  name: 'Asesor Libre Uno EISI',     email: 'asesor1@ues.edu.sv',    rol: 'DOCENTE_ASESOR',      escuelaId: 1 },
  DOC004:  { sub: 'sub-asesor-02',  carnet: 'DOC004',  name: 'Asesor Libre Dos EISI',     email: 'asesor2@ues.edu.sv',    rol: 'DOCENTE_ASESOR',      escuelaId: 1 },
  DOC005:  { sub: 'sub-asesor-03',  carnet: 'DOC005',  name: 'Asesor Ocupado EISI',       email: 'asesor3@ues.edu.sv',    rol: 'DOCENTE_ASESOR',      escuelaId: 1 },
  DOC201:  { sub: 'sub-doc-eii',    carnet: 'DOC201',  name: 'Docente Otra Escuela EII',  email: 'doc.eii@ues.edu.sv',    rol: 'DOCENTE_ASESOR',      escuelaId: 2 },
  ER21001: { sub: 'sub-est-01',     carnet: 'ER21001', name: 'Estudiante Prueba 01 EISI', email: 'er21001@ues.edu.sv',    rol: 'ESTUDIANTE',          escuelaId: 1 },
  ER21002: { sub: 'sub-est-02',     carnet: 'ER21002', name: 'Estudiante Prueba 02 EISI', email: 'er21002@ues.edu.sv',    rol: 'ESTUDIANTE',          escuelaId: 1 },
  ER21003: { sub: 'sub-est-03',     carnet: 'ER21003', name: 'Estudiante Prueba 03 EISI', email: 'er21003@ues.edu.sv',    rol: 'ESTUDIANTE',          escuelaId: 1 },
  ER21004: { sub: 'sub-est-04',     carnet: 'ER21004', name: 'Estudiante Prueba 04 EISI', email: 'er21004@ues.edu.sv',    rol: 'ESTUDIANTE',          escuelaId: 1 },
  ER21005: { sub: 'sub-est-05',     carnet: 'ER21005', name: 'Estudiante Prueba 05 EISI', email: 'er21005@ues.edu.sv',    rol: 'ESTUDIANTE',          escuelaId: 1 },
  ER21006: { sub: 'sub-est-06',     carnet: 'ER21006', name: 'Estudiante Prueba 06 EISI', email: 'er21006@ues.edu.sv',    rol: 'ESTUDIANTE',          escuelaId: 1 },
  IN21007: { sub: 'sub-est-07',     carnet: 'IN21007', name: 'Estudiante Prueba 07 EII',  email: 'in21007@ues.edu.sv',    rol: 'ESTUDIANTE',          escuelaId: 2 },
  ER21008: { sub: 'sub-est-08',     carnet: 'ER21008', name: 'Estudiante Prueba 08 EISI', email: 'er21008@ues.edu.sv',    rol: 'ESTUDIANTE',          escuelaId: 1 }
};

async function simularFallo(modo, res) {
  if (modo === 'TIMEOUT') {
    await new Promise((r) => setTimeout(r, 6500));
    return true;
  }
  if (modo === 'HTTP_500') {
    res.status(500).json({ error: 'Simulated internal error' });
    return true;
  }
  if (modo === 'CONTRATO_INVALIDO') {
    res.status(200).json({ inesperado: true });
    return true;
  }
  return false;
}

app.get('/health', (_req, res) => res.json({ status: 'OK', service: 'stub-ecosistema-ues' }));

app.post('/__control/reset', (_req, res) => {
  state = defaultOverrides();
  res.json({ ok: true });
});

app.post('/__control/config', (req, res) => {
  const { personas, colecturia, biblioteca, cargaDocentes, fallos } = req.body || {};
  if (personas) Object.assign(state.personas, personas);
  if (colecturia) Object.assign(state.colecturia, colecturia);
  if (biblioteca) Object.assign(state.biblioteca, biblioteca);
  if (cargaDocentes) Object.assign(state.cargaDocentes, cargaDocentes);
  if (fallos) Object.assign(state.fallos, fallos);
  res.json({ ok: true, state });
});

app.get('/.well-known/openid-configuration', (_req, res) => {
  res.json({
    issuer: ISSUER_URL,
    jwks_uri: `${ISSUER_URL}/.well-known/jwks.json`,
    token_endpoint: `${ISSUER_URL}/token`
  });
});

app.get('/.well-known/jwks.json', (_req, res) => {
  res.json({ keys: [publicJwk] });
});

app.post('/token', async (req, res) => {
  const { grant_type, identificador, password, expires_in_sec, scope } = req.body || {};

  if (grant_type === 'client_credentials') {
    const token = await new SignJWT({ scope: scope || 'proceso-grado:read', client_id: req.body.client_id || 'm2m-client' })
      .setProtectedHeader({ alg: 'RS256', kid: 'ues-stub-key-1' })
      .setIssuer(ISSUER_URL)
      .setAudience('proceso-grado-api')
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey);
    return res.json({ access_token: token, token_type: 'Bearer', expires_in: 900 });
  }

  const key = (identificador || '').toUpperCase();
  const user = idpUsers[key];
  if (!user || (password && password !== 'ClaveGrado2026!')) {
    return res.status(401).json({ error: 'invalid_grant', error_description: 'Credenciales institucionales inválidas' });
  }

  const now = Math.floor(Date.now() / 1000);
  const exp = typeof expires_in_sec === 'number' ? now + expires_in_sec : now + 900;

  const token = await new SignJWT({
    sub: user.sub,
    carnet: user.carnet,
    name: user.name,
    email: user.email,
    rol: user.rol,
    escuelaId: user.escuelaId
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'ues-stub-key-1' })
    .setIssuer(ISSUER_URL)
    .setAudience('proceso-grado-api')
    .setJti(crypto.randomUUID())
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(privateKey);

  res.json({ access_token: token, token_type: 'Bearer', expires_in: exp - now, user });
});

app.get('/api/v1/personas/:carnet', async (req, res) => {
  if (await simularFallo(state.fallos.INT02, res)) return;
  const carnet = req.params.carnet.toUpperCase();
  const p = state.personas[carnet] || {
    carnet,
    nombres: `Estudiante ${carnet}`,
    apellidos: 'UES',
    estado: 'ACTIVO',
    calidad: 'EGRESADO',
    tipoPersona: 'ESTUDIANTE',
    escuelaId: 1,
    facultadId: 1
  };
  res.json(p);
});

app.get('/api/v1/escuelas/:escuelaId/docentes', async (req, res) => {
  if (await simularFallo(state.fallos.INT02, res)) return;
  const escuelaId = Number(req.params.escuelaId);
  const docentes = Object.values(idpUsers)
    .filter((u) => u.escuelaId === escuelaId && ['DOCENTE_ASESOR', 'COORDINADOR_GENERAL', 'DIRECTOR'].includes(u.rol))
    .map((d) => ({ codigo: d.carnet, nombre: d.name, estado: 'ACTIVO', escuelaId: d.escuelaId }));
  res.json(docentes);
});

app.get('/api/v1/solvencias/:carnet', async (req, res) => {
  if (await simularFallo(state.fallos.INT03, res)) return;
  const carnet = req.params.carnet.toUpperCase();
  const data = state.colecturia[carnet] || {
    carnet,
    solvente: true,
    fechaConsulta: new Date().toISOString(),
    moras: []
  };
  res.json(data);
});

app.get('/api/v1/usuarios/:carnet/solvencia', async (req, res) => {
  if (await simularFallo(state.fallos.INT04, res)) return;
  const carnet = req.params.carnet.toUpperCase();
  const data = state.biblioteca[carnet] || {
    carnet,
    solvente: true,
    multas: [],
    prestamosVencidos: []
  };
  res.json(data);
});

app.get('/api/v1/escuelas/:escuelaId/docentes-elegibles', async (req, res) => {
  if (await simularFallo(state.fallos.INT06, res)) return;
  const escuelaId = Number(req.params.escuelaId);
  const maxHoras = Number(req.query.maxHoras || 14);
  const elegibles = Object.values(idpUsers)
    .filter((u) => u.escuelaId === escuelaId && ['DOCENTE_ASESOR', 'COORDINADOR_GENERAL'].includes(u.rol))
    .map((d) => ({
      codigo: d.carnet,
      nombre: d.name,
      horasClase: state.cargaDocentes[d.carnet] ?? 8
    }))
    .filter((d) => d.horasClase < maxHoras);
  res.json(elegibles);
});

(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  publicJwk = await exportJWK(pair.publicKey);
  publicJwk.kid = 'ues-stub-key-1';
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';

  app.listen(4000, () => {
    console.log(`Stub Ecosistema UES (INT-01..INT-06) activo en puerto 4000 (issuer: ${ISSUER_URL})`);
  });
})();