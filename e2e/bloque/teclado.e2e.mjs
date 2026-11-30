import { expect, test } from '@playwright/test';
import { abrirFicha, crearFicha, crearPlan, lineasDe, prestacion, registrarHooks } from './apoyo.mjs';

// Selección de zonas con el teclado en el bloque del popup (#18).

registrarHooks();

// Pulsa Tab hasta que el elemento tenga el foco; falla si no llega.
const tabHasta = async (page, elemento, maximo = 15) => {
  for (let i = 0; i < maximo; i++) {
    if (await elemento.evaluate((e) => e === document.activeElement || e.contains(document.activeElement))) return;
    await page.keyboard.press('Tab');
  }
  await expect(elemento).toBeFocused();
};

const dentroDelDibujo = (dibujo) => dibujo.evaluate((d) => d.contains(document.activeElement));

test('sin mouse: Tab entra al dibujo, las flechas y Enter eligen el diente, y se agrega una prestación', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  const popup = await abrirFicha(page);
  const dibujo = popup.getByRole('group', { name: 'Odontograma', exact: true });
  const pieza = (numero) => dibujo.getByRole('button', { name: `Pieza ${numero}`, exact: true });

  await popup.getByRole('tab', { name: 'Permanente' }).focus();
  // Entre las pestañas y el dibujo, el panel de antd también recibe el foco.
  await tabHasta(page, dibujo);
  await expect(pieza('1.8')).toBeFocused();

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(pieza('1.6')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(popup.getByRole('heading', { name: 'Diente 16 · Primer molar' })).toBeVisible();
  await expect(pieza('1.6')).toHaveAttribute('aria-pressed', 'true');

  // Un solo Tab sale del dibujo.
  await page.keyboard.press('Tab');
  expect(await dentroDelDibujo(dibujo)).toBe(false);

  await tabHasta(page, popup.locator('.ant-select').first());
  await page.keyboard.type('Resina');
  await page.keyboard.press('Enter');
  await tabHasta(page, popup.getByRole('button', { name: /Agregar/ }));
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await lineasDe(request, plan)).map((l) => [l.zona, l.FK_prestacion])).toEqual([['16', resina.id]]);
});

test('con el teclado se llega a los selectores: abajo desde los dientes, y Espacio elige la arcada', async ({ page, request }) => {
  const plan = await crearPlan(request);
  await crearFicha(request, { plan });
  const popup = await abrirFicha(page);
  const dibujo = popup.getByRole('group', { name: 'Odontograma', exact: true });
  const zona = (nombre) => dibujo.getByRole('button', { name: nombre, exact: true });

  await popup.getByRole('tab', { name: 'Permanente' }).focus();
  // Entre las pestañas y el dibujo, el panel de antd también recibe el foco.
  await tabHasta(page, dibujo);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(zona('Sextante 1')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(zona('Arcada superior')).toBeFocused();
  await page.keyboard.press(' ');

  await expect(popup.getByRole('heading', { name: 'Arcada superior' })).toBeVisible();
  await expect(zona('Arcada superior')).toHaveAttribute('aria-pressed', 'true');
  // La zona con el foco muestra su tooltip, como al pasar el mouse.
  await expect(page.getByRole('tooltip')).toBeVisible();
});
