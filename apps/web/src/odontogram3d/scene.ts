import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { archLayout, surfaceOffset, type Placement, type ToothSpec } from './anatomy';
import { CONDITION_COLORS, CONDITION_LABELS, type MarkCondition } from './marks';

export type Mark3D = {
  tooth: number;
  condition: MarkCondition;
  state: 'EXISTING' | 'PLANNED' | 'COMPLETED';
  surface?: string;
};
export type View = 'front' | 'upper' | 'lower' | 'right' | 'left';
export type SceneOptions = {
  dentition: 'permanent' | 'primary';
  roots: boolean;
  numbers: boolean;
  onSelect: (tooth: number) => void;
  onHover: (tooth: number | null) => void;
  reducedMotion: boolean;
};

const GAP = 3; // separación entre arcadas en el plano oclusal (mm)
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Cúspides en coordenadas locales (fracción del semiancho, semigrosor) y su altura relativa. */
function cuspsFor(spec: ToothSpec): [number, number, number][] {
  if (spec.kind === 'premolar')
    return spec.upper
      ? [
          [0, 0.45, 1],
          [0, -0.45, 0.9],
        ]
      : [
          [0, 0.45, 1],
          [0, -0.45, 0.55],
        ];
  if (spec.kind !== 'molar') return [];
  return spec.upper
    ? [
        [-0.45, 0.45, 1],
        [0.45, 0.45, 0.9],
        [-0.4, -0.45, 1],
        [0.5, -0.5, 0.6],
      ]
    : [
        [-0.5, 0.45, 1],
        [0.1, 0.48, 0.95],
        [0.72, 0.15, 0.7],
        [-0.45, -0.45, 1],
        [0.35, -0.45, 0.9],
      ];
}

/** Corona: esfera deformada por tipo de pieza, con cuello, borde incisal o mesa oclusal con cúspides. */
function crownGeometry(spec: ToothSpec) {
  let g: THREE.BufferGeometry = new THREE.SphereGeometry(1, 48, 32);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const cusps = cuspsFor(spec);
  const w = spec.width / 2,
    d = spec.depth / 2,
    c = spec.crown;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const h = (y + 1) / 2; // 0 cuello · 1 borde oclusal
    const px = Math.sign(x) * Math.abs(x) ** 0.72,
      pz = Math.sign(z) * Math.abs(z) ** 0.8;
    const neck = 0.7 + 0.3 * smooth(0, 0.45, h);
    let wx = w,
      dz = d,
      height = h;
    if (spec.kind === 'incisor') {
      dz *= lerp(1, 0.26, smooth(0.3, 1, h));
      wx *= 1 + 0.06 * smooth(0.4, 1, h);
      height = Math.min(h, 0.94) / 0.94;
    } else if (spec.kind === 'canine') {
      wx *= lerp(1, 0.22, smooth(0.55, 1, h) ** 1.4);
      dz *= lerp(1, 0.5, smooth(0.45, 1, h));
    } else {
      height = h < 0.78 ? h : 0.78 + (h - 0.78) * 0.35;
    }
    const X = px * wx * neck,
      Z = pz * dz * neck;
    let Y = height * c;
    if (cusps.length && h > 0.6) {
      const sigma = 0.3 * Math.min(w, d);
      let bump = 0;
      for (const [cx, cz, k] of cusps)
        bump += k * Math.exp(-((X - cx * w) ** 2 + (Z - cz * d) ** 2) / (2 * sigma * sigma));
      const groove = Math.exp(-(Z * Z) / (2 * (0.12 * d) ** 2));
      Y += smooth(0.6, 0.9, h) * (1.35 * Math.min(bump, 1.1) - 0.6 * groove);
    }
    pos.setXYZ(i, X, Y, Z);
  }
  g.computeVertexNormals();
  return g;
}

/** Posición de cada raíz según el número de raíces de la pieza. */
function rootSpots(spec: ToothSpec): [number, number][] {
  const w = spec.width / 2,
    d = spec.depth / 2;
  if (spec.roots === 1) return [[0, 0]];
  if (spec.roots === 2)
    return spec.kind === 'premolar'
      ? [
          [0, d * 0.4],
          [0, -d * 0.4],
        ]
      : [
          [-w * 0.48, 0],
          [w * 0.48, 0],
        ];
  return [
    [-w * 0.45, d * 0.4],
    [w * 0.45, d * 0.4],
    [0, -d * 0.48],
  ];
}

function rootsGeometry(spec: ToothSpec, scale = 1) {
  const spots = rootSpots(spec);
  const radius = (Math.min(spec.width, spec.depth) / 2) * (spots.length === 1 ? 0.62 : 0.42);
  const parts = spots.map(([sx, sz]) => {
    const length = spec.root * (spots.length === 1 ? 1 : 0.92);
    const g = new THREE.CylinderGeometry(radius * scale, radius * 0.22 * scale, length, 18, 10);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const t = 0.5 - pos.getY(i) / length; // 0 cuello · 1 ápice
      pos.setXYZ(
        i,
        pos.getX(i) * (1 - 0.1 * t) + sx * (1 + 0.25 * t) + 1.4 * t * t,
        -t * length + spec.crown * 0.12,
        pos.getZ(i) + sz * (1 + 0.15 * t),
      );
    }
    g.computeVertexNormals();
    return g;
  });
  return mergeGeometries(parts)!;
}

/** Implante: tornillo cónico con espiras, en lugar de la raíz. */
function implantGeometry(spec: ToothSpec) {
  const length = spec.root * 0.85,
    radius = Math.min(spec.width, spec.depth) * 0.24;
  const parts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(radius, radius * 0.7, length, 24),
  ];
  parts[0]!.translate(0, -length / 2 + spec.crown * 0.1, 0);
  for (let y = 1; y < length - 1; y += 1.25) {
    const ring = new THREE.TorusGeometry(radius * (1 - (0.3 * y) / length) + 0.12, 0.22, 8, 28);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, -y + spec.crown * 0.1, 0);
    parts.push(ring);
  }
  return mergeGeometries(parts)!;
}

const enamel = () =>
  new THREE.MeshPhysicalMaterial({
    color: '#f2ece1',
    roughness: 0.32,
    clearcoat: 0.55,
    clearcoatRoughness: 0.3,
    sheen: 0.25,
    sheenColor: new THREE.Color('#fff8ef'),
  });

type ToothNode = {
  placement: Placement;
  group: THREE.Group;
  crown: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  roots: THREE.Mesh;
  outline: THREE.Mesh;
  extras: THREE.Object3D[];
  number: CSS2DObject;
};

/** Dirección desde la que se mira, centro y semitamaño del contenido (ancho, alto en pantalla). */
const VIEWS: Record<
  View,
  { direction: [number, number, number]; target: [number, number, number]; half: [number, number] }
> = {
  front: { direction: [0, 0.06, 1], target: [0, 0, -16], half: [36, 24] },
  upper: { direction: [0, -1, 0.34], target: [0, 4, -24], half: [34, 33] },
  lower: { direction: [0, 1, 0.34], target: [0, -4, -24], half: [34, 33] },
  right: { direction: [-1, 0.06, 0.12], target: [0, 0, -22], half: [36, 24] },
  left: { direction: [1, 0.06, 0.12], target: [0, 0, -22], half: [36, 24] },
};

export function createOdontogramScene(host: HTMLElement, options: SceneOptions) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  host.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.domElement.className = 'o3d-labels';
  host.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.add(new THREE.HemisphereLight('#ffffff', '#c9b9a9', 0.6));
  const key = new THREE.DirectionalLight('#ffffff', 1.4);
  key.position.set(40, 80, 120);
  scene.add(key);

  const camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);
  const controls = new OrbitControls(camera, labels.domElement);
  let current: View = 'front',
    userMoved = false;
  // Girar o acercar cuenta como mover la cámara; un clic para elegir pieza no.
  labels.domElement.addEventListener('wheel', () => (userMoved = true), { passive: true });
  /** Distancia para que el contenido llene el recuadro, sea por ancho o por alto. */
  const framing = (name: View) => {
    const v = VIEWS[name];
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max(v.half[1] / tan, v.half[0] / (tan * camera.aspect)) * 1.12;
    const target = new THREE.Vector3(...v.target);
    const position = target
      .clone()
      .add(new THREE.Vector3(...v.direction).normalize().multiplyScalar(distance));
    return { target, position };
  };
  const frame0 = framing('front');
  camera.position.copy(frame0.position);
  controls.target.copy(frame0.target);
  controls.enableDamping = !options.reducedMotion;
  controls.minDistance = 45;
  controls.maxDistance = 320;
  controls.enablePan = true;

  const rootMaterial = new THREE.MeshStandardMaterial({ color: '#e7d8b9', roughness: 0.62 });
  const metal = new THREE.MeshStandardMaterial({
    color: '#9aa3ad',
    metalness: 0.9,
    roughness: 0.28,
  });
  const plannedMetal = new THREE.MeshStandardMaterial({
    color: '#9aa3ad',
    metalness: 0.9,
    roughness: 0.28,
    transparent: true,
    opacity: 0.5,
  });
  // Raíz traslúcida para ver los conductos de una endodoncia.
  const rootGhost = new THREE.MeshStandardMaterial({
    color: '#e7d8b9',
    roughness: 0.62,
    transparent: true,
    opacity: 0.5,
  });
  const gumMaterial = new THREE.MeshPhysicalMaterial({
    color: '#d88a8e',
    roughness: 0.5,
    clearcoat: 0.35,
    transparent: true,
    opacity: 1,
  });
  const outlineMaterial = new THREE.MeshBasicMaterial({ color: '#176b62', side: THREE.BackSide });
  const world = new THREE.Group();
  scene.add(world);
  const nodes = new Map<number, ToothNode>();
  const gums: THREE.Mesh[] = [];
  let marks: Mark3D[] = [];
  let selected: number | null = null,
    hovered: number | null = null;

  function build() {
    for (const n of nodes.values()) {
      n.group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      n.crown.material.dispose();
    }
    world.clear();
    nodes.clear();
    gums.length = 0;
    const layout = archLayout(options.dentition);
    for (const upper of [true, false]) {
      const arch = layout.filter((p) => p.upper === upper);
      // Encía: una banda que sigue el cuello de las piezas de cada arcada.
      const sorted = [...arch].sort((a, b) => a.x - b.x);
      const points = sorted.map(
        (p) => new THREE.Vector3(p.x, (upper ? 1 : -1) * (GAP / 2 + p.crown + 1.6), p.z),
      );
      const gum = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 180, 2.5, 20, false),
        gumMaterial,
      );
      gum.scale.set(1.02, 1, 1.02);
      gums.push(gum);
      world.add(gum);
    }
    for (const p of layout) {
      const group = new THREE.Group();
      group.position.set(p.x, (p.upper ? 1 : -1) * (GAP / 2 + p.crown), p.z);
      group.rotation.y = p.rotation;
      // Las piezas superiores se reflejan: la corona mira hacia abajo, al plano oclusal.
      if (p.upper) group.scale.y = -1;
      if (p.mirror) group.scale.x = -1;
      // Origen de cada pieza en el cuello: la corona sube hasta el plano oclusal y la raíz baja.
      const crownGeo = crownGeometry(p);
      const crown = new THREE.Mesh(crownGeo, enamel());
      crown.userData.tooth = p.tooth;
      const roots = new THREE.Mesh(rootsGeometry(p), rootMaterial);
      roots.userData.tooth = p.tooth;
      const outline = new THREE.Mesh(crownGeo, outlineMaterial);
      outline.scale.set(1.08, 1.04, 1.08);
      outline.visible = false;
      group.add(crown, roots, outline);
      const tag = document.createElement('span');
      tag.className = 'o3d-number';
      tag.textContent = String(p.tooth);
      const number = new CSS2DObject(tag);
      number.position.set(0, p.crown * 0.45, p.depth / 2 + 3.5);
      group.add(number);
      world.add(group);
      nodes.set(p.tooth, { placement: p, group, crown, roots, outline, extras: [], number });
    }
    apply();
  }

  function apply() {
    const byTooth = new Map<number, Mark3D[]>();
    for (const m of marks) byTooth.set(m.tooth, [...(byTooth.get(m.tooth) ?? []), m]);
    for (const [tooth, n] of nodes) {
      for (const e of n.extras) {
        n.group.remove(e);
        e.traverse((o) => {
          if (o instanceof THREE.Mesh) o.geometry.dispose();
          if (o instanceof CSS2DObject) o.element.remove();
        });
      }
      n.extras = [];
      const list = byTooth.get(tooth) ?? [];
      const missing = list.some((m) => m.condition === 'MISSING' && m.state === 'EXISTING');
      const implant = list.find((m) => m.condition === 'IMPLANT');
      const crownMark = list.find((m) => m.condition === 'CROWN');
      const endo = list.find((m) => m.condition === 'ENDO');
      const mat = n.crown.material;
      mat.color.set('#f2ece1');
      mat.emissive.set('#000000');
      mat.transparent = missing;
      mat.opacity = missing ? 0.14 : 1;
      mat.depthWrite = !missing;
      if (crownMark?.state === 'EXISTING') mat.color.set('#e9dcc3');
      const extraction = list.find((m) => m.condition === 'EXTRACTION');
      if (extraction) mat.color.lerp(new THREE.Color(CONDITION_COLORS.EXTRACTION), 0.38);
      const showRoots = options.roots || !!endo || !!implant;
      n.roots.visible = showRoots && !implant && !missing;
      n.number.visible = options.numbers;
      const top = n.placement.crown;
      if (implant) {
        const screw = new THREE.Mesh(
          implantGeometry(n.placement),
          implant.state === 'PLANNED' ? plannedMetal : metal,
        );
        n.group.add(screw);
        n.extras.push(screw);
      }
      if (endo) {
        // Conductos: hilos de color dentro de cada raíz.
        const canals = new THREE.Mesh(
          rootsGeometry(n.placement, 0.28),
          new THREE.MeshBasicMaterial({ color: CONDITION_COLORS.ENDO }),
        );
        n.roots.material = rootGhost;
        n.group.add(canals);
        n.extras.push(canals);
      } else n.roots.material = rootMaterial;
      // Marcas por cara: disco lleno si es existente o realizado, anillo si está planificado.
      for (const m of list) {
        if (['MISSING', 'IMPLANT', 'ENDO'].includes(m.condition)) continue;
        const color = new THREE.Color(CONDITION_COLORS[m.condition]);
        const surface =
          m.surface && m.surface !== 'TOTAL'
            ? m.surface
            : m.condition === 'CROWN' || m.condition === 'EXTRACTION'
              ? 'RING'
              : 'O';
        const r =
          Math.min(n.placement.width, n.placement.depth) * (surface === 'RING' ? 0.55 : 0.24);
        const planned = m.state === 'PLANNED';
        const geo =
          surface === 'RING' || planned
            ? new THREE.TorusGeometry(r, surface === 'RING' ? 0.32 : 0.28, 10, 40)
            : new THREE.SphereGeometry(r, 24, 16);
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({
            color,
            roughness: 0.4,
            emissive: color,
            emissiveIntensity: planned ? 0.35 : 0.12,
          }),
        );
        if (surface === 'RING') {
          mesh.rotation.x = Math.PI / 2;
          mesh.position.set(0, top * 0.2, 0);
          mesh.scale.set(n.placement.width / (2 * r) + 0.15, n.placement.depth / (2 * r) + 0.15, 1);
        } else {
          const o = surfaceOffset(n.placement, surface);
          mesh.position.set(o.x, o.y + (surface === 'O' ? 0.6 : 0), o.z);
          mesh.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 0, 1),
            new THREE.Vector3(...o.normal),
          );
          if (!planned) mesh.scale.set(1, 1, 0.28);
        }
        n.group.add(mesh);
        n.extras.push(mesh);
      }
      if (list.length) {
        const tag = document.createElement('span');
        tag.className = 'o3d-tag';
        const unique = [...new Set(list.map((m) => CONDITION_LABELS[m.condition]))];
        tag.innerHTML = '';
        const strong = document.createElement('b');
        strong.textContent = String(tooth);
        tag.append(strong, ' ' + unique.join(' · '));
        tag.style.setProperty('--tag', CONDITION_COLORS[list[0]!.condition]);
        if (list.every((m) => m.state === 'PLANNED')) tag.dataset.planned = 'true';
        // El renderizador mueve el contenedor; la etiqueta interior se desplaza si choca con otra.
        const anchor = document.createElement('div');
        anchor.className = 'o3d-anchor';
        anchor.append(tag);
        const label = new CSS2DObject(anchor);
        label.position.set(0, top * 0.6, n.placement.depth / 2 + 6);
        n.group.add(label);
        n.extras.push(label);
      }
      n.outline.visible = tooth === selected;
      if (tooth === hovered && tooth !== selected) mat.emissive.set('#176b62').multiplyScalar(0.12);
    }
    for (const gum of gums) {
      gumMaterial.opacity = options.roots ? 0.35 : 1;
      gumMaterial.depthWrite = !options.roots;
      gum.renderOrder = 1;
    }
    request();
  }

  // Interacción: pasar el mouse resalta, clic selecciona.
  const ray = new THREE.Raycaster(),
    pointer = new THREE.Vector2();
  const pick = (event: PointerEvent) => {
    const rect = labels.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(
      [...nodes.values()].flatMap((n) => [n.crown, n.roots]),
      false,
    )[0];
    return (hit?.object.userData.tooth as number | undefined) ?? null;
  };
  let down = { x: 0, y: 0 };
  const onMove = (e: PointerEvent) => {
    const t = pick(e);
    if (t !== hovered) {
      hovered = t;
      labels.domElement.style.cursor = t ? 'pointer' : 'grab';
      options.onHover(t);
      apply();
    }
  };
  const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
  const onUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) {
      userMoved = true;
      return;
    }
    const t = pick(e);
    if (t) options.onSelect(t);
  };
  labels.domElement.addEventListener('pointermove', onMove);
  labels.domElement.addEventListener('pointerdown', onDown);
  labels.domElement.addEventListener('pointerup', onUp);

  // Render bajo demanda: solo mientras algo se mueve.
  let frame = 0,
    tween: { from: THREE.Vector3[]; to: THREE.Vector3[]; start: number; ms: number } | null = null;
  function tick(now: number) {
    frame = 0;
    if (tween) {
      const t = Math.min(1, (now - tween.start) / tween.ms);
      const e = 1 - (1 - t) ** 5;
      camera.position.lerpVectors(tween.from[0]!, tween.to[0]!, e);
      controls.target.lerpVectors(tween.from[1]!, tween.to[1]!, e);
      if (t >= 1) tween = null;
    }
    const moving = controls.update();
    // Solo se numeran las piezas que miran hacia la cámara; las de atrás se amontonarían.
    if (options.numbers)
      for (const n of nodes.values()) {
        const p = n.placement;
        const outward = new THREE.Vector3(Math.sin(p.rotation), 0, Math.cos(p.rotation));
        const toCamera = camera.position
          .clone()
          .sub(new THREE.Vector3(p.x, 0, p.z))
          .normalize();
        const occlusal = current === 'upper' || current === 'lower';
        n.number.visible =
          n.group.visible &&
          !n.extras.some((e) => e instanceof CSS2DObject) &&
          (occlusal || outward.dot(toCamera) > 0.1);
      }
    renderer.render(scene, camera);
    labels.render(scene, camera);
    separateTags();
    if (moving || tween) request();
  }
  /** Si dos etiquetas se tocan, la de abajo baja lo justo para leerse; no se mueve el modelo. */
  function separateTags() {
    const tags = [...labels.domElement.querySelectorAll<HTMLElement>('.o3d-tag')];
    for (const t of tags) t.style.setProperty('--dy', '0px');
    const boxes = tags
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter((b) => b.r.width)
      .sort((a, b) => a.r.top - b.r.top);
    const placed: DOMRect[] = [];
    for (const { el, r } of boxes) {
      let dy = 0;
      for (const p of placed)
        if (r.left < p.right && r.right > p.left && r.top + dy < p.bottom && r.bottom + dy > p.top)
          dy = p.bottom - r.top + 3;
      if (dy) el.style.setProperty('--dy', dy + 'px');
      placed.push(new DOMRect(r.left, r.top + dy, r.width, r.height));
    }
    // Un número que queda debajo de una etiqueta se oculta: la etiqueta ya dice qué pieza es.
    for (const num of labels.domElement.querySelectorAll<HTMLElement>('.o3d-number')) {
      if (num.style.display === 'none') continue;
      const r = num.getBoundingClientRect();
      const covered = placed.some(
        (p) => r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top,
      );
      num.style.visibility = covered ? 'hidden' : '';
    }
  }
  function request() {
    if (!frame) frame = requestAnimationFrame(tick);
  }
  controls.addEventListener('change', request);

  function fly(position: THREE.Vector3, target: THREE.Vector3) {
    if (options.reducedMotion) {
      camera.position.copy(position);
      controls.target.copy(target);
      request();
      return;
    }
    tween = {
      from: [camera.position.clone(), controls.target.clone()],
      to: [position, target],
      start: performance.now(),
      ms: 450,
    };
    request();
  }
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h);
    labels.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Mientras nadie haya movido la cámara, el encuadre se ajusta al tamaño del recuadro.
    if (!userMoved) {
      const f = framing(current);
      camera.position.copy(f.position);
      controls.target.copy(f.target);
    }
    request();
  });
  resize.observe(host);
  build();

  return {
    setMarks(next: Mark3D[]) {
      marks = next;
      apply();
    },
    setOptions(next: Partial<SceneOptions>) {
      const rebuild = next.dentition && next.dentition !== options.dentition;
      Object.assign(options, next);
      if (rebuild) build();
      else apply();
    },
    setSelected(tooth: number | null) {
      selected = tooth;
      apply();
    },
    view(name: View) {
      current = name;
      userMoved = false;
      const f = framing(name);
      for (const n of nodes.values())
        n.group.visible =
          name === 'upper' ? n.placement.upper : name === 'lower' ? !n.placement.upper : true;
      gums[0]!.visible = name !== 'lower';
      gums[1]!.visible = name !== 'upper';
      fly(f.position, f.target);
    },
    focus(tooth: number) {
      const n = nodes.get(tooth);
      if (!n) return;
      for (const node of nodes.values()) node.group.visible = true;
      for (const gum of gums) gum.visible = true;
      const center = new THREE.Vector3(n.placement.x, n.placement.upper ? 6 : -6, n.placement.z);
      const outward = new THREE.Vector3(
        Math.sin(n.placement.rotation),
        0,
        Math.cos(n.placement.rotation),
      );
      fly(
        center
          .clone()
          .add(outward.multiplyScalar(70))
          .add(new THREE.Vector3(0, n.placement.upper ? -10 : 10, 0)),
        center,
      );
    },
    dispose() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      controls.dispose();
      labels.domElement.removeEventListener('pointermove', onMove);
      labels.domElement.removeEventListener('pointerdown', onDown);
      labels.domElement.removeEventListener('pointerup', onUp);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
      scene.environment?.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      labels.domElement.remove();
    },
  };
}
export type OdontogramScene = ReturnType<typeof createOdontogramScene>;
