import { expect, test } from '@playwright/test';
import { arrastrar, fila, zonasDe } from '../apoyo.mjs';
import { agregarEnDiente, cerrarSinGuardar, editarFichaClinica, enviar, fichaClinicaConPlan, listar, registrarHooks } from './apoyo.mjs';

// Reordenar las prestaciones arrastrándolas en el formulario de la ficha clínica (#20) y moverlas entre secciones (#21).

registrarHooks();

// Ventana alta: si el destino queda junto al borde, el arrastre desplaza la vista solo y cambia la fila bajo el mouse.
test.use({ viewport: { width: 1440, height: 1600 } });

// Zona y orden guardados de cada prestación del plan, por orden de creación.
const ordenGuardado = async (request, plan) =>
  (await listar(request, 'prestacionesPlanTratamiento', { FK_planTratamiento: plan.id })).map((l) => [l.zona, l.orden]);

// Abre la edición y arrastra el diente 26 arriba del 11: la tabla queda 26, 11, 16.
const reordenarEnElFormulario = async (page, fichaClinica) => {
  const { drawer, vista } = await editarFichaClinica(page, fichaClinica.id, 3);
  await expect.poll(() => zonasDe(vista)).toEqual(['Diente 11', 'Diente 16', 'Diente 26']);
  await arrastrar(page, fila(vista, 'Diente 26'), fila(vista, 'Diente 11'));
  await expect.poll(() => zonasDe(vista)).toEqual(['Diente 26', 'Diente 11', 'Diente 16']);
  return drawer;
};

test('el orden arrastrado en el formulario se guarda al pulsar Enviar', async ({ page, request }) => {
  const { fichaClinica, plan } = await fichaClinicaConPlan(request, [['16'], ['26'], ['11']]);

  await enviar(page, await reordenarEnElFormulario(page, fichaClinica));

  expect(await ordenGuardado(request, plan)).toEqual([
    ['16', 3],
    ['26', 1],
    ['11', 2],
  ]);
});

test('cerrar el formulario sin guardar descarta el orden arrastrado', async ({ page, request }) => {
  const { fichaClinica, plan } = await fichaClinicaConPlan(request, [['16'], ['26'], ['11']]);

  await cerrarSinGuardar(page, await reordenarEnElFormulario(page, fichaClinica));

  expect(await ordenGuardado(request, plan)).toEqual([
    ['16', null],
    ['26', null],
    ['11', null],
  ]);
});

// Zona, sección y orden guardados de cada prestación del plan, por orden de creación.
const seccionGuardada = async (request, plan) =>
  (await listar(request, 'prestacionesPlanTratamiento', { FK_planTratamiento: plan.id })).map((l) => [l.zona, l.seccion, l.orden]);

// Abre la edición y arrastra el diente 26 (sin sección) a la mitad superior del 16 de «Etapa 1»: queda 11, 26, 16.
const moverDeSeccionEnElFormulario = async (page, fichaClinica) => {
  const { drawer, vista } = await editarFichaClinica(page, fichaClinica.id, 3);
  const etapa = vista.locator('[data-seccion="Etapa 1"]');
  await expect.poll(() => zonasDe(etapa)).toEqual(['Diente 11', 'Diente 16']);
  await arrastrar(page, fila(vista.locator('[data-seccion=""]'), 'Diente 26'), fila(etapa, 'Diente 16'), { abajo: -8 });
  await expect.poll(() => zonasDe(etapa)).toEqual(['Diente 11', 'Diente 26', 'Diente 16']);
  await expect(vista.locator('[data-seccion=""]')).toHaveCount(0);
  return drawer;
};

test('mover una prestación a otra sección en el formulario se guarda al pulsar Enviar', async ({ page, request }) => {
  const { fichaClinica, plan } = await fichaClinicaConPlan(request, [['16', 'Etapa 1'], ['26'], ['11', 'Etapa 1']]);

  await enviar(page, await moverDeSeccionEnElFormulario(page, fichaClinica));

  expect(await seccionGuardada(request, plan)).toEqual([
    ['16', 'Etapa 1', 3],
    ['26', 'Etapa 1', 2],
    ['11', 'Etapa 1', 1],
  ]);
});

test('cerrar el formulario sin guardar descarta el cambio de sección', async ({ page, request }) => {
  const { fichaClinica, plan } = await fichaClinicaConPlan(request, [['16', 'Etapa 1'], ['26'], ['11', 'Etapa 1']]);

  await cerrarSinGuardar(page, await moverDeSeccionEnElFormulario(page, fichaClinica));

  expect(await seccionGuardada(request, plan)).toEqual([
    ['16', 'Etapa 1', null],
    ['26', null, null],
    ['11', 'Etapa 1', null],
  ]);
});

// Nombres de las secciones, en el orden en que se ven.
const nombresDeSecciones = (vista) => vista.locator('[data-seccion]').evaluateAll((nodos) => nodos.map((n) => n.getAttribute('data-seccion')));

test('en el formulario, las secciones conservan su lugar al mover la prestación más antigua y al renombrar, y una nueva va al final', async ({ page, request }) => {
  // La más antigua del plan es la del diente 16, de «Etapa 1»: por eso «Etapa 1» va primero.
  const { fichaClinica, plan } = await fichaClinicaConPlan(request, [['16', 'Etapa 1'], ['11', 'Etapa 2'], ['21', 'Etapa 1']]);
  const { drawer, vista } = await editarFichaClinica(page, fichaClinica.id, 3);
  const seccion = (nombre) => vista.locator(`[data-seccion="${nombre}"]`);
  await expect.poll(() => nombresDeSecciones(vista)).toEqual(['Etapa 1', 'Etapa 2']);

  await arrastrar(page, fila(seccion('Etapa 1'), 'Diente 16'), fila(seccion('Etapa 2'), 'Diente 11'), { abajo: 8 });
  await expect.poll(() => zonasDe(seccion('Etapa 2'))).toEqual(['Diente 11', 'Diente 16']);
  await expect.poll(() => nombresDeSecciones(vista)).toEqual(['Etapa 1', 'Etapa 2']);

  await vista.getByRole('button', { name: 'Opciones de la sección Etapa 1' }).click();
  await page.locator('.ant-dropdown:visible').getByText('Renombrar', { exact: true }).click();
  await page.locator('.ant-modal:visible').getByRole('textbox').fill('Urgencia');
  await page.locator('.ant-modal:visible').getByRole('button', { name: 'Renombrar' }).click();
  await expect.poll(() => nombresDeSecciones(vista)).toEqual(['Urgencia', 'Etapa 2']);

  await vista.getByPlaceholder('Sección (opcional)').fill('Nueva');
  await agregarEnDiente(page, vista, '3.6', 'Resina');
  await expect.poll(() => nombresDeSecciones(vista)).toEqual(['Urgencia', 'Etapa 2', 'Nueva']);
  await enviar(page, drawer);

  const registros = await listar(request, 'seccionesPlan', { FK_planTratamiento: plan.id });
  expect(registros.sort((a, b) => a.orden - b.orden).map((s) => s.nombre)).toEqual(['Urgencia', 'Etapa 2', 'Nueva']);

  // Al reabrir se ven en el mismo orden.
  await expect(drawer).toBeHidden();
  await page.locator(`.ant-table-row[data-row-key="${fichaClinica.id}"]`).getByText('Editar', { exact: true }).click();
  const reabierta = page.locator('.ant-drawer-content').last().locator('[data-odontograma]');
  await expect.poll(() => nombresDeSecciones(reabierta)).toEqual(['Urgencia', 'Etapa 2', 'Nueva']);
});
