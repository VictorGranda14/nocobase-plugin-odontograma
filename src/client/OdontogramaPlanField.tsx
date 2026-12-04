import { observer, useField, useForm } from '@formily/react';
import { useAPIClient } from '@nocobase/client';
import { Alert } from 'antd';
import React, { useEffect, useMemo } from 'react';
import {
  CAMPOS_FICHA,
  CAMPOS_FICHA_CLINICA,
  CAMPOS_LINEA,
  CAMPOS_PLAN,
  COLECCION_FUNCIONARIO,
  COLECCION_LINEAS,
  COLECCION_PACIENTE,
  COLECCION_PLAN,
  COLECCION_SECCIONES,
  CAMPOS_SECCION,
} from './constants';
import { ElegirPlan } from './ElegirPlan';
import { PlanOdontograma } from './PlanOdontograma';
import { useDescargarPresupuesto } from './presupuesto';
import { SeccionPlan, cambiosDeSecciones } from './secciones';
import { Linea, NuevaLinea, useCatalogo } from './tipos';

type Plan = { id?: number; [CAMPOS_PLAN.fkPaciente]?: number; prestacionesAsociadas?: Linea[]; seccionesAsociadas?: SeccionPlan[] } & Record<string, any>;

interface OdontogramaPlanFieldProps {
  value?: Plan | null;
  onChange?: (plan: Plan | null) => void;
}

// Plan de tratamiento de la ficha dental dentro del formulario de la ficha clínica. No llama a la API para
// guardar: cambia el valor del campo y NocoBase graba ficha dental, plan y prestaciones al pulsar «Guardar».
// observer: se vuelve a dibujar cuando cambia el paciente del formulario.
export const OdontogramaPlanField: React.FC<OdontogramaPlanFieldProps> = observer(({ value, onChange }) => {
  const api = useAPIClient();
  const field = useField();
  const form = useForm(); // formulario de la ficha clínica
  const { catalogo, cargando } = useCatalogo();
  const descargarPresupuesto = useDescargarPresupuesto();
  const readOnly = !!(field.disabled || field.readPretty);

  // Formily inicia los campos de objeto en {}: sin plan elegido se deja en null, o NocoBase crearía un plan vacío al guardar.
  const sinPlan = !value?.id && !value?.[CAMPOS_PLAN.fkPaciente];
  useEffect(() => {
    if (value && sinPlan) onChange?.(null);
  }, [value, sinPlan, onChange]);

  const pacienteId: number | null =
    form.values?.[CAMPOS_FICHA_CLINICA.fkPaciente] ?? form.values?.[CAMPOS_FICHA_CLINICA.paciente]?.id ?? null;
  const funcionarioId: number | null =
    form.values?.[CAMPOS_FICHA_CLINICA.fkFuncionario] ?? form.values?.[CAMPOS_FICHA_CLINICA.funcionario]?.id ?? null;
  const lineasPlan: Linea[] = value?.[CAMPOS_PLAN.lineas] ?? [];

  // Las prestaciones nuevas aún no tienen id: en la vista llevan uno negativo según su posición.
  // Van en orden de creación (las cargadas por id, las nuevas al final); la tabla las agrupa y ordena.
  const lineas = useMemo(() => lineasPlan.map((l, i) => ({ ...l, id: l.id ?? -(i + 1) })), [lineasPlan]);
  const indiceDe = (linea: Linea) => (linea.id < 0 ? -linea.id - 1 : lineasPlan.findIndex((l) => l.id === linea.id));

  const seccionesPlan: SeccionPlan[] = value?.[CAMPOS_PLAN.secciones] ?? [];

  // Junto con las prestaciones se actualizan los registros de las secciones: las nuevas (o sin registro) se agregan
  // y las que quedan vacías se quitan; el servidor borra las quitadas al guardar. `base` son las secciones y
  // prestaciones de partida (al renombrar, ya con el nombre nuevo).
  const cambiarLineas = (nuevas: Linea[], base = { secciones: seccionesPlan, lineas: lineasPlan }) => {
    const { crear, borrar } = cambiosDeSecciones(base.secciones, base.lineas, nuevas);
    onChange?.({
      ...value,
      [CAMPOS_PLAN.lineas]: nuevas,
      [CAMPOS_PLAN.secciones]: [...base.secciones.filter((s) => !borrar.includes(s)), ...crear],
    });
  };

  const agregar = ({ prestacion, zona, caras, precio, seccion }: NuevaLinea) =>
    cambiarLineas([
      ...lineasPlan,
      {
        [CAMPOS_LINEA.fkPrestacion]: prestacion.id,
        [CAMPOS_LINEA.prestacion]: prestacion,
        [CAMPOS_LINEA.zona]: zona,
        [CAMPOS_LINEA.caras]: caras,
        [CAMPOS_LINEA.precio]: precio,
        [CAMPOS_LINEA.estado]: 'planificado',
        [CAMPOS_LINEA.seccion]: seccion,
      } as Linea,
    ]);

  // La atención de realización la registra el servidor al guardar; al volver a planificada se limpia aquí.
  const alternarEstado = (linea: Linea) => {
    const i = indiceDe(linea);
    const realizada = lineasPlan[i].estado !== 'realizado';
    cambiarLineas(
      lineasPlan.map((l, j) =>
        j !== i
          ? l
          : realizada
            ? { ...l, [CAMPOS_LINEA.estado]: 'realizado' }
            : { ...l, [CAMPOS_LINEA.estado]: 'planificado', [CAMPOS_LINEA.fkRealizacion]: null, [CAMPOS_LINEA.realizacion]: null },
      ),
    );
  };

  const eliminar = (linea: Linea) => {
    const i = indiceDe(linea);
    cambiarLineas(lineasPlan.filter((_, j) => j !== i));
  };

  // El registro de la sección se renombra: así conserva su lugar.
  const renombrarSeccion = (nombre: string, nuevo: string) => {
    const renombradas = lineasPlan.map((l) => (l.seccion?.trim() === nombre ? { ...l, [CAMPOS_LINEA.seccion]: nuevo } : l));
    const secciones = seccionesPlan.map((s) => (s.nombre === nombre ? { ...s, [CAMPOS_SECCION.nombre]: nuevo } : s));
    cambiarLineas(renombradas, { secciones, lineas: renombradas });
  };
  // Las prestaciones quitadas del plan las elimina el servidor al guardar.
  const eliminarSeccion = (nombre: string) => cambiarLineas(lineasPlan.filter((l) => l.seccion?.trim() !== nombre));

  // Solo cambia el orden de presentación y la sección: el arreglo sigue en orden de creación, que es el que usa el dibujo.
  const reordenar = (grupo: Linea[], seccion: string | null) => {
    const posicion = new Map(grupo.map((l, i) => [l.id, i + 1]));
    cambiarLineas(
      lineasPlan.map((l, j) =>
        posicion.has(lineas[j].id) ? { ...l, [CAMPOS_LINEA.orden]: posicion.get(lineas[j].id), [CAMPOS_LINEA.seccion]: seccion } : l,
      ),
    );
  };

  const continuar = async (planId: number) => {
    const [plan, respuesta, secciones] = await Promise.all([
      api.resource(COLECCION_PLAN).get({ filterByTk: planId }),
      api.resource(COLECCION_LINEAS).list({
        filter: { [CAMPOS_LINEA.fkPlan]: planId },
        appends: [CAMPOS_LINEA.prestacion, CAMPOS_LINEA.realizacion],
        paginate: false,
        sort: ['id'],
      }),
      api.resource(COLECCION_SECCIONES).list({ filter: { [CAMPOS_SECCION.fkPlan]: planId }, paginate: false }),
    ]);
    onChange?.({
      id: planId,
      [CAMPOS_PLAN.mostrar]: plan?.data?.data?.[CAMPOS_PLAN.mostrar],
      [CAMPOS_PLAN.lineas]: respuesta?.data?.data ?? [],
      [CAMPOS_PLAN.secciones]: secciones?.data?.data ?? [],
    });
  };

  // Paciente y profesional salen de la ficha clínica; fecha y observaciones, de esta ficha dental.
  const descargarPdf = async (svgs: SVGSVGElement[] | null) => {
    const obtener = async (recurso: string, id: number | null) =>
      id ? (await api.resource(recurso).get({ filterByTk: id }))?.data?.data : null;
    try {
      const [paciente, funcionario] = await Promise.all([
        obtener(COLECCION_PACIENTE, pacienteId),
        obtener(COLECCION_FUNCIONARIO, funcionarioId),
      ]);
      // path es la ruta de datos (address incluye los nodos de diseño Grid, Row, Col).
      const ficha = form.getValuesIn(field.path.parent()) ?? {};
      await descargarPresupuesto(
        { paciente, funcionario, fecha: ficha[CAMPOS_FICHA.fecha], observaciones: ficha[CAMPOS_FICHA.observaciones], lineas, secciones: seccionesPlan },
        svgs,
      );
    } catch (error) {
      // El cliente de NocoBase ya notifica los errores de la API.
      console.error('[odontograma] PDF', error);
    }
  };

  if (sinPlan) {
    if (!readOnly && !pacienteId) {
      return <Alert type="info" showIcon message="Elige el paciente de la ficha clínica para crear o continuar su plan de tratamiento." />;
    }
    return (
      <div data-odontograma>
        <ElegirPlan
          pacienteId={pacienteId}
          readOnly={readOnly}
          onCrear={async () => onChange?.({ [CAMPOS_PLAN.fkPaciente]: pacienteId, [CAMPOS_PLAN.lineas]: [] })}
          onContinuar={continuar}
        />
      </div>
    );
  }

  return (
    <PlanOdontograma
      lineas={lineas}
      secciones={seccionesPlan}
      catalogo={catalogo}
      cargandoCatalogo={cargando}
      readOnly={readOnly}
      mostrar={value?.[CAMPOS_PLAN.mostrar] !== false}
      onCambiarMostrar={(mostrar) => onChange?.({ ...value, [CAMPOS_PLAN.mostrar]: mostrar })}
      onAgregar={agregar}
      onAlternarEstado={alternarEstado}
      onEliminar={eliminar}
      onRenombrarSeccion={renombrarSeccion}
      onEliminarSeccion={eliminarSeccion}
      onReordenar={reordenar}
      onDescargarPdf={descargarPdf}
    />
  );
});
