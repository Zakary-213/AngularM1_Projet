import { DeferBlockState, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InstrumentPickerComponent } from './instrument-picker';
import { SoundPreviewService } from '../../shared/audio/sound-preview.service';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { INSTRUMENTS, InstrumentId } from '../../shared/audio/melodic-pattern';

describe('InstrumentPickerComponent', () => {
  const preview = vi.fn(() => Promise.resolve());
  const stop = vi.fn();

  beforeEach(() => {
    preview.mockClear();
    stop.mockClear();
    TestBed.configureTestingModule({
      imports: [InstrumentPickerComponent],
      providers: [{ provide: SoundPreviewService, useValue: { preview, stop, playingId: signal<string | null>(null), error: signal<string | null>(null) } }],
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function browser(width: number, reduceMotion: boolean) {
    vi.stubGlobal('WebGL2RenderingContext', class {});
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: (!query.includes('min-width') || width >= 720)
        && (!query.includes('no-preference') || !reduceMotion)
        && (!query.includes(': reduce') || reduceMotion),
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
  }

  function render() {
    const fixture = TestBed.createComponent(InstrumentPickerComponent);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('affiche les 12 instruments groupés par famille, avec leur piste', () => {
    const { root } = render();
    expect(root.querySelectorAll('.card')).toHaveLength(INSTRUMENTS.length);
    expect(Array.from(root.querySelectorAll('h4')).map(node => node.textContent?.trim())).toEqual(['Claviers', 'Guitares', 'Basses', 'Cordes et vents', 'Synthés', 'Cloches']);
    expect(root.textContent).toContain('Sub grave du rap · piste Basse');
  });

  it('émet l’instrument choisi au clic sur « Ajouter »', () => {
    const { fixture, root } = render();
    const picked: InstrumentId[] = [];
    fixture.componentInstance.picked.subscribe(instrument => picked.push(instrument));
    root.querySelector<HTMLButtonElement>('[aria-label="Ajouter Guitare électrique"]')!.click();
    expect(picked).toEqual(['electricGuitar']);
  });

  it.each([{ width: 360, reduceMotion: false }, { width: 1280, reduceMotion: true }])(
    'garde les cartes à $width px avec réduction des animations $reduceMotion', ({ width, reduceMotion }) => {
      browser(width, reduceMotion);
      const { fixture, root } = render();
      fixture.detectChanges();
      expect(root.querySelectorAll('.card')).toHaveLength(12);
      expect(root.querySelector('canvas')).toBeNull();
      expect(fixture.componentInstance.allowCarousel()).toBe(false);
    });

  it('revient aux cartes si le navigateur propose WebGL mais refuse le contexte', async () => {
    browser(1280, false);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { fixture, root } = render();
    fixture.detectChanges();
    const [deferred] = await fixture.getDeferBlocks();
    await deferred.render(DeferBlockState.Complete);
    fixture.detectChanges();
    expect(root.querySelectorAll('.card')).toHaveLength(12);
    expect(root.querySelector('canvas')).toBeNull();
  });

  it('préécoute un instrument et coupe le son à la fermeture', () => {
    const { fixture, root } = render();
    root.querySelector<HTMLButtonElement>('[aria-label="Écouter Cordes"]')!.click();
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ id: 'instrument-strings' }));
    let closed = false;
    fixture.componentInstance.closed.subscribe(() => (closed = true));
    root.querySelector<HTMLButtonElement>('.close')!.click();
    expect(closed).toBe(true);
    fixture.destroy();
    expect(stop).toHaveBeenCalled();
  });

  it('fermer pendant le premier démarrage audio annule la préécoute en attente', async () => {
    const context = { createGain: vi.fn() };
    let resume!: () => void;
    const pending = new Promise<void>(resolve => { resume = resolve; });
    const engine = { start: () => pending.then(() => ({ context })), currentTime: () => 0 };
    TestBed.overrideProvider(AudioEngineService, { useValue: engine });
    TestBed.overrideProvider(SoundPreviewService, { useFactory: () => new SoundPreviewService() });
    const { fixture, root } = render();
    root.querySelector<HTMLButtonElement>('[aria-label="Écouter Piano"]')!.click();
    fixture.destroy();
    resume();
    await pending;
    await Promise.resolve();
    expect(context.createGain).not.toHaveBeenCalled();
  });
});
