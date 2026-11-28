import { describe, expect, it } from 'vitest';
import { MelodicPattern, createMelodicPattern } from './melodic-pattern';
import { auditionNotesAt } from './note-scheduling';
import { NoteTake, applyRecordedNotes, quantizeNote } from './note-take';

const zone = { startStep: 16, endStep: 32 };
const piano = () => createMelodicPattern('piano', 'Piano', 'piano');
const note = { id: 'original', pitch: 60, startStep: 19.375, durationSteps: 0.75, velocity: 0.7 };

function play(take: NoteTake, time: number, length: number, pitch = 60, id = 'key'): void {
  take.receive({ type: 'on', id, pitch, velocity: 0.7, time });
  take.receive({ type: 'off', id, time: time + length });
}

describe('Prise de notes du Piano Roll', () => {
  it('ignore les appuis pendant le décompte et conserve les fractions de pas et la vélocité', () => {
    const take = new NoteTake(piano(), zone, 10, 0.125, false, 0, 'add');
    play(take, 9.95, 0.1);
    play(take, 10.15625, 0.09375);
    expect(take.draft.notes).toMatchObject([{ pitch: 60, startStep: 17.25, durationSteps: 0.75, velocity: 0.7 }]);
    expect(auditionNotesAt(take.draft, 'melody', 17)[0]).toMatchObject({ offsetSteps: 0.25, durationSteps: 0.75 });
  });

  it('applique chaque grille au début de la note et peut retrouver le rythme d’origine', () => {
    expect(([0, 1, 2, 4] as const).map(grid => quantizeNote(note, grid, zone).startStep))
      .toEqual([19.375, 19, 20, 20]);
    expect(quantizeNote({ ...note, startStep: 31.875 }, 4, zone).startStep).toBe(28);
    expect(applyRecordedNotes(piano(), [note], 0, zone).pattern.notes).toEqual([note]);
  });

  it('ajoute le passage suivant à la même partie et coupe une note tenue à la fin de la zone', () => {
    const take = new NoteTake(piano(), zone, 10, 0.125, true, 0, 'add');
    play(take, 10.25, 0.5);
    play(take, 11.875, 0.25, 67);
    play(take, 12.25, 0.5, 64);
    expect(take.draft.notes).toMatchObject([
      { startStep: 18, pitch: 60, durationSteps: 4 },
      { startStep: 18, pitch: 64, durationSteps: 4 },
      { startStep: 31, pitch: 67, durationSteps: 1 },
    ]);
  });

  it('conserve les durées et vélocités distinctes des touches d’un accord tenu', () => {
    const take = new NoteTake(piano(), zone, 10, 0.125, false, 0, 'add');
    take.receive({ type: 'on', id: 'midi:60', pitch: 60, velocity: 0.55, time: 10.125 });
    take.receive({ type: 'on', id: 'midi:64', pitch: 64, velocity: 0.95, time: 10.125 });
    take.receive({ type: 'off', id: 'midi:64', time: 10.25 });
    take.finish(10.5);
    expect(take.draft.notes).toMatchObject([
      { pitch: 60, startStep: 17, durationSteps: 3, velocity: 0.55 },
      { pitch: 64, startStep: 17, durationSteps: 1, velocity: 0.95 },
    ]);
  });

  it('affiche une note dès l’appui, prolonge l’aperçu et conserve son identifiant au relâchement', () => {
    const take = new NoteTake(piano(), zone, 10, 0.125, true, 1, 'add');
    take.receive({ type: 'on', id: 'key', pitch: 60, velocity: 0.7, time: 10.15625 });
    const [pressed] = take.heldNotesAt(10.15625);
    expect(pressed).toMatchObject({ pitch: 60, startStep: 17 });
    const [held] = take.heldNotesAt(10.40625);
    expect(held).toMatchObject({ id: pressed.id, durationSteps: 2 });
    expect(take.draft.notes).toEqual([]);

    take.receive({ type: 'off', id: 'key', time: 10.40625 });
    expect(take.heldNotesAt(10.40625)).toEqual([]);
    expect(take.draft.notes).toEqual([held]);
    expect([9, 10, 11.999, 12, 14].map(time => take.passAt(time))).toEqual([1, 1, 1, 2, 3]);
  });

  it('préserve les portions hors de la zone en remplacement', () => {
    const original = { ...piano(), notes: [note, { ...note, id: 'held', pitch: 64, startStep: 14, durationSteps: 4 }] };
    const take = new NoteTake(original, zone, 10, 0.125, false, 0, 'replace');
    play(take, 10.25, 0.5, 67);
    expect(original.notes).toHaveLength(2);
    expect(take.draft.notes).toMatchObject([
      { id: 'held', startStep: 14, durationSteps: 2 },
      { pitch: 67, startStep: 18, durationSteps: 4 },
    ]);
  });

  it('signale la tessiture et la limite de notes', () => {
    const full: MelodicPattern = {
      ...piano(),
      notes: Array.from({ length: 512 }, (_, i) => ({ ...note, id: `${i}`, pitch: 48 + i % 32, startStep: Math.floor(i / 32) })),
    };
    const take = new NoteTake(full, zone, 10, 0.125, false, 0, 'add');
    play(take, 10.25, 0.5, 30);
    expect(take.error).toMatch(/tessiture/);
    play(take, 10.25, 0.5);
    expect(take.error).toMatch(/512/);
    expect(take.draft).toBe(full);
  });
});
