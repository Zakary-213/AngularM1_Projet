import { Injectable, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { AudioEngineService } from './audio-engine.service';
import { validateAudioFile } from './audio-file';
import {
  DEFAULT_KIT,
  DEFAULT_PATTERN_ID,
  DEFAULT_PATTERN_NAME,
  DrumKit,
  DrumPattern,
  DrumVoice,
  MAX_PATTERNS,
  PATTERN_NAME_MAX_LENGTH,
  PatternEntry,
  createDemoPattern,
  createEmptyPattern,
  createPatternId,
  cycleStep,
  nextPatternName,
  shiftRow,
  toggleStep,
} from './drum-pattern';
import { playInstrumentNote } from './instrument-synth';
import { NoteClipboard, PasteResult, copyNotes, moveNotes, pasteNotes, removeNotes, resizeNotes, setNotesVelocity, shiftNotesVelocity } from './note-selection';
import {
  DEFAULT_MELODY_PATTERN_ID,
  INSTRUMENT_LABELS,
  INSTRUMENT_RANGES,
  InstrumentId,
  InstrumentParams,
  InstrumentTrackId,
  MelodicBars,
  MelodicPattern,
  MidiNote,
  addNote,
  clampParams,
  createDefaultMelodicPatterns,
  createMelodicPattern,
  createMelodicPatternId,
  defaultTrackFor,
  moveNote,
  patternSteps,
  removeNote,
  resizeNote,
  setNoteVelocity,
  setPatternBars,
  setPatternInstrument,
} from './melodic-pattern';
import { gainToDecibels } from './mix-graph';
import {
  EMPTY_INSTRUMENT_CLIPS,
  InstrumentClips,
  ScheduledNote,
  auditionNotesAt,
  instrumentClipsEndBar,
  instrumentClipsUsing,
  notesAtSongStep,
  patternStepAt,
} from './note-scheduling';
import { InputDevice, MicrophoneRecorder, describeMicrophoneError, takeStartSeconds, toInputDevices } from './microphone-recorder';
import { DEFAULT_BPM, STEPS_PER_BAR, STEPS_PER_BEAT, isValidBpm, stepDurationSeconds } from './music-time';
import { renderMix } from './offline-render';
import { tracksWithContent } from './track-content';
import { MixLevels } from './mixer-graph';
import { PatternTransport, TrackClip } from './pattern-transport';
import { NOTE_NAMES, SCALE_LABELS, midiToFrequency } from './pitch/musical-scale';
import { DrumSound, playDrumHit } from './drum-synth';
import { ProjectKey, UserVocalStyle } from './pitch/vocal-styles';
import { VoiceCorrectionState } from './pitch/voice-correction-state';
import { readStoredUserStyles } from './pitch/user-styles-storage';
import { exportLength } from './song-length';
import { DEFAULT_LOOP_BARS, LoopBars, MAX_SONG_BARS, clampSongStep, loopStepRange, validateLoopBars } from './timeline-position';
import {
  DEFAULT_DRUM_CLIPS,
  DrumClip,
  UndoHistory,
  addDrumClip,
  freeStartBar,
  createDrumClipId,
  drumClipsEndBar,
  clipsUsingPattern,
  duplicateDrumClip,
  moveDrumClip,
  patternIdAtBar,
  setDrumClipPattern,
  removeDrumClip,
  resizeDrumClip,
} from './arrangement';
import { LoopRange } from './step-scheduler';
import { LiveNoteEvent, NoteTake, QuantizeGrid, TakeMode, applyRecordedNotes } from './note-take';
import { DEFAULT_MASTER_VOLUME, MixerState, TrackId, TrackMix, VocalTrackId, clampMasterVolume, createDefaultMixer, updateTrack } from './track-mix';
import { DEFAULT_INSTRUMENT_TRACKS, DEFAULT_VOCAL_TRACK, INSTRUMENT_TRACK_NAME_MAX_LENGTH, InstrumentTrack, MAX_STUDIO_TRACKS, MAX_VOCAL_TRACKS, VOCAL_TRACK_NAME_MAX_LENGTH, VocalTrack, studioTracks } from './studio-tracks';
import { encodeWav, peakLevel, rmsLevel } from './wav-encoder';

/** Gains appliqués aux fichiers audio du studio (linéaires). */
const INSTRUMENTAL_GAIN = 0.7;
const TAKE_GAIN = 1;
/** Nombre maximal de prises sur la piste Voix (mémoire et lisibilité de la liste). */
export const MAX_TAKES = 8;
export const TAKE_NAME_MAX_LENGTH = 40;
/** Rafraîchissement de l'indicateur de niveau : 10 fois par seconde suffit à l'œil. */
const LEVEL_UPDATE_MS = 100;
/** Crête au-delà de laquelle la prise risque d'être saturée. */
const CLIPPING_PEAK = 0.98;
/** Octave de la 808 : do1 (MIDI 24, 32,7 Hz) à si1 (61,7 Hz), le registre des basses de rap. */
const BASS_OCTAVE_MIDI = 24;
/** Délai de la préécoute : laisse au contexte audio le temps de programmer la frappe. */
const PREVIEW_DELAY_SECONDS = 0.01;
/** Durée de la préécoute d'une note du Piano Roll, en secondes. */
const NOTE_PREVIEW_SECONDS = 0.4;
/** Pas du décalage manuel d'une prise (correction de latence), en secondes. */
export const TAKE_NUDGE_SECONDS = 0.01;
/** Décalage manuel maximal dans un sens ou dans l'autre, en secondes. */
const MAX_TAKE_SHIFT_SECONDS = 1;

export type MicState = 'idle' | 'opening' | 'recording' | 'saving';
export type TransportState = 'stopped' | 'playing' | 'paused';

export interface LoadedAudio {
  readonly name: string;
  readonly buffer: AudioBuffer;
  /** Fichier de la bibliothèque serveur (Track) une fois envoyé, sinon `null` (local à l'onglet). */
  readonly fileId: string | null;
}

export interface VocalTake {
  /** Identifiant stable (clip du projet). */
  readonly id: string;
  /** Absente sur les prises héritées de la première piste. */
  readonly trackId?: VocalTrackId;
  /** Nom affiché, modifiable (« Prise 1 »…). */
  readonly name: string;
  /** Enregistrement original tel que capté, pour l'envoi au serveur et l'écoute seule. */
  readonly blob: Blob;
  /** Fichier de la bibliothèque serveur une fois envoyé, sinon `null`. */
  readonly fileId: string | null;
  readonly buffer: AudioBuffer;
  /** ObjectURL de la prise originale (non modifiée), libéré au remplacement et à la fermeture. */
  readonly url: string;
  readonly mimeType: string;
  readonly startSeconds: number;
  /** Position avant tout décalage manuel (borne du décalage). */
  readonly recordedStartSeconds?: number;
  readonly latencyMs: number;
}

/** Version corrigée de la prise, produite par l'onglet Correction vocale (l'original reste intact). */
export interface CorrectedTake {
  /** Prise d'origine (une correction n'appartient qu'à une prise). */
  readonly takeId: string;
  readonly buffer: AudioBuffer;
  /** Style appliqué, pour l'affichage (« Trap », « Personnalisé (basé sur Raï) »…). */
  readonly styleLabel: string;
}

/** Niveau du micro pendant l'enregistrement (0 à 1, échelle linéaire). */
export interface InputLevel {
  readonly rms: number;
  readonly peak: number;
  /** Crête proche de 0 dBFS pendant la dernière seconde : risque de saturation. */
  readonly clipping: boolean;
}

const SILENT_LEVEL: InputLevel = { rms: 0, peak: 0, clipping: false };

/** État de l'arrangement mémorisé par Annuler / Rétablir (positions et clips, jamais l'audio). */
export interface ArrangementSnapshot {
  readonly drumClips: readonly DrumClip[];
  /** Clips des pistes Mélodie et Basse (M4). */
  readonly instrumentClips: InstrumentClips;
  readonly instrumentalStartBeat: number;
  /** Position de chaque prise (secondes), par identifiant. */
  readonly takeStarts: Readonly<Record<string, number>>;
}

type StudioSnapshot = ArrangementSnapshot | {
  readonly patternId: string;
  readonly notes: readonly MidiNote[];
  readonly replaced: readonly MidiNote[];
};

interface RecordedTake {
  readonly take: NoteTake;
  readonly anchor: number;
  readonly track: InstrumentTrackId;
}

export interface ExportReport {
  readonly seconds: number;
  readonly peakDb: number;
  /** Version corrigée de la voix utilisée dans le fichier. */
  readonly correctedVoice: boolean;
  /** Morceau plus long que la durée maximale d'export : la fin est coupée. */
  readonly truncated: boolean;
}

/**
 * État audio d'une session de studio : transport, pattern de batterie, instrumentale,
 * prise vocale et export. Fourni par la page Studio (une instance par ouverture),
 * il libère micro, sources et ObjectURL à sa destruction.
 */
@Injectable()
export class StudioSessionService implements OnDestroy {
  private readonly engine = inject(AudioEngineService);
  private readonly recorder = new MicrophoneRecorder();
  private transport: PatternTransport | null = null;
  private animationFrame = 0;
  private recorderStartedAt: number | null = null;
  private levelTimer: ReturnType<typeof setInterval> | null = null;
  private levelSource: MediaStreamAudioSourceNode | null = null;
  private lastClipAt = 0;
  private takeCounter = 0;

  /** BPM effectivement utilisé : une saisie invalide ne l'écrase jamais. */
  readonly bpm = signal(DEFAULT_BPM);
  /** Bibliothèque de patterns du projet (M3) ; chaque clip de batterie en joue un. */
  readonly patterns = signal<readonly PatternEntry[]>([{ id: DEFAULT_PATTERN_ID, name: DEFAULT_PATTERN_NAME, steps: createDemoPattern(), kit: DEFAULT_KIT }]);
  /** Pattern affiché et modifié dans le Drum Rack. */
  readonly editedPatternId = signal(DEFAULT_PATTERN_ID);
  readonly editedPattern = computed(() => this.patterns().find(entry => entry.id === this.editedPatternId()) ?? this.patterns()[0]);
  /** Grille du pattern édité. */
  readonly pattern = computed<DrumPattern>(() => this.editedPattern().steps);
  readonly transportState = signal<TransportState>('stopped');
  readonly playing = computed(() => this.transportState() === 'playing');
  /** Pas absolu de la tête de lecture (0 = début du morceau), conservé pendant une pause. */
  readonly songStep = signal(0);
  /** Pas en surbrillance dans le séquenceur, ou -1 à l'arrêt. */
  readonly currentStep = computed(() => (this.transportState() === 'stopped' ? -1 : this.songStep() % STEPS_PER_BAR));
  readonly metronome = signal(false);
  /** Lecture en boucle d'une plage de mesures (désactivée pendant un enregistrement). */
  readonly loopEnabled = signal(false);
  readonly loopBars = signal<LoopBars>(DEFAULT_LOOP_BARS);
  readonly loopRange = computed<LoopRange | null>(() =>
    this.loopEnabled() && validateLoopBars(this.loopBars()) === null ? loopStepRange(this.loopBars()) : null,
  );
  /** Clips de la piste Batterie (le pattern joue en boucle dans chacun). */
  readonly drumClips = signal<readonly DrumClip[]>(DEFAULT_DRUM_CLIPS);
  /** Patterns du Piano Roll (M4) : instrument, réglages et notes MIDI. */
  readonly melodicPatterns = signal<readonly MelodicPattern[]>(createDefaultMelodicPatterns());
  /** Pattern affiché et modifié dans le Piano Roll. */
  readonly editedMelodicPatternId = signal(DEFAULT_MELODY_PATTERN_ID);
  readonly editedMelodicPattern = computed(
    () => this.melodicPatterns().find(entry => entry.id === this.editedMelodicPatternId()) ?? this.melodicPatterns()[0],
  );
  readonly instrumentTracks = signal<readonly InstrumentTrack[]>(DEFAULT_INSTRUMENT_TRACKS);
  readonly selectedInstrumentTrackId = signal<InstrumentTrackId | null>(null);
  readonly selectedInstrumentTrack = computed(() => this.instrumentTracks().find(track => track.id === this.selectedInstrumentTrackId()) ?? null);
  /** Chaque clip joue un pattern mélodique en boucle sur sa piste. */
  readonly instrumentClips = signal<InstrumentClips>(EMPTY_INSTRUMENT_CLIPS);
  /** Pattern écouté seul en boucle depuis le Piano Roll, ou `null` : lecture normale du morceau. */
  readonly auditionPatternId = signal<string | null>(null);
  readonly noteRecordingActive = signal(false);
  readonly noteCountIn = signal<number | null>(null);
  readonly noteTakeMessage = signal<string | null>(null);
  readonly noteTakeError = signal<string | null>(null);
  readonly noteTakePass = signal(1);
  readonly noteTakeDraft = signal<readonly MidiNote[] | null>(null);
  readonly noteTakeHeld = signal<readonly MidiNote[]>([]);
  private readonly recording = signal<RecordedTake | null>(null);
  private noteRecordingRequest = 0;
  private readonly lastNoteTake = signal<{ take: NoteTake; notes: readonly MidiNote[] } | null>(null);
  readonly canQuantizeTake = computed(() => this.lastNoteTake()?.notes === this.editedMelodicPattern().notes);
  /** Pas en surbrillance dans le Piano Roll (pattern affiché), ou -1 s'il ne joue pas. */
  readonly melodicStep = computed(() => {
    if (this.transportState() === 'stopped') {
      return -1;
    }
    const pattern = this.editedMelodicPattern();
    const step = Math.max(0, this.songStep());
    const recording = this.recording();
    if (recording?.take.original.id === pattern.id) {
      return this.noteCountIn() === null ? step - recording.anchor : -1;
    }
    return this.auditionPatternId() === pattern.id ? step % (pattern.bars * STEPS_PER_BAR) : patternStepAt(this.instrumentClips(), pattern, step);
  });
  /** Début de l'instrumentale dans le morceau, en temps (beats) : suit les changements de BPM. */
  readonly instrumentalStartBeat = signal(0);
  private readonly history = new UndoHistory<StudioSnapshot>();
  /** Incrémenté à chaque modification de l'historique, pour rafraîchir les boutons. */
  private readonly historyVersion = signal(0);
  readonly canUndo = computed(() => (this.historyVersion(), this.history.canUndo));
  readonly canRedo = computed(() => (this.historyVersion(), this.history.canRedo));

  readonly instrumentalStartSeconds = computed(() => (this.instrumentalStartBeat() * 60) / this.bpm());
  /** Fin du contenu du morceau (pas absolu) : batterie, instrumentale, prises, et au moins 4 mesures. */
  readonly songEndStep = computed(() => {
    const stepSeconds = stepDurationSeconds(this.bpm());
    const loaded = this.instrumental();
    const instrumental = loaded ? this.instrumentalStartSeconds() + loaded.buffer.duration : 0;
    const takes = this.takes().map(take => take.startSeconds + take.buffer.duration);
    const lastSecond = Math.max(instrumental, ...takes, 0);
    const drumsEnd = drumClipsEndBar(this.drumClips()) * STEPS_PER_BAR;
    const instrumentsEnd = instrumentClipsEndBar(this.instrumentClips()) * STEPS_PER_BAR;
    return Math.max(4 * STEPS_PER_BAR, drumsEnd, instrumentsEnd, Math.ceil(lastSecond / stepSeconds));
  });
  readonly navigationEndStep = computed(() => Math.max(MAX_SONG_BARS * STEPS_PER_BAR, this.songEndStep()));
  /** Tonalité du projet (la mineur par défaut) : reprise par la correction vocale. */
  readonly projectKey = signal<ProjectKey>({ root: 9, scale: 'minor' });
  readonly projectKeyLabel = computed(() => `${NOTE_NAMES[this.projectKey().root]} ${SCALE_LABELS[this.projectKey().scale]}`);
  /** Réglages du mixeur par piste (M7) : volume, mute, solo, pan, égaliseur, envois d'effets. */
  readonly mixer = signal<MixerState>(createDefaultMixer());
  /** Volume Master linéaire (0 à 1), appliqué avant le limiteur de sécurité. */
  readonly masterVolume = signal(DEFAULT_MASTER_VOLUME);
  readonly engineError = signal<string | null>(null);

  readonly instrumental = signal<LoadedAudio | null>(null);
  readonly importing = signal(false);
  readonly importError = signal<string | null>(null);

  readonly micState = signal<MicState>('idle');
  readonly micError = signal<string | null>(null);
  readonly vocalTracks = signal<readonly VocalTrack[]>([DEFAULT_VOCAL_TRACK]);
  readonly armedVocalTrackId = signal<VocalTrackId>('voice');
  readonly studioTracks = computed(() => studioTracks(this.vocalTracks(), this.instrumentTracks()));
  readonly canAddTrack = computed(() => this.studioTracks().length < MAX_STUDIO_TRACKS);
  readonly armedVocalTrack = computed(() => this.vocalTracks().find(track => track.id === this.armedVocalTrackId()) ?? this.vocalTracks()[0]);
  /** Prises dans l'ordre d'enregistrement, une prise active par piste. */
  readonly takes = signal<VocalTake[]>([]);
  readonly armedTakes = computed(() => this.takes().filter(take => (take.trackId ?? 'voice') === this.armedVocalTrack().id));
  readonly activeTakeId = computed(() => this.armedVocalTrack().activeTakeId);
  readonly take = computed(() => this.activeTakeFor(this.armedVocalTrack().id));
  readonly canRecordTake = computed(() => this.armedTakes().length < MAX_TAKES);
  readonly inputDevices = signal<InputDevice[]>([]);
  /** Entrée choisie, ou `null` pour l'entrée par défaut du système. */
  readonly selectedInputId = signal<string | null>(null);
  readonly inputLevel = signal<InputLevel>(SILENT_LEVEL);
  private readonly correctedTakes = signal<Readonly<Record<string, CorrectedTake>>>({});
  readonly enabledCorrections = signal<Readonly<Record<string, boolean>>>({});
  readonly correctedTake = computed(() => this.correctedTakes()[this.activeTakeId() ?? ''] ?? null);
  readonly useCorrectedTake = computed(() => this.enabledCorrections()[this.activeTakeId() ?? ''] === true);
  readonly correctionActive = computed(() => this.useCorrectedTake() && this.correctedTake() !== null);
  /** Réglages de l'onglet Correction vocale (style, dose, personnalisé), gardés d'un onglet à l'autre. */
  readonly voiceCorrection = computed(() => this.armedVocalTrack().settings);
  /** Styles personnels : ceux du projet, ou ceux du navigateur dans la session libre. */
  readonly userVocalStyles = signal<readonly UserVocalStyle[]>(readStoredUserStyles());

  readonly exporting = signal(false);
  /** Part du rendu effectuée (0 à 1), ou `null` si le navigateur ne la fournit pas. */
  readonly exportProgress = signal<number | null>(null);
  readonly exportError = signal<string | null>(null);
  readonly exportReport = signal<ExportReport | null>(null);

  /** Position affichée (mesure, temps, double-croche), 1-indexée. */
  readonly position = computed(() => {
    const step = Math.max(0, this.songStep());
    const inBar = step % STEPS_PER_BAR;
    return {
      bar: Math.floor(step / STEPS_PER_BAR) + 1,
      beat: Math.floor(inBar / STEPS_PER_BEAT) + 1,
      sixteenth: (inBar % STEPS_PER_BEAT) + 1,
    };
  });

  constructor() {
    // Les réglages du mixeur s'appliquent pendant la lecture, sans la relancer.
    effect(() => {
      const mixer = this.mixer();
      const masterVolume = this.masterVolume();
      this.transport?.applyMix(this.playbackMixer(mixer, this.micState() === 'recording' ? this.armedVocalTrack().id : undefined), masterVolume);
    });
    // Le delay du mixeur reste calé sur le tempo.
    effect(() => {
      const bpm = this.bpm();
      this.transport?.setTempo(bpm);
    });
  }

  ngOnDestroy(): void {
    this.stopNoteTake(false);
    this.stopPlayback();
    this.stopLevelMeter();
    this.recorder.release();
    this.takes().forEach(take => URL.revokeObjectURL(take.url));
    void this.engine.suspend();
  }

  setBpm(value: number): void {
    if (!this.noteRecordingActive() && isValidBpm(value)) {
      this.bpm.set(value);
    }
  }

  /** Active ou retire une frappe (vélocité forte) dans le pattern édité. */
  toggleStep(voice: DrumVoice, step: number): void {
    if (step >= 0 && step < STEPS_PER_BAR) {
      this.updateEditedPattern(steps => toggleStep(steps, voice, step));
    }
  }

  /** Clic dans le Drum Rack : éteinte → forte → moyenne → douce → éteinte. */
  cycleStep(voice: DrumVoice, step: number): void {
    if (step >= 0 && step < STEPS_PER_BAR) {
      this.updateEditedPattern(steps => cycleStep(steps, voice, step));
    }
  }

  /** Décale toutes les frappes d'un instrument d'un pas (déplacer des frappes). */
  shiftRow(voice: DrumVoice, delta: number): void {
    this.updateEditedPattern(steps => shiftRow(steps, voice, delta));
  }

  // ——— Bibliothèque de patterns (M3) ———

  selectPattern(id: string): void {
    if (this.patterns().some(entry => entry.id === id)) {
      this.editedPatternId.set(id);
    }
  }

  /** Crée un pattern vide et l'ouvre dans le Drum Rack ; `null` si la limite est atteinte. */
  createPattern(): string | null {
    return this.insertPattern(createEmptyPattern());
  }

  /** Copie d'un pattern, pour créer une variante (refrain, break…). */
  duplicatePattern(id: string): string | null {
    const source = this.patterns().find(entry => entry.id === id);
    return source ? this.insertPattern(source.steps, `${source.name} (copie)`.slice(0, PATTERN_NAME_MAX_LENGTH), source.kit) : null;
  }

  renamePattern(id: string, name: string): boolean {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > PATTERN_NAME_MAX_LENGTH) {
      return false;
    }
    this.patterns.update(patterns => patterns.map(entry => (entry.id === id ? { ...entry, name: trimmed } : entry)));
    return true;
  }

  /** Supprime un pattern non utilisé. Renvoie un message si la suppression est refusée. */
  deletePattern(id: string): string | null {
    const patterns = this.patterns();
    if (patterns.length <= 1) {
      return 'Le projet doit garder au moins une partie de batterie.';
    }
    const used = clipsUsingPattern(this.drumClips(), id);
    if (used > 0) {
      return `Cette partie est jouée par ${used} bloc${used > 1 ? 's' : ''}. Retirez-la de l’arrangement avant de la supprimer.`;
    }
    const remaining = patterns.filter(entry => entry.id !== id);
    this.patterns.set(remaining);
    if (this.editedPatternId() === id) {
      this.editedPatternId.set(remaining[0].id);
    }
    return null;
  }

  /** Remplace la bibliothèque de patterns (ouverture d'un projet). */
  loadPatterns(patterns: readonly PatternEntry[]): void {
    const safe = patterns.length > 0 ? patterns : [{ id: DEFAULT_PATTERN_ID, name: DEFAULT_PATTERN_NAME, steps: createEmptyPattern(), kit: DEFAULT_KIT }];
    this.patterns.set(safe);
    this.editedPatternId.set(safe[0].id);
  }

  /** Pattern joué à un pas absolu, d'après les clips de batterie. */
  patternAt(songStep: number): DrumPattern | null {
    return this.patternEntryAt(songStep)?.steps ?? null;
  }

  /** Fréquence de la 808 : fondamentale de la tonalité du projet, à l'octave 1 (do1 = MIDI 24). */
  readonly bassHz = computed(() => midiToFrequency(BASS_OCTAVE_MIDI + this.projectKey().root));

  /** Change le kit (sons) d'un pattern. */
  setPatternKit(id: string, kit: DrumKit): void {
    this.patterns.update(patterns => patterns.map(entry => (entry.id === id ? { ...entry, kit } : entry)));
  }

  /** Préécoute d'un instrument avec le kit du pattern affiché (au clic : le contexte audio peut démarrer). */
  async previewVoice(voice: DrumVoice): Promise<void> {
    try {
      const { context, master } = await this.engine.start();
      playDrumHit(context, master, voice, context.currentTime + PREVIEW_DELAY_SECONDS, 1, { kit: this.editedPattern().kit, bassHz: this.bassHz() });
    } catch (error) {
      console.error('[studio] préécoute impossible', error);
      this.engineError.set("Le moteur audio n'a pas pu démarrer dans ce navigateur.");
    }
  }

  private patternEntryAt(songStep: number): PatternEntry | null {
    const id = patternIdAtBar(this.drumClips(), Math.floor(songStep / STEPS_PER_BAR));
    return id ? (this.patterns().find(entry => entry.id === id) ?? null) : null;
  }

  /** Ce que la batterie joue à un pas : pattern, kit et note de la 808 (écoute et export). */
  private drumsAt(songStep: number): { pattern: DrumPattern; sound: DrumSound } | null {
    const entry = this.patternEntryAt(songStep);
    return entry ? { pattern: entry.steps, sound: { kit: entry.kit, bassHz: this.bassHz() } } : null;
  }

  private insertPattern(steps: DrumPattern, name = nextPatternName(this.patterns()), kit: DrumKit = this.editedPattern().kit): string | null {
    // Batterie et instruments partagent la limite de patterns du format de sauvegarde.
    if (this.patterns().length + this.melodicPatterns().length >= MAX_PATTERNS) {
      return null;
    }
    const id = createPatternId();
    this.patterns.update(patterns => [...patterns, { id, name, steps, kit }]);
    this.editedPatternId.set(id);
    return id;
  }

  private updateEditedPattern(change: (steps: DrumPattern) => DrumPattern): void {
    const id = this.editedPattern().id;
    this.patterns.update(patterns => patterns.map(entry => (entry.id === id ? { ...entry, steps: change(entry.steps) } : entry)));
  }

  // ——— Piano Roll et instruments (M4) ———

  selectMelodicPattern(id: string): void {
    if (this.melodicPatterns().some(entry => entry.id === id)) {
      this.editedMelodicPatternId.set(id);
    }
  }

  /** Crée un pattern mélodique vide pour `instrument` et l'ouvre ; `null` si la limite est atteinte. */
  createMelodicPattern(instrument: InstrumentId = this.editedMelodicPattern().instrument): string | null {
    const count = this.melodicPatterns().length + 1;
    const prefix = defaultTrackFor(instrument) === 'bass' ? 'Basse' : 'Mélodie';
    return this.insertMelodicPattern(createMelodicPattern(createMelodicPatternId(), `${prefix} ${String(count).padStart(2, '0')}`, instrument));
  }

  /** Sélecteur d'instruments ouvert dans le Piano Roll (aussi ouvert depuis une piste vide de la timeline). */
  readonly instrumentPickerTarget = signal<InstrumentTrackId | 'new' | 'default' | null>(null);
  readonly instrumentPickerOpen = computed(() => this.instrumentPickerTarget() !== null);

  instrumentTarget(instrument: InstrumentId): InstrumentTrackId {
    const tracks = this.instrumentTracks();
    return this.selectedInstrumentTrack()?.id ?? tracks.find(track => track.id === defaultTrackFor(instrument))?.id ?? tracks[0].id;
  }

  selectInstrumentTrack(id: InstrumentTrackId): void {
    if (this.instrumentTracks().some(track => track.id === id)) this.selectedInstrumentTrackId.set(id);
  }

  renameInstrumentTrack(id: InstrumentTrackId, name: string): boolean {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > INSTRUMENT_TRACK_NAME_MAX_LENGTH || !this.instrumentTracks().some(track => track.id === id)) return false;
    this.instrumentTracks.update(tracks => tracks.map(track => track.id === id ? { ...track, name: trimmed } : track));
    return true;
  }

  removeInstrumentTrack(id: InstrumentTrackId): boolean {
    const tracks = this.instrumentTracks();
    if (this.micState() !== 'idle' || tracks.length <= 1 || !tracks.some(track => track.id === id)) return false;
    if (this.playing()) this.pausePlayback();
    this.instrumentTracks.set(tracks.filter(track => track.id !== id));
    this.instrumentClips.update(({ [id]: _removed, ...remaining }) => ({ ...EMPTY_INSTRUMENT_CLIPS, ...remaining }));
    this.mixer.update(({ [id]: _removed, ...remaining }) => remaining as MixerState);
    if (this.selectedInstrumentTrackId() === id) this.selectedInstrumentTrackId.set(null);
    if (this.instrumentPickerTarget() === id) this.instrumentPickerTarget.set(null);
    return true;
  }

  /**
   * Ajout en un geste : crée une partie vide nommée d'après l'instrument, l'ouvre dans
   * le Piano Roll et la place sur sa piste (Mélodie ou Basse) à la mesure de la tête de lecture.
   */
  addInstrument(instrument: InstrumentId, target: InstrumentTrackId | 'new' | 'default' = 'default'): { patternId: string; track: InstrumentTrackId; clipId: string | null; startBar: number } | null {
    if (target === 'new' && (!this.canAddTrack() || this.micState() !== 'idle')) return null;
    if (target !== 'new' && target !== 'default' && !this.instrumentTracks().some(track => track.id === target)) return null;
    const sameInstrument = this.melodicPatterns().filter(entry => entry.instrument === instrument).length;
    const name = `${INSTRUMENT_LABELS[instrument]} ${String(sameInstrument + 1).padStart(2, '0')}`.slice(0, PATTERN_NAME_MAX_LENGTH);
    const patternId = this.insertMelodicPattern(createMelodicPattern(createMelodicPatternId(), name, instrument));
    if (!patternId) {
      return null;
    }
    const track = target === 'new' ? `inst-${crypto.randomUUID()}` as const : target === 'default' ? this.instrumentTarget(instrument) : target;
    if (target === 'new') {
      if (this.playing()) this.pausePlayback();
      this.setTrack(track, {});
      this.instrumentTracks.update(tracks => [...tracks, { id: track, name: INSTRUMENT_LABELS[instrument], color: DEFAULT_INSTRUMENT_TRACKS[0].color }]);
    }
    if (target !== 'default') this.selectInstrumentTrack(track);
    // Un seul clip joue à la fois sur une piste : on ne recouvre pas une partie existante.
    const clips = this.instrumentClips()[track] ?? [];
    const startBar = freeStartBar(clips, Math.floor(this.songStep() / STEPS_PER_BAR));
    const clipId = `clip-${crypto.randomUUID()}`;
    const next = addDrumClip(clips, startBar, clipId, patternId);
    if (!next) {
      return { patternId, track, clipId: null, startBar };
    }
    this.changeArrangement(() => this.setInstrumentClips(track, next));
    return { patternId, track, clipId, startBar: next.find(clip => clip.id === clipId)!.startBar };
  }

  duplicateMelodicPattern(id: string): string | null {
    const source = this.melodicPatterns().find(entry => entry.id === id);
    return source
      ? this.insertMelodicPattern({ ...source, id: createMelodicPatternId(), name: `${source.name} (copie)`.slice(0, PATTERN_NAME_MAX_LENGTH) })
      : null;
  }

  renameMelodicPattern(id: string, name: string): boolean {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > PATTERN_NAME_MAX_LENGTH) {
      return false;
    }
    this.updateMelodicPattern(id, pattern => ({ ...pattern, name: trimmed }));
    return true;
  }

  /** Supprime un pattern mélodique non utilisé. Renvoie un message si la suppression est refusée. */
  deleteMelodicPattern(id: string): string | null {
    const patterns = this.melodicPatterns();
    if (patterns.length <= 1) {
      return 'Le projet doit garder au moins une partie d’instrument.';
    }
    const used = instrumentClipsUsing(this.instrumentClips(), id);
    if (used > 0) {
      return `Cette partie est jouée par ${used} bloc${used > 1 ? 's' : ''}. Retirez-la de l’arrangement avant de la supprimer.`;
    }
    if (this.auditionPatternId() === id) {
      this.stopPlayback();
    }
    const remaining = patterns.filter(entry => entry.id !== id);
    this.melodicPatterns.set(remaining);
    if (this.editedMelodicPatternId() === id) {
      this.editedMelodicPatternId.set(remaining[0].id);
    }
    return null;
  }

  /** Remplace la bibliothèque de patterns mélodiques (ouverture d'un projet). */
  loadMelodicPatterns(patterns: readonly MelodicPattern[]): void {
    this.stopNoteTake(false);
    this.lastNoteTake.set(null);
    const safe = patterns.length > 0 ? patterns : createDefaultMelodicPatterns();
    this.melodicPatterns.set(safe);
    this.editedMelodicPatternId.set(safe[0].id);
  }

  /** Change l'instrument d'un pattern ; ses notes sont ramenées dans la tessiture de l'instrument. */
  setMelodicInstrument(id: string, instrument: InstrumentId): void {
    this.updateMelodicPattern(id, pattern => (pattern.instrument === instrument ? pattern : setPatternInstrument(pattern, instrument)));
  }

  setMelodicParams(id: string, change: Partial<InstrumentParams>): void {
    this.updateMelodicPattern(id, pattern => ({ ...pattern, params: clampParams({ ...pattern.params, ...change }, pattern.params) }));
  }

  setMelodicBars(id: string, bars: MelodicBars): void {
    this.updateMelodicPattern(id, pattern => setPatternBars(pattern, bars));
  }

  /** Ajoute une note au pattern affiché et la fait entendre ; renvoie l'identifiant de la note ou un message d'erreur. */
  addNote(pitch: number, startStep: number, durationSteps: number): { id: string } | { error: string } {
    const result = addNote(this.editedMelodicPattern(), { pitch, startStep, durationSteps });
    if ('error' in result) {
      return result;
    }
    this.updateMelodicPattern(result.pattern.id, () => result.pattern);
    void this.previewNote(pitch);
    return { id: result.note.id };
  }

  /** Déplace une note du pattern affiché (pas et demi-tons), dans la tessiture de son instrument. */
  moveNote(noteId: string, deltaSteps: number, deltaPitch: number): void {
    const pattern = this.editedMelodicPattern();
    const next = moveNote(pattern, noteId, deltaSteps, deltaPitch, INSTRUMENT_RANGES[pattern.instrument]);
    this.updateMelodicPattern(pattern.id, () => next);
    const moved = next.notes.find(note => note.id === noteId);
    if (deltaPitch !== 0 && moved) {
      void this.previewNote(moved.pitch);
    }
  }

  resizeNote(noteId: string, deltaSteps: number): void {
    this.updateMelodicPattern(this.editedMelodicPattern().id, pattern => resizeNote(pattern, noteId, deltaSteps));
  }

  setNoteVelocity(noteId: string, velocity: number): void {
    this.updateMelodicPattern(this.editedMelodicPattern().id, pattern => setNoteVelocity(pattern, noteId, velocity));
  }

  removeNote(noteId: string): void {
    this.updateMelodicPattern(this.editedMelodicPattern().id, pattern => removeNote(pattern, noteId));
  }

  // ——— Plusieurs notes à la fois (sélection du Piano Roll) ———

  /** Presse-papiers du Piano Roll, partagé entre les parties (copier la guitare vers les cordes). */
  readonly noteClipboard = signal<NoteClipboard | null>(null);

  /** Déplace et transpose la sélection du pattern affiché, dans la tessiture de son instrument. */
  moveNotes(ids: ReadonlySet<string>, deltaSteps: number, deltaPitch: number): void {
    const pattern = this.editedMelodicPattern();
    this.updateMelodicPattern(pattern.id, () => moveNotes(pattern, ids, deltaSteps, deltaPitch, INSTRUMENT_RANGES[pattern.instrument]));
  }

  resizeNotes(ids: ReadonlySet<string>, deltaSteps: number): void {
    this.updateMelodicPattern(this.editedMelodicPattern().id, pattern => resizeNotes(pattern, ids, deltaSteps));
  }

  setNotesVelocity(ids: ReadonlySet<string>, velocity: number): void {
    this.updateMelodicPattern(this.editedMelodicPattern().id, pattern => setNotesVelocity(pattern, ids, velocity));
  }

  shiftNotesVelocity(ids: ReadonlySet<string>, delta: number): void {
    this.updateMelodicPattern(this.editedMelodicPattern().id, pattern => shiftNotesVelocity(pattern, ids, delta));
  }

  removeNotes(ids: ReadonlySet<string>): void {
    this.updateMelodicPattern(this.editedMelodicPattern().id, pattern => removeNotes(pattern, ids));
  }

  /** Copie la sélection ; renvoie le nombre de notes copiées. */
  copyNotes(ids: ReadonlySet<string>): number {
    const clipboard = copyNotes(this.editedMelodicPattern(), ids);
    if (clipboard) {
      this.noteClipboard.set(clipboard);
    }
    return clipboard?.notes.length ?? 0;
  }

  /** Colle le presse-papiers dans le pattern affiché à partir du pas `atStep`. */
  pasteNotes(atStep: number, clipboard: NoteClipboard | null = this.noteClipboard()): PasteResult | null {
    if (!clipboard) {
      return null;
    }
    const pattern = this.editedMelodicPattern();
    const result = pasteNotes(pattern, clipboard, atStep, INSTRUMENT_RANGES[pattern.instrument]);
    this.updateMelodicPattern(pattern.id, () => result.pattern);
    return result;
  }

  /** Fait entendre une note avec l'instrument et les réglages du pattern affiché. */
  async previewNote(pitch: number): Promise<void> {
    const pattern = this.editedMelodicPattern();
    try {
      const { context, master } = await this.engine.start();
      playInstrumentNote(context, master, pattern.instrument, pitch, context.currentTime + PREVIEW_DELAY_SECONDS, NOTE_PREVIEW_SECONDS, 0.8, pattern.params);
    } catch (error) {
      console.error('[studio] préécoute impossible', error);
      this.engineError.set("Le moteur audio n'a pas pu démarrer dans ce navigateur.");
    }
  }

  /**
   * Écoute en boucle du pattern affiché, seul sur sa piste (la batterie l'accompagne).
   * Un second appel arrête l'écoute.
   */
  async toggleAudition(): Promise<void> {
    if (this.micState() !== 'idle' || this.noteRecordingActive()) {
      return;
    }
    const id = this.editedMelodicPattern().id;
    if (this.auditionPatternId() === id && this.playing()) {
      this.stopPlayback();
      return;
    }
    this.haltTransport();
    this.auditionPatternId.set(id);
    this.songStep.set(0);
    this.transportState.set('stopped');
    const started = await this.startPlayback();
    if (!started) {
      this.auditionPatternId.set(null);
    }
  }

  private insertMelodicPattern(pattern: MelodicPattern): string | null {
    // Batterie et instruments partagent la limite de patterns du format de sauvegarde.
    if (this.patterns().length + this.melodicPatterns().length >= MAX_PATTERNS) {
      return null;
    }
    this.melodicPatterns.update(patterns => [...patterns, pattern]);
    this.editedMelodicPatternId.set(pattern.id);
    return pattern.id;
  }

  private updateMelodicPattern(id: string, change: (pattern: MelodicPattern) => MelodicPattern): void {
    this.melodicPatterns.update(patterns => patterns.map(entry => (entry.id === id ? change(entry) : entry)));
  }

  /** Notes à déclencher à un pas : pattern écouté seul, ou clips des pistes Mélodie et Basse. */
  private notesAt(songStep: number): ScheduledNote[] {
    const recording = this.recording();
    if (recording) {
      const { take, track, anchor } = recording;
      return [
        ...notesAtSongStep(this.instrumentClips(), this.melodicPatterns().filter(pattern => pattern.id !== take.original.id), songStep),
        ...auditionNotesAt(take.draft, track, songStep - anchor),
      ];
    }
    const auditionId = this.auditionPatternId();
    const audition = auditionId ? this.melodicPatterns().find(entry => entry.id === auditionId) : undefined;
    if (audition) {
      return auditionNotesAt(audition, this.instrumentTarget(audition.instrument), songStep);
    }
    return notesAtSongStep(this.instrumentClips(), this.melodicPatterns(), songStep);
  }

  async startNoteTake(zone: LoopRange, loop: boolean, grid: QuantizeGrid, mode: TakeMode): Promise<void> {
    if (this.noteRecordingActive() || this.micState() !== 'idle') return;
    const pattern = this.editedMelodicPattern();
    if (zone.startStep % STEPS_PER_BAR !== 0 || zone.endStep % STEPS_PER_BAR !== 0 ||
        zone.startStep < 0 || zone.endStep > patternSteps(pattern) || zone.startStep >= zone.endStep) return;

    this.stopPlayback();
    this.noteRecordingActive.set(true);
    this.noteTakeMessage.set(null);
    this.noteTakeError.set(null);
    const request = ++this.noteRecordingRequest;
    try {
      const { context, master } = await this.engine.start();
      if (request !== this.noteRecordingRequest) return;
      let track = this.instrumentTarget(pattern.instrument);
      let clip = this.instrumentClips()[track]?.find(entry => entry.patternId === pattern.id);
      if (!clip) {
        for (const candidate of this.instrumentTracks()) {
          clip = this.instrumentClips()[candidate.id]?.find(entry => entry.patternId === pattern.id);
          if (!clip) continue;
          track = candidate.id;
          break;
        }
      }
      const anchor = (clip?.startBar ?? 0) * STEPS_PER_BAR;
      const fromSongStep = anchor + zone.startStep;
      const endSongStep = anchor + zone.endStep;
      const bpm = this.bpm();
      const stepSeconds = stepDurationSeconds(bpm);
      this.transport ??= this.createTransport(context, master);
      const startedAt = this.transport.play({
        clips: this.trackClips(),
        mixer: this.mixer(),
        masterVolume: this.masterVolume(),
        fromSongStep,
        loop: loop ? { startStep: fromSongStep, endStep: endSongStep } : null,
        endSongStep,
        countIn: true,
      }, bpm);
      const take = new NoteTake(pattern, zone, startedAt, stepSeconds, loop, grid, mode);
      this.recording.set({ take, anchor, track });
      this.noteTakeDraft.set(take.draft.notes);
      this.noteCountIn.set(4);
      this.engineError.set(null);
      this.songStep.set(fromSongStep);
      this.transportState.set('playing');
      this.followPlayhead();
    } catch {
      if (request !== this.noteRecordingRequest) return;
      this.stopNoteTake(false);
      this.noteTakeError.set('Le moteur audio n’a pas pu démarrer. Réessayez.');
    }
  }

  captureNote(event: LiveNoteEvent): void {
    const take = this.recording()?.take;
    if (!take) return;
    take.receive(event);
    this.updateNoteTakePreview(take, this.engine.currentTime());
    this.noteTakeError.set(take.error);
  }

  private updateNoteTakePreview(take: NoteTake, now: number): void {
    this.noteTakeDraft.set(take.draft.notes);
    const held = take.heldNotesAt(now);
    if (held.length > 0 || this.noteTakeHeld().length > 0) this.noteTakeHeld.set(held);
  }

  stopNoteTake(keep = true): void {
    if (!this.noteRecordingActive()) return;
    const take = this.recording()?.take;
    this.noteRecordingRequest++;
    this.recording.set(null);
    this.noteCountIn.set(null);
    this.noteTakePass.set(1);
    this.noteTakeDraft.set(null);
    this.noteTakeHeld.set([]);
    this.noteRecordingActive.set(false);
    this.stopPlayback();
    if (!keep || !take) return;
    const now = this.engine.currentTime();
    take.advance(now);
    take.finish(now);
    this.noteTakeError.set(take.error);
    const current = this.melodicPatterns().find(pattern => pattern.id === take.original.id);
    if (!take.raw.length) {
      this.noteTakeMessage.set('Aucune note enregistrée.');
    } else if (current === take.original) {
      this.saveNoteEdit(current, take.draft.notes);
      this.lastNoteTake.set({ take, notes: take.draft.notes });
      this.noteTakeMessage.set(take.raw.length === 1 ? '1 note enregistrée.' : `${take.raw.length} notes enregistrées.`);
    } else {
      this.noteTakeError.set('La partie a changé pendant la prise. Relancez l’enregistrement.');
    }
  }

  quantizeLastNoteTake(grid: QuantizeGrid): void {
    const last = this.lastNoteTake();
    const current = this.editedMelodicPattern();
    if (!last || last.notes !== current.notes || this.noteRecordingActive()) return;
    const { pattern, error } = applyRecordedNotes(last.take.base, last.take.raw, grid, last.take.zone);
    if (error) {
      this.noteTakeError.set(`Quantification impossible. ${error}`);
      return;
    }
    this.noteTakeError.set(null);
    this.noteTakeMessage.set(grid ? 'Début des notes calé sur la grille.' : 'Rythme joué rétabli.');
    if (pattern.notes.every((note, i) => note.id === current.notes[i]?.id &&
        note.startStep === current.notes[i].startStep && note.durationSteps === current.notes[i].durationSteps)) return;
    this.saveNoteEdit(current, pattern.notes);
    this.lastNoteTake.set({ ...last, notes: pattern.notes });
  }

  private saveNoteEdit(pattern: MelodicPattern, notes: readonly MidiNote[]): void {
    this.history.record({ patternId: pattern.id, notes: pattern.notes, replaced: notes });
    this.updateMelodicPattern(pattern.id, entry => ({ ...entry, notes }));
    this.historyVersion.update(version => version + 1);
  }

  /** Lecture / pause : la pause garde la position, la lecture reprend au même pas. */
  async togglePlayback(): Promise<void> {
    if (this.noteRecordingActive()) {
      this.stopNoteTake();
      return;
    }
    if (this.playing()) {
      this.pausePlayback();
      return;
    }
    await this.startPlayback();
  }

  pausePlayback(): void {
    if (this.noteRecordingActive()) {
      this.stopNoteTake();
      return;
    }
    if (!this.playing()) {
      return;
    }
    this.haltTransport();
    this.transportState.set('paused');
  }

  /**
   * Place la tête de lecture sur un pas absolu. En lecture, la lecture repart de là ;
   * à l'arrêt, la position est gardée pour le prochain ▶. Sans effet pendant une prise.
   */
  async seek(songStep: number): Promise<void> {
    if (this.micState() !== 'idle' || this.noteRecordingActive()) {
      return;
    }
    const step = clampSongStep(songStep, this.navigationEndStep());
    const wasPlaying = this.playing();
    this.haltTransport();
    this.songStep.set(step);
    this.transportState.set('paused');
    if (wasPlaying) {
      await this.startPlayback();
    }
  }

  /** Active ou règle la boucle ; une lecture en cours repart pour l'appliquer aussitôt. */
  async setLoop(change: { enabled?: boolean; bars?: LoopBars }): Promise<void> {
    if (change.bars) {
      this.loopBars.set(change.bars);
    }
    if (change.enabled !== undefined) {
      this.loopEnabled.set(change.enabled);
    }
    if (this.playing()) {
      await this.seek(this.songStep());
    }
  }

  // ——— Arrangement (M5) : chaque modification est annulable ———

  moveDrumClip(id: string, deltaBars: number): void {
    this.changeArrangement(() => this.drumClips.update(clips => moveDrumClip(clips, id, deltaBars)));
  }

  resizeDrumClip(id: string, deltaBars: number): void {
    this.changeArrangement(() => this.drumClips.update(clips => resizeDrumClip(clips, id, deltaBars)));
  }

  /** Renvoie l'identifiant de la copie, ou `null` si la limite est atteinte. */
  duplicateDrumClip(id: string): string | null {
    const newId = createDrumClipId();
    const next = duplicateDrumClip(this.drumClips(), id, newId);
    if (!next) {
      return null;
    }
    this.changeArrangement(() => this.drumClips.set(next));
    return newId;
  }

  /** Ajoute un clip de batterie à la mesure de la tête de lecture ; renvoie son identifiant. */
  addDrumClipAtPlayhead(): string | null {
    const newId = createDrumClipId();
    const next = addDrumClip(this.drumClips(), Math.floor(this.songStep() / STEPS_PER_BAR), newId, this.editedPattern().id);
    if (!next) {
      return null;
    }
    this.changeArrangement(() => this.drumClips.set(next));
    return newId;
  }

  /** Change le pattern joué par un clip (annulable). */
  setDrumClipPattern(id: string, patternId: string): void {
    if (this.patterns().some(entry => entry.id === patternId)) {
      this.changeArrangement(() => this.drumClips.update(clips => setDrumClipPattern(clips, id, patternId)));
    }
  }

  removeDrumClip(id: string): void {
    this.changeArrangement(() => this.drumClips.update(clips => removeDrumClip(clips, id)));
  }

  /** Ajoute un clip sur la piste `track` à la mesure de la tête de lecture, jouant `patternId`. */
  addInstrumentClipAtPlayhead(track: InstrumentTrackId, patternId: string): string | null {
    if (!this.instrumentTracks().some(entry => entry.id === track) || !this.melodicPatterns().some(entry => entry.id === patternId)) {
      return null;
    }
    const newId = `clip-${crypto.randomUUID()}`;
    const next = addDrumClip(this.instrumentClips()[track] ?? [], Math.floor(this.songStep() / STEPS_PER_BAR), newId, patternId);
    if (!next) {
      return null;
    }
    this.changeArrangement(() => this.setInstrumentClips(track, next));
    return newId;
  }

  moveInstrumentClip(track: InstrumentTrackId, id: string, deltaBars: number): void {
    this.changeArrangement(() => this.setInstrumentClips(track, moveDrumClip(this.instrumentClips()[track] ?? [], id, deltaBars)));
  }

  resizeInstrumentClip(track: InstrumentTrackId, id: string, deltaBars: number): void {
    this.changeArrangement(() => this.setInstrumentClips(track, resizeDrumClip(this.instrumentClips()[track] ?? [], id, deltaBars)));
  }

  duplicateInstrumentClip(track: InstrumentTrackId, id: string): string | null {
    const newId = `clip-${crypto.randomUUID()}`;
    const next = duplicateDrumClip(this.instrumentClips()[track] ?? [], id, newId);
    if (!next) {
      return null;
    }
    this.changeArrangement(() => this.setInstrumentClips(track, next));
    return newId;
  }

  setInstrumentClipPattern(track: InstrumentTrackId, id: string, patternId: string): void {
    if (this.melodicPatterns().some(entry => entry.id === patternId)) {
      this.changeArrangement(() => this.setInstrumentClips(track, setDrumClipPattern(this.instrumentClips()[track] ?? [], id, patternId)));
    }
  }

  removeInstrumentClip(track: InstrumentTrackId, id: string): void {
    this.changeArrangement(() => this.setInstrumentClips(track, removeDrumClip(this.instrumentClips()[track] ?? [], id)));
  }

  private setInstrumentClips(track: InstrumentTrackId, clips: readonly DrumClip[]): void {
    if (this.instrumentTracks().some(entry => entry.id === track)) this.instrumentClips.update(current => ({ ...current, [track]: clips }));
  }

  /** Déplace l'instrumentale par pas d'un temps ; elle ne commence jamais avant le morceau. */
  moveInstrumental(deltaBeats: number): void {
    const maxBeat = MAX_SONG_BARS * (STEPS_PER_BAR / STEPS_PER_BEAT);
    const next = Math.min(maxBeat, Math.max(0, Math.round(this.instrumentalStartBeat() + deltaBeats)));
    if (next !== this.instrumentalStartBeat()) {
      this.changeArrangement(() => this.instrumentalStartBeat.set(next));
    }
  }

  /** Déplace une prise d'un nombre de temps (au tempo courant). */
  moveTake(id: string, deltaBeats: number): void {
    this.changeArrangement(() => this.applyTakeShift(id, (deltaBeats * 60) / this.bpm(), false));
  }

  undo(): void {
    const entry = this.history.nextUndo;
    if (!entry || this.noteRecordingActive()) return;
    const previous = this.history.undo(this.snapshotFor(entry));
    if (previous) this.restoreSnapshot(previous);
  }

  redo(): void {
    const entry = this.history.nextRedo;
    if (!entry || this.noteRecordingActive()) return;
    const next = this.history.redo(this.snapshotFor(entry));
    if (next) this.restoreSnapshot(next);
  }

  private snapshotFor(entry: StudioSnapshot): StudioSnapshot {
    if (!('patternId' in entry)) return this.arrangementSnapshot();
    return { patternId: entry.patternId, notes: entry.replaced, replaced: entry.notes };
  }

  private restoreSnapshot(entry: StudioSnapshot): void {
    if (!('patternId' in entry)) {
      this.restoreArrangement(entry);
      return;
    }
    this.updateMelodicPattern(entry.patternId, pattern => {
      if (pattern.notes === entry.replaced) return { ...pattern, notes: entry.notes };
      // N'annule que la prise, même si d'autres notes ont été retouchées depuis.
      const before = new Map(entry.notes.map(note => [note.id, note]));
      const after = new Map(entry.replaced.map(note => [note.id, note]));
      let restored: MelodicPattern = { ...pattern, notes: pattern.notes.filter(note => !after.has(note.id) || before.get(note.id) === after.get(note.id)) };
      const range = INSTRUMENT_RANGES[pattern.instrument];
      for (const note of entry.notes) {
        if (after.get(note.id) === note || note.pitch < range.low || note.pitch > range.high) continue;
        const result = addNote(restored, note, note.id);
        if ('pattern' in result) restored = result.pattern;
      }
      return restored;
    });
    this.noteTakeMessage.set(null);
    this.noteTakeError.set(null);
    this.historyVersion.update(version => version + 1);
  }

  /** Remplace l'arrangement (ouverture d'un projet) et vide l'historique. */
  loadArrangement(drumClips: readonly DrumClip[], instrumentalStartBeat: number, instrumentClips: InstrumentClips = EMPTY_INSTRUMENT_CLIPS): void {
    this.drumClips.set(drumClips);
    this.instrumentClips.set(instrumentClips);
    this.instrumentalStartBeat.set(instrumentalStartBeat);
    this.history.clear();
    this.historyVersion.update(version => version + 1);
  }

  private arrangementSnapshot(): ArrangementSnapshot {
    return {
      drumClips: this.drumClips(),
      instrumentClips: this.instrumentClips(),
      instrumentalStartBeat: this.instrumentalStartBeat(),
      takeStarts: Object.fromEntries(this.takes().map(take => [take.id, take.startSeconds])),
    };
  }

  /** Mémorise l'état avant `change`, l'applique, puis relance la lecture pour l'entendre aussitôt. */
  private changeArrangement(change: () => void): void {
    const before = this.arrangementSnapshot();
    change();
    if (JSON.stringify(before) === JSON.stringify(this.arrangementSnapshot())) {
      return; // rien n'a bougé (borne atteinte) : pas d'entrée d'historique
    }
    this.history.record(before);
    this.historyVersion.update(version => version + 1);
    this.restartIfPlaying();
  }

  private restoreArrangement(snapshot: ArrangementSnapshot): void {
    this.drumClips.set(snapshot.drumClips);
    // Une piste supprimée depuis n'est pas recréée par l'historique des clips.
    this.instrumentClips.set({ ...EMPTY_INSTRUMENT_CLIPS, ...Object.fromEntries(this.instrumentTracks().map(track => [track.id, snapshot.instrumentClips[track.id] ?? []])) });
    this.instrumentalStartBeat.set(snapshot.instrumentalStartBeat);
    // Une prise supprimée depuis n'est pas recréée : seules les positions sont restaurées.
    this.takes.update(takes =>
      takes.map(take => (snapshot.takeStarts[take.id] === undefined ? take : { ...take, startSeconds: snapshot.takeStarts[take.id] })),
    );
    this.historyVersion.update(version => version + 1);
    this.restartIfPlaying();
  }

  private restartIfPlaying(): void {
    if (this.playing()) {
      void this.seek(this.songStep());
    }
  }

  /** Arrête et revient au début du morceau. */
  stopPlayback(): void {
    if (this.noteRecordingActive()) {
      this.stopNoteTake();
      return;
    }
    this.haltTransport();
    this.auditionPatternId.set(null);
    this.transportState.set('stopped');
    this.songStep.set(0);
  }

  /** Modifie les réglages d'une piste ; les valeurs hors bornes sont ramenées dans les bornes. */
  setTrack(track: TrackId, change: Partial<TrackMix>): void {
    this.mixer.update(mixer => updateTrack(mixer, track, change));
  }

  addVocalTrack(): VocalTrackId | null {
    if (this.micState() !== 'idle' || !this.canAddTrack() || this.vocalTracks().length >= MAX_VOCAL_TRACKS) return null;
    if (this.playing()) this.pausePlayback();
    const id: VocalTrackId = `voice-${crypto.randomUUID()}`;
    const names = new Set(this.vocalTracks().map(track => track.name));
    let number = this.vocalTracks().length + 1;
    while (names.has(`Voix ${number}`)) number++;
    this.setTrack(id, {});
    this.vocalTracks.update(tracks => [...tracks, { ...DEFAULT_VOCAL_TRACK, id, name: `Voix ${number}` }]);
    this.armVocalTrack(id);
    return id;
  }

  armVocalTrack(id: VocalTrackId): void {
    if (this.micState() === 'idle' && this.vocalTracks().some(track => track.id === id)) {
      this.armedVocalTrackId.set(id);
    }
  }

  renameVocalTrack(id: VocalTrackId, name: string): boolean {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > VOCAL_TRACK_NAME_MAX_LENGTH || !this.vocalTracks().some(track => track.id === id)) return false;
    this.vocalTracks.update(tracks => tracks.map(track => track.id === id ? { ...track, name: trimmed } : track));
    return true;
  }

  removeVocalTrack(id: VocalTrackId): boolean {
    const tracks = this.vocalTracks();
    if (this.micState() !== 'idle' || tracks.length <= 1 || !tracks.some(track => track.id === id)) return false;
    if (this.playing()) this.pausePlayback();
    for (const take of this.takes().filter(take => (take.trackId ?? 'voice') === id)) {
      URL.revokeObjectURL(take.url);
      this.forgetCorrection(take.id);
    }
    this.takes.update(takes => takes.filter(take => (take.trackId ?? 'voice') !== id));
    const remaining = tracks.filter(track => track.id !== id);
    this.vocalTracks.set(remaining);
    this.mixer.update(({ [id]: _removed, ...next }) => next as MixerState);
    if (this.armedVocalTrackId() === id) this.armedVocalTrackId.set(remaining[0].id);
    return true;
  }

  activeTakeFor(id: VocalTrackId): VocalTake | null {
    const takeId = this.vocalTracks().find(track => track.id === id)?.activeTakeId;
    return this.takes().find(take => take.id === takeId && (take.trackId ?? 'voice') === id) ?? null;
  }

  setVoiceCorrection(settings: VoiceCorrectionState, id = this.armedVocalTrack().id): void {
    this.vocalTracks.update(tracks => tracks.map(track => track.id === id ? { ...track, settings } : track));
  }

  correctionFor(id: VocalTrackId): CorrectedTake | null {
    const take = this.activeTakeFor(id);
    return take ? this.correctedTakes()[take.id] ?? null : null;
  }

  setCorrectedTake(take: CorrectedTake): void {
    this.correctedTakes.update(takes => ({ ...takes, [take.takeId]: take }));
  }

  setUseCorrectedTake(enabled: boolean, id = this.armedVocalTrack().id): void {
    const take = this.activeTakeFor(id);
    if (!take) return;
    if (this.playing() && this.micState() === 'idle') this.pausePlayback();
    this.enabledCorrections.update(values => ({ ...values, [take.id]: enabled }));
  }

  private forgetCorrection(id: string): void {
    this.correctedTakes.update(({ [id]: _removed, ...remaining }) => remaining);
    this.enabledCorrections.update(({ [id]: _removed, ...remaining }) => remaining);
  }

  setMasterVolume(volume: number): void {
    this.masterVolume.set(clampMasterVolume(volume));
  }

  /** Crêtes actuelles des pistes et du Master pour les vumètres, ou `null` hors lecture. */
  readLevels(): MixLevels | null {
    return this.playing() ? (this.transport?.readLevels() ?? null) : null;
  }

  /** Décode un MP3/WAV local et l'installe sur la piste instrumentale. Renvoie `true` si le fichier est utilisable. */
  async importInstrumental(file: File): Promise<boolean> {
    const validationError = validateAudioFile(file);
    this.importError.set(validationError);
    if (validationError) {
      return false;
    }
    this.importing.set(true);
    try {
      const buffer = await this.engine.decode(await file.arrayBuffer());
      this.setInstrumental({ name: file.name, buffer, fileId: null });
      console.log('[studio] instrumentale chargée', { durationSeconds: buffer.duration });
      return true;
    } catch (error) {
      console.error('[studio] décodage impossible', error);
      this.importError.set('Fichier illisible ou corrompu : le navigateur ne parvient pas à le décoder.');
      return false;
    } finally {
      this.importing.set(false);
    }
  }

  /** Remplace ou retire l'instrumentale ; la lecture en cours est arrêtée pour ne pas jouer l'ancien fichier. */
  setInstrumental(instrumental: LoadedAudio | null): void {
    if (this.transportState() !== 'stopped') {
      this.stopPlayback();
    }
    this.instrumental.set(instrumental);
  }

  /** Associe l'instrumentale courante au fichier envoyé, si c'est toujours le même buffer. */
  markInstrumentalUploaded(buffer: AudioBuffer, fileId: string): void {
    const current = this.instrumental();
    if (current?.buffer === buffer) {
      this.instrumental.set({ ...current, fileId });
    }
  }

  /**
   * Ouvre le micro, lance la prod à la position courante (début, ou position de pause),
   * puis enregistre la voix sur la même horloge.
   */
  async startRecording(): Promise<void> {
    if (this.micState() !== 'idle' || this.noteRecordingActive()) {
      return;
    }
    if (!this.canRecordTake()) {
      this.micError.set(`${MAX_TAKES} prises maximum : supprimez une prise pour en enregistrer une nouvelle.`);
      return;
    }
    this.pausePlayback();
    this.auditionPatternId.set(null);
    this.micError.set(null);
    this.micState.set('opening');
    try {
      await this.recorder.open(this.selectedInputId());
      // Les noms des entrées ne sont connus qu'une fois le micro autorisé.
      void this.refreshInputDevices();
    } catch (error) {
      console.error('[studio] micro indisponible', error);
      this.micError.set(error instanceof Error && !(error instanceof DOMException) ? error.message : describeMicrophoneError(error));
      this.micState.set('idle');
      return;
    }
    // La prise en cours d'enregistrement ne doit pas être rejouée sous elle-même.
    const started = await this.startPlayback(this.armedVocalTrack().id);
    if (!started) {
      this.recorder.release();
      this.micState.set('idle');
      return;
    }
    this.recorderStartedAt = null;
    this.recorder.record(() => {
      this.recorderStartedAt = this.transport ? this.engine.currentTime() : null;
    });
    this.micState.set('recording');
    void this.startLevelMeter();
  }

  async stopRecording(): Promise<void> {
    if (this.micState() !== 'recording') {
      return;
    }
    const songStart = this.transport?.startTime ?? null;
    this.micState.set('saving');
    this.stopLevelMeter();
    this.stopPlayback();
    try {
      const recorded = await this.recorder.stop();
      const buffer = await this.engine.decode(await recorded.blob.arrayBuffer());
      const latencySeconds = this.engine.outputLatencySeconds() + recorded.inputLatencySeconds;
      const startSeconds =
        songStart !== null && this.recorderStartedAt !== null
          ? takeStartSeconds(this.recorderStartedAt, songStart, latencySeconds)
          : 0;
      const take: VocalTake = {
        id: `take-${crypto.randomUUID()}`,
        trackId: this.armedVocalTrack().id,
        name: `Prise ${++this.takeCounter}`,
        blob: recorded.blob,
        fileId: null,
        buffer,
        url: URL.createObjectURL(recorded.blob),
        mimeType: recorded.mimeType,
        startSeconds,
        latencyMs: Math.round(latencySeconds * 1000),
      };
      this.takes.update(takes => [...takes, take]);
      // La nouvelle prise devient active ; l'ancienne correction ne la concerne pas.
      this.setActiveTake(take.id, take.trackId!);
      this.lastRecordedTake.set(take);
      console.log('[studio] prise enregistrée', { durationSeconds: buffer.duration, startSeconds });
    } catch (error) {
      console.error('[studio] échec de la prise', error);
      this.micError.set(error instanceof Error ? error.message : "La prise n'a pas pu être enregistrée.");
    } finally {
      this.recorder.release();
      this.micState.set('idle');
    }
  }

  /** Dernière prise enregistrée dans cet onglet (le projet l'envoie au serveur). */
  readonly lastRecordedTake = signal<VocalTake | null>(null);

  /** Choisit la prise jouée sur la piste Voix. */
  selectTake(id: string): void {
    const take = this.takes().find(candidate => candidate.id === id);
    const trackId = take?.trackId ?? 'voice';
    if (take && this.micState() === 'idle' && this.activeTakeFor(trackId)?.id !== id) {
      if (this.transportState() !== 'stopped') {
        this.stopPlayback();
      }
      this.setActiveTake(id, trackId);
    }
  }

  /** Renomme une prise ; renvoie `false` si le nom est vide ou trop long. */
  renameTake(id: string, name: string): boolean {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > TAKE_NAME_MAX_LENGTH) {
      return false;
    }
    this.takes.update(takes => takes.map(take => (take.id === id ? { ...take, name: trimmed } : take)));
    return true;
  }

  /** Supprime une prise de la session ; la précédente (ou la suivante) devient active. */
  removeTake(id: string): void {
    const takes = this.takes();
    const index = takes.findIndex(take => take.id === id);
    if (index < 0 || this.micState() !== 'idle') {
      return;
    }
    if (this.transportState() !== 'stopped') {
      this.stopPlayback();
    }
    URL.revokeObjectURL(takes[index].url);
    const trackId = takes[index].trackId ?? 'voice';
    const wasActive = this.activeTakeFor(trackId)?.id === id;
    const previous = takes.slice(0, index).reverse().find(take => (take.trackId ?? 'voice') === trackId);
    const remaining = takes.filter(take => take.id !== id);
    this.takes.set(remaining);
    this.forgetCorrection(id);
    if (wasActive) {
      this.setActiveTake(previous?.id ?? remaining.find(take => (take.trackId ?? 'voice') === trackId)?.id ?? null, trackId);
    }
  }

  /**
   * Décale une prise dans le morceau (correction manuelle de latence), dans la limite
   * d'une seconde autour de la position estimée à l'enregistrement. Renvoie la nouvelle position.
   * Annulable comme les autres modifications de l'arrangement.
   */
  shiftTake(id: string, deltaSeconds: number): number | null {
    if (!this.takes().some(take => take.id === id) || !Number.isFinite(deltaSeconds)) {
      return null;
    }
    this.changeArrangement(() => this.applyTakeShift(id, deltaSeconds, true));
    return this.takes().find(take => take.id === id)!.startSeconds;
  }

  /**
   * Décale une prise de `deltaSeconds`. `bounded` : correction de latence, limitée à
   * une seconde autour de la position enregistrée ; sinon déplacement dans le morceau.
   */
  private applyTakeShift(id: string, deltaSeconds: number, bounded: boolean): void {
    this.takes.update(takes =>
      takes.map(take => {
        if (take.id !== id) {
          return take;
        }
        const origin = take.recordedStartSeconds ?? take.startSeconds;
        const shifted = Math.round((take.startSeconds + deltaSeconds) * 1000) / 1000;
        const startSeconds = bounded
          ? Math.min(origin + MAX_TAKE_SHIFT_SECONDS, Math.max(origin - MAX_TAKE_SHIFT_SECONDS, shifted))
          : Math.max(-take.buffer.duration + 0.01, shifted);
        return { ...take, startSeconds, recordedStartSeconds: bounded ? origin : startSeconds };
      }),
    );
  }


  /** Associe une prise au fichier envoyé dans la bibliothèque. */
  markTakeUploaded(id: string, fileId: string): void {
    this.takes.update(takes => takes.map(take => (take.id === id ? { ...take, fileId } : take)));
  }

  /**
   * Ajoute une prise récupérée depuis le serveur à l'ouverture d'un projet,
   * en respectant l'ordre enregistré (`order` : identifiants des prises du projet).
   */
  restoreTake(take: VocalTake, order: readonly string[]): void {
    const rank = (candidate: VocalTake) => {
      const position = order.indexOf(candidate.id);
      return position < 0 ? Number.MAX_SAFE_INTEGER : position;
    };
    this.takes.update(takes => [...takes.filter(existing => existing.id !== take.id), take].sort((a, b) => rank(a) - rank(b)));
    // Les nouvelles prises continuent la numérotation (« Prise 4 » après trois prises).
    this.takeCounter = Math.max(this.takeCounter, order.length);
  }

  /** Vide la piste Voix (ouverture d'un autre projet). */
  clearTakes(activeTakeId: string | null = null): void {
    this.takes().forEach(take => URL.revokeObjectURL(take.url));
    this.takes.set([]);
    this.takeCounter = 0;
    this.correctedTakes.set({});
    this.enabledCorrections.set({});
    this.setActiveTake(activeTakeId, this.armedVocalTrack().id);
  }

  /** Liste les entrées audio ; les noms n'apparaissent qu'après l'autorisation du micro. */
  async refreshInputDevices(): Promise<void> {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    try {
      const devices = toInputDevices(await navigator.mediaDevices.enumerateDevices());
      this.inputDevices.set(devices);
      const selected = this.selectedInputId();
      if (selected && !devices.some(device => device.deviceId === selected)) {
        // Micro débranché : retour à l'entrée par défaut, signalé à l'utilisateur.
        this.selectedInputId.set(null);
        this.micError.set('Le micro choisi n’est plus disponible : l’entrée par défaut sera utilisée.');
      }
    } catch (error) {
      console.error('[studio] liste des micros indisponible', error);
    }
  }

  private setActiveTake(id: string | null, trackId: VocalTrackId): void {
    this.vocalTracks.update(tracks => tracks.map(track => track.id === trackId ? { ...track, activeTakeId: id } : track));
  }

  /** Indicateur de niveau : analyse du flux micro, jamais reliée aux haut-parleurs (pas de larsen). */
  private async startLevelMeter(): Promise<void> {
    const stream = this.recorder.inputStream;
    if (!stream) {
      return;
    }
    try {
      const { context } = await this.engine.start();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      this.levelSource = context.createMediaStreamSource(stream);
      this.levelSource.connect(analyser);
      const frame = new Float32Array(analyser.fftSize);
      this.levelTimer = setInterval(() => {
        analyser.getFloatTimeDomainData(frame);
        const peak = peakLevel([frame]);
        const now = Date.now();
        if (peak >= CLIPPING_PEAK) {
          this.lastClipAt = now;
        }
        this.inputLevel.set({ rms: rmsLevel(frame), peak, clipping: now - this.lastClipAt < 1000 });
      }, LEVEL_UPDATE_MS);
    } catch (error) {
      // L'indicateur est un confort : son échec n'interrompt pas l'enregistrement.
      console.error('[studio] indicateur de niveau indisponible', error);
    }
  }

  private stopLevelMeter(): void {
    if (this.levelTimer !== null) {
      clearInterval(this.levelTimer);
      this.levelTimer = null;
    }
    this.levelSource?.disconnect();
    this.levelSource = null;
    this.lastClipAt = 0;
    this.inputLevel.set(SILENT_LEVEL);
  }

  /** Pistes qui contiennent du son (#80) : il en faut au moins une pour publier. */
  readonly tracksWithContent = computed(() =>
    tracksWithContent({
      drumClips: this.drumClips(),
      drumPatterns: this.patterns(),
      instrumentClips: this.instrumentClips(),
      melodicPatterns: this.melodicPatterns(),
      hasInstrumental: this.instrumental() !== null,
      hasTake: this.vocalTracks().some(track => this.activeTakeFor(track.id) !== null),
    }),
  );

  /** Durée du morceau à exporter : tous les clips placés, durée réelle des fichiers et traîne des effets. */
  readonly exportPlan = computed(() => {
    const mixer = this.mixer();
    return exportLength({
      bpm: this.bpm(),
      patternEndBar: Math.max(drumClipsEndBar(this.drumClips()), instrumentClipsEndBar(this.instrumentClips())),
      audio: this.trackClips().map(({ clip }) => ({ startSeconds: clip.startSeconds, durationSeconds: clip.buffer.duration })),
      effectsActive: Object.values(mixer).some(track => !track.muted && (track.reverb.enabled || track.delay.enabled)),
    });
  });

  /**
   * Rendu hors temps réel du morceau entier, tel qu'il est écouté (pistes non muettes,
   * voix corrigée si elle est choisie, effets et Master), puis téléchargement en WAV.
   */
  async exportWav(fileTitle = 'zakat-record'): Promise<void> {
    const result = await this.renderWav();
    if (result) {
      downloadBlob(result.wav, `${safeFileName(fileTitle)}-${this.bpm()}bpm.wav`);
    }
  }

  /**
   * Rendu du mix en WAV, partagé par l'export et la publication (#80) : le fichier
   * publié est exactement celui qu'on téléchargerait. Renvoie null si rien n'est rendu ;
   * l'erreur est alors dans exportError.
   */
  async renderWav(): Promise<{ readonly wav: Blob; readonly report: ExportReport } | null> {
    if (this.exporting()) {
      return null;
    }
    const plan = this.exportPlan();
    this.exportError.set(null);
    this.exportReport.set(null);
    if (!plan.ok) {
      this.exportError.set('Rien à exporter. Placez un bloc de batterie, un bloc d’instrument, une instrumentale ou une prise dans l’arrangement.');
      return null;
    }
    this.exporting.set(true);
    // Sans suspension du rendu hors temps réel (Firefox), l'avancement reste inconnu (null).
    this.exportProgress.set(typeof OfflineAudioContext.prototype.suspend === 'function' ? 0 : null);
    const correctedVoice = this.vocalTracks().some(track => {
      const corrected = this.correctionFor(track.id);
      return corrected && this.enabledCorrections()[corrected.takeId];
    });
    const started = performance.now();
    try {
      const rendered = await renderMix(
        {
          drumsAt: step => this.drumsAt(step),
          bpm: this.bpm(),
          durationSeconds: plan.seconds,
          // L'export suit l'arrangement : l'écoute seule d'un pattern n'y figure pas.
          notesAt: step => notesAtSongStep(this.instrumentClips(), this.melodicPatterns(), step),
          clips: this.trackClips(),
          mixer: this.mixer(),
          masterVolume: this.masterVolume(),
        },
        undefined,
        fraction => this.exportProgress.set(fraction),
      );
      this.exportProgress.set(1);
      const channels = Array.from({ length: rendered.numberOfChannels }, (_, index) => rendered.getChannelData(index));
      const wav = new Blob([encodeWav(channels, rendered.sampleRate)], { type: 'audio/wav' });
      const report: ExportReport = { seconds: rendered.duration, peakDb: gainToDecibels(peakLevel(channels)), correctedVoice, truncated: plan.truncated };
      this.exportReport.set(report);
      console.log('[studio] rendu WAV', { seconds: rendered.duration, renderMs: Math.round(performance.now() - started), correctedVoice });
      return { wav, report };
    } catch (error) {
      console.error('[studio] export impossible', error);
      this.exportError.set("L'export a échoué (mémoire insuffisante ou rendu interrompu). Réessayez ou raccourcissez le morceau.");
      return null;
    } finally {
      this.exporting.set(false);
      this.exportProgress.set(null);
    }
  }

  /** Démarre la lecture à la position courante (début du morceau, ou reprise après une pause). */
  private async startPlayback(excludedVoice?: VocalTrackId): Promise<boolean> {
    try {
      const { context, master } = await this.engine.start();
      if (this.noteRecordingActive()) return false;
      this.transport ??= this.createTransport(context, master);
      // Pas de boucle pendant une prise : la voix doit suivre le morceau de façon linéaire.
      // Écoute d'un pattern du Piano Roll : boucle sur sa longueur, depuis le début.
      const audition = this.melodicPatterns().find(entry => entry.id === this.auditionPatternId());
      const loop = audition ? { startStep: 0, endStep: audition.bars * STEPS_PER_BAR } : excludedVoice ? null : this.loopRange();
      let fromSongStep = this.transportState() === 'paused' ? this.songStep() : 0;
      if (loop && (fromSongStep < loop.startStep || fromSongStep >= loop.endStep)) {
        fromSongStep = loop.startStep;
      }
      this.transport.play(
        { clips: this.trackClips(excludedVoice), mixer: this.playbackMixer(this.mixer(), excludedVoice), masterVolume: this.masterVolume(), fromSongStep, loop },
        this.bpm(),
      );
      this.engineError.set(null);
      this.songStep.set(fromSongStep);
      this.transportState.set('playing');
      this.followPlayhead();
      return true;
    } catch (error) {
      console.error('[studio] démarrage audio impossible', error);
      this.engineError.set("Le moteur audio n'a pas pu démarrer dans ce navigateur.");
      return false;
    }
  }

  private createTransport(context: AudioContext, master: AudioNode): PatternTransport {
    return new PatternTransport(
      context, master, step => this.drumsAt(step), () => this.bpm(),
      () => this.metronome(), step => this.notesAt(step),
    );
  }

  /** Clips à programmer ; le mute et le solo sont appliqués par les gains de piste. */
  private trackClips(excludedVoice?: VocalTrackId): TrackClip[] {
    const clips: TrackClip[] = [];
    const instrumental = this.instrumental();
    if (instrumental) {
      clips.push({ track: 'instrumental', clip: { buffer: instrumental.buffer, startSeconds: this.instrumentalStartSeconds(), gain: INSTRUMENTAL_GAIN } });
    }
    for (const track of this.vocalTracks()) {
      if (track.id === excludedVoice) continue;
      const take = this.activeTakeFor(track.id);
      if (!take) continue;
      const corrected = this.enabledCorrections()[take.id] ? this.correctedTakes()[take.id] : null;
      // Même position que l'original : la correction conserve la durée de la prise.
      clips.push({ track: track.id, clip: { buffer: corrected?.buffer ?? take.buffer, startSeconds: take.startSeconds, gain: TAKE_GAIN } });
    }
    return clips;
  }

  /** Un solo sur la piste armée ne doit pas masquer l’accompagnement de la prise. */
  private playbackMixer(mixer: MixerState, excludedVoice?: VocalTrackId): MixerState {
    return excludedVoice && mixer[excludedVoice].solo ? updateTrack(mixer, excludedVoice, { solo: false }) : mixer;
  }

  private haltTransport(): void {
    cancelAnimationFrame(this.animationFrame);
    this.transport?.stop();
  }

  /** Tête de lecture : le signal n'est écrit que lorsque le pas change (16 fois par mesure). */
  private followPlayhead(): void {
    const frame = () => {
      const now = this.engine.currentTime();
      const take = this.recording()?.take;
      if (take) {
        const remaining = take.startedAt - now;
        const count = remaining > 0 ? Math.min(4, Math.ceil(remaining / (take.stepSeconds * STEPS_PER_BEAT))) : null;
        this.noteCountIn.set(count);
        this.noteTakePass.set(take.passAt(now));
        take.advance(now);
        if (this.noteTakeDraft() !== take.draft.notes) this.updateNoteTakePreview(take, now);
        this.noteTakeError.set(take.error);
        if (!take.loop && now >= take.startedAt + take.passSeconds) {
          this.stopNoteTake();
          return;
        }
      }
      if (this.transport) {
        const step = this.transport.songStepAt(now);
        if (step >= 0 && step !== this.songStep()) {
          this.songStep.set(step);
          if (take) this.updateNoteTakePreview(take, now);
        }
      }
      this.animationFrame = requestAnimationFrame(frame);
    };
    cancelAnimationFrame(this.animationFrame);
    this.animationFrame = requestAnimationFrame(frame);
  }

}

/** Nom de fichier sûr à partir d'un titre de projet (lettres sans accents, chiffres, tirets). */
export function safeFileName(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'zakat-record';
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Libéré après le démarrage du téléchargement par le navigateur.
  setTimeout(() => URL.revokeObjectURL(url));
}
