// Agrega a los campos «Plan de tratamiento» ya configurados en formularios el hijo que carga y guarda las secciones
// del plan (seccionesAsociadas), que necesita el orden fijo de las secciones. Los campos agregados después de este
// cambio ya lo traen. Solo agrega lo que falta: se puede correr más de una vez.
//
// Uso (la URL es obligatoria y no se lee del .env, para no apuntar a otra instancia por error):
//   NOCOBASE_URL=https://staging.ejemplo.cl NOCOBASE_EMAIL=... NOCOBASE_PASSWORD=... node scripts/actualizar-esquemas.mjs
//   (o NOCOBASE_TOKEN=<token de API> en lugar de email y contraseña)
//
// Requiere que ya exista la colección seccionesPlan (scripts/crear-colecciones.mjs).

const URL_BASE = process.env.NOCOBASE_URL?.replace(/\/$/, '');
if (!URL_BASE) {
  console.error('Falta NOCOBASE_URL: indica explícitamente la instancia a actualizar.');
  process.exit(1);
}

const CAMPO = 'OdontogramaPlanField';
const HIJO = 'seccionesAsociadas';

let TOKEN;

async function token() {
  if (process.env.NOCOBASE_TOKEN) return process.env.NOCOBASE_TOKEN;
  const respuesta = await fetch(`${URL_BASE}/api/auth:signIn`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Authenticator': 'basic' },
    body: JSON.stringify({ account: process.env.NOCOBASE_EMAIL, password: process.env.NOCOBASE_PASSWORD }),
  });
  const cuerpo = await respuesta.json();
  if (!cuerpo?.data?.token) throw new Error(`No se pudo iniciar sesión: ${JSON.stringify(cuerpo)}`);
  return cuerpo.data.token;
}

async function api(accion, { params = {}, values } = {}) {
  const query = new URLSearchParams(params).toString();
  const respuesta = await fetch(`${URL_BASE}/api/${accion}${query ? `?${query}` : ''}`, {
    method: values ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: values ? JSON.stringify(values) : undefined,
  });
  const cuerpo = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(`${accion}: ${respuesta.status} ${JSON.stringify(cuerpo)}`);
  return cuerpo.data;
}

async function main() {
  console.log(`Instancia: ${URL_BASE}`);
  TOKEN = await token();
  const campos = await api('uiSchemas:list', { params: { filter: JSON.stringify({ 'schema.x-component': CAMPO }), paginate: 'false' } });
  console.log(`Campos «Plan de tratamiento» configurados: ${campos.length}`);
  for (const { 'x-uid': uid } of campos) {
    const esquema = await api(`uiSchemas:getJsonSchema/${uid}`);
    if (esquema?.properties?.[HIJO]) {
      console.log(`= ${uid}: ya tiene ${HIJO}`);
      continue;
    }
    await api(`uiSchemas:insertAdjacent/${uid}`, {
      params: { position: 'beforeEnd' },
      values: {
        schema: {
          name: HIJO,
          type: 'array',
          'x-collection-field': `planesTratamiento.${HIJO}`,
          'x-component-props': { mode: 'Nester' },
        },
      },
    });
    console.log(`+ ${uid}: se agrega ${HIJO}`);
  }
  console.log('\nListo.');
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});
