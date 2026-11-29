import {
  ACESFilmicToneMapping, DirectionalLight, Fog, Group, HemisphereLight, LatheGeometry, MathUtils,
  Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator,
  Raycaster, Scene, ShadowMaterial, Vector2, WebGLRenderer,
} from 'three';
import type { BufferGeometry, Material, Texture } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { INSTRUMENTS } from '../../shared/audio/melodic-pattern';
import { mountInstrument } from './instrument-model';
import { DEFAULT_VIEW_ANGLE } from './instrument-layout';

/** Les interactions et les changements de taille déclenchent le rendu. La scène reste au repos entre eux. */
export function createCarouselScene(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!context) throw new Error('WebGL 2 indisponible');
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const camera = new PerspectiveCamera(29, 1, 0.1, 45);
  camera.position.set(0, 2.85, 7.25);
  camera.lookAt(0, 1.0, 0);
  // Même environnement de studio que l'accueil. Les reflets dessinent le vernis et le métal.
  const room = new RoomEnvironment();
  const generator = new PMREMGenerator(renderer);
  const reflection = generator.fromScene(room, 0.04, 0.1, 40, { size: 128 });
  room.dispose();
  generator.dispose();
  scene.environment = reflection.texture;
  scene.environmentIntensity = 0.48;
  scene.fog = new Fog(0x1a0f08, 9, 19);
  scene.add(new HemisphereLight(0xffe8d0, 0x2a1608, 0.64));
  const key = new DirectionalLight(0xffe0bd, 2.65);
  key.position.set(-3.6, 6, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4.2, right: 4.2, top: 4.2, bottom: -4.2, far: 18 });
  key.shadow.normalBias = 0.012;
  key.shadow.bias = -0.0003;
  // Contre-jour orangé : la lueur Braise de la charte (#63).
  const rim = new DirectionalLight(0xff9a55, 2.7);
  rim.position.set(2, 3.2, -3);
  scene.add(key, rim);
  // Le haut du socle est exactement à y = 0, origine du modèle monté dessus.
  const plinth = new LatheGeometry([
    [0, -0.16], [2.21, -0.16], [2.28, -0.11], [2.28, -0.045], [2.23, 0], [0, 0],
  ].map(([r, y]) => new Vector2(r, y)), 80);
  const finish = new MeshStandardMaterial({ color: 0x2a1d15, metalness: 0.36, roughness: 0.47 });
  const floor = new Mesh(new PlaneGeometry(80, 80), new ShadowMaterial({ opacity: 0.32 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.165;
  floor.receiveShadow = true;
  scene.add(floor);
  const slots = new Map<number, Group>();
  let spacing = 4.8;
  let viewAngle = DEFAULT_VIEW_ANGLE;
  let position = 0;
  let startPosition = 0;
  let destination = 0;
  let started = 0;
  let frame = 0;
  let disposed = false;

  function draw() {
    frame = 0;
    if (disposed || document.hidden) return;
    const elapsed = Math.min(1, (performance.now() - started) / 240);
    position = destination + (startPosition - destination) * (1 - elapsed) ** 3;
    const count = INSTRUMENTS.length;
    const selectedIndex = ((destination % count) + count) % count;
    INSTRUMENTS.forEach((id, index) => {
      const angle = (index - position) * 2 * Math.PI / INSTRUMENTS.length;
      const depth = Math.cos(angle);
      let slot = slots.get(index);
      // Les objets de l'arrière sont hors champ. On construit chaque modèle à sa première apparition.
      if (depth < 0.60) {
        if (slot) slot.visible = false;
        return;
      }
      if (!slot) {
        slot = new Group();
        const base = new Mesh(plinth, finish);
        base.castShadow = true;
        base.receiveShadow = true;
        slot.add(mountInstrument(id), base);
        slots.set(index, slot);
        scene.add(slot);
      }
      slot.visible = true;
      slot.position.set(Math.sin(angle) * spacing * 2, 0, (depth - 1) * 13);
      slot.scale.setScalar(0.30 + depth ** 7 * 0.70);
      slot.rotation.y = MathUtils.degToRad(DEFAULT_VIEW_ANGLE) - Math.sin(angle) * 0.70;
      slot.children[0].rotation.y = index === selectedIndex ? MathUtils.degToRad(viewAngle - DEFAULT_VIEW_ANGLE) : 0;
    });
    renderer.render(scene, camera);
    if (position !== destination) schedule();
  }
  function schedule() {
    if (!frame && !disposed && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    camera.aspect = width / height;
    const halfHeight = Math.max(2.33, 2.95 / camera.aspect);
    const distance = Math.hypot(camera.position.z, camera.position.y - 1);
    camera.fov = MathUtils.radToDeg(2 * Math.atan(halfHeight / distance));
    spacing = Math.max(4.7, halfHeight * camera.aspect * 0.87);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    schedule();
  }
  function onVisibility() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else schedule();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  document.addEventListener('visibilitychange', onVisibility);
  resize();
  return {
    select(next: number) {
      startPosition = position;
      started = performance.now();
      destination = next;
      schedule();
    },
    turn(degrees: number) {
      viewAngle = degrees;
      schedule();
    },
    pitchAt(clientX: number, clientY: number): number | undefined {
      if (Math.abs(position - destination) > 0.04) return;
      const count = INSTRUMENTS.length;
      const slot = slots.get(((destination % count) + count) % count);
      if (!slot) return;
      const rect = canvas.getBoundingClientRect();
      const ray = new Raycaster();
      ray.setFromCamera(new Vector2(2 * (clientX - rect.left) / rect.width - 1, 1 - 2 * (clientY - rect.top) / rect.height), camera);
      const hit = ray.intersectObject(slot.children[0])[0];
      const pitch: unknown = hit?.object.userData['pitch'];
      return typeof pitch === 'number' ? pitch : undefined;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      const geometries = new Set<BufferGeometry>([plinth]);
      const materials = new Set<Material>([finish]);
      const textures = new Set<Texture>();
      scene.traverse(object => {
        if (object instanceof Mesh) {
          geometries.add(object.geometry);
          const parts: Material[] = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of parts) {
            materials.add(material);
            if (material instanceof MeshStandardMaterial && material.map) textures.add(material.map);
          }
        }
      });
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      textures.forEach(texture => texture.dispose());
      key.shadow.dispose();
      reflection.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
