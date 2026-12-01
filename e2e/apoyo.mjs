import { expect } from '@playwright/test';

// Apoyo común a las pruebas del bloque y del formulario: credenciales, sesión y llamadas a la API.

// Todo PDF lleva el logo y la franja del membrete; los odontogramas se suman a estas imágenes.
export const IMAGENES_MEMBRETE = 2;

export const USUARIO = process.env.E2E_USER || 'admin@nocobase.com';
export const CLAVE = process.env.E2E_PASSWORD || 'admin123';

// Estado compartido: `token` lo asigna iniciarSesionApi en el beforeEach de cada prueba.
export const sesion = { token: undefined };

export const api = async (request, accion, { params, values } = {}) => {
  const respuesta = await request.fetch(`/api/${accion}`, {
    method: values ? 'POST' : 'GET',
    params,
    data: values,
    headers: { Authorization: `Bearer ${sesion.token}` },
  });
  expect(respuesta.ok(), `${accion}: ${respuesta.status()}`).toBeTruthy();
  return (await respuesta.json()).data;
};

export const iniciarSesionApi = async (request) => {
  const respuesta = await request.post('/api/auth:signIn', {
    data: { account: USUARIO, password: CLAVE },
    headers: { 'X-Authenticator': 'basic' },
  });
  sesion.token = (await respuesta.json()).data.token;
};

export const iniciarSesionUi = async (page) => {
  await page.goto('/signin');
  await page.getByPlaceholder(/usuario|correo|email/i).first().fill(USUARIO);
  await page.getByPlaceholder(/contraseña|password/i).fill(CLAVE);
  await page.getByRole('button', { name: /iniciar|sign in|ingresar/i }).click();
  await page.waitForURL(/\/admin/);
};

// Arrastre de filas de la tabla del plan (#20).

// Zona de cada fila de una tabla (o de todas las del contenedor), en el orden en que se ve.
export const zonasDe = (contenedor) => contenedor.locator('.ant-table-row td:first-child').allInnerTexts();

// La fila cuya zona es exactamente esa.
export const fila = (contenedor, zona) =>
  contenedor.locator('.ant-table-row').filter({ has: contenedor.page().locator('td:first-child', { hasText: new RegExp(`^${zona}$`) }) });

// Arrastra una fila por su asa hasta la posición de otra fila (más `abajo` píxeles), con pasos intermedios como un mouse real.
export const arrastrar = async (page, origen, destino, { abajo = 0 } = {}) => {
  const asa = origen.getByRole('button', { name: 'Arrastrar para reordenar' });
  // El mouse solo alcanza lo que está en pantalla: la tabla suele quedar bajo el dibujo.
  await destino.scrollIntoViewIfNeeded();
  await asa.scrollIntoViewIfNeeded();
  const desde = await asa.boundingBox();
  const hasta = await destino.boundingBox();
  await page.mouse.move(desde.x + desde.width / 2, desde.y + desde.height / 2);
  await page.mouse.down();
  await page.mouse.move(desde.x + desde.width / 2, desde.y + desde.height / 2 + 10, { steps: 5 });
  await page.mouse.move(desde.x + desde.width / 2, hasta.y + hasta.height / 2 + abajo, { steps: 15 });
  await page.mouse.up();
};
