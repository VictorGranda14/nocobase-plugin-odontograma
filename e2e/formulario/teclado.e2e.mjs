import { expect, test } from '@playwright/test';
import { enviar, nuevaFichaClinica, nuevas, prestacion, registrarHooks } from './apoyo.mjs';

// Selección de zonas con el teclado en el campo del formulario de la ficha clínica (#18).

registrarHooks();

// Pulsa Tab hasta que el elemento tenga el foco; falla si no llega.
const tabHasta = async (page, elemento, maximo = 15) => {
  for (let i = 0; i < maximo; i++) {
    if (await elemento.evaluate((e) => e === document.activeElement || e.contains(document.activeElement))) return;
    await page.keyboard.press('Tab');
  }
  await expect(elemento).toBeFocused();
};

test('sin mouse: el dibujo es una sola parada de Tab en el formulario, y la prestación elegida con el teclado se graba al Enviar', async ({ page, request }) => {
  const resina = await prestacion(request, 'Resina');
  const drawer = await nuevaFichaClinica(page);
  await drawer.getByRole('button', { name: 'Crear plan nuevo' }).click();
  const plan = drawer.locator('[data-odontograma]');
  const dibujo = plan.getByRole('group', { name: 'Odontograma', exact: true });
  const pieza = (numero) => dibujo.getByRole('button', { name: `Pieza ${numero}`, exact: true });

  await plan.getByRole('tab', { name: 'Permanente' }).focus();
  // Entre las pestañas y el dibujo, el panel de antd también recibe el foco.
  await tabHasta(page, dibujo);
  await expect(pieza('1.8')).toBeFocused();
  // Un solo Tab sale del dibujo, sin recorrer cada diente.
  await page.keyboard.press('Tab');
  expect(await dibujo.evaluate((d) => d.contains(document.activeElement))).toBe(false);
  await page.keyboard.press('Shift+Tab');
  await expect(pieza('1.8')).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await expect(pieza('3.8')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(pieza('3.8')).toHaveAttribute('aria-pressed', 'true');

  await tabHasta(page, plan.locator('.ant-select').first());
  await page.keyboard.type('Resina');
  await page.keyboard.press('Enter');
  await tabHasta(page, plan.getByRole('button', { name: /Agregar/ }));
  await page.keyboard.press('Enter');
  await expect(plan.locator('.ant-table-row')).toHaveCount(1);
  await enviar(page, drawer);

  const lineas = await nuevas(request, 'prestacionesPlanTratamiento');
  expect(lineas.map((l) => [l.zona, l.FK_prestacion])).toEqual([['38', resina.id]]);
});
