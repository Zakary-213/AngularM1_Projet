import { INSTRUMENTS, InstrumentId } from '../../shared/audio/melodic-pattern';

export const DEFAULT_VIEW_ANGLE = -24;

export function instrumentAt(position: number): InstrumentId {
  const count = INSTRUMENTS.length;
  return INSTRUMENTS[((position % count) + count) % count];
}

/** Hauteurs MIDI dans l'ordre des surfaces du modèle, du grave à l'aigu. */
export function playingSurface(instrument: InstrumentId): readonly number[] {
  switch (instrument) {
    case 'acousticGuitar':
    case 'electricGuitar': return [40, 45, 50, 55, 59, 64];
    case 'electricBass': return [28, 33, 38, 43];
    case 'strings': return [55, 62, 69, 76];
    case 'bass808': return [24, 26, 28, 29, 31, 33, 35, 36];
    case 'brass': return [60, 62, 64];
    case 'pad':
    case 'bells':
    case 'flute': return [60, 62, 64, 65, 67, 69, 71, 72];
    default: return Array.from({ length: 25 }, (_, i) => 48 + i);
  }
}

/** Les mêmes positions physiques que « Jouer en direct » pour les touches du piano. */
const CHROMATIC_CODES = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK'];
const SURFACE_CODES = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK'];

export function keyboardNotes(instrument: InstrumentId) {
  const surface = playingSurface(instrument);
  const codes = surface.length > 13 ? CHROMATIC_CODES : SURFACE_CODES;
  return codes.slice(0, surface.length).map((code, i) => ({
    code, pitch: surface[i],
    label: code === 'KeyA' ? 'Q/A' : code === 'KeyW' ? 'Z/W' : code.slice(3),
  }));
}
