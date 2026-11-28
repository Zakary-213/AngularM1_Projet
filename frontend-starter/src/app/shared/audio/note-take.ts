import {
  INSTRUMENT_RANGES, MIN_NOTE_DURATION_STEPS, MelodicPattern, MidiNote,
  addNote, createNoteId,
} from './melodic-pattern';
import { LoopRange } from './step-scheduler';

export type QuantizeGrid = 0 | 1 | 2 | 4;
export type LiveNoteEvent =
  | { type: 'on'; id: string; pitch: number; velocity: number; time: number }
  | { type: 'off'; id: string; time: number }
  | { type: 'out-of-range' };
export type TakeMode = 'add' | 'replace';
type HeldNote = Extract<LiveNoteEvent, { type: 'on' }> & { readonly noteId: string };

export function quantizeNote(note: MidiNote, grid: QuantizeGrid, zone: LoopRange): MidiNote {
  if (!grid) return note;
  const startStep = Math.min(zone.endStep - grid, Math.max(zone.startStep, Math.round(note.startStep / grid) * grid));
  return { ...note, startStep, durationSteps: Math.min(note.durationSteps, zone.endStep - startStep) };
}

function outsideZone(notes: readonly MidiNote[], { startStep, endStep }: LoopRange): MidiNote[] {
  return notes.flatMap(note => {
    const end = note.startStep + note.durationSteps;
    if (end <= startStep || note.startStep >= endStep) return [note];
    const remaining: MidiNote[] = [];
    if (startStep - note.startStep >= MIN_NOTE_DURATION_STEPS) {
      remaining.push({ ...note, durationSteps: startStep - note.startStep });
    }
    if (end - endStep >= MIN_NOTE_DURATION_STEPS) {
      remaining.push({ ...note, id: remaining.length ? createNoteId() : note.id, startStep: endStep, durationSteps: end - endStep });
    }
    return remaining;
  });
}

export function applyRecordedNotes(base: MelodicPattern, notes: readonly MidiNote[], grid: QuantizeGrid, zone: LoopRange) {
  let pattern = base;
  for (const note of notes) {
    const result = addNote(pattern, quantizeNote(note, grid, zone), note.id);
    if ('error' in result) return { pattern, error: result.error };
    pattern = result.pattern;
  }
  return { pattern, error: null };
}

/** Les dates d'entrée et le départ de la prise se lisent sur le même AudioContext. */
export class NoteTake {
  readonly base: MelodicPattern;
  readonly raw: MidiNote[] = [];
  draft: MelodicPattern;
  error: string | null = null;
  private readonly held = new Map<string, HeldNote>();

  constructor(
    readonly original: MelodicPattern,
    readonly zone: LoopRange,
    readonly startedAt: number,
    readonly stepSeconds: number,
    readonly loop: boolean,
    readonly grid: QuantizeGrid,
    mode: TakeMode,
  ) {
    this.base = mode === 'replace' ? { ...original, notes: outsideZone(original.notes, zone) } : original;
    this.draft = this.base;
  }

  get passSeconds(): number {
    return (this.zone.endStep - this.zone.startStep) * this.stepSeconds;
  }

  passAt(time: number): number {
    return Math.max(1, Math.floor((time - this.startedAt) / this.passSeconds) + 1);
  }

  /** Aperçu provisoire des touches encore enfoncées, sur la même grille que la prise. */
  heldNotesAt(time: number): MidiNote[] {
    return [...this.held.values()].map(held => quantizeNote(this.noteAtRelease(held, time), this.grid, this.zone));
  }

  receive(event: LiveNoteEvent): void {
    if (event.type === 'out-of-range') {
      this.error = 'Cette note est hors de la tessiture de l’instrument.';
      return;
    }
    if (event.type === 'off') {
      this.release(event.id, event.time);
      return;
    }
    this.advance(event.time);
    if (event.time < this.startedAt || (!this.loop && event.time >= this.startedAt + this.passSeconds)) return;
    const range = INSTRUMENT_RANGES[this.original.instrument];
    if (!Number.isInteger(event.pitch) || event.pitch < range.low || event.pitch > range.high) {
      this.error = 'Cette note est hors de la tessiture de l’instrument.';
      return;
    }
    this.held.set(event.id, { ...event, noteId: createNoteId() });
  }

  advance(time: number): void {
    for (const [id, note] of this.held) {
      const boundary = this.passStart(note.time) + this.passSeconds;
      if (time >= boundary) this.release(id, boundary);
    }
  }

  finish(time: number): void {
    for (const id of this.held.keys()) this.release(id, time);
  }

  private passStart(time: number): number {
    return this.startedAt + (this.passAt(time) - 1) * this.passSeconds;
  }

  private release(id: string, time: number): void {
    const held = this.held.get(id);
    if (!held || time < held.time) return;
    this.held.delete(id);
    const note = this.noteAtRelease(held, time);
    const { pattern, error } = applyRecordedNotes(this.draft, [note], this.grid, this.zone);
    if (error) {
      this.error = error;
      return;
    }
    this.raw.push(note);
    this.draft = pattern;
  }

  private noteAtRelease(held: HeldNote, time: number): MidiNote {
    const passStart = this.passStart(held.time);
    const start = (held.time - passStart) / this.stepSeconds;
    const startStep = Math.max(this.zone.startStep, Math.min(this.zone.endStep - MIN_NOTE_DURATION_STEPS,
      this.zone.startStep + Math.round(start / MIN_NOTE_DURATION_STEPS) * MIN_NOTE_DURATION_STEPS));
    const elapsedSteps = (time - held.time) / this.stepSeconds;
    const durationSteps = Math.max(MIN_NOTE_DURATION_STEPS, Math.min(this.zone.endStep - startStep,
      Math.round(elapsedSteps / MIN_NOTE_DURATION_STEPS) * MIN_NOTE_DURATION_STEPS));
    return { id: held.noteId, pitch: held.pitch, velocity: held.velocity, startStep, durationSteps };
  }
}
