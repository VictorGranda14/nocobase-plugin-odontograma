// Crea las colecciones del odontograma en una instancia NocoBase 1.x mediante su API,
// con las mismas definiciones que genera la interfaz. En las que ya existen, solo agrega los campos que falten
// y las opciones nuevas de los campos de selección, y quita las opciones retiradas.
//
// Uso:
//   NOCOBASE_URL=https://staging.ejemplo.cl NOCOBASE_EMAIL=... NOCOBASE_PASSWORD=... node scripts/crear-colecciones.mjs
//   (o NOCOBASE_TOKEN=<token de API> en lugar de email y contraseña)
//
// Requiere que ya existan las colecciones fichasClinicas y paciente.
import { loadEnvFile } from 'node:process';

// El archivo .env es opcional: basta con las variables del entorno, que tienen prioridad.
try {
  loadEnvFile();
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const URL_BASE = (process.env.NOCOBASE_URL || 'http://localhost:13001').replace(/\/$/, '');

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

let TOKEN;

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

// Campos de sistema que la interfaz añade a toda colección «general».
const camposSistema = () => [
  {
    name: 'id',
    type: 'bigInt',
    interface: 'integer',
    autoIncrement: true,
    primaryKey: true,
    allowNull: false,
    uiSchema: { type: 'number', title: '{{t("ID")}}', 'x-component': 'InputNumber', 'x-read-pretty': true },
  },
  {
    name: 'createdAt',
    type: 'date',
    interface: 'createdAt',
    field: 'createdAt',
    uiSchema: { type: 'datetime', title: '{{t("Created at")}}', 'x-component': 'DatePicker', 'x-component-props': {}, 'x-read-pretty': true },
  },
  {
    name: 'createdBy',
    type: 'belongsTo',
    interface: 'createdBy',
    target: 'users',
    foreignKey: 'createdById',
    targetKey: 'id',
    uiSchema: {
      type: 'object',
      title: '{{t("Created by")}}',
      'x-component': 'AssociationField',
      'x-component-props': { fieldNames: { value: 'id', label: 'nickname' } },
      'x-read-pretty': true,
    },
  },
  {
    name: 'updatedAt',
    type: 'date',
    interface: 'updatedAt',
    field: 'updatedAt',
    uiSchema: { type: 'string', title: '{{t("Last updated at")}}', 'x-component': 'DatePicker', 'x-component-props': {}, 'x-read-pretty': true },
  },
  {
    name: 'updatedBy',
    type: 'belongsTo',
    interface: 'updatedBy',
    target: 'users',
    foreignKey: 'updatedById',
    targetKey: 'id',
    uiSchema: {
      type: 'object',
      title: '{{t("Last updated by")}}',
      'x-component': 'AssociationField',
      'x-component-props': { fieldNames: { value: 'id', label: 'nickname' } },
      'x-read-pretty': true,
    },
  },
];

const texto = (name, title, extra = {}) => ({
  name,
  type: 'string',
  interface: 'input',
  uiSchema: { type: 'string', 'x-component': 'Input', title },
  ...extra,
});

const textoLargo = (name, title) => ({
  name,
  type: 'text',
  interface: 'textarea',
  uiSchema: { type: 'string', 'x-component': 'Input.TextArea', title },
});

const entero = (name, title, extra = {}) => ({
  name,
  type: 'bigInt',
  interface: 'integer',
  uiSchema: { type: 'number', 'x-component': 'InputNumber', 'x-component-props': { stringMode: true, step: '1' }, 'x-validator': 'integer', title },
  ...extra,
});

const seleccion = (name, title, opciones, extra = {}) => ({
  name,
  type: 'string',
  interface: 'select',
  uiSchema: { type: 'string', 'x-component': 'Select', enum: opciones, title },
  ...extra,
});

const muchosAUno = (name, title, target, foreignKey, inversa) => ({
  name,
  type: 'belongsTo',
  interface: 'm2o',
  target,
  foreignKey,
  targetKey: 'id',
  onDelete: 'SET NULL',
  uiSchema: { title, 'x-component': 'AssociationField', 'x-component-props': { multiple: false } },
  ...(inversa && {
    reverseField: {
      name: inversa.name,
      type: 'hasMany',
      interface: 'o2m',
      uiSchema: { title: inversa.title, 'x-component': 'AssociationField', 'x-component-props': { multiple: true } },
    },
  }),
});

// Campo de la clave foránea, como lo registra la interfaz al crear una asociación m2o.
const claveForanea = (name) => ({
  name,
  type: 'bigInt',
  interface: 'integer',
  isForeignKey: true,
  uiSchema: { type: 'number', title: name, 'x-component': 'InputNumber', 'x-read-pretty': true },
});

// Antepone a cada belongsTo el campo de su clave foránea, si no está declarado ya.
const conClavesForaneas = (fields) => {
  const nombres = new Set(fields.map((campo) => campo.name));
  return fields.flatMap((campo) => {
    if (campo.type !== 'belongsTo' || nombres.has(campo.foreignKey)) return [campo];
    nombres.add(campo.foreignKey);
    return [claveForanea(campo.foreignKey), campo];
  });
};

const DIENTES = [
  ...[1, 2, 3, 4].flatMap((c) => [1, 2, 3, 4, 5, 6, 7, 8].map((p) => `${c}${p}`)),
  ...[5, 6, 7, 8].flatMap((c) => [1, 2, 3, 4, 5].map((p) => `${c}${p}`)),
];
// Opciones que ya no se usan: se quitan de las colecciones existentes. Las demás no se tocan.
const OPCIONES_RETIRADAS = new Set(['cuadrante', 'C1', 'C2', 'C3', 'C4']);

const OPCIONES_ZONA = [
  { value: 'BOCA', label: 'Boca completa' },
  { value: 'AS', label: 'Arcada superior' },
  { value: 'AI', label: 'Arcada inferior' },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ value: `S${n}`, label: `Sextante ${n}` })),
  ...DIENTES.map((d) => ({ value: d, label: d })),
];

const COLECCIONES = [
  {
    name: 'prestacionesDentales',
    title: 'Prestaciones dentales',
    fields: [
      texto('nombrePrestacion', 'Nombre de la prestación'),
      seleccion('alcance', 'Alcance', [
        { value: 'diente', label: 'Por diente', color: 'blue' },
        { value: 'sextante', label: 'Por sextante', color: 'cyan' },
        { value: 'arcada', label: 'Por arcada', color: 'purple' },
        { value: 'boca', label: 'Boca completa', color: 'orange' },
      ]),
      entero('precio', 'Precio (CLP)'),
      {
        name: 'color',
        type: 'string',
        interface: 'color',
        uiSchema: { type: 'string', 'x-component': 'ColorPicker', default: '#1677FF', title: 'Color en el odontograma' },
      },
      {
        name: 'activo',
        type: 'boolean',
        interface: 'checkbox',
        defaultValue: true,
        uiSchema: { type: 'boolean', 'x-component': 'Checkbox', title: 'Activo' },
      },
    ],
  },
  {
    name: 'planesTratamiento',
    title: 'Planes de tratamiento',
    fields: [
      muchosAUno('pacienteAsociado', 'Paciente', 'paciente', 'FK_paciente', {
        name: 'planesTratamientoAsociados',
        title: 'Planes de Tratamiento Asociados',
      }),
      // Sin valor, el dibujo se muestra: así se ven los planes creados antes de existir este campo.
      {
        name: 'mostrarOdontograma',
        type: 'boolean',
        interface: 'checkbox',
        uiSchema: { type: 'boolean', 'x-component': 'Checkbox', title: 'Mostrar odontograma' },
      },
    ],
  },
  {
    name: 'fichaDental',
    title: 'Ficha dental',
    fields: [
      {
        name: 'fecha',
        type: 'dateOnly',
        interface: 'date',
        uiSchema: {
          type: 'string',
          'x-component': 'DatePicker',
          'x-component-props': { dateOnly: true, showTime: false, picker: 'date', dateFormat: 'DD/MM/YYYY' },
          title: 'Fecha',
        },
      },
      textoLargo('observaciones', 'Observaciones'),
      muchosAUno('fichaClinicaAsociada', 'Ficha Clinica Asociada', 'fichasClinicas', 'FK_fichaClinica', {
        name: 'fichasDentalesAsociadas',
        title: 'Fichas Dentales Asociadas',
      }),
      muchosAUno('planTratamientoAsociado', 'Plan de Tratamiento', 'planesTratamiento', 'FK_planTratamiento', {
        name: 'fichasDentalesAsociadas',
        title: 'Fichas Dentales Asociadas',
      }),
    ],
  },
  {
    name: 'prestacionesPlanTratamiento',
    title: 'Prestaciones del plan de tratamiento',
    fields: [
      muchosAUno('planTratamientoAsociado', 'Plan de Tratamiento', 'planesTratamiento', 'FK_planTratamiento', {
        name: 'prestacionesAsociadas',
        title: 'Prestaciones Asociadas',
      }),
      // Atención (ficha dental) en que se marcó como realizada.
      muchosAUno('fichaDentalRealizacion', 'Realizada en', 'fichaDental', 'FK_fichaDentalRealizacion', {
        name: 'prestacionesRealizadas',
        title: 'Prestaciones Realizadas',
      }),
      muchosAUno('prestacionAsociada', 'Prestación', 'prestacionesDentales', 'FK_prestacion'),
      seleccion('zona', 'Zona', OPCIONES_ZONA),
      texto('caras', 'Caras'),
      entero('precio', 'Precio (CLP)'),
      seleccion(
        'estado',
        'Estado',
        [
          { value: 'planificado', label: 'Planificado', color: 'blue' },
          { value: 'realizado', label: 'Realizado', color: 'green' },
        ],
        { defaultValue: 'planificado' },
      ),
      // Agrupa las prestaciones del plan por etapa; sin valor, quedan en «Sin sección».
      texto('seccion', 'Sección'),
      // Posición elegida al arrastrar dentro de su grupo; sin valor, el grupo se ordena por zona.
      entero('orden', 'Orden'),
      textoLargo('notas', 'Notas'),
    ],
  },
  {
    // Fija el lugar de cada sección del plan. Las prestaciones se unen a su sección por el nombre (su campo «seccion»).
    name: 'seccionesPlan',
    title: 'Secciones del plan de tratamiento',
    fields: [
      muchosAUno('planTratamientoAsociado', 'Plan de Tratamiento', 'planesTratamiento', 'FK_planTratamiento', {
        name: 'seccionesAsociadas',
        title: 'Secciones Asociadas',
      }),
      texto('nombre', 'Nombre'),
      // Lugar de la sección entre las del plan: 1, 2, 3…
      entero('orden', 'Orden'),
    ],
  },
];

async function existe(nombre) {
  const data = await api('collections:list', { params: { filter: JSON.stringify({ name: nombre }), paginate: 'false' } });
  return Array.isArray(data) && data.length > 0;
}

// Opciones declaradas de un campo de selección que aún no tiene el campo existente.
const opcionesFaltantes = (declarado, actual) => {
  const valores = new Set((actual.uiSchema?.enum ?? []).map((opcion) => opcion.value));
  return (declarado.uiSchema?.enum ?? []).filter((opcion) => !valores.has(opcion.value));
};

// En una colección que ya existe agrega los campos que falten (por nombre) y actualiza las opciones de los de selección;
// lo demás no se toca.
async function completarCampos(coleccion) {
  const actuales = await api(`collections/${coleccion.name}/fields:list`, { params: { paginate: 'false' } });
  const porNombre = new Map(actuales.map((campo) => [campo.name, campo]));
  const faltantes = conClavesForaneas(coleccion.fields).filter((campo) => !porNombre.has(campo.name));
  for (const campo of faltantes) {
    await api(`collections/${coleccion.name}/fields:create`, { values: campo });
  }
  // A los campos de selección que ya existen les agrega las opciones nuevas y les quita las retiradas.
  const ampliados = [];
  for (const campo of coleccion.fields.filter((c) => c.interface === 'select' && porNombre.has(c.name))) {
    const actual = porNombre.get(campo.name);
    const nuevas = opcionesFaltantes(campo, actual);
    const vigentes = (actual.uiSchema?.enum ?? []).filter((opcion) => !OPCIONES_RETIRADAS.has(opcion.value));
    if (!nuevas.length && vigentes.length === (actual.uiSchema?.enum ?? []).length) continue;
    await api(`collections/${coleccion.name}/fields:update`, {
      params: { filterByTk: campo.name },
      values: { uiSchema: { ...actual.uiSchema, enum: [...vigentes, ...nuevas] } },
    });
    ampliados.push(campo.name);
  }
  const cambios = [
    faltantes.length && `se agregan ${faltantes.map((c) => c.name).join(', ')}`,
    ampliados.length && `se actualizan las opciones de ${ampliados.join(', ')}`,
  ].filter(Boolean);
  console.log(`= ${coleccion.name}: ya existe${cambios.length ? `, ${cambios.join('; ')}` : ''}`);
}

async function main() {
  console.log(`Instancia: ${URL_BASE}`);
  TOKEN = await token();
  for (const requerida of ['fichasClinicas', 'paciente']) {
    if (!(await existe(requerida))) throw new Error(`No existe la colección ${requerida} en esta instancia.`);
  }

  for (const coleccion of COLECCIONES) {
    if (await existe(coleccion.name)) {
      await completarCampos(coleccion);
      continue;
    }
    const { fields, ...opciones } = coleccion;
    await api('collections:create', {
      values: {
        ...opciones,
        template: 'general',
        logging: true,
        autoGenId: false,
        createdAt: true,
        createdBy: true,
        updatedAt: true,
        updatedBy: true,
        view: false,
        fields: [...camposSistema(), ...conClavesForaneas(fields)],
      },
    });
    console.log(`+ ${coleccion.name}: creada`);
  }

  // Título visible en selectores y asociaciones.
  await api('collections:update', { params: { filterByTk: 'prestacionesDentales' }, values: { titleField: 'nombrePrestacion' } });

  console.log('\nListo. Falta a mano: añadir la opción «Odontología» al campo tipoFicha de fichasClinicas.');
}

main().catch((error) => {
  console.error("Error:", error.message);
  process.exit(1);
});
