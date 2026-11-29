import {
  DataTexture, ExtrudeGeometry, Group, LinearFilter, Mesh, MeshStandardMaterial, Path,
  RepeatWrapping, Shape, SRGBColorSpace, TorusGeometry,
} from 'three';

type StringInstrument = 'acousticGuitar' | 'electricGuitar' | 'electricBass' | 'strings';

function outline(id: StringInstrument): Shape {
  const s = new Shape();
  if (id === 'strings') {
    // Les échancrures latérales laissent passer l’archet sur les cordes extérieures.
    s.moveTo(-0.30, 0.16);
    s.bezierCurveTo(-0.38, 0.58, -0.70, 0.64, -0.94, 0.48);
    s.lineTo(-1.02, 0.54);
    s.bezierCurveTo(-0.98, 0.29, -1.35, 0.28, -1.36, 0.63);
    s.bezierCurveTo(-1.63, 0.52, -1.67, 0.79, -2.05, 0.54);
    s.bezierCurveTo(-2.36, 0.31, -2.36, -0.31, -2.05, -0.54);
    s.bezierCurveTo(-1.67, -0.79, -1.63, -0.52, -1.36, -0.63);
    s.bezierCurveTo(-1.35, -0.28, -0.98, -0.29, -1.02, -0.54);
    s.lineTo(-0.94, -0.48);
    s.bezierCurveTo(-0.70, -0.64, -0.38, -0.58, -0.30, -0.16);
  } else if (id === 'acousticGuitar') {
    s.moveTo(-0.29, 0.12);
    s.bezierCurveTo(-0.28, 0.49, -0.57, 0.72, -0.86, 0.62);
    s.bezierCurveTo(-1.06, 0.56, -1.10, 0.38, -1.31, 0.48);
    s.bezierCurveTo(-1.61, 0.64, -1.77, 0.91, -2.10, 0.69);
    s.bezierCurveTo(-2.49, 0.42, -2.49, -0.42, -2.10, -0.69);
    s.bezierCurveTo(-1.77, -0.91, -1.61, -0.64, -1.31, -0.48);
    s.bezierCurveTo(-1.10, -0.38, -1.06, -0.56, -0.86, -0.62);
    s.bezierCurveTo(-0.57, -0.72, -0.28, -0.49, -0.29, -0.12);
  } else {
    s.moveTo(-0.38, 0.16);
    s.bezierCurveTo(-0.69, 0.39, -0.26, 0.51, 0.01, 0.54);
    s.bezierCurveTo(0.05, 0.81, -0.52, 0.89, -0.98, 0.57);
    s.bezierCurveTo(-1.32, 0.35, -1.50, 0.80, -1.90, 0.76);
    s.bezierCurveTo(-2.45, 0.72, -2.43, -0.62, -1.96, -0.69);
    s.bezierCurveTo(-1.50, -0.85, -1.28, -0.45, -1.02, -0.46);
    s.bezierCurveTo(-0.78, -0.46, -0.55, -0.73, -0.28, -0.56);
    s.bezierCurveTo(-0.16, -0.42, -0.79, -0.37, -0.38, -0.16);
  }
  s.closePath();
  return s;
}

function woodGrain(flame: boolean): DataTexture {
  const width = 128, height = 128;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width * 2 * Math.PI, v = y / height * 2 * Math.PI;
      const grain = Math.sin(36 * v + 0.8 * Math.sin(u + 2 * v)) * 9 + Math.cos(13 * v + Math.sin(u)) * 8;
      const shade = 231 + grain + (flame ? 13 * Math.sin(14 * u + 2.4 * Math.sin(v)) : 0);
      const i = (y * width + x) * 4;
      pixels.set([shade, shade - 2, shade - 5, 255], i);
    }
  }
  const map = new DataTexture(pixels, width, height);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = map.minFilter = LinearFilter;
  map.repeat.set(0.63, 0.71);
  map.needsUpdate = true;
  return map;
}

function soundHole(sign: number): Path {
  const path = new Path();
  const y = sign * 0.33;
  path.moveTo(-1.54, y);
  path.bezierCurveTo(-1.51, y + sign * 0.19, -1.20, y - sign * 0.11, -1.02, y + sign * 0.04);
  path.bezierCurveTo(-1.00, y + sign * 0.12, -1.09, y + sign * 0.11, -1.09, y + sign * 0.05);
  path.bezierCurveTo(-1.24, y - sign * 0.02, -1.50, y + sign * 0.19, -1.54, y);
  return path;
}

export function createStringBody(id: StringInstrument): Group {
  const body = new Group();
  const acoustic = id === 'acousticGuitar';
  const violin = id === 'strings';
  const thickness = acoustic ? 0.48 : violin ? 0.29 : 0.23;
  const top = outline(id);
  if (acoustic) {
    const hole = new Path();
    hole.absarc(-1.03, 0, 0.238, 0, Math.PI * 2, true);
    top.holes.push(hole);
  } else if (violin) {
    top.holes.push(soundHole(1), soundHole(-1));
  }
  const stain = acoustic ? 0xe3b474 : violin ? 0xc57132 : id === 'electricBass' ? 0x17635c : 0x91313c;
  const face = new MeshStandardMaterial({
    color: stain, roughness: acoustic ? 0.47 : 0.28,
    map: acoustic || violin ? woodGrain(violin) : null,
  });
  const edge = new MeshStandardMaterial({ color: acoustic ? 0x713e26 : violin ? 0x8b441d : stain, roughness: 0.34 });
  const rim = new MeshStandardMaterial({ color: acoustic ? 0xe0bb86 : 0x8a482b, roughness: 0.44 });
  const solid = (shape: Shape, z: number, depth: number, bevel: number, material: MeshStandardMaterial | MeshStandardMaterial[]) => {
    const part = new Mesh(new ExtrudeGeometry(shape, {
      depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 12,
    }), material);
    part.position.z = z;
    body.add(part);
  };
  // La table est percée. Le fond de caisse, plus sombre, est visible par les ouïes.
  solid(top, -thickness, thickness - (acoustic || violin ? 0.053 : 0), 0.025, [face, edge]);
  solid(outline(id), -thickness - 0.018, 0.012, 0.012, edge);
  if (acoustic || violin) {
    solid(top, -0.029, 0.048, 0.012, [face, rim]);
  }
  if (acoustic) {
    for (const radius of [0.252, 0.270, 0.283]) {
      const ring = new Mesh(new TorusGeometry(radius, 0.0055, 8, 64), edge);
      ring.position.set(-1.03, 0, 0.033);
      body.add(ring);
    }
  }
  return body;
}
