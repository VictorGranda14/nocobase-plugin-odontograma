import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import { api, arrastrar, fila, zonasDe } from '../apoyo.mjs';
import { abrirFicha, agregarEnDiente, crearFicha, crearLinea, crearPlan, lineasDe, prestacion, registrarHooks } from './apoyo.mjs';

// Reordenar las prestaciones del plan arrastrándolas en el bloque del popup (#20).

registrarHooks();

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

test('dentro de una sección, arrastrar reordena solo esa sección, y soltarla sobre otra sección no la mueve', async ({ page, request }) => {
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

  // Mover a otra sección es #21: soltarla sobre una fila de «Etapa 1» la deja donde estaba.
  await arrastrar(page, fila(sinSeccion, 'Diente 21'), fila(etapa, 'Diente 16'));
  await page.waitForTimeout(1000);
  expect(await zonasDe(etapa)).toEqual(['Diente 16', 'Diente 11']);
  expect(await zonasDe(sinSeccion)).toEqual(['Boca completa', 'Diente 21']);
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
