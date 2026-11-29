import { TrackId, VocalTrackId } from './track-mix';
import { DEFAULT_VOICE_CORRECTION, VoiceCorrectionState } from './pitch/voice-correction-state';
import type { InstrumentTrackId } from './melodic-pattern';

/** Présentation fixe des pistes du studio (nom, type, couleur), partagée par la timeline et le mixeur. */
export interface StudioTrackInfo {
  readonly id: TrackId;
  readonly name: string;
  readonly type: string;
  readonly color: string;
  readonly className: string;
}

export interface InstrumentTrack {
  readonly id: InstrumentTrackId;
  readonly name: string;
  readonly color: string;
}

/** Couleurs de pistes de la charte « Braise » : lueurs chaudes de la scène 3D, contrastées en luminosité. */
export const TRACK_COLORS = {
  drums: '#ffd29a',
  melody: '#ffb070',
  bass: '#ff8a3d',
  instrumental: '#c78bff',
  voice: '#f4efe4',
} as const;

/**
 * Anciennes couleurs par défaut, encore présentes dans les projets sauvegardés avant la refonte (#63).
 * Elles sont remplacées à la lecture ; une couleur inconnue est conservée telle quelle.
 */
const LEGACY_TRACK_COLORS: Readonly<Record<string, string>> = {
  '#f0a07a': TRACK_COLORS.melody,
  '#e58fb0': TRACK_COLORS.bass,
  '#8bc8dd': TRACK_COLORS.voice,
  '#c1ed75': TRACK_COLORS.drums,
  '#bda4fa': TRACK_COLORS.instrumental,
};

export function currentTrackColor(color: string): string {
  return LEGACY_TRACK_COLORS[color.toLowerCase()] ?? color;
}

export const DEFAULT_INSTRUMENT_TRACKS: readonly InstrumentTrack[] = [
  { id: 'melody', name: 'Mélodie', color: TRACK_COLORS.melody },
  { id: 'bass', name: 'Basse', color: TRACK_COLORS.bass },
];

export const MAX_STUDIO_TRACKS = 16;
export const INSTRUMENT_TRACK_NAME_MAX_LENGTH = 40;
export const MAX_VOCAL_TRACKS = 8;
export const VOCAL_TRACK_NAME_MAX_LENGTH = 40;

export interface VocalTrack {
  readonly id: VocalTrackId;
  readonly name: string;
  readonly color: string;
  readonly activeTakeId: string | null;
  readonly settings: VoiceCorrectionState;
}

export const DEFAULT_VOCAL_TRACK: VocalTrack = {
  id: 'voice',
  name: 'Voix principale',
  color: TRACK_COLORS.voice,
  activeTakeId: null,
  settings: DEFAULT_VOICE_CORRECTION,
};

export function studioTracks(vocalTracks: readonly VocalTrack[], instrumentTracks = DEFAULT_INSTRUMENT_TRACKS): StudioTrackInfo[] {
  return [
    { id: 'drums', name: 'Batterie', type: 'Grille de batterie', color: TRACK_COLORS.drums, className: 'clip-drums' },
    ...instrumentTracks.map(({ id, name, color }) => ({ id, name, color, type: id === 'bass' ? 'Éditeur de notes · 808' : 'Éditeur de notes', className: id === 'bass' ? 'clip-bass' : 'clip-melody' })),
    { id: 'instrumental', name: 'Instrumentale', type: 'Audio importé', color: TRACK_COLORS.instrumental, className: 'clip-instrumental' },
    ...vocalTracks.map(({ id, name, color }) => ({ id, name, color, type: 'Prise micro', className: 'clip-voice' })),
  ];
}
