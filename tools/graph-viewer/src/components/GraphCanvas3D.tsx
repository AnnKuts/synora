import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import ForceGraph3D, { type ForceGraphMethods } from 'react-force-graph-3d';
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Line as ThreeLine,
  LineDashedMaterial,
  type Object3D,
  type PerspectiveCamera,
  QuadraticBezierCurve3,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import type { TagRelation } from '../../../../src/index.js';
import {
  edgeSelectionOf,
  endpointId,
  focusDistance,
  configureOrbit,
  type Graph3DMemory,
  graph3DData,
  hoverLabel,
  type Link3D,
  linkStrengths,
  type OrbitSettings,
  nearbyNodes,
  type Node3D,
  pin,
  type Position3D,
  releaseFrozen,
  sceneLooks,
  splitAlpha,
  unpin,
  watchContextLoss,
  withAlpha,
} from '../graph-3d.js';
import {
  GRAPH_FONT,
  GRAPH_TOKENS,
  type GraphColors,
  graphElements,
  readColors,
  selectionRelations,
  tagRelationElements,
} from '../graph-style.js';
import type { SnapshotEdge, SnapshotNote } from '../snapshot.js';
import type { EdgeSelection } from './InfoPanel.js';

export interface GraphCanvas3DProps {
  notes: SnapshotNote[];
  edges: SnapshotEdge[];
  selectedId: string | null;
  selectedEdge: EdgeSelection | null;
  matching: ReadonlySet<string> | null;
  tagRelations: readonly TagRelation[];
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onClear: () => void;
  onSelectEdge: (edge: EdgeSelection) => void;
  fitRequest: number;
  memory: MutableRefObject<Graph3DMemory>;
  pinned: ReadonlySet<string>;
  onPin: (id: string) => void;
  onLayoutChange: () => void;
  resetRequest: number;
  onContextLost: () => void;
}

type Methods = ForceGraphMethods<Node3D, Link3D>;

const NODE_SIZE = 2;
const SELECTED_VAL = (9 / 7) ** 3;
const ARROW_LENGTH = 3;
const TAG_CURVATURE = 0.25;
const TAG_SEGMENTS = 24;
const LOOP_CURVATURE = 0.6;
const DASH = { dashSize: 2.2, gapSize: 1.6 } as const;
const CAMERA_MS = 600;
const RESIZE_MS = 300;
const FIT_PADDING = 40;
const DOUBLE_CLICK_MS = 300;
const NEAR_RANGE = 90;
const NEAR_LIMIT = 24;
const LABEL_HEIGHT = 3.2;
const LABEL_OFFSET = NODE_SIZE * 2.4;
const LABEL_MAX_CHARS = 32;

const nodeLabel = (node: Node3D) => hoverLabel(node.label);
const linkCurvature = (link: Link3D) =>
  link.kind === 'tag'
    ? TAG_CURVATURE
    : endpointId(link.source) === endpointId(link.target)
      ? LOOP_CURVATURE
      : 0;
function tagLinePosition(
  object: Object3D,
  { start, end }: { start: Position3D; end: Position3D },
  link: Link3D,
): boolean {
  if (link.kind !== 'tag' || !(object instanceof ThreeLine)) {
    return false;
  }
  const from = new Vector3(start.x, start.y, start.z);
  const to = new Vector3(end.x, end.y, end.z);
  const line = new Vector3().subVectors(to, from);
  const axis = line.x !== 0 || line.y !== 0 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
  const control = line
    .clone()
    .multiplyScalar(TAG_CURVATURE)
    .cross(axis)
    .add(new Vector3().addVectors(from, to).divideScalar(2));
  const points = new QuadraticBezierCurve3(from, control, to).getPoints(TAG_SEGMENTS);
  if (object.geometry.getAttribute('position')?.count !== points.length) {
    object.geometry.dispose();
    object.geometry = new BufferGeometry();
  }
  object.geometry.setFromPoints(points);
  object.computeLineDistances();
  object.geometry.computeBoundingSphere();
  return true;
}

const arrowLength = (link: Link3D) => (link.kind === 'tag' ? 0 : ARROW_LENGTH);

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function duration(ms: number): number {
  return prefersReducedMotion() ? 0 : ms;
}

function positionOf(node: Node3D | undefined): Position3D | null {
  return node?.x === undefined || node.y === undefined || node.z === undefined
    ? null
    : { x: node.x, y: node.y, z: node.z };
}

function labelSprite(text: string, color: string, weight: 400 | 500): Sprite {
  const shown = text.length > LABEL_MAX_CHARS ? `${text.slice(0, LABEL_MAX_CHARS - 1)}…` : text;
  const fontSize = 40;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  const font = `${weight} ${fontSize}px ${GRAPH_FONT}`;
  if (context !== null) {
    context.font = font;
  }
  const width = Math.ceil(
    (context?.measureText(shown).width ?? shown.length * fontSize * 0.55) + 8,
  );
  canvas.width = width;
  canvas.height = Math.ceil(fontSize * 1.3);
  if (context !== null) {
    context.font = font;
    context.fillStyle = color;
    context.textBaseline = 'middle';
    context.fillText(shown, 4, canvas.height / 2);
  }
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 4;
  const sprite = new Sprite(
    new SpriteMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  sprite.scale.set((LABEL_HEIGHT * canvas.width) / canvas.height, LABEL_HEIGHT, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function rememberPositions(nodes: readonly Node3D[], positions: Map<string, Position3D>): void {
  for (const node of nodes) {
    const position = positionOf(node);
    if (position !== null) {
      positions.set(node.id, position);
    }
  }
}

function disposeSprite(sprite: Sprite): void {
  sprite.material.map?.dispose();
  sprite.material.dispose();
}

export function GraphCanvas3D({
  notes,
  edges,
  selectedId,
  selectedEdge,
  matching,
  tagRelations,
  onSelect,
  onOpen,
  onClear,
  onSelectEdge,
  fitRequest,
  memory,
  pinned,
  onPin,
  onLayoutChange,
  resetRequest,
  onContextLost,
}: GraphCanvas3DProps) {
  const container = useRef<HTMLDivElement>(null);
  const graph = useRef<Methods | undefined>(undefined);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [colors, setColors] = useState<(GraphColors & { background: string }) | null>(null);
  const [nearby, setNearby] = useState<readonly string[]>([]);
  const elements = useMemo(() => graphElements(notes, edges), [notes, edges]);
  const tagElements = useMemo(() => tagRelationElements(tagRelations), [tagRelations]);
  const previous = useRef<Node3D[]>([]);
  const pinnedRef = useRef(pinned);
  const appliedPins = useRef(pinned);
  const handledReset = useRef(resetRequest);
  const settled = useRef(false);
  const framing = useRef<{ kind: 'fit' } | { kind: 'focus'; id: string } | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const dragging = useRef(false);
  const layoutChanged = useRef(onLayoutChange);
  layoutChanged.current = onLayoutChange;
  const contextLost = useRef(onContextLost);
  contextLost.current = onContextLost;
  const data = useMemo(() => {
    if (resetRequest !== handledReset.current) {
      handledReset.current = resetRequest;
      memory.current.positions.clear();
      memory.current.camera = null;
      settled.current = false;
      framing.current = null;
      pendingFocus.current = null;
    } else {
      rememberPositions(previous.current, memory.current.positions);
    }
    const next = graph3DData(elements, tagElements, memory.current.positions, pinnedRef.current);
    previous.current = next.nodes;
    appliedPins.current = pinnedRef.current;
    return { ...next, restored: next.nodes.every((node) => node.fx !== undefined) };
  }, [elements, tagElements, memory, resetRequest]);
  const nodesById = useMemo(() => new Map(data.nodes.map((node) => [node.id, node])), [data]);
  const looks = useMemo(
    () =>
      colors === null
        ? null
        : sceneLooks(elements, tagElements, { selectedId, selectedEdge, matching }, colors),
    [elements, tagElements, selectedId, selectedEdge, matching, colors],
  );

  const focusedId = useRef<string | null>(null);
  const lastClick = useRef<{ id: string; time: number } | null>(null);
  const labels = useRef<{ group: Group; sprites: Map<string, Sprite> } | null>(null);
  const dashed = useRef(new Map<string, LineDashedMaterial>());
  const nearTimer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const element = container.current;
    if (element === null) {
      return undefined;
    }
    const style = getComputedStyle(element);
    setColors({
      ...readColors(element),
      background: style.backgroundColor,
    });
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry?.contentRect ?? { width: 0, height: 0 };
      setSize((current) =>
        current?.width === Math.round(width) && current.height === Math.round(height)
          ? current
          : { width: Math.round(width), height: Math.round(height) },
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fit = useCallback((ms: number) => {
    graph.current?.zoomToFit(duration(ms), FIT_PADDING);
    framing.current = { kind: 'fit' };
  }, []);

  const updateNearby = useCallback(() => {
    const fg = graph.current;
    if (fg === undefined) {
      return;
    }
    const { x, y, z } = fg.camera().position;
    const ids = nearbyNodes(data.nodes, { x, y, z }, NEAR_RANGE, NEAR_LIMIT);
    setNearby((current) => (current.join('\n') === ids.join('\n') ? current : ids));
  }, [data]);

  const afterCamera = useCallback(
    (ms: number) => {
      window.clearTimeout(nearTimer.current);
      nearTimer.current = window.setTimeout(updateNearby, ms + 20);
    },
    [updateNearby],
  );

  const focus = useCallback(
    (id: string, ms: number) => {
      const fg = graph.current;
      const centre = positionOf(nodesById.get(id));
      if (fg === undefined || centre === null || size === null) {
        pendingFocus.current = id;
        return;
      }
      pendingFocus.current = null;
      let radius = 0;
      for (const neighbour of selectionRelations(elements, id).keys()) {
        const position = positionOf(nodesById.get(neighbour));
        if (position !== null) {
          radius = Math.max(
            radius,
            Math.hypot(position.x - centre.x, position.y - centre.y, position.z - centre.z),
          );
        }
      }
      const camera = fg.camera() as PerspectiveCamera;
      const distance = focusDistance(radius, camera.fov, size.width / Math.max(size.height, 1));
      const direction = new Vector3().subVectors(
        camera.position,
        new Vector3(centre.x, centre.y, centre.z),
      );
      if (direction.lengthSq() === 0) {
        direction.set(0, 0, 1);
      }
      direction.normalize().multiplyScalar(distance);
      fg.cameraPosition(
        { x: centre.x + direction.x, y: centre.y + direction.y, z: centre.z + direction.z },
        centre,
        duration(ms),
      );
      framing.current = { kind: 'focus', id };
      afterCamera(duration(ms));
    },
    [nodesById, elements, size, afterCamera],
  );

  const ready = size !== null && colors !== null;
  useEffect(() => {
    const fg = graph.current;
    if (!ready || fg === undefined) {
      return undefined;
    }
    const saved = memory.current.camera;
    if (saved !== null && data.restored) {
      fg.cameraPosition(saved.position, saved.target, 0);
      settled.current = true;
    }
    const controls = fg.controls() as EventTarget &
      Partial<OrbitSettings> & {
        target: Vector3;
        addEventListener(type: string, listener: () => void): void;
        removeEventListener(type: string, listener: () => void): void;
      };
    configureOrbit(controls);
    const moved = () => {
      framing.current = null;
    };
    const ended = () => afterCamera(0);
    controls.addEventListener('start', moved);
    controls.addEventListener('end', ended);
    const group = new Group();
    fg.scene().add(group);
    labels.current = { group, sprites: new Map() };
    const renderer = fg.renderer();
    const materials = dashed.current;
    const unwatch = watchContextLoss(renderer.domElement, () => contextLost.current());
    return () => {
      unwatch();
      controls.removeEventListener('start', moved);
      controls.removeEventListener('end', ended);
      window.clearTimeout(nearTimer.current);
      const camera = fg.camera();
      memory.current.camera = {
        position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
        target: { x: controls.target.x, y: controls.target.y, z: controls.target.z },
      };
      rememberPositions(previous.current, memory.current.positions);
      layoutChanged.current();
      group.removeFromParent();
      for (const sprite of labels.current?.sprites.values() ?? []) {
        disposeSprite(sprite);
      }
      labels.current = null;
      for (const material of materials.values()) {
        material.dispose();
      }
      materials.clear();
      queueMicrotask(() => renderer.forceContextLoss());
    };
  }, [ready]);

  useEffect(() => {
    graph.current?.d3Force('link')?.['strength']?.(linkStrengths(data.links));
  }, [data, ready]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    if (selectedId === null || selectedEdge !== null) {
      if (selectedId === null && focusedId.current !== null && settled.current) {
        fit(CAMERA_MS);
        afterCamera(duration(CAMERA_MS));
      }
      focusedId.current = selectedId;
      return;
    }
    if (selectedId !== focusedId.current) {
      focusedId.current = selectedId;
      if (data.restored || settled.current) {
        focus(selectedId, CAMERA_MS);
      } else {
        pendingFocus.current = selectedId;
      }
    }
  }, [selectedId, selectedEdge, ready, data, focus, fit, afterCamera]);

  const handledFit = useRef(fitRequest);
  useEffect(() => {
    if (ready && fitRequest !== handledFit.current) {
      handledFit.current = fitRequest;
      fit(CAMERA_MS);
      afterCamera(duration(CAMERA_MS));
    }
  }, [fitRequest]);

  const lastSize = useRef(size);
  useEffect(() => {
    const before = lastSize.current;
    lastSize.current = size;
    if (before === null || size === null || before === size || graph.current === undefined) {
      return;
    }
    const current = framing.current;
    if (current?.kind === 'fit') {
      fit(RESIZE_MS);
    } else if (current?.kind === 'focus') {
      focus(current.id, RESIZE_MS);
    }
  }, [size, fit, focus]);

  const syncLabels = useCallback(() => {
    for (const sprite of labels.current?.group.children ?? []) {
      const position = positionOf(nodesById.get(String(sprite.userData['id'])));
      if (position !== null) {
        sprite.position.set(position.x, position.y - LABEL_OFFSET, position.z);
      }
    }
  }, [nodesById]);

  useEffect(() => {
    const layer = labels.current;
    if (layer === null || looks === null || colors === null) {
      return;
    }
    layer.group.clear();
    const wanted = new Map<string, Sprite>();
    const add = (id: string, color: string, weight: 400 | 500) => {
      const node = nodesById.get(id);
      if (node === undefined) {
        return;
      }
      const key = `${id}\n${color}\n${weight}`;
      const sprite = layer.sprites.get(key) ?? labelSprite(node.label, color, weight);
      sprite.userData['id'] = id;
      wanted.set(key, sprite);
      layer.group.add(sprite);
    };
    const shown = new Set<string>();
    for (const [id, look] of looks.nodes) {
      if (look.labelled) {
        add(id, colors.text, look.selected ? 500 : 400);
        shown.add(id);
      }
    }
    const somethingSelected = selectedId !== null || selectedEdge !== null;
    for (const id of nearby) {
      if (!shown.has(id)) {
        add(id, somethingSelected ? colors.mutedLabel : colors.label, 400);
      }
    }
    for (const [key, sprite] of layer.sprites) {
      if (!wanted.has(key)) {
        disposeSprite(sprite);
      }
    }
    layer.sprites = wanted;
    syncLabels();
  }, [ready, looks, nearby, nodesById, colors, selectedId, selectedEdge, syncLabels]);

  const onEngineTick = syncLabels;

  useEffect(() => {
    pinnedRef.current = pinned;
    const before = appliedPins.current;
    appliedPins.current = pinned;
    let released = false;
    for (const node of data.nodes) {
      if (pinned.has(node.id) && !before.has(node.id)) {
        pin(node);
      } else if (!pinned.has(node.id) && before.has(node.id)) {
        unpin(node);
        released = true;
      }
    }
    if (released) {
      graph.current?.d3ReheatSimulation();
    }
  }, [pinned, data]);

  const onNodeDrag = useCallback(
    (node: Node3D) => {
      if (!dragging.current) {
        dragging.current = true;
        releaseFrozen(data.nodes, node.id);
      }
    },
    [data],
  );

  const onNodeDragEnd = useCallback(
    (node: Node3D) => {
      dragging.current = false;
      pin(node);
      rememberPositions(data.nodes, memory.current.positions);
      onPin(node.id);
      layoutChanged.current();
    },
    [data, memory, onPin],
  );

  const onEngineStop = useCallback(() => {
    syncLabels();
    rememberPositions(data.nodes, memory.current.positions);
    layoutChanged.current();
    if (!settled.current) {
      settled.current = true;
      if (pendingFocus.current === null) {
        fit(CAMERA_MS);
        afterCamera(duration(CAMERA_MS));
      }
    }
    if (pendingFocus.current !== null) {
      focus(pendingFocus.current, CAMERA_MS);
    } else {
      updateNearby();
    }
  }, [data, syncLabels, memory, fit, focus, afterCamera, updateNearby]);

  const lineColor = useCallback(
    (link: Link3D) => looks?.edges.get(link.element) ?? colors?.edge ?? GRAPH_TOKENS.edge[1],
    [looks, colors],
  );
  const arrowColor = useCallback(
    (link: Link3D) => {
      const { color, alpha } = splitAlpha(lineColor(link));
      return withAlpha(`#${new Color(color).getHexString()}`, alpha / 3);
    },
    [lineColor],
  );
  const linkMaterial = useCallback(
    (link: Link3D) => {
      if (link.kind !== 'tag') {
        return null;
      }
      const key = lineColor(link);
      let material = dashed.current.get(key);
      if (material === undefined) {
        const { color, alpha } = splitAlpha(key);
        material = new LineDashedMaterial({
          color: new Color(color),
          transparent: alpha < 1,
          opacity: alpha,
          depthWrite: alpha >= 1,
          ...DASH,
        });
        dashed.current.set(key, material);
      }
      return material;
    },
    [lineColor],
  );
  const nodeColor = useCallback(
    (node: Node3D) => looks?.nodes.get(node.id)?.color ?? colors?.node ?? GRAPH_TOKENS.node[1],
    [looks, colors],
  );
  const nodeVal = useCallback(
    (node: Node3D) => (looks?.nodes.get(node.id)?.selected === true ? SELECTED_VAL : 1),
    [looks],
  );

  const onNodeClick = useCallback(
    (node: Node3D) => {
      const now = performance.now();
      const last = lastClick.current;
      lastClick.current = { id: node.id, time: now };
      if (last?.id === node.id && now - last.time < DOUBLE_CLICK_MS) {
        lastClick.current = null;
        onOpen(node.id);
        return;
      }
      onSelect(node.id);
    },
    [onSelect, onOpen],
  );

  const onLinkClick = useCallback(
    (link: Link3D) => onSelectEdge(edgeSelectionOf(link)),
    [onSelectEdge],
  );

  return (
    <div className="graph-canvas graph-canvas-3d" ref={container}>
      {ready && (
        <ForceGraph3D<Node3D, Link3D>
          ref={graph as MutableRefObject<Methods | undefined>}
          width={size.width}
          height={size.height}
          graphData={data}
          controlType="orbit"
          backgroundColor={colors.background}
          showNavInfo={false}
          enableNodeDrag
          nodeRelSize={NODE_SIZE}
          nodeResolution={8}
          nodeOpacity={1}
          nodeVal={nodeVal}
          nodeColor={nodeColor}
          nodeLabel={nodeLabel}
          linkOpacity={1}
          linkWidth={0}
          linkColor={lineColor}
          linkMaterial={linkMaterial}
          linkCurvature={linkCurvature}
          linkPositionUpdate={tagLinePosition as never}
          linkDirectionalArrowLength={arrowLength}
          linkDirectionalArrowRelPos={1}
          linkDirectionalArrowColor={arrowColor}
          linkDirectionalArrowResolution={6}
          linkHoverPrecision={2}
          warmupTicks={40}
          cooldownTime={3000}
          onEngineTick={onEngineTick}
          onEngineStop={onEngineStop}
          onNodeClick={onNodeClick}
          onNodeDrag={onNodeDrag}
          onNodeDragEnd={onNodeDragEnd}
          onLinkClick={onLinkClick}
          onBackgroundClick={onClear}
        />
      )}
    </div>
  );
}
