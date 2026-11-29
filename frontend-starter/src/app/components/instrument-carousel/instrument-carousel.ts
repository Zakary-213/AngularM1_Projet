import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { LiveInstrumentService } from '../../shared/audio/live-instrument.service';
import {
  INSTRUMENTS, INSTRUMENT_FAMILY, INSTRUMENT_FAMILY_LABELS, INSTRUMENT_FAMILIES,
  INSTRUMENT_LABELS, InstrumentId, instrumentsOfFamily, isInstrumentId, noteName,
} from '../../shared/audio/melodic-pattern';
import { createCarouselScene } from './carousel-scene';
import { DEFAULT_VIEW_ANGLE, instrumentAt, keyboardNotes, playingSurface } from './instrument-layout';
import { INSTRUMENT_HINTS, pickerTrackName } from '../instrument-picker/instrument-description';

@Component({
  selector: 'app-instrument-carousel',
  templateUrl: './instrument-carousel.html',
  styleUrl: './instrument-carousel.css',
  providers: [LiveInstrumentService],
  host: {
    '(keydown)': 'onKeyDown($event)', '(keyup)': 'onKeyUp($event)',
    '(focusout)': 'live.stopAll()', '(window:blur)': 'live.stopAll()',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class InstrumentCarouselComponent {
  readonly picked = output<InstrumentId>();
  readonly listen = output<InstrumentId>();
  readonly unavailable = output<void>();
  readonly playingId = input<string | null>(null);
  readonly destination = input<string | null>(null);
  readonly live = inject(LiveInstrumentService);
  readonly labels = INSTRUMENT_LABELS;
  readonly families = INSTRUMENT_FAMILIES.map(id => ({ name: INSTRUMENT_FAMILY_LABELS[id], instruments: instrumentsOfFamily(id) }));
  readonly position = signal(0);
  readonly viewAngle = signal(DEFAULT_VIEW_ANGLE);
  readonly playingAngle = DEFAULT_VIEW_ANGLE;
  readonly selected = computed(() => instrumentAt(this.position()));
  readonly family = computed(() => INSTRUMENT_FAMILY_LABELS[INSTRUMENT_FAMILY[this.selected()]]);
  readonly description = computed(() => INSTRUMENT_HINTS[this.selected()] + ' · piste ' + pickerTrackName(this.selected(), this.destination()));
  readonly shortcuts = computed(() => keyboardNotes(this.selected()));
  readonly notes = computed(() => playingSurface(this.selected()).map(pitch => ({
    pitch, shortcut: this.shortcuts().find(key => key.pitch === pitch)?.label,
  })));
  readonly noteName = noteName;
  readonly lastNote = signal<number | null>(null);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('stage');
  private scene?: ReturnType<typeof createCarouselScene>;
  private gesture?: { id: number; x: number; y: number };
  private wheelDistance = 0;
  private lastWheel = -Infinity;
  private lastStep = -Infinity;

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const canvas = this.canvas().nativeElement;
      try {
        this.scene = createCarouselScene(canvas);
      } catch {
        this.unavailable.emit();
        return;
      }
      canvas.addEventListener('wheel', this.onWheel, { passive: false });
      if (document.activeElement?.id === 'picker-title') canvas.focus({ preventScroll: true });
      destroy.onDestroy(() => {
        canvas.removeEventListener('wheel', this.onWheel);
        this.scene?.dispose();
      });
    });
  }

  move(delta: number): void {
    if (!delta) return;
    this.position.update(value => value + delta);
    this.live.setInstrument(this.selected());
    this.lastNote.set(null);
    this.turn(DEFAULT_VIEW_ANGLE);
    this.scene?.select(this.position());
  }

  choose(id: string): void {
    if (!isInstrumentId(id)) return;
    const count = INSTRUMENTS.length;
    const delta = INSTRUMENTS.indexOf(id) - INSTRUMENTS.indexOf(this.selected());
    this.move(Math.abs(delta) > count / 2 ? delta - Math.sign(delta) * count : delta);
    this.canvas().nativeElement.focus({ preventScroll: true });
  }

  turn(degrees: number): void {
    this.viewAngle.set(degrees);
    this.scene?.turn(degrees);
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
        event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
    const onStage = event.target === this.canvas().nativeElement;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      this.move(event.key === 'ArrowLeft' ? -1 : 1);
    } else if (onStage && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      if (!event.repeat) {
        if (event.key === 'Enter') this.picked.emit(this.selected());
        else this.listen.emit(this.selected());
      }
    } else {
      const note = this.shortcuts().find(item => item.code === event.code);
      if (!note) return;
      event.preventDefault();
      if (!event.repeat) {
        this.lastNote.set(note.pitch);
        void this.live.press(event.code, note.pitch, 0.8);
      }
    }
  }

  onKeyUp(event: KeyboardEvent): void {
    this.live.release(event.code);
  }

  pointerDown(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0) return;
    const canvas = this.canvas().nativeElement;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    this.gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  pointerEnd(event: PointerEvent): void {
    const start = this.gesture;
    if (!start || start.id !== event.pointerId) return;
    this.gesture = undefined;
    if (event.type !== 'pointerup') return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy)) {
      this.move(dx < 0 ? 1 : -1);
    } else if (Math.hypot(dx, dy) < 12) {
      const pitch = this.scene?.pitchAt(event.clientX, event.clientY);
      if (pitch !== undefined) {
        this.lastNote.set(pitch);
        void this.live.preview(pitch);
      }
    }
  }

  onVisibilityChange(): void {
    if (document.hidden) this.live.stopAll();
  }

  private readonly onWheel = (event: WheelEvent): void => {
    if (event.ctrlKey || event.metaKey) return; // Préserver le zoom du navigateur.
    event.preventDefault();
    const now = performance.now();
    if (now - this.lastWheel > 160) this.wheelDistance = 0;
    this.lastWheel = now;
    if (now - this.lastStep < 220) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.canvas().nativeElement.clientHeight : 1;
    this.wheelDistance += delta * unit;
    if (Math.abs(this.wheelDistance) >= 32) {
      this.move(Math.sign(this.wheelDistance));
      this.wheelDistance = 0;
      this.lastStep = now;
    }
  };
}
