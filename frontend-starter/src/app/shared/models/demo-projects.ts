import { TRACK_COLORS } from '../audio/studio-tracks';

/** Sessions de démonstration affichées sur l'accueil : aucune donnée utilisateur. */
export interface DemoProject {
  readonly title: string;
  readonly genre: string;
  readonly bpm: number;
  readonly key: string;
  readonly tracks: number;
  readonly updated: string;
}

export const DEMO_PROJECTS: readonly DemoProject[] = [
  { title: 'Minuit sur la ville', genre: 'Lo-fi / hip-hop', bpm: 120, key: 'La mineur', tracks: 5, updated: 'Il y a 2 h' },
  { title: 'Échos nocturnes', genre: 'Trap / ambient', bpm: 140, key: 'Do mineur', tracks: 6, updated: 'Hier' },
  { title: 'Premier soleil', genre: 'Boom bap / soul', bpm: 92, key: 'Ré mineur', tracks: 3, updated: 'Il y a 3 jours' },
  { title: 'Boulevard 3 h', genre: 'Drill / mélodique', bpm: 86, key: 'Fa mineur', tracks: 4, updated: '12 nov.' },
];

/** Nombre de mesures montrées dans l'aperçu d'arrangement de l'accueil. */
export const DEMO_PREVIEW_BARS = 8;

/** Position d'un bloc dans l'aperçu, en mesures (début à 0). */
export interface DemoClip {
  readonly start: number;
  readonly length: number;
}

export interface DemoLane {
  readonly name: string;
  readonly color: string;
  readonly clips: readonly DemoClip[];
}

export const DEMO_SESSION_LANES: readonly DemoLane[] = [
  { name: 'Batterie', color: TRACK_COLORS.drums, clips: [{ start: 0, length: 4 }, { start: 4, length: 4 }] },
  { name: 'Mélodie', color: TRACK_COLORS.melody, clips: [{ start: 0, length: 2 }, { start: 2, length: 2 }, { start: 5, length: 3 }] },
  { name: 'Basse', color: TRACK_COLORS.bass, clips: [{ start: 1, length: 3 }, { start: 4, length: 4 }] },
  { name: 'Instrumentale', color: TRACK_COLORS.instrumental, clips: [{ start: 2, length: 4 }] },
  { name: 'Voix', color: TRACK_COLORS.voice, clips: [{ start: 2, length: 2 }, { start: 4, length: 3 }] },
];
