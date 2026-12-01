import { describe, expect, test } from 'vitest';
import { agruparPorSeccion } from '../secciones';

// Líneas del plan en orden de creación; solo importan zona, sección y precio.
const linea = (zona: string, seccion: string | null = null, orden: number | null = null) => ({ zona, seccion, orden, precio: 1000 });
const zonasPorGrupo = (lineas: ReturnType<typeof linea>[]) =>
  agruparPorSeccion(lineas).map((g) => [g.nombre, g.lineas.map((l) => l.zona)]);

describe('agruparPorSeccion', () => {
  test('sin orden manual, cada grupo sigue ordenado por zona: boca, arcadas, sextantes y dientes por número', () => {
    const lineas = [linea('36'), linea('21', 'Etapa 1'), linea('BOCA'), linea('11'), linea('S2'), linea('AI', 'Etapa 1'), linea('11', 'Etapa 1')];

    expect(zonasPorGrupo(lineas)).toEqual([
      ['Etapa 1', ['AI', '11', '21']],
      [null, ['BOCA', 'S2', '11', '36']],
    ]);
  });

  test('con orden manual, el grupo sigue ese orden aunque contradiga la zona', () => {
    const lineas = [linea('11', null, 2), linea('36', null, 1), linea('S2', null, 3)];

    expect(zonasPorGrupo(lineas)).toEqual([[null, ['36', '11', 'S2']]]);
  });

  test('en un grupo reordenado, las líneas sin orden van al final, en orden de creación', () => {
    const lineas = [linea('36'), linea('21', null, 2), linea('11'), linea('S2', null, 1)];

    expect(zonasPorGrupo(lineas)).toEqual([[null, ['S2', '21', '36', '11']]]);
  });

  test('el orden manual de un grupo no afecta a otro grupo sin orden, que sigue por zona', () => {
    const lineas = [linea('36', 'Etapa 1', 1), linea('11', 'Etapa 1', 2), linea('46'), linea('BOCA'), linea('21')];

    expect(zonasPorGrupo(lineas)).toEqual([
      ['Etapa 1', ['36', '11']],
      [null, ['BOCA', '21', '46']],
    ]);
  });
});
