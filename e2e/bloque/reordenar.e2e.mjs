import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import { api, arrastrar, fila, zonasDe } from '../apoyo.mjs';
import { abrirFicha, agregarEnDiente, crearFicha, crearLinea, crearPlan, lineasDe, prestacion, registrarHooks, seccionesDe } from './apoyo.mjs';

// Reordenar las prestaciones del plan arrastrándolas en el bloque del popup (#20).

registrarHooks();

// Ventana alta: si el destino queda junto al borde, el arrastre desplaza la vista solo y cambia la fila bajo el mouse.
test.use({ viewport: { width: 1440, height: 1600 } });

test('arrastrar una fila de la tabla sin secciones la deja en la nueva posición, y sigue así al reabrir la ficha', async ({ page, request }) => {
  const [resina, limpieza] = [await prestacion(request, 'Resina'), await prestacion(request, 'Limpieza')];
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000);
  await crearLinea(request, plan, resina, '11', 35000);
  await crearLinea(request, plan, limpieza, 'BOCA', 20000);

  let popup = await abrirFicha(page);
  // Sin orden manual: boca y luego los dientes por número.
  await expect.poll(() => zonasDe(popup)).toEqual(['Boca completa', 'Diente 11', 'Diente 16']);

  await arrastrar(page, fila(popup, 'Diente 16'), fila(popup, 'Boca completa'));
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11']);

  await page.keyboard.press('Escape');
  popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11']);
});

test('dentro de una sección, arrastrar reordena solo esa sección', async ({ page, request }) => {
  const [resina, limpieza] = [await prestacion(request, 'Resina'), await prestacion(request, 'Limpieza')];
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, limpieza, 'BOCA', 20000);
  await crearLinea(request, plan, resina, '21', 35000);

  const popup = await abrirFicha(page);
  const etapa = popup.locator('[data-seccion="Etapa 1"]');
  const sinSeccion = popup.locator('[data-seccion=""]');
  await expect.poll(() => zonasDe(etapa)).toEqual(['Diente 11', 'Diente 16']);
  await expect.poll(() => zonasDe(sinSeccion)).toEqual(['Boca completa', 'Diente 21']);

  await arrastrar(page, fila(etapa, 'Diente 16'), fila(etapa, 'Diente 11'));
  await expect.poll(() => zonasDe(etapa)).toEqual(['Diente 16', 'Diente 11']);
  await expect.poll(() => zonasDe(sinSeccion)).toEqual(['Boca completa', 'Diente 21']);
});

test('tras reordenar, una prestación nueva del grupo aparece al final', async ({ page, request }) => {
  const [resina, limpieza] = [await prestacion(request, 'Resina'), await prestacion(request, 'Limpieza')];
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000);
  await crearLinea(request, plan, resina, '11', 35000);
  await crearLinea(request, plan, limpieza, 'BOCA', 20000);

  const popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Boca completa', 'Diente 11', 'Diente 16']);
  await arrastrar(page, fila(popup, 'Diente 16'), fila(popup, 'Boca completa'));
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11']);

  // Por zona, el diente 12 iría entre el 11 y el 16; en un grupo reordenado va al final.
  await agregarEnDiente(page, popup, '1.2', 'Resina');
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11', 'Diente 12']);
});

test('el PDF lista las prestaciones en el orden de la tabla', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000);
  await crearLinea(request, plan, resina, '26', 35000);

  const popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Diente 26']);
  await arrastrar(page, fila(popup, 'Diente 26'), fila(popup, 'Diente 16'));
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 26', 'Diente 16']);

  const [descarga] = await Promise.all([page.waitForEvent('download'), popup.getByRole('button', { name: /Descargar presupuesto/ }).click()]);
  const contenido = (await fs.readFile(await descarga.path())).toString('latin1');
  expect(contenido.indexOf('(Diente 26)')).toBeGreaterThan(-1);
  expect(contenido.indexOf('(Diente 16)')).toBeGreaterThan(contenido.indexOf('(Diente 26)'));
});

test('reordenar dos prestaciones del mismo diente no cambia cómo se pinta el dibujo', async ({ page, request }) => {
  let sellante, plan;
  try {
    // Una segunda prestación por diente, con otro color: en la cara que comparten gana la última agregada.
    sellante = await api(request, 'prestacionesDentales:create', {
      values: { nombrePrestacion: 'Sellante E2E', alcance: 'diente', precio: 1000, color: '#ffd400', activo: true },
    });
    plan = await crearPlan(request);
    const resina = await prestacion(request, 'Resina');
    await crearFicha(request, { plan });
    await crearLinea(request, plan, resina, '16', 35000);
    await crearLinea(request, plan, sellante, '16', 1000, { caras: 'Oclusal' });

    const popup = await abrirFicha(page);
    // Los colores de la pieza 1.6: su perfil y las 5 caras.
    const colores = () =>
      popup
        .locator('[aria-label="Pieza 1.6"] path, [aria-label="Caras de la pieza 1.6"] path')
        .evaluateAll((paths) => paths.map((p) => p.getAttribute('fill')));
    // El dibujo se pinta cuando llegan las prestaciones.
    await expect.poll(colores).toContain('#ffd400');
    const antes = await colores();

    await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Diente 16 · Oclusal']);
    await arrastrar(page, fila(popup, 'Diente 16 · Oclusal'), fila(popup, 'Diente 16'));
    await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16 · Oclusal', 'Diente 16']);

    expect(await colores()).toEqual(antes);
  } finally {
    // La prestación del catálogo se borra después de las líneas que la usan.
    for (const linea of plan ? await lineasDe(request, plan) : []) {
      await api(request, 'prestacionesPlanTratamiento:destroy', { params: { filterByTk: linea.id }, values: {} });
    }
    if (sellante) await api(request, 'prestacionesDentales:destroy', { params: { filterByTk: sellante.id }, values: {} });
  }
});

test('en solo lectura las filas no tienen asa de arrastre', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000);
  await crearLinea(request, plan, resina, '11', 35000);
  // El bloque se marca como solo lectura en la respuesta, sin tocar la página compartida.
  await page.route('**/api/uiSchemas:**', async (ruta) => {
    const respuesta = await ruta.fetch();
    const cuerpo = (await respuesta.text()).replaceAll('"odontograma":{"readOnly":false}', '"odontograma":{"readOnly":true}');
    await ruta.fulfill({ response: respuesta, body: cuerpo });
  });

  const popup = await abrirFicha(page);
  await expect(popup.locator('.ant-table-row')).toHaveCount(2);
  await expect(popup.getByRole('button', { name: /Agregar/ })).toHaveCount(0);
  await expect(popup.getByRole('button', { name: 'Arrastrar para reordenar' })).toHaveCount(0);
});

// Tres prestaciones sin orden manual: se ven como boca, diente 11, diente 16.
const tresPrestaciones = async (request) => {
  const [resina, limpieza] = [await prestacion(request, 'Resina'), await prestacion(request, 'Limpieza')];
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000);
  await crearLinea(request, plan, resina, '11', 35000);
  await crearLinea(request, plan, limpieza, 'BOCA', 20000);
  return plan;
};

const GUARDAR = '**/api/prestacionesPlanTratamiento:update**';

test('mientras se guarda el orden, la tabla ya muestra el nuevo orden y no deja arrastrar de nuevo', async ({ page, request }) => {
  await tresPrestaciones(request);
  // Retiene los guardados hasta que la prueba los suelte.
  let soltar;
  const retenidos = new Promise((r) => (soltar = r));
  await page.route(GUARDAR, async (ruta) => {
    await retenidos;
    await ruta.continue();
  });

  const popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Boca completa', 'Diente 11', 'Diente 16']);
  await arrastrar(page, fila(popup, 'Diente 16'), fila(popup, 'Boca completa'));
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11']);

  await arrastrar(page, fila(popup, 'Diente 11'), fila(popup, 'Diente 16'));
  soltar();
  await page.waitForTimeout(1000);
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11']);
});

test('al reordenar de nuevo solo se guardan las prestaciones que cambian de lugar', async ({ page, request }) => {
  await tresPrestaciones(request);
  const popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Boca completa', 'Diente 11', 'Diente 16']);
  const recargada = page.waitForResponse((r) => r.url().includes('prestacionesPlanTratamiento:list'));
  await arrastrar(page, fila(popup, 'Diente 16'), fila(popup, 'Boca completa'));
  await recargada;
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11']);
  // La tabla se desbloquea cuando terminan de llegar las prestaciones y las secciones.
  await expect(popup.locator('.ant-spin-blur')).toHaveCount(0);

  const guardados = [];
  page.on('request', (r) => r.url().includes('prestacionesPlanTratamiento:update') && guardados.push(r.url()));
  // El diente 11 sube un lugar: cambian él y la boca, el diente 16 sigue primero.
  await arrastrar(page, fila(popup, 'Diente 11'), fila(popup, 'Boca completa'));
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Diente 11', 'Boca completa']);
  await page.waitForTimeout(1000);
  expect(guardados).toHaveLength(2);
});

test('si falla parte del guardado, la tabla muestra el orden que quedó guardado', async ({ page, request }) => {
  const plan = await tresPrestaciones(request);
  const boca = (await lineasDe(request, plan)).find((l) => l.zona === 'BOCA');
  // Solo falla el guardado de la boca.
  await page.route(GUARDAR, (ruta) =>
    ruta.request().url().includes(`filterByTk=${boca.id}`) ? ruta.fulfill({ status: 500, body: '{"errors":[{"message":"falla de prueba"}]}' }) : ruta.continue(),
  );

  const popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Boca completa', 'Diente 11', 'Diente 16']);
  await arrastrar(page, fila(popup, 'Diente 16'), fila(popup, 'Boca completa'));
  // Quedaron guardados el diente 16 (1.º) y el 11 (3.º); la boca, sin orden, va al final.
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Diente 11', 'Boca completa']);
});

test('soltar una fila un poco por debajo de la última la deja al final', async ({ page, request }) => {
  await tresPrestaciones(request);
  const popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Boca completa', 'Diente 11', 'Diente 16']);
  await arrastrar(page, fila(popup, 'Boca completa'), fila(popup, 'Diente 16'), { abajo: 60 });
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 11', 'Diente 16', 'Boca completa']);
});

// #21: mover prestaciones entre secciones arrastrándolas.

test('arrastrar una prestación sobre una fila de otra sección la deja ahí, en esa posición, con los subtotales al día, y sigue así al reabrir', async ({ page, request }) => {
  const [resina, limpieza] = [await prestacion(request, 'Resina'), await prestacion(request, 'Limpieza')];
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, limpieza, 'BOCA', 20000);
  await crearLinea(request, plan, resina, '21', 35000);

  let popup = await abrirFicha(page);
  const etapa = () => popup.locator('[data-seccion="Etapa 1"]');
  const sinSeccion = () => popup.locator('[data-seccion=""]');
  await expect.poll(() => zonasDe(etapa())).toEqual(['Diente 11', 'Diente 16']);

  // En la mitad superior de la fila del diente 16: queda antes de ella.
  await arrastrar(page, fila(sinSeccion(), 'Diente 21'), fila(etapa(), 'Diente 16'), { abajo: -8 });
  await expect.poll(() => zonasDe(etapa())).toEqual(['Diente 11', 'Diente 21', 'Diente 16']);
  await expect.poll(() => zonasDe(sinSeccion())).toEqual(['Boca completa']);
  await expect(etapa().locator('[data-subtotal]')).toHaveText('$105.000');
  await expect(sinSeccion().locator('[data-subtotal]')).toHaveText('$20.000');

  await page.keyboard.press('Escape');
  popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(etapa())).toEqual(['Diente 11', 'Diente 21', 'Diente 16']);
  await expect.poll(() => zonasDe(sinSeccion())).toEqual(['Boca completa']);
});

test('mover la última prestación de una sección hace desaparecer esa sección', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 2' });
  await crearLinea(request, plan, resina, '21', 35000, { seccion: 'Etapa 2' });

  let popup = await abrirFicha(page);
  const seccion = (nombre) => popup.locator(`[data-seccion="${nombre}"]`);
  await expect.poll(() => zonasDe(seccion('Etapa 2'))).toEqual(['Diente 11', 'Diente 21']);

  // En la mitad inferior de la última fila de «Etapa 2»: queda al final.
  await arrastrar(page, fila(seccion('Etapa 1'), 'Diente 16'), fila(seccion('Etapa 2'), 'Diente 21'), { abajo: 8 });
  await expect.poll(() => zonasDe(seccion('Etapa 2'))).toEqual(['Diente 11', 'Diente 21', 'Diente 16']);
  await expect(seccion('Etapa 1')).toHaveCount(0);

  await page.keyboard.press('Escape');
  popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(seccion('Etapa 2'))).toEqual(['Diente 11', 'Diente 21', 'Diente 16']);
  await expect(seccion('Etapa 1')).toHaveCount(0);
});

test('con todas las prestaciones en secciones, al arrastrar aparece «Sin sección», y soltarla ahí la deja sin sección', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '21', 35000, { seccion: 'Etapa 2' });

  let popup = await abrirFicha(page);
  const seccion = (nombre) => popup.locator(`[data-seccion="${nombre}"]`);
  await expect.poll(() => zonasDe(seccion('Etapa 2'))).toEqual(['Diente 21']);
  await expect(seccion('')).toHaveCount(0);

  // Toma el asa del diente 11 y empieza a arrastrar: aparece la zona «Sin sección».
  const asa = fila(seccion('Etapa 1'), 'Diente 11').getByRole('button', { name: 'Arrastrar para reordenar' });
  await asa.scrollIntoViewIfNeeded();
  const desde = await asa.boundingBox();
  await page.mouse.move(desde.x + desde.width / 2, desde.y + desde.height / 2);
  await page.mouse.down();
  await page.mouse.move(desde.x + desde.width / 2, desde.y + desde.height / 2 + 10, { steps: 5 });
  await expect(seccion('')).toContainText('Sin sección');

  await seccion('').scrollIntoViewIfNeeded();
  const zona = await seccion('').boundingBox();
  await page.mouse.move(desde.x + desde.width / 2, zona.y + zona.height / 2, { steps: 15 });
  await page.mouse.up();
  await expect.poll(() => zonasDe(seccion(''))).toEqual(['Diente 11']);
  await expect.poll(() => zonasDe(seccion('Etapa 1'))).toEqual(['Diente 16']);

  await page.keyboard.press('Escape');
  popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(seccion(''))).toEqual(['Diente 11']);
  await expect.poll(() => zonasDe(seccion('Etapa 1'))).toEqual(['Diente 16']);
});

// Nombres de las secciones, en el orden en que se ven.
const nombresDeSecciones = (popup) => popup.locator('[data-seccion]').evaluateAll((nodos) => nodos.map((n) => n.getAttribute('data-seccion')));

test('mover la prestación más antigua de la primera sección no cambia el orden de las secciones, tampoco al reabrir ni en el PDF', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  // La más antigua del plan es la del diente 16, de «Etapa 1»: por eso «Etapa 1» va primero.
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 2' });
  await crearLinea(request, plan, resina, '21', 35000, { seccion: 'Etapa 1' });

  let popup = await abrirFicha(page);
  const seccion = (nombre) => popup.locator(`[data-seccion="${nombre}"]`);
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Etapa 1', 'Etapa 2']);

  await arrastrar(page, fila(seccion('Etapa 1'), 'Diente 16'), fila(seccion('Etapa 2'), 'Diente 11'), { abajo: 8 });
  await expect.poll(() => zonasDe(seccion('Etapa 2'))).toEqual(['Diente 11', 'Diente 16']);
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Etapa 1', 'Etapa 2']);

  await page.keyboard.press('Escape');
  popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(seccion('Etapa 2'))).toEqual(['Diente 11', 'Diente 16']);
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Etapa 1', 'Etapa 2']);

  const [descarga] = await Promise.all([page.waitForEvent('download'), popup.getByRole('button', { name: /Descargar presupuesto/ }).click()]);
  const contenido = (await fs.readFile(await descarga.path())).toString('latin1');
  expect(contenido.indexOf('Etapa 1')).toBeGreaterThan(-1);
  expect(contenido.indexOf('Etapa 2')).toBeGreaterThan(contenido.indexOf('Etapa 1'));
});

test('una sección nueva aparece al final y una sección renombrada conserva su lugar, también al reabrir', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 2' });
  // Un plan cuyas secciones ya tienen su lugar guardado.
  await api(request, 'seccionesPlan:create', { values: { FK_planTratamiento: plan, nombre: 'Etapa 1', orden: 1 } });
  await api(request, 'seccionesPlan:create', { values: { FK_planTratamiento: plan, nombre: 'Etapa 2', orden: 2 } });

  let popup = await abrirFicha(page);
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Etapa 1', 'Etapa 2']);

  await popup.getByRole('button', { name: 'Opciones de la sección Etapa 1' }).click();
  await page.locator('.ant-dropdown:visible').getByText('Renombrar', { exact: true }).click();
  await page.locator('.ant-modal:visible').getByRole('textbox').fill('Urgencia');
  await page.locator('.ant-modal:visible').getByRole('button', { name: 'Renombrar' }).click();
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Urgencia', 'Etapa 2']);

  await popup.getByPlaceholder('Sección (opcional)').fill('Nueva');
  await agregarEnDiente(page, popup, '3.6', 'Resina');
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Urgencia', 'Etapa 2', 'Nueva']);

  await page.keyboard.press('Escape');
  popup = await abrirFicha(page);
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Urgencia', 'Etapa 2', 'Nueva']);
  expect((await seccionesDe(request, plan)).map((s) => s.nombre)).toEqual(['Urgencia', 'Etapa 2', 'Nueva']);
});

test('eliminar una sección o su última prestación no deja suelto el registro de la sección', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 2' });
  await crearLinea(request, plan, resina, '21', 35000, { seccion: 'Etapa 3' });
  for (const [orden, nombre] of ['Etapa 1', 'Etapa 2', 'Etapa 3'].entries()) {
    await api(request, 'seccionesPlan:create', { values: { FK_planTratamiento: plan, nombre, orden: orden + 1 } });
  }

  const popup = await abrirFicha(page);
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Etapa 1', 'Etapa 2', 'Etapa 3']);

  await popup.getByRole('button', { name: 'Opciones de la sección Etapa 2' }).click();
  await page.locator('.ant-dropdown:visible').getByText('Eliminar', { exact: true }).click();
  await page.locator('.ant-modal-confirm:visible').getByRole('button', { name: 'Eliminar' }).click();
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Etapa 1', 'Etapa 3']);

  await fila(popup.locator('[data-seccion="Etapa 3"]'), 'Diente 21').getByRole('button', { name: 'Eliminar' }).click();
  await page.locator('.ant-popconfirm:visible').getByRole('button', { name: 'Eliminar' }).click();
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Etapa 1']);

  await expect.poll(async () => (await seccionesDe(request, plan)).map((s) => s.nombre)).toEqual(['Etapa 1']);
});

// Retiene las peticiones que coinciden hasta llamar a la función devuelta.
const retener = async (page, patron) => {
  let soltar;
  const retenidas = new Promise((r) => (soltar = r));
  await page.route(patron, async (ruta) => {
    await retenidas;
    await ruta.continue();
  });
  return soltar;
};

test('mientras se guarda un arrastre, el menú de las secciones está desactivado', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '21', 35000, { seccion: 'Etapa 2' });
  const soltar = await retener(page, GUARDAR);

  const popup = await abrirFicha(page);
  const etapa = popup.locator('[data-seccion="Etapa 1"]');
  await expect.poll(() => zonasDe(etapa)).toEqual(['Diente 11', 'Diente 16']);
  await arrastrar(page, fila(etapa, 'Diente 16'), fila(etapa, 'Diente 11'));
  await expect.poll(() => zonasDe(etapa)).toEqual(['Diente 16', 'Diente 11']);
  await expect(popup.getByRole('button', { name: 'Opciones de la sección Etapa 1' })).toBeDisabled();
  await expect(popup.getByRole('button', { name: 'Opciones de la sección Etapa 2' })).toBeDisabled();

  soltar();
  await expect(popup.getByRole('button', { name: 'Opciones de la sección Etapa 1' })).toBeEnabled();
});

test('si falla guardar la sección de una prestación agregada, la prestación igual aparece en la tabla', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000);
  await page.route('**/api/seccionesPlan:create**', (ruta) => ruta.fulfill({ status: 500, body: '{"errors":[{"message":"falla de prueba"}]}' }));

  const popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16']);
  await popup.getByPlaceholder('Sección (opcional)').fill('Nueva');
  await agregarEnDiente(page, popup, '1.1', 'Resina');
  await expect.poll(() => zonasDe(popup.locator('[data-seccion="Nueva"]'))).toEqual(['Diente 11']);
});

test('si otra operación termina mientras se guarda un arrastre, la tabla sigue bloqueada hasta que el arrastre termina de guardar', async ({ page, request }) => {
  await tresPrestaciones(request);
  const soltar = await retener(page, GUARDAR);

  const popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Boca completa', 'Diente 11', 'Diente 16']);
  await arrastrar(page, fila(popup, 'Diente 16'), fila(popup, 'Boca completa'));
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11']);

  // Agregar no espera al arrastre: termina y recarga mientras el arrastre sigue guardando.
  const agregada = page.waitForResponse((r) => r.url().includes('prestacionesPlanTratamiento:create'));
  await agregarEnDiente(page, popup, '2.1', 'Resina');
  await agregada;
  await page.waitForTimeout(1000);
  await expect(popup.locator('.ant-spin-blur')).toHaveCount(1);

  soltar();
  await expect(popup.locator('.ant-spin-blur')).toHaveCount(0);
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11', 'Diente 21']);
});

test('al arrastrar una fila sobre otra sección, su copia flotante sigue al mouse', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 2' });
  await crearLinea(request, plan, resina, '21', 35000, { seccion: 'Etapa 2' });

  const popup = await abrirFicha(page);
  const seccion = (nombre) => popup.locator(`[data-seccion="${nombre}"]`);
  await expect.poll(() => zonasDe(seccion('Etapa 2'))).toEqual(['Diente 11', 'Diente 21']);
  const arrastrada = fila(seccion('Etapa 1'), 'Diente 16');
  const asa = arrastrada.getByRole('button', { name: 'Arrastrar para reordenar' });
  const destino = fila(seccion('Etapa 2'), 'Diente 21');
  await destino.scrollIntoViewIfNeeded();
  const desde = await asa.boundingBox();
  const hasta = await destino.boundingBox();
  const x = desde.x + desde.width / 2;
  const y = hasta.y + hasta.height / 2;
  await page.mouse.move(x, desde.y + desde.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, desde.y + desde.height / 2 + 10, { steps: 5 });
  await page.mouse.move(x, y, { steps: 15 });

  const caja = await popup.locator('[data-fila-flotante]').boundingBox();
  expect(Math.abs(caja.y + caja.height / 2 - y)).toBeLessThan(15);
  await expect(popup.locator('[data-fila-flotante]')).toContainText('Diente 16');
  await page.mouse.up();
});

test('si otra operación recarga mientras se recarga un arrastre, la tabla se desbloquea igual y ningún botón queda cargando', async ({ page, request }) => {
  await tresPrestaciones(request);
  const popup = await abrirFicha(page);
  await expect.poll(() => zonasDe(popup)).toEqual(['Boca completa', 'Diente 11', 'Diente 16']);

  // Retiene la recarga que hace el arrastre; la de «Agregar» la reemplaza (NocoBase cancela la anterior).
  let soltar;
  const retenida = new Promise((r) => (soltar = r));
  let primera = true;
  await page.route('**/api/prestacionesPlanTratamiento:list**', async (ruta) => {
    if (primera) {
      primera = false;
      await retenida;
    }
    await ruta.continue();
  });
  const recargaDelArrastre = page.waitForRequest((r) => r.url().includes('prestacionesPlanTratamiento:list'));
  await arrastrar(page, fila(popup, 'Diente 16'), fila(popup, 'Boca completa'));
  await recargaDelArrastre;

  await agregarEnDiente(page, popup, '2.1', 'Resina');
  await expect.poll(() => zonasDe(popup)).toEqual(['Diente 16', 'Boca completa', 'Diente 11', 'Diente 21']);
  await expect(popup.locator('.ant-spin-blur')).toHaveCount(0);
  await expect(popup.getByRole('button', { name: /Agregar/ })).not.toHaveClass(/ant-btn-loading/);
  soltar();
});

test('renombrar una sección que quedó con dos registros deja uno solo, con el nombre nuevo', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  await crearLinea(request, plan, resina, '16', 35000, { seccion: 'Etapa 1' });
  await crearLinea(request, plan, resina, '11', 35000, { seccion: 'Etapa 2' });
  // Dos registros de «Etapa 1», como los que dejan dos operaciones simultáneas.
  for (const [nombre, orden] of [['Etapa 1', 1], ['Etapa 2', 2], ['Etapa 1', 3]]) {
    await api(request, 'seccionesPlan:create', { values: { FK_planTratamiento: plan, nombre, orden } });
  }

  const popup = await abrirFicha(page);
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Etapa 1', 'Etapa 2']);
  await popup.getByRole('button', { name: 'Opciones de la sección Etapa 1' }).click();
  await page.locator('.ant-dropdown:visible').getByText('Renombrar', { exact: true }).click();
  await page.locator('.ant-modal:visible').getByRole('textbox').fill('Urgencia');
  await page.locator('.ant-modal:visible').getByRole('button', { name: 'Renombrar' }).click();
  await expect.poll(() => nombresDeSecciones(popup)).toEqual(['Urgencia', 'Etapa 2']);

  await expect.poll(async () => (await seccionesDe(request, plan)).map((s) => [s.nombre, Number(s.orden)])).toEqual([['Urgencia', 1], ['Etapa 2', 2]]);
});
