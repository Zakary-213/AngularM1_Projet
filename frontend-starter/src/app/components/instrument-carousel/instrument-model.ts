import {
  Box3, BoxGeometry, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry,
  Mesh, MeshStandardMaterial, Shape, TubeGeometry, Vector2, Vector3,
} from 'three';
import type { BufferGeometry } from 'three';
import { InstrumentId, isBlackKey } from '../../shared/audio/melodic-pattern';
import { playingSurface } from './instrument-layout';
import { createStringBody } from './string-body';

const EBONY = 0x24252a;
const IVORY = 0xffeed1;
const GOLD = 0xd8a75d;
const STEEL = 0xbac6cc;
const WOOD = 0x965635;

/** Modèles originaux. Le plan XY est la face que le musicien peut toucher. */
export function createInstrumentModel(id: InstrumentId) {
  const group = new Group();
  const materials = new Map<number, MeshStandardMaterial>();
  const cube = new BoxGeometry();
  const notes = playingSurface(id);

  function mesh(geometry: BufferGeometry, color: number, x: number, y: number, z: number) {
    let material = materials.get(color);
    if (!material) {
      material = new MeshStandardMaterial({ color, roughness: 0.47, metalness: [GOLD, STEEL].includes(color) ? 0.58 : 0.12 });
      materials.set(color, material);
    }
    const part = new Mesh(geometry, material);
    part.position.set(x, y, z);
    group.add(part);
    return part;
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    const part = mesh(cube, color, x, y, z);
    part.scale.set(w, h, d);
    return part;
  }
  function disc(x: number, y: number, z: number, radius: number, color: number) {
    const part = mesh(new CylinderGeometry(radius, radius, 0.065, 24), color, x, y, z);
    part.rotation.x = Math.PI / 2;
    return part;
  }
  function keys(y: number, z: number, width: number, length: number) {
    const whites = notes.filter(pitch => !isBlackKey(pitch));
    const step = width / whites.length;
    let whiteIndex = 0;
    for (const pitch of notes) {
      const black = isBlackKey(pitch);
      const x = -width / 2 + (whiteIndex + (black ? 0 : 0.5)) * step;
      const key = box(x, y + (black ? 0.082 : 0), z - (black ? length * 0.19 : 0),
        step * (black ? 0.58 : 0.96), black ? 0.12 : 0.095, length * (black ? 0.62 : 1), black ? EBONY : IVORY);
      key.userData['pitch'] = pitch;
      if (!black) whiteIndex++;
    }
  }

  function keyboard() {
    const organ = id === 'organ';
    const synth = id === 'synth';
    const shell = organ ? WOOD : synth ? 0x426263 : EBONY;
    box(0, -0.05, 0, 3.74, 0.22, 1.29, shell);
    for (const x of [-1.84, 1.84]) box(x, 0.06, 0, 0.11, 0.28, 1.30, organ ? 0x573323 : WOOD);
    keys(0.12, 0.22, 3.47, 0.82);
    if (organ) {
      box(0, 0.22, -0.33, 3.44, 0.23, 0.72, WOOD);
      keys(0.39, -0.29, 3.22, 0.55);
      for (let i = 0; i < 11; i++) {
        const height = 0.36 + Math.abs(i - 5) * 0.11;
        mesh(new CylinderGeometry(0.095, 0.095, height, 16), STEEL, (i - 5) * 0.25, 0.42 + height / 2, -0.69);
      }
    } else if (synth) {
      box(-0.83, 0.085, -0.39, 0.74, 0.035, 0.21, 0x97ccad);
      for (let i = 0; i < 6; i++) mesh(new CylinderGeometry(0.066, 0.082, 0.105, 16), i === 5 ? GOLD : EBONY, 0.13 + 0.25 * i, 0.125, -0.4);
    } else {
      box(0, 0.06, -0.44, 3.62, 1.50, 0.44, 0x343238);
      box(0, 0.83, -0.44, 3.78, 0.08, 0.53, EBONY);
      box(0, 0.30, -0.21, 3.44, 0.019, 0.037, GOLD);
      for (const x of [-1.68, 1.68]) {
        box(x, -0.56, 0.24, 0.14, 0.84, 0.17, EBONY);
        box(x, -0.93, -0.08, 0.22, 0.10, 1.08, EBONY);
      }
      box(0, -0.77, -0.44, 3.57, 0.27, 0.37, EBONY);
      for (const x of [-0.14, 0, 0.14]) box(x, -0.81, -0.16, 0.09, 0.06, 0.30, GOLD);
    }
    if (!synth) for (const x of [-1.64, 1.64]) box(x, -0.55, -0.46, 0.18, 0.98, 0.35, shell);
  }

  function stringInstrument(body: Group) {
    const bowed = id === 'strings';
    const acoustic = id === 'acousticGuitar';
    group.add(body);
    const fingerboard = new Shape();
    fingerboard.moveTo(-0.73, -0.235);
    fingerboard.lineTo(1.45, -0.154);
    fingerboard.lineTo(1.45, 0.154);
    fingerboard.lineTo(-0.73, 0.235);
    fingerboard.closePath();
    mesh(new ExtrudeGeometry(fingerboard, { depth: 0.14, bevelSize: 0.022, bevelThickness: 0.025, bevelSegments: 2 }),
      WOOD, 0, 0, -0.12);
    mesh(new ExtrudeGeometry(fingerboard, { depth: 0.055, bevelSize: 0.011, bevelThickness: 0.01 }),
      0x362621, 0, 0, 0.065);
    if (bowed) {
      const tailpiece = new Shape();
      tailpiece.moveTo(-2.12, -0.055);
      tailpiece.lineTo(-1.65, -0.18);
      tailpiece.quadraticCurveTo(-1.55, 0, -1.65, 0.18);
      tailpiece.lineTo(-2.12, 0.055);
      tailpiece.closePath();
      mesh(new ExtrudeGeometry(tailpiece, { depth: 0.06, bevelSize: 0.013, bevelThickness: 0.015 }), EBONY, 0, 0, 0.06);
      box(-1.31, 0, 0.11, 0.06, 0.46, 0.13, 0xcf995d);
      box(1.58, 0, -0.025, 0.42, 0.25, 0.22, WOOD);
      disc(1.90, 0, -0.015, 0.16, WOOD);
      disc(1.92, 0, 0.038, 0.096, 0xbb7644);
      disc(1.94, 0, 0.071, 0.049, WOOD);
      // Le talon et la pointe relient la mèche au bois de l'archet.
      const bow = box(-0.19, 0.94, -0.10, 3.42, 0.041, 0.035, 0x824823);
      const hair = box(-0.19, 0.85, -0.10, 3.39, 0.019, 0.033, IVORY);
      bow.rotation.z = hair.rotation.z = -0.065;
      box(-1.82, 1.00, -0.10, 0.19, 0.10, 0.054, EBONY);
      box(1.49, 0.79, -0.10, 0.035, 0.12, 0.043, WOOD);
    } else {
      const head = new Shape();
      head.moveTo(1.40, -0.15);
      head.lineTo(1.60, -0.24);
      head.lineTo(2.02, -0.23);
      head.quadraticCurveTo(2.12, 0.06, 2.01, 0.26);
      head.lineTo(1.64, 0.23);
      head.lineTo(1.40, 0.15);
      head.closePath();
      mesh(new ExtrudeGeometry(head, { depth: 0.13, bevelSize: 0.025, bevelThickness: 0.018 }), acoustic ? 0x67402e : WOOD, 0, 0, -0.07);
      box(-1.69, 0, 0.079, 0.145, 0.64, 0.094, acoustic ? 0x38281f : STEEL);
      box(-1.67, 0, 0.143, 0.033, 0.46, 0.032, IVORY);
      if (!acoustic) {
        for (const x of [-1.28, -0.96]) {
          box(x, 0, 0.091, 0.19, 0.50, 0.10, EBONY);
          for (let i = 0; i < notes.length; i++) disc(x, -0.17 + i * 0.34 / (notes.length - 1), 0.137, 0.015, STEEL);
        }
        for (const x of [-1.67, -1.37]) disc(x, -0.40, 0.082, 0.071, GOLD);
      }
      // La distance entre frettes diminue d’un facteur 2^(1/12) par demi-ton.
      for (let fret = 1; fret <= 18; fret++) {
        const x = -1.67 + 3.10 * 2 ** (-fret / 12);
        const width = 0.32 + (1.43 - x) * 0.069;
        box(x, 0, 0.132, 0.014, width, 0.016, STEEL);
        if ([3, 5, 7, 9, 12, 15, 17].includes(fret)) disc(x + 0.052, 0, 0.101, 0.026, IVORY);
      }
    }
    box(1.43, 0, 0.151, 0.044, 0.34, 0.065, IVORY);
    // Un fuseau de sélection entre cordes rend la corde fine cliquable sur toute sa longueur.
    const spacing = 0.40 / (notes.length - 1);
    notes.forEach((pitch, i) => {
      const y = -0.2 + i * spacing;
      const endY = y * 0.70;
      const tilt = Math.atan2(endY - y, 3.10);
      const string = box(-0.12, (y + endY) / 2, 0.198, 3.10, 0.009 + (notes.length - i) * 0.002, 0.012, STEEL);
      string.rotation.z = tilt;
      string.userData['pitch'] = pitch;
      const hit = box(-0.12, (y + endY) / 2, 0.20, 3.10, spacing * 0.70, 0.006, IVORY);
      hit.rotation.z = tilt;
      hit.visible = false;
      hit.userData['pitch'] = pitch;
      const tuningX = 1.57 + Math.floor(i / 2) * 0.16;
      const side = i % 2 ? 1 : -1;
      disc(tuningX, side * 0.12, 0.11, 0.044, STEEL);
      box(tuningX, side * 0.226, 0, 0.033, 0.19, 0.043, STEEL);
      const peg = disc(tuningX, side * 0.32, 0, 0.063, bowed ? EBONY : STEEL);
      peg.scale.x = 0.72;
      const winding = box((1.43 + tuningX) / 2, (endY + side * 0.12) / 2, 0.15,
        Math.hypot(tuningX - 1.43, side * 0.12 - endY), 0.008, 0.008, STEEL);
      winding.rotation.z = Math.atan2(side * 0.12 - endY, tuningX - 1.43);
    });
    group.rotation.z = bowed ? 0.83 : 0.49;
    group.rotation.x = -0.12;
  }

  function pads() {
    const bass = id === 'bass808';
    box(0, 0, 0, 3.26, 1.65, 0.32, bass ? 0x39383b : 0x315662);
    box(-0.81, 0.55, 0.18, 0.98, 0.19, 0.045, bass ? 0xf3a646 : 0x8edbc4);
    for (let i = 0; i < 4; i++) disc(0.27 + i * 0.28, 0.54, 0.21, 0.095, EBONY);
    notes.forEach((pitch, i) => {
      const pad = box((i % 4 - 1.5) * 0.71, i < 4 ? -0.43 : 0.04, 0.24, 0.61, 0.36, 0.12,
        (bass ? [0xd66f50, 0xe99553, 0xefba60, 0xf4dca4] : [0x719ebb, 0x76afaa, 0x9cc5ac, 0xc1d6ac])[i % 4]);
      pad.userData['pitch'] = pitch;
    });
    group.rotation.x = -1.06;
  }

  function wind() {
    if (id === 'flute') {
      const barrel = mesh(new CylinderGeometry(0.13, 0.13, 3.94, 20), STEEL, 0, 0, 0);
      barrel.rotation.z = Math.PI / 2;
      for (const x of [-1.94, -1.06, 1.28, 1.94]) {
        const joint = mesh(new CylinderGeometry(0.144, 0.144, 0.055, 24), STEEL, x, 0, 0);
        joint.rotation.z = Math.PI / 2;
      }
      const lip = disc(-1.62, 0.035, 0.12, 0.125, STEEL);
      lip.scale.x = 1.55;
      const mouth = disc(-1.62, 0.046, 0.155, 0.057, EBONY);
      mouth.scale.x = 1.32;
      const axle = mesh(new CylinderGeometry(0.024, 0.024, 2.98, 10), STEEL, 0.13, 0.098, 0.11);
      axle.rotation.z = Math.PI / 2;
      notes.forEach((pitch, i) => {
        const x = -1.15 + i * 0.38;
        box(x, 0.016, 0.134, 0.050, 0.19, 0.042, STEEL);
        disc(x, -0.089, 0.151, 0.116, STEEL).userData['pitch'] = pitch;
        disc(x, -0.089, 0.186, 0.062, 0xb3a48f).userData['pitch'] = pitch;
      });
    } else {
      const tube = new CatmullRomCurve3([[-1.8,0.21],[-0.4,0.21],[0.65,0.22],[0.92,-0.14],[0.62,-0.5],[-0.65,-0.5],[-0.9,-0.2],[-0.63,0.02],[1,0.02]].map(([x,y]) => new Vector3(x,y,0)));
      mesh(new TubeGeometry(tube, 48, 0.09, 10, false), GOLD, 0, 0, 0);
      const mouthpiece = mesh(new LatheGeometry([[0.11,0],[0.105,0.04],[0.068,0.10],[0.054,0.18],[0.073,0.29]].map(([r,y]) => new Vector2(r,y)), 24), STEEL, -2.04, 0.21, 0);
      mouthpiece.rotation.z = -Math.PI / 2;
      const bell = mesh(new LatheGeometry([[0.085,0],[0.15,0.38],[0.28,0.64],[0.56,0.88],[0.58,0.93],[0.49,0.89],[0.1,0.36]].map(([r,y]) => new Vector2(r,y)), 32), GOLD, 0.91, 0.02, 0);
      bell.rotation.z = -Math.PI / 2;
      bell.rotation.y = -0.31;
      notes.forEach((pitch, i) => {
        const x = (i - 1) * 0.31;
        mesh(new CylinderGeometry(0.095, 0.095, 0.59, 18), GOLD, x, 0.02, 0.11).userData['pitch'] = pitch;
        mesh(new CylinderGeometry(0.035, 0.042, 0.20, 16), STEEL, x, 0.41, 0.11).userData['pitch'] = pitch;
        mesh(new CylinderGeometry(0.105, 0.095, 0.052, 20), IVORY, x, 0.52, 0.11).userData['pitch'] = pitch;
      });
    }
    group.rotation.z = 0.12;
  }

  function bells() {
    box(0, 0.76, -0.1, 3.75, 0.095, 0.13, WOOD);
    for (const x of [-1.84, 1.84]) {
      mesh(new CylinderGeometry(0.042, 0.055, 1.36, 12), EBONY, x, 0.045, -0.10);
      box(x, -0.65, -0.1, 0.19, 0.07, 0.65, WOOD);
    }
    notes.forEach((pitch, i) => {
      const x = (i - 3.5) * 0.45;
      const length = 0.32 + (7 - i) * 0.065;
      box(x, 0.61, 0, 0.026, 0.27, 0.04, STEEL);
      const bell = mesh(new LatheGeometry([[0.18,-length],[0.21,-length],[0.13,-length * 0.68],[0.102,-0.07],[0.06,0],[0,0]].map(([r,y]) => new Vector2(r,y)), 24), GOLD, x, 0.47, 0);
      bell.userData['pitch'] = pitch;
      disc(x, 0.45 - length, 0, 0.074, WOOD).userData['pitch'] = pitch;
    });
  }

  switch (id) {
    case 'piano': case 'organ': case 'synth': keyboard(); break;
    case 'acousticGuitar': case 'electricGuitar': case 'electricBass': case 'strings': stringInstrument(createStringBody(id)); break;
    case 'brass': case 'flute': wind(); break;
    case 'bass808': case 'pad': pads(); break;
    case 'bells': bells(); break;
  }
  return group;
}

/** Le point le plus bas, après inclinaison, fixe le contact avec le plateau pour chaque silhouette. */
export function mountInstrument(id: InstrumentId): Group {
  const model = createInstrumentModel(id);
  const bounds = new Box3().setFromObject(model, true);
  const size = bounds.getSize(new Vector3());
  const scale = Math.min(4.35 / size.x, 2.74 / size.y, 2.8 / size.z);
  const center = bounds.getCenter(new Vector3());
  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -bounds.min.y * scale + 0.007, -center.z * scale);
  model.traverse(object => {
    if (object instanceof Mesh && object.visible) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  const turntable = new Group();
  turntable.add(model);
  if (id === 'strings' || id === 'electricBass' || id === 'electricGuitar' || id === 'acousticGuitar') {
    const neck = model.localToWorld(new Vector3(0.52, 0, -0.14));
    const upright = new Vector3(neck.x, neck.y, neck.z - 0.30);
    const metal = new MeshStandardMaterial({ color: 0x313337, metalness: 0.63, roughness: 0.39 });
    const rod = (from: Vector3, to: Vector3, radius: number) => {
      const axis = to.clone().sub(from);
      const part = new Mesh(new CylinderGeometry(radius, radius, axis.length(), 12), metal);
      part.position.addVectors(from, to).multiplyScalar(0.5);
      part.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize());
      part.castShadow = true;
      turntable.add(part);
    };
    const foot = new Mesh(new CylinderGeometry(0.40, 0.45, 0.054, 32), metal);
    foot.position.set(upright.x, 0.028, upright.z);
    turntable.add(foot);
    rod(new Vector3(upright.x, 0.04, upright.z), upright, 0.038);
    rod(upright, neck, 0.047);
    if (id === 'strings') rod(upright, model.localToWorld(new Vector3(-0.2, 0.94, -0.13)), 0.021);
  }
  return turntable;
}
