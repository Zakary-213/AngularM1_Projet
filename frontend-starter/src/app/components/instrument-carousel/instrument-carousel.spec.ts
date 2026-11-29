import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveInstrumentService } from '../../shared/audio/live-instrument.service';
import { InstrumentCarouselComponent } from './instrument-carousel';
import { INSTRUMENTS } from '../../shared/audio/melodic-pattern';
import { DEFAULT_VIEW_ANGLE, keyboardNotes, playingSurface } from './instrument-layout';

describe('Carrousel d’instruments', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    TestBed.configureTestingModule({ imports: [InstrumentCarouselComponent] });
  });
  afterEach(() => vi.restoreAllMocks());

  function render() {
    const fixture = TestBed.createComponent(InstrumentCarouselComponent);
    const live = fixture.debugElement.injector.get(LiveInstrumentService);
    const press = vi.spyOn(live, 'press').mockResolvedValue();
    const release = vi.spyOn(live, 'release');
    const unavailable = vi.fn();
    fixture.componentInstance.unavailable.subscribe(unavailable);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const canvas = root.querySelector('canvas')!;
    const key = (key: string, code = key, type = 'keydown') =>
      canvas.dispatchEvent(new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true }));
    return { fixture, component: fixture.componentInstance, root, canvas, key, press, release, unavailable };
  }

  it('parcourt la bibliothèque dans les deux sens et boucle aux extrémités', () => {
    const { component, root, key, fixture } = render();
    root.querySelector<HTMLButtonElement>('.previous')!.click();
    expect(component.selected()).toBe('bells');
    key('ArrowRight');
    expect(component.selected()).toBe('piano');
    root.querySelector<HTMLButtonElement>('.next')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[aria-live]')?.textContent).toContain('Orgue');
    for (let i = 0; i < INSTRUMENTS.length; i++) key('ArrowRight');
    expect(component.selected()).toBe('organ');
  });

  it('joue, écoute et ajoute le même instrument après un choix par famille', () => {
    const { component, root, key, press, release } = render();
    const add = vi.fn(), listen = vi.fn();
    component.picked.subscribe(add);
    component.listen.subscribe(listen);
    const select = root.querySelector('select')!;
    select.value = 'electricBass';
    select.dispatchEvent(new Event('change'));
    key('s', 'KeyS');
    key('s', 'KeyS', 'keyup');
    expect(press).toHaveBeenCalledWith('KeyS', 33, 0.8);
    expect(release).toHaveBeenCalledWith('KeyS');
    key(' ', 'Space');
    key('Enter');
    expect(listen.mock.calls).toEqual([['electricBass']]);
    expect(add.mock.calls).toEqual([['electricBass']]);
    // La validation native de la liste ne doit pas ajouter un instrument au projet.
    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('distingue glissement tactile, geste vertical et annulation', () => {
    const { canvas, component } = render();
    canvas.setPointerCapture = vi.fn();
    function gesture(type: string, x: number, y: number) {
      canvas.dispatchEvent(new PointerEvent(type, { pointerId: 3, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y }));
    }
    gesture('pointerdown', 100, 50);
    gesture('pointerup', 52, 53);
    expect(component.selected()).toBe('organ');
    gesture('pointerdown', 50, 50);
    gesture('pointerup', 100, 140);
    gesture('pointerdown', 50, 50);
    gesture('pointercancel', 100, 50);
    expect(component.selected()).toBe('organ');
  });

  it('tourne le modèle sans changer la sélection ni intercepter les flèches du curseur', () => {
    const { root, component, fixture } = render();
    const angle = root.querySelector<HTMLInputElement>('input[type=range]')!;
    angle.value = '180';
    angle.dispatchEvent(new Event('input'));
    expect(component.viewAngle()).toBe(180);
    const arrow = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    expect(angle.dispatchEvent(arrow)).toBe(true);
    expect(component.selected()).toBe('piano');
    fixture.detectChanges();
    const reset = Array.from(root.querySelectorAll('button')).find(button => button.textContent.trim() === 'Vue de jeu')!;
    reset.click();
    expect(component.viewAngle()).toBe(DEFAULT_VIEW_ANGLE);
    angle.value = '-180';
    angle.dispatchEvent(new Event('input'));
    component.choose('organ');
    expect(component.viewAngle()).toBe(DEFAULT_VIEW_ANGLE);
  });

  it('signale au sélecteur un contexte WebGL refusé', () => {
    const { unavailable } = render();
    expect(unavailable).toHaveBeenCalledOnce();
  });

  it('donne un bouton de note pour chaque surface, y compris hors du clavier PC', () => {
    const { root, component, fixture } = render();
    for (const id of INSTRUMENTS) {
      component.choose(id);
      fixture.detectChanges();
      expect(root.querySelectorAll('.notes button')).toHaveLength(playingSurface(id).length);
      expect(keyboardNotes(id).every(note => playingSurface(id).includes(note.pitch))).toBe(true);
    }
  });
});
