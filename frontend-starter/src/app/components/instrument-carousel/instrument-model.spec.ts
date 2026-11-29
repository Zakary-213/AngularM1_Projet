import { Box3, MathUtils, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { INSTRUMENTS, INSTRUMENT_RANGES } from '../../shared/audio/melodic-pattern';
import { mountInstrument } from './instrument-model';
import { DEFAULT_VIEW_ANGLE, playingSurface } from './instrument-layout';

describe('Zones de jeu des modèles 3D', () => {
  it.each(INSTRUMENTS)('%s permet de toucher chaque hauteur annoncée', id => {
    const model = mountInstrument(id);
    model.rotation.y = MathUtils.degToRad(DEFAULT_VIEW_ANGLE);
    model.updateMatrixWorld(true);
    const heard = new Set<number>();
    const geometries = new Set<Mesh['geometry']>();
    const materials = new Set<Mesh['material']>();
    const eye = new Vector3(0, 2.85, 7.25);
    model.traverse(part => {
      if (!(part instanceof Mesh)) return;
      geometries.add(part.geometry);
      materials.add(part.material);
      const pitch = part.userData['pitch'];
      if (pitch === undefined) return;
      // La première surface visible doit être jouable, même si des pièces se superposent.
      part.geometry.computeBoundingBox();
      const bounds = part.geometry.boundingBox!;
      for (const along of [0.08, 0.5, 0.92]) {
        const target = bounds.getCenter(new Vector3());
        target.y = MathUtils.lerp(bounds.min.y, bounds.max.y, along);
        target.z = MathUtils.lerp(bounds.min.z, bounds.max.z, along);
        const ray = new Raycaster(eye, part.localToWorld(target).sub(eye).normalize());
        const first = ray.intersectObject(model)[0];
        if (first?.object.userData['pitch'] === pitch) heard.add(pitch);
      }
    });
    expect([...heard].sort((a, b) => a - b)).toEqual(playingSurface(id));
    const { low, high } = INSTRUMENT_RANGES[id];
    expect([...heard].every(pitch => pitch >= low && pitch <= high)).toBe(true);
    // La pose du violon était correcte en coordonnées locales mais traversait le socle une fois incliné.
    for (const angle of [-180, -90, DEFAULT_VIEW_ANGLE, 0, 90, 180]) {
      model.rotation.y = MathUtils.degToRad(angle);
      const measured = new Box3().setFromObject(model, true);
      expect(measured.min.y).toBeGreaterThanOrEqual(0);
      expect(measured.min.y).toBeLessThan(0.01);
      expect(measured.max.y).toBeLessThan(2.76);
    }
    geometries.forEach(geometry => geometry.dispose());
    materials.forEach(material => {
      for (const item of Array.isArray(material) ? material : [material]) {
        if (item instanceof MeshStandardMaterial) item.map?.dispose();
        item.dispose();
      }
    });
  });
});
