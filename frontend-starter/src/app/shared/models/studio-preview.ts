import { TRACK_COLORS } from '../audio/studio-tracks';

/**
 * Illustration décorative de l'accueil : la disposition type d'une session dans le studio.
 * Elle ne représente aucun projet réel.
 */

/** Nombre de mesures dessinées dans l'illustration. */
export const PREVIEW_BARS = 8;

/** Position d'un bloc dans l'illustration, en mesures (début à 0). */
export interface PreviewClip {
  readonly start: number;
  readonly length: number;
}

export interface PreviewLane {
  readonly name: string;
  readonly color: string;
  readonly clips: readonly PreviewClip[];
}

export const PREVIEW_LANES: readonly PreviewLane[] = [
  { name: 'Batterie', color: TRACK_COLORS.drums, clips: [{ start: 0, length: 4 }, { start: 4, length: 4 }] },
  { name: 'Mélodie', color: TRACK_COLORS.melody, clips: [{ start: 0, length: 2 }, { start: 2, length: 2 }, { start: 5, length: 3 }] },
  { name: 'Basse', color: TRACK_COLORS.bass, clips: [{ start: 1, length: 3 }, { start: 4, length: 4 }] },
  { name: 'Instrumentale', color: TRACK_COLORS.instrumental, clips: [{ start: 2, length: 4 }] },
  { name: 'Voix', color: TRACK_COLORS.voice, clips: [{ start: 2, length: 2 }, { start: 4, length: 3 }] },
];
