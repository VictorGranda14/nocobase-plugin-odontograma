import {
  CollisionDetection,
  DndContext,
  DragEndEvent,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useDndContext,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { DeleteOutlined, HolderOutlined, MoreOutlined } from '@ant-design/icons';
import { App, Button, Dropdown, Empty, Input, Modal, Popconfirm, Space, Table, Tag, Typography, theme } from 'antd';
import React, { createContext, useContext, useMemo, useState } from 'react';
import { coloresDePrestaciones } from './colores';
import { ESTADOS, Estado, clp, fechaCL } from './constants';
import { SIN_SECCION, SeccionPlan, agruparPorSeccion, soltar } from './secciones';
import { Linea } from './tipos';
import { etiquetaLinea, zonaAfecta } from './zonas';

interface TablaPrestacionesProps {
  lineas: Linea[]; // en orden de creación
  secciones?: SeccionPlan[]; // fijan el orden de las secciones
  filtro?: (linea: Linea) => boolean; // filas visibles; los subtotales siguen contando todas
  zona: string | null;
  readOnly: boolean;
  cargando?: boolean;
  onAlternarEstado: (linea: Linea) => void;
  onEliminar: (linea: Linea) => void;
  onRenombrarSeccion: (nombre: string, nuevo: string) => void;
  onEliminarSeccion: (nombre: string) => void;
  // Recibe el grupo donde quedó la prestación arrastrada, en su nuevo orden, y la sección de ese grupo;
  // sin él, las filas no se arrastran.
  onReordenar?: (grupo: Linea[], seccion: string | null) => void;
}

// Soltar la fila hasta una fila más allá de la primera o la última cuenta como soltarla en la más cercana;
// más lejos (por ejemplo, sobre otra sección) no la mueve.
const filaCercana: CollisionDetection = (args) => {
  const filas = [...args.droppableRects.values()];
  const margen = args.collisionRect.height;
  const arriba = Math.min(...filas.map((r) => r.top)) - margen;
  const abajo = Math.max(...filas.map((r) => r.bottom)) + margen;
  return args.collisionRect.bottom < arriba || args.collisionRect.top > abajo ? [] : closestCenter(args);
};

// El asa de cada fila recibe del <tr> arrastrable lo necesario para iniciar el arrastre.
const AsaContext = createContext<Pick<ReturnType<typeof useSortable>, 'setActivatorNodeRef' | 'listeners'>>(null);

type PropsFila = React.HTMLAttributes<HTMLTableRowElement> & { 'data-row-key'?: number };

// La fila de «Sin prestaciones» no tiene clave: no se arrastra ni recibe filas.
const FilaArrastrable = (props: PropsFila) => (props['data-row-key'] === undefined ? <tr {...props} /> : <FilaOrdenable {...props} />);

const FilaOrdenable = (props: PropsFila) => {
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: props['data-row-key'] });
  // Mientras se arrastra, la fila queda tenue en su lugar (o en el hueco donde caerá, dentro de su tabla) y una copia
  // flotante sigue al mouse (FilaFlotante).
  const style: React.CSSProperties = {
    ...props.style,
    transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined,
    transition,
    ...(isDragging ? { opacity: 0.4 } : {}),
  };
  return (
    <AsaContext.Provider value={{ setActivatorNodeRef, listeners }}>
      <tr {...props} ref={setNodeRef} style={style} />
    </AsaContext.Provider>
  );
};

const Asa = () => {
  const { setActivatorNodeRef, listeners } = useContext(AsaContext);
  // Solo se usa con el mouse: no es una parada de Tab.
  return (
    <Button
      type="text"
      size="small"
      icon={<HolderOutlined />}
      style={{ cursor: 'grab', marginRight: 4 }}
      tabIndex={-1}
      ref={setActivatorNodeRef}
      {...listeners}
      aria-label="Arrastrar para reordenar"
    />
  );
};

// Copia de la fila arrastrada que sigue al mouse, también sobre otras tablas. Toma los anchos de columna de la fila
// original para verse igual.
const sinAsa = { setActivatorNodeRef: () => undefined, listeners: undefined };
const FilaFlotante = ({ lineas, columnas }: { lineas: Linea[]; columnas: any[] }) => {
  const { active, activeNode } = useDndContext();
  const anchos = useMemo(() => Array.from(activeNode?.children ?? []).map((celda) => celda.getBoundingClientRect().width), [activeNode]);
  const linea = lineas.find((l) => l.id === active?.id);
  return linea ? <CopiaFila linea={linea} anchos={anchos} columnas={columnas} /> : null;
};

// Memorizada: el contexto del arrastre cambia mientras se mueve el mouse, pero la copia no.
const CopiaFila = React.memo(({ linea, anchos, columnas }: { linea: Linea; anchos: number[]; columnas: any[] }) => {
  const { token } = theme.useToken();
  return (
    <div data-fila-flotante style={{ background: token.colorBgElevated, boxShadow: token.boxShadowSecondary, cursor: 'grabbing' }}>
      <AsaContext.Provider value={sinAsa}>
        <Table
          showHeader={false}
          pagination={false}
          size="small"
          tableLayout="fixed"
          rowKey="id"
          dataSource={[linea]}
          columns={columnas.map((columna, i) => ({ ...columna, width: anchos[i] }))}
        />
      </AsaContext.Provider>
    </div>
  );
});

// Mientras se arrastra y ninguna prestación está sin sección, aquí se suelta una para quitarle la sección.
const SIN_SECCION_ID = 'sinSeccion';
const ZonaSinSeccion = () => {
  const { token } = theme.useToken();
  const { setNodeRef, isOver } = useDroppable({ id: SIN_SECCION_ID });
  return (
    <div data-seccion="">
      <Typography.Text strong>{SIN_SECCION}</Typography.Text>
      <div
        ref={setNodeRef}
        style={{
          marginTop: 4,
          padding: token.padding,
          textAlign: 'center',
          border: `1px dashed ${isOver ? token.colorPrimary : token.colorBorder}`,
          borderRadius: token.borderRadius,
          color: token.colorTextSecondary,
        }}
      >
        Suelta aquí para dejarla sin sección
      </div>
    </div>
  );
};

// Detalle del plan agrupado por sección, con su subtotal; resalta las filas que afectan a la selección.
export const TablaPrestaciones: React.FC<TablaPrestacionesProps> = ({
  lineas,
  secciones,
  filtro,
  zona,
  readOnly,
  cargando,
  onAlternarEstado,
  onEliminar,
  onRenombrarSeccion,
  onEliminarSeccion,
  onReordenar,
}) => {
  const { message, modal } = App.useApp();
  // Con una distancia mínima, un clic en el asa no cuenta como arrastre.
  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const arrastrable = !readOnly && !!onReordenar;
  const [arrastrando, setArrastrando] = useState(false);
  const [renombrando, setRenombrando] = useState<string | null>(null);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const colorDe = useMemo(() => coloresDePrestaciones(lineas), [lineas]);
  const columnas = [
    // El asa va dentro de la celda de la zona, para no agregar una columna.
    {
      title: 'Zona',
      render: (_: unknown, l: Linea) =>
        arrastrable ? (
          <>
            <Asa />
            {etiquetaLinea(l)}
          </>
        ) : (
          etiquetaLinea(l)
        ),
    },
    {
      title: 'Prestación',
      // Fondo suave y texto oscuro, como los selectores del dibujo: se lee sobre cualquier color del catálogo.
      render: (_: unknown, l: Linea) => {
        const color = colorDe(l.FK_prestacion);
        return (
          <Tag style={{ background: `color-mix(in srgb, ${color} 35%, white)`, borderColor: color, color: '#333' }}>
            {l.prestacionAsociada?.nombrePrestacion ?? '-'}
          </Tag>
        );
      },
    },
    {
      title: 'Estado',
      dataIndex: 'estado',
      render: (estado: Estado, l: Linea) => (
        <>
          <Tag
            color={ESTADOS[estado]?.color}
            style={{ cursor: readOnly ? 'default' : 'pointer' }}
            onClick={readOnly ? undefined : () => onAlternarEstado(l)}
          >
            {ESTADOS[estado]?.etiqueta ?? estado}
          </Tag>
          {estado === 'realizado' && l.fichaDentalRealizacion && (
            <Typography.Text type="secondary">
              {l.fichaDentalRealizacion.fecha
                ? ` el ${fechaCL(l.fichaDentalRealizacion.fecha)}`
                : ` en la atención ${l.fichaDentalRealizacion.id}`}
            </Typography.Text>
          )}
        </>
      ),
    },
    { title: 'Precio', dataIndex: 'precio', align: 'right' as const, render: (p: number) => clp(p) },
    ...(readOnly
      ? []
      : [
          {
            title: '',
            width: 48,
            render: (_: unknown, l: Linea) => (
              <Popconfirm title="¿Eliminar esta prestación?" okText="Eliminar" cancelText="Cancelar" onConfirm={() => onEliminar(l)}>
                <Button type="text" danger size="small" icon={<DeleteOutlined />} aria-label="Eliminar" />
              </Popconfirm>
            ),
          },
        ]),
  ];

  // Todas las tablas (la principal y las secciones) comparten el arrastre: una fila se puede soltar en otro grupo.
  // Con el filtro activo se mueve igual dentro del grupo completo, junto a la fila sobre la que se suelta.
  const alSoltar = ({ active, over }: DragEndEvent) => {
    setArrastrando(false);
    if (!over || active.id === over.id) return;
    // En otro grupo, la mitad de la fila donde se soltó decide si queda antes o después.
    const arrastrada = active.rect.current.translated;
    const despues = !!arrastrada && arrastrada.top + arrastrada.height / 2 > over.rect.top + over.rect.height / 2;
    const destino = over.id === SIN_SECCION_ID ? SIN_SECCION_ID : { fila: Number(over.id), despues };
    const resultado = soltar(lineas, Number(active.id), destino);
    if (resultado) onReordenar(resultado.grupo, resultado.seccion);
  };

  const conArrastre = (contenido: React.ReactElement) =>
    arrastrable ? (
      <DndContext
        sensors={sensores}
        collisionDetection={filaCercana}
        onDragStart={() => setArrastrando(true)}
        onDragCancel={() => setArrastrando(false)}
        onDragEnd={alSoltar}
      >
        {contenido}
        {/* Sin animación al soltar: la copia volvería a la posición original aunque la fila cambie de sección. */}
        <DragOverlay dropAnimation={null}>{arrastrando && <FilaFlotante lineas={lineas} columnas={columnas} />}</DragOverlay>
      </DndContext>
    ) : (
      contenido
    );

  const tabla = (filas: Linea[]) => {
    const visibles = filtro ? filas.filter(filtro) : filas;
    const tablaAntd = (
    <Table
      rowKey="id"
      size="small"
      pagination={false}
      loading={cargando}
      dataSource={visibles}
      columns={columnas}
      components={arrastrable ? { body: { row: FilaArrastrable } } : undefined}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Sin prestaciones" /> }}
      onRow={(l) => ({ style: zona && zonaAfecta(l.zona, zona) ? { background: 'rgba(22, 119, 255, 0.06)' } : undefined })}
    />
    );
    if (!arrastrable) return tablaAntd;
    return (
      <SortableContext items={visibles.map((l) => l.id)} strategy={verticalListSortingStrategy}>
        {tablaAntd}
      </SortableContext>
    );
  };

  const grupos = agruparPorSeccion(lineas, secciones);
  // Sin secciones, la tabla es una sola, como antes de existir las secciones.
  if (grupos.every((g) => g.nombre === null)) return conArrastre(tabla(grupos[0]?.lineas ?? []));

  const renombrar = () => {
    const nuevo = nuevoNombre.trim();
    if (!nuevo) return message.warning('El nombre de la sección no puede quedar vacío');
    if (nuevo !== renombrando && grupos.some((g) => g.nombre === nuevo)) return message.warning(`Ya existe la sección «${nuevo}»`);
    if (nuevo !== renombrando) onRenombrarSeccion(renombrando, nuevo);
    setRenombrando(null);
  };

  const eliminar = (nombre: string, cantidad: number) =>
    modal.confirm({
      title: `¿Eliminar la sección «${nombre}»?`,
      content: `Se ${cantidad === 1 ? 'eliminará 1 prestación' : `eliminarán ${cantidad} prestaciones`}.`,
      okText: 'Eliminar',
      okButtonProps: { danger: true },
      cancelText: 'Cancelar',
      onOk: () => onEliminarSeccion(nombre),
    });

  const menu = (nombre: string, cantidad: number) => (
    <Dropdown
      trigger={['click']}
      disabled={cargando}
      menu={{
        items: [
          { key: 'renombrar', label: 'Renombrar' },
          { key: 'eliminar', label: 'Eliminar', danger: true },
        ],
        onClick: ({ key }) => {
          if (key === 'eliminar') return eliminar(nombre, cantidad);
          setNuevoNombre(nombre);
          setRenombrando(nombre);
        },
      }}
    >
      <Button type="text" size="small" icon={<MoreOutlined />} disabled={cargando} aria-label={`Opciones de la sección ${nombre}`} />
    </Dropdown>
  );

  return conArrastre(
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      {grupos.map((grupo) => (
        <div key={grupo.nombre ?? ''} data-seccion={grupo.nombre ?? ''}>
          <Space style={{ marginBottom: 4 }}>
            <Typography.Text strong>{grupo.nombre ?? SIN_SECCION}</Typography.Text>
            <Typography.Text type="secondary">
              Subtotal <span data-subtotal>{clp(grupo.subtotal)}</span>
            </Typography.Text>
            {!readOnly && grupo.nombre !== null && menu(grupo.nombre, grupo.lineas.length)}
          </Space>
          {tabla(grupo.lineas)}
        </div>
      ))}
      {arrastrando && grupos.every((g) => g.nombre !== null) && <ZonaSinSeccion />}
      <Modal
        title={`Renombrar la sección «${renombrando}»`}
        open={renombrando !== null}
        okText="Renombrar"
        cancelText="Cancelar"
        onOk={renombrar}
        onCancel={() => setRenombrando(null)}
        destroyOnClose
      >
        <Input value={nuevoNombre} onChange={(e) => setNuevoNombre(e.target.value)} onPressEnter={renombrar} autoFocus />
      </Modal>
    </Space>
  );
};
