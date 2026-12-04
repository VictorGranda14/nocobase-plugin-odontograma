import { arrayMove } from '@dnd-kit/sortable';
import { ordenZona } from './zonas';

export interface GrupoSeccion<T> {
  nombre: string | null; // null: «Sin sección»
  lineas: T[];
  subtotal: number;
}

export const SIN_SECCION = 'Sin sección';

// Registro de una sección del plan: fija su lugar entre las secciones.
export interface SeccionPlan {
  id?: number;
  nombre: string;
  orden: number;
}

// Orden de cada sección. Si dos operaciones simultáneas le crearon dos registros, cuenta el de menor orden.
const ordenPorNombre = (secciones: SeccionPlan[]) => {
  const orden = new Map<string, number>();
  secciones.forEach((s) => orden.set(s.nombre, Math.min(orden.get(s.nombre) ?? Infinity, Number(s.orden))));
  return orden;
};

// Agrupa las prestaciones por sección. Recibe las líneas en orden de creación: las secciones salen en el orden de
// sus registros y, las que no tienen (planes anteriores), después en ese orden de creación; las sin sección, al final.
// Dentro de cada una, las líneas siguen su orden manual o, si no lo hay, la zona.
export function agruparPorSeccion<T extends { zona: string; precio: number; seccion?: string | null; orden?: number | null }>(
  lineas: T[],
  secciones: SeccionPlan[] = [],
): GrupoSeccion<T>[] {
  const grupos = new Map<string | null, T[]>();
  lineas.forEach((linea) => {
    const nombre = linea.seccion?.trim() || null;
    if (!grupos.has(nombre)) grupos.set(nombre, []);
    grupos.get(nombre).push(linea);
  });
  const ordenadas = (grupo: T[]) =>
    grupo.some((l) => l.orden != null)
      ? // Las que no tienen orden (agregadas después de reordenar) van al final; el sort estable mantiene su orden de creación.
        [...grupo].sort((a, b) => (a.orden ?? Infinity) - (b.orden ?? Infinity) || 0)
      : grupo.map((l, i) => [l, i] as const).sort(([a, i], [b, j]) => ordenZona(a.zona) - ordenZona(b.zona) || i - j).map(([l]) => l);
  const resultado = Array.from(grupos.entries()).map(([nombre, grupo]) => ({
    nombre,
    lineas: ordenadas(grupo),
    subtotal: grupo.reduce((suma, l) => suma + (Number(l.precio) || 0), 0),
  }));
  const orden = ordenPorNombre(secciones);
  const conNombre = resultado.filter((g) => g.nombre !== null);
  // El sort es estable: las que no tienen registro mantienen el orden de creación.
  conNombre.sort((a, b) => (orden.get(a.nombre) ?? Infinity) - (orden.get(b.nombre) ?? Infinity) || 0);
  return [...conNombre, ...resultado.filter((g) => g.nombre === null)];
}

export const nombresDeSecciones = (lineas: { seccion?: string | null }[]) =>
  Array.from(new Set(lineas.map((l) => l.seccion?.trim()).filter(Boolean)));

// Dónde se suelta una prestación arrastrada: sobre una fila, en su mitad superior o inferior, o en la zona
// «Sin sección», que aparece al arrastrar cuando no hay prestaciones sin sección.
export type Destino = { fila: number; despues: boolean } | 'sinSeccion';

type ConId = { id: number; zona: string; precio: number; seccion?: string | null; orden?: number | null };

// El grupo donde queda la prestación al soltarla, en su nuevo orden, con la sección de ese grupo; null si no cambia nada.
export function soltar<T extends ConId>(lineas: T[], activa: number, destino: Destino | null): { grupo: T[]; seccion: string | null } | null {
  // Si las prestaciones se recargaron durante el arrastre, la arrastrada o la destino pueden ya no estar.
  const arrastrada = lineas.find((l) => l.id === activa);
  if (!destino || !arrastrada) return null;
  if (destino === 'sinSeccion') return { grupo: [arrastrada], seccion: null };
  const grupo = agruparPorSeccion(lineas).find((g) => g.lineas.some((l) => l.id === destino.fila));
  if (!grupo) return null;
  const desde = grupo.lineas.findIndex((l) => l.id === activa);
  const hasta = grupo.lineas.findIndex((l) => l.id === destino.fila);
  if (desde >= 0) return { grupo: arrayMove(grupo.lineas, desde, hasta), seccion: grupo.nombre };
  // Viene de otro grupo: entra antes o después de la fila destino, según la mitad donde se soltó.
  const nuevo = [...grupo.lineas];
  nuevo.splice(destino.despues ? hasta + 1 : hasta, 0, arrastrada);
  return { grupo: nuevo, seccion: grupo.nombre };
}

// Registros de secciones que hay que crear y borrar cuando las prestaciones pasan de `antes` a `despues`. Las secciones
// sin registro (planes anteriores) lo reciben en el lugar en que se veían, y las nuevas, al final; las que quedan
// vacías se borran, igual que los registros duplicados de una sección (queda el de menor orden). Así ninguna sección
// cambia de lugar al mover, agregar o quitar prestaciones.
export function cambiosDeSecciones(
  secciones: SeccionPlan[],
  antes: { zona: string; precio: number; seccion?: string | null }[],
  despues: { seccion?: string | null }[],
): { crear: SeccionPlan[]; borrar: SeccionPlan[] } {
  const usadas = new Set(nombresDeSecciones(despues));
  const conRegistro = new Set(secciones.map((s) => s.nombre));
  let ultimo = Math.max(0, ...secciones.map((s) => Number(s.orden) || 0));
  const enOrden = [...agruparPorSeccion(antes, secciones).map((g) => g.nombre), ...nombresDeSecciones(despues)];
  const crear = Array.from(new Set(enOrden))
    .filter((nombre) => nombre !== null && usadas.has(nombre) && !conRegistro.has(nombre))
    .map((nombre) => ({ nombre, orden: ++ultimo }));
  const orden = ordenPorNombre(secciones);
  const conservado = new Set<string>();
  const duplicado = (s: SeccionPlan) => {
    if (Number(s.orden) !== orden.get(s.nombre) || conservado.has(s.nombre)) return true;
    conservado.add(s.nombre);
    return false;
  };
  return { crear, borrar: secciones.filter((s) => !usadas.has(s.nombre) || duplicado(s)) };
}
