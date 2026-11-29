import { InstrumentId, defaultTrackFor } from '../../shared/audio/melodic-pattern';

export const INSTRUMENT_HINTS: Readonly<Record<InstrumentId, string>> = {
  piano: 'Accords et mélodies',
  organ: 'Son tenu, ambiance gospel',
  acousticGuitar: 'Cordes pincées, folk',
  electricGuitar: 'Son saturé, rock',
  bass808: 'Sub grave du rap',
  electricBass: 'Basse jouée aux doigts',
  strings: 'Nappe d’orchestre',
  brass: 'Cuivres puissants',
  flute: 'Mélodie aérienne',
  synth: 'Lead électronique',
  pad: 'Fond d’ambiance',
  bells: 'Clochettes, boîte à musique',
};

export function pickerTrackName(instrument: InstrumentId, destination: string | null): string {
  return destination ?? (defaultTrackFor(instrument) === 'bass' ? 'Basse' : 'Mélodie');
}
