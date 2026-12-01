import { expect, test } from '@playwright/test';
import { arrastrar, fila, zonasDe } from '../apoyo.mjs';
import { cerrarSinGuardar, editarFichaClinica, enviar, fichaClinicaConPlan, listar, registrarHooks } from './apoyo.mjs';

// Reordenar las prestaciones arrastrándolas en el formulario de la ficha clínica (#20).

registrarHooks();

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
