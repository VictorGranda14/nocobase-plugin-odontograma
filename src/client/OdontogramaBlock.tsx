import { useAPIClient, useCollection, useCollectionRecordData, useCurrentPopupRecord, useRequest, withDynamicSchemaProps } from '@nocobase/client';
import { Alert, App, Spin } from 'antd';
import React, { useEffect, useMemo, useState } from 'react';
import { CAMPOS_FICHA, CAMPOS_LINEA, CAMPOS_PLAN, CAMPOS_SECCION, COLECCION_FICHA, COLECCION_LINEAS, COLECCION_PLAN, COLECCION_SECCIONES } from './constants';
import { ElegirPlan } from './ElegirPlan';
import { PlanOdontograma } from './PlanOdontograma';
import { SeccionPlan, cambiosDeSecciones } from './secciones';
import { useDescargarPresupuesto } from './presupuesto';
import { Linea, NuevaLinea, useCatalogo } from './tipos';
import { etiquetaLinea } from './zonas';

export interface OdontogramaBlockProps {
  readOnly?: boolean;
}

// El registro del popup llega por el contexto de registro o, si no, por el del popup.
function useFichaDental() {
  const registro = useCollectionRecordData();
  const coleccion = useCollection();
  const popup = useCurrentPopupRecord?.();
  if (coleccion?.name === COLECCION_FICHA && registro?.id) return registro.id;
  if (popup?.collection?.name === COLECCION_FICHA && popup?.value?.id) return popup.value.id;
  return null;
}

const OdontogramaBlockBase: React.FC<OdontogramaBlockProps> = ({ readOnly = false }) => {
  const fichaId = useFichaDental();
  const api = useAPIClient();
  const { message } = App.useApp();
  const { catalogo, cargando: cargandoCatalogo } = useCatalogo();
  const descargarPresupuesto = useDescargarPresupuesto();

  // La ficha dental es la atención; las prestaciones pertenecen a su plan de tratamiento.
  const fichaReq = useRequest<{ data: Record<string, any> }>(
    {
      resource: COLECCION_FICHA,
      action: 'get',
      params: {
        filterByTk: fichaId,
        appends: [CAMPOS_FICHA.plan, `${CAMPOS_FICHA.fichaClinica}.${CAMPOS_FICHA.paciente}`, `${CAMPOS_FICHA.fichaClinica}.${CAMPOS_FICHA.funcionario}`],
      },
    },
    { ready: !!fichaId, refreshDeps: [fichaId] },
  );
  const ficha = fichaReq.data?.data;
  const planId: number | null = ficha?.[CAMPOS_FICHA.fkPlan] ?? null;
  // Con appends anidados la ficha clínica llega solo con sus relaciones, sin sus claves foráneas.
  const pacienteId: number | null = ficha?.[CAMPOS_FICHA.fichaClinica]?.[CAMPOS_FICHA.paciente]?.id ?? null;

  const lineasReq = useRequest<{ data: Linea[] }>(
    {
      resource: COLECCION_LINEAS,
      action: 'list',
      params: {
        filter: { [CAMPOS_LINEA.fkPlan]: planId },
        appends: [CAMPOS_LINEA.prestacion, CAMPOS_LINEA.realizacion],
        paginate: false,
        sort: ['id'],
      },
    },
    { ready: !!planId, refreshDeps: [planId] },
  );

  // Fijan el orden de las secciones del plan.
  const seccionesReq = useRequest<{ data: SeccionPlan[] }>(
    {
      resource: COLECCION_SECCIONES,
      action: 'list',
      params: { filter: { [CAMPOS_SECCION.fkPlan]: planId }, paginate: false, sort: [CAMPOS_SECCION.orden] },
    },
    { ready: !!planId, refreshDeps: [planId] },
  );

  // Un grupo recién reordenado se muestra en su nuevo orden (y sección) mientras se guarda, hasta que llegan las
  // prestaciones y las secciones de nuevo.
  // `guardado`: ya se guardó y se pidió recargar; se quita cuando terminan de llegar las prestaciones y las secciones.
  const [pendiente, setPendiente] = useState<{ lineas: Map<number, Partial<Linea>>; secciones: SeccionPlan[]; guardado?: boolean } | null>(null);
  const recargando = lineasReq.loading || seccionesReq.loading;
  useEffect(() => {
    if (pendiente?.guardado && !recargando) setPendiente(null);
  }, [pendiente, recargando]);

  // En orden de creación (por id); la tabla las agrupa por sección y ordena por zona.
  const lineas = useMemo(() => {
    const cargadas = lineasReq.data?.data ?? [];
    return pendiente ? cargadas.map((l) => (pendiente.lineas.has(l.id) ? { ...l, ...pendiente.lineas.get(l.id) } : l)) : cargadas;
  }, [lineasReq.data, pendiente]);
  const secciones = pendiente?.secciones ?? seccionesReq.data?.data ?? [];

  // No se espera la recarga: si otra recarga la reemplaza, NocoBase la cancela y su promesa nunca termina.
  // Solo el arrastre que fijó `pendiente` lo marca como guardado: otra operación que termine antes no desbloquea la tabla.
  const recargar = (propio?: typeof pendiente) => {
    lineasReq.refresh();
    seccionesReq.refresh();
    if (propio) setPendiente((actual) => (actual === propio ? { ...actual, guardado: true } : actual));
  };

  // Crea los registros de las secciones nuevas o sin registro y borra los de las que quedaron vacías.
  // `base` son las secciones y prestaciones de partida (al renombrar, ya con el nombre nuevo).
  const guardarSecciones = (despues: Partial<Linea>[], base = { secciones, lineas }) => {
    const { crear, borrar } = cambiosDeSecciones(base.secciones, base.lineas, despues);
    return {
      secciones: [...base.secciones.filter((s) => !borrar.includes(s)), ...crear],
      peticiones: [
        ...crear.map((s) => api.resource(COLECCION_SECCIONES).create({ values: { ...s, [CAMPOS_SECCION.fkPlan]: planId } })),
        // Un registro recién calculado aún no tiene id: sin filterByTk, NocoBase aplicaría la acción a todas las filas.
        ...borrar.filter((s) => s.id != null).map((s) => api.resource(COLECCION_SECCIONES).destroy({ filterByTk: s.id })),
      ],
    };
  };

  const ejecutar = async (accion: () => Promise<unknown>, exito?: string) => {
    try {
      await accion();
      if (exito) message.success(exito);
    } catch (error) {
      // El cliente de NocoBase ya notifica los errores de la API (permisos, validación…).
      console.error('[odontograma]', error);
    } finally {
      // Aunque falle una de varias peticiones, otras pudieron guardarse: se muestra lo que quedó guardado.
      recargar();
    }
  };

  const agregar = ({ prestacion, zona, caras, precio, seccion }: NuevaLinea) =>
    ejecutar(
      () =>
        Promise.all([
          api.resource(COLECCION_LINEAS).create({
            values: {
              [CAMPOS_LINEA.fkPlan]: planId,
              [CAMPOS_LINEA.fkPrestacion]: prestacion.id,
              [CAMPOS_LINEA.zona]: zona,
              [CAMPOS_LINEA.caras]: caras,
              [CAMPOS_LINEA.precio]: precio,
              [CAMPOS_LINEA.estado]: 'planificado',
              [CAMPOS_LINEA.seccion]: seccion,
            },
          }),
          ...guardarSecciones([...lineas, { [CAMPOS_LINEA.seccion]: seccion }]).peticiones,
        ]),
      `${prestacion.nombrePrestacion} agregada en ${etiquetaLinea({ zona, caras }).toLowerCase()}`,
    );

  // Al marcarla como realizada se registra la atención actual; al volver a planificada se limpia.
  const alternarEstado = (linea: Linea) => {
    const realizada = linea.estado !== 'realizado';
    return ejecutar(() =>
      api.resource(COLECCION_LINEAS).update({
        filterByTk: linea.id,
        values: {
          [CAMPOS_LINEA.estado]: realizada ? 'realizado' : 'planificado',
          [CAMPOS_LINEA.fkRealizacion]: realizada ? fichaId : null,
        },
      }),
    );
  };

  const eliminar = (linea: Linea) =>
    ejecutar(() =>
      Promise.all([
        api.resource(COLECCION_LINEAS).destroy({ filterByTk: linea.id }),
        ...guardarSecciones(lineas.filter((l) => l.id !== linea.id)).peticiones,
      ]),
    );

  // Las secciones son texto en cada prestación: se cambian una a una, y se borran siempre por id.
  const deSeccion = (nombre: string) => lineas.filter((l) => l.seccion?.trim() === nombre);
  // El registro de la sección se renombra: así conserva su lugar.
  const renombrarSeccion = (nombre: string, nuevo: string) => {
    const renombradas = {
      secciones: secciones.map((s) => (s.nombre === nombre ? { ...s, nombre: nuevo } : s)),
      lineas: lineas.map((l) => (l.seccion?.trim() === nombre ? { ...l, [CAMPOS_LINEA.seccion]: nuevo } : l)),
    };
    return ejecutar(() =>
      Promise.all([
        ...deSeccion(nombre).map((l) => api.resource(COLECCION_LINEAS).update({ filterByTk: l.id, values: { [CAMPOS_LINEA.seccion]: nuevo } })),
        // Si la sección quedó con dos registros, se renombra el que se conserva (el de menor orden); el otro se borra.
        ...secciones
          .filter((s) => s.nombre === nombre && s.id != null)
          .sort((a, b) => Number(a.orden) - Number(b.orden))
          .slice(0, 1)
          .map((s) => api.resource(COLECCION_SECCIONES).update({ filterByTk: s.id, values: { [CAMPOS_SECCION.nombre]: nuevo } })),
        ...guardarSecciones(renombradas.lineas, renombradas).peticiones,
      ]),
    );
  };
  const eliminarSeccion = (nombre: string) =>
    ejecutar(() =>
      Promise.all([
        ...deSeccion(nombre).map((l) => api.resource(COLECCION_LINEAS).destroy({ filterByTk: l.id })),
        ...guardarSecciones(lineas.filter((l) => l.seccion?.trim() !== nombre)).peticiones,
      ]),
    );

  // El orden manual numera de nuevo todo el grupo (1, 2, 3…) y le pone su sección, pero solo guarda las que cambian.
  // Cuando terminan todos los guardados, hayan fallado o no, se recargan para mostrar lo que quedó guardado.
  const reordenar = async (grupo: Linea[], seccion: string | null) => {
    const valores = new Map(grupo.map((l, i) => [l.id, { [CAMPOS_LINEA.orden]: i + 1, [CAMPOS_LINEA.seccion]: seccion }]));
    const cambiosSecciones = guardarSecciones(lineas.map((l) => (valores.has(l.id) ? { ...l, ...valores.get(l.id) } : l)));
    const propio = { lineas: valores, secciones: cambiosSecciones.secciones };
    setPendiente(propio);
    const resultados = await Promise.allSettled([
      ...grupo
        .filter((l, i) => l.orden !== i + 1 || (l.seccion?.trim() || null) !== seccion)
        .map((l) => api.resource(COLECCION_LINEAS).update({ filterByTk: l.id, values: valores.get(l.id) })),
      ...cambiosSecciones.peticiones,
    ]);
    // El cliente de NocoBase ya notifica los errores de la API (permisos, validación…).
    resultados.forEach((r) => r.status === 'rejected' && console.error('[odontograma]', r.reason));
    recargar(propio);
  };

  const asociarPlan = async (id: number) => {
    await api.resource(COLECCION_FICHA).update({ filterByTk: fichaId, values: { [CAMPOS_FICHA.fkPlan]: id } });
    await fichaReq.refresh();
  };

  const crearPlan = async () => {
    const respuesta = await api.resource(COLECCION_PLAN).create({ values: { [CAMPOS_PLAN.fkPaciente]: pacienteId } });
    await asociarPlan(respuesta?.data?.data?.id);
  };

  // No toca las prestaciones: solo se recarga la ficha, que trae el plan.
  const cambiarMostrar = async (mostrar: boolean) => {
    try {
      await api.resource(COLECCION_PLAN).update({ filterByTk: planId, values: { [CAMPOS_PLAN.mostrar]: mostrar } });
      await fichaReq.refresh();
    } catch (error) {
      // El cliente de NocoBase ya notifica los errores de la API (permisos, validación…).
      console.error('[odontograma]', error);
    }
  };

  const descargarPdf = (svgs: SVGSVGElement[] | null) =>
    descargarPresupuesto(
      {
        paciente: ficha?.[CAMPOS_FICHA.fichaClinica]?.[CAMPOS_FICHA.paciente],
        funcionario: ficha?.[CAMPOS_FICHA.fichaClinica]?.[CAMPOS_FICHA.funcionario],
        fecha: ficha?.[CAMPOS_FICHA.fecha],
        observaciones: ficha?.[CAMPOS_FICHA.observaciones],
        lineas,
        secciones,
      },
      svgs,
    );

  if (!fichaId) {
    return (
      <Alert
        type="warning"
        showIcon
        message="Odontograma"
        description="Este bloque debe estar dentro del popup «Ver» de una Ficha Dental."
      />
    );
  }

  if (!ficha) {
    return (
      <div data-odontograma>
        <Spin />
      </div>
    );
  }

  if (!planId) {
    return (
      <div data-odontograma>
        <ElegirPlan pacienteId={pacienteId} readOnly={readOnly} onCrear={crearPlan} onContinuar={asociarPlan} />
      </div>
    );
  }

  return (
    <PlanOdontograma
      lineas={lineas}
      secciones={secciones}
      catalogo={catalogo}
      cargandoCatalogo={cargandoCatalogo}
      // Mientras se guarda un orden, o llegan las prestaciones o las secciones, la tabla queda «cargando»: antd no deja
      // arrastrar en ella y el menú de las secciones se desactiva.
      cargandoLineas={recargando || pendiente !== null}
      readOnly={readOnly}
      mostrar={ficha[CAMPOS_FICHA.plan]?.[CAMPOS_PLAN.mostrar] !== false}
      onCambiarMostrar={cambiarMostrar}
      onAgregar={agregar}
      onAlternarEstado={alternarEstado}
      onEliminar={eliminar}
      onRenombrarSeccion={renombrarSeccion}
      onEliminarSeccion={eliminarSeccion}
      onReordenar={reordenar}
      onDescargarPdf={descargarPdf}
    />
  );
};

// Necesario para que NocoBase aplique x-use-component-props (opciones del bloque).
export const OdontogramaBlock = withDynamicSchemaProps(OdontogramaBlockBase, { displayName: 'OdontogramaBlock' });
