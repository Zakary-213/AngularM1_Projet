import { DEFAULT_INSTRUMENT_TRACKS, DEFAULT_VOCAL_TRACK, TRACK_COLORS, currentTrackColor, studioTracks } from './studio-tracks';

describe('couleurs des pistes du studio', () => {
  it('utilise la palette Braise pour les pistes par défaut', () => {
    const tracks = studioTracks([DEFAULT_VOCAL_TRACK]);
    expect(tracks.map(track => track.color)).toEqual([
      TRACK_COLORS.drums, TRACK_COLORS.melody, TRACK_COLORS.bass, TRACK_COLORS.instrumental, TRACK_COLORS.voice,
    ]);
    expect(DEFAULT_INSTRUMENT_TRACKS.map(track => track.color)).toEqual([TRACK_COLORS.melody, TRACK_COLORS.bass]);
  });

  it('remplace les anciennes couleurs par défaut des projets sauvegardés, quelle que soit la casse', () => {
    expect(currentTrackColor('#8bc8dd')).toBe(TRACK_COLORS.voice);
    expect(currentTrackColor('#F0A07A')).toBe(TRACK_COLORS.melody);
  });

  it('conserve une couleur qui ne vient pas de l’ancienne palette', () => {
    expect(currentTrackColor('#123456')).toBe('#123456');
  });
});
