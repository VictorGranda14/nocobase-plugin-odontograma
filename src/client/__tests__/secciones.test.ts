import { describe, expect, test } from 'vitest';
import { agruparPorSeccion, cambiosDeSecciones, soltar } from '../secciones';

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

  test('las secciones salen en el orden de sus registros; las que no tienen registro, después y en orden de creación', () => {
    const lineas = [linea('11', 'A'), linea('21', 'B'), linea('31', 'C'), linea('41', 'D'), linea('46')];
    const secciones = [
      { nombre: 'C', orden: 1 },
      { nombre: 'A', orden: 2 },
    ];

    expect(agruparPorSeccion(lineas, secciones).map((g) => g.nombre)).toEqual(['C', 'A', 'B', 'D', null]);
  });
});

// Líneas con id, para soltar una sobre otra.
const conId = (id: number, zona: string, seccion: string | null = null) => ({ id, zona, seccion, orden: null, precio: 1000 });
const resultado = (r: { grupo: { zona: string }[]; seccion: string | null } | null) => r && { seccion: r.seccion, zonas: r.grupo.map((l) => l.zona) };

describe('soltar', () => {
  // Etapa 1 se ve por zona: 11, 21, 36; sin sección: 46.
  const lineas = [conId(1, '11', 'Etapa 1'), conId(2, '21', 'Etapa 1'), conId(3, '36', 'Etapa 1'), conId(4, '46')];

  test('sobre una fila del mismo grupo, la prestación toma su lugar y la sección no cambia', () => {
    expect(resultado(soltar(lineas, 3, { fila: 1, despues: false }))).toEqual({ seccion: 'Etapa 1', zonas: ['36', '11', '21'] });
    // En el mismo grupo da igual la mitad de la fila: es el reordenar de #20.
    expect(resultado(soltar(lineas, 1, { fila: 2, despues: false }))).toEqual({ seccion: 'Etapa 1', zonas: ['21', '11', '36'] });
  });

  test('en la mitad superior de una fila de otro grupo, la prestación queda antes de esa fila y con la sección de ese grupo', () => {
    expect(resultado(soltar(lineas, 4, { fila: 2, despues: false }))).toEqual({ seccion: 'Etapa 1', zonas: ['11', '46', '21', '36'] });
    expect(resultado(soltar(lineas, 2, { fila: 4, despues: false }))).toEqual({ seccion: null, zonas: ['21', '46'] });
  });

  test('en la mitad inferior de la última fila de otro grupo, la prestación queda al final de ese grupo', () => {
    expect(resultado(soltar(lineas, 4, { fila: 3, despues: true }))).toEqual({ seccion: 'Etapa 1', zonas: ['11', '21', '36', '46'] });
    expect(resultado(soltar(lineas, 1, { fila: 4, despues: true }))).toEqual({ seccion: null, zonas: ['46', '11'] });
  });

  test('en la zona «Sin sección», la prestación queda como la única sin sección', () => {
    const todasConSeccion = [conId(1, '11', 'Etapa 1'), conId(2, '21', 'Etapa 2'), conId(3, '36', 'Etapa 2')];

    expect(resultado(soltar(todasConSeccion, 3, 'sinSeccion'))).toEqual({ seccion: null, zonas: ['36'] });
  });

  test('sin destino, o si la prestación o la fila destino ya no están (se recargaron al arrastrar), no cambia nada', () => {
    expect(soltar(lineas, 1, null)).toBeNull();
    expect(soltar(lineas, 99, { fila: 2, despues: false })).toBeNull();
    expect(soltar(lineas, 99, 'sinSeccion')).toBeNull();
    expect(soltar(lineas, 1, { fila: 99, despues: false })).toBeNull();
  });
});

describe('cambiosDeSecciones', () => {
  // Nombres de los registros a crear con su orden, y nombres de los registros a borrar.
  const cambios = (...args: Parameters<typeof cambiosDeSecciones>) => {
    const { crear, borrar } = cambiosDeSecciones(...args);
    return { crear: crear.map((s) => [s.nombre, s.orden]), borrar: borrar.map((s) => s.nombre) };
  };

  test('en un plan sin registros, al mover la prestación más antigua las secciones reciben registro en el lugar en que se veían', () => {
    // Se ven A (su prestación es la más antigua) y luego B.
    const antes = [linea('11', 'A'), linea('21', 'B'), linea('31', 'A')];
    const despues = [linea('11', 'B'), linea('21', 'B'), linea('31', 'A')];

    expect(cambios([], antes, despues)).toEqual({ crear: [['A', 1], ['B', 2]], borrar: [] });
  });

  test('una sección nueva recibe el orden siguiente al último', () => {
    const secciones = [{ id: 1, nombre: 'A', orden: 1 }, { id: 2, nombre: 'B', orden: 5 }];
    const antes = [linea('11', 'A'), linea('21', 'B')];

    expect(cambios(secciones, antes, [...antes, linea('31', 'Nueva')])).toEqual({ crear: [['Nueva', 6]], borrar: [] });
  });

  test('el registro de una sección que queda vacía se borra', () => {
    const secciones = [{ id: 1, nombre: 'A', orden: 1 }, { id: 2, nombre: 'B', orden: 2 }];
    const antes = [linea('11', 'A'), linea('21', 'B')];

    expect(cambios(secciones, antes, [linea('11', 'A'), linea('21', 'A')])).toEqual({ crear: [], borrar: ['B'] });
  });

  test('al renombrar, con el registro ya renombrado, no se crea ni se borra nada', () => {
    const secciones = [{ id: 1, nombre: 'Nuevo', orden: 1 }, { id: 2, nombre: 'B', orden: 2 }];
    const renombradas = [linea('11', 'Nuevo'), linea('21', 'B')];

    expect(cambios(secciones, renombradas, renombradas)).toEqual({ crear: [], borrar: [] });
  });

  test('si una sección tiene dos registros, se borra el de mayor orden', () => {
    const secciones = [{ id: 1, nombre: 'A', orden: 1 }, { id: 2, nombre: 'B', orden: 2 }, { id: 3, nombre: 'A', orden: 3 }];
    const lineas = [linea('11', 'A'), linea('21', 'B')];

    expect(cambiosDeSecciones(secciones, lineas, lineas).borrar.map((s) => s.id)).toEqual([3]);
  });
});

test('si una sección tiene dos registros, cuenta el de menor orden', () => {
  const lineas = [linea('11', 'A'), linea('21', 'B')];
  const secciones = [{ nombre: 'B', orden: 2 }, { nombre: 'A', orden: 1 }, { nombre: 'A', orden: 3 }];

  expect(agruparPorSeccion(lineas, secciones).map((g) => g.nombre)).toEqual(['A', 'B']);
});
