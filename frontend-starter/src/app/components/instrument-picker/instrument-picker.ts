import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, ElementRef, OnDestroy, afterNextRender, inject, input, output, signal } from '@angular/core';
import { InstrumentCarouselComponent } from '../instrument-carousel/instrument-carousel';
import { INSTRUMENT_HINTS, pickerTrackName } from './instrument-description';
import {
  INSTRUMENT_FAMILIES,
  INSTRUMENT_FAMILY_LABELS,
  INSTRUMENT_LABELS,
  InstrumentFamily,
  InstrumentId,
  instrumentsOfFamily,
} from '../../shared/audio/melodic-pattern';
import { SOUND_LIBRARY } from '../../shared/audio/sound-library';
import { SoundPreviewService } from '../../shared/audio/sound-preview.service';

/**
 * Sélecteur d'instruments : le carrousel et les cartes ont la même destination.
 * Le composant ne modifie pas le projet : il émet l'instrument choisi.
 */
@Component({
  selector: 'app-instrument-picker',
  imports: [InstrumentCarouselComponent, NgTemplateOutlet],
  templateUrl: './instrument-picker.html',
  styleUrl: './instrument-picker.css',
})
export class InstrumentPickerComponent implements OnDestroy {
  private readonly previewService = inject(SoundPreviewService);

  readonly picked = output<InstrumentId>();
  readonly closed = output<void>();
  readonly destination = input<string | null>(null);

  readonly families = INSTRUMENT_FAMILIES;
  readonly familyLabels = INSTRUMENT_FAMILY_LABELS;
  readonly labels = INSTRUMENT_LABELS;
  readonly hints = INSTRUMENT_HINTS;
  readonly playingId = this.previewService.playingId;
  readonly previewError = this.previewService.error;
  readonly allowCarousel = signal(false);
  readonly showCards = signal(false);

  constructor() {
    // Ouvert depuis la timeline, le sélecteur peut être hors de l'écran : on l'amène en vue et on y place le focus.
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const title = host.nativeElement.querySelector<HTMLElement>('#picker-title');
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      host.nativeElement.scrollIntoView?.({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      title?.focus({ preventScroll: true });
      if (!window.matchMedia || typeof WebGL2RenderingContext === 'undefined') return;
      const media = window.matchMedia('(min-width: 720px) and (prefers-reduced-motion: no-preference)');
      const update = () => {
        if (host.nativeElement.contains(document.activeElement)) title?.focus({ preventScroll: true });
        this.allowCarousel.set(media.matches);
      };
      update();
      media.addEventListener('change', update);
      destroy.onDestroy(() => media.removeEventListener('change', update));
    });
  }

  instrumentsOf(family: InstrumentFamily): InstrumentId[] {
    return instrumentsOfFamily(family);
  }

  trackName(instrument: InstrumentId): string {
    return pickerTrackName(instrument, this.destination());
  }

  isPlaying(instrument: InstrumentId): boolean {
    return this.playingId() === `instrument-${instrument}`;
  }

  preview(instrument: InstrumentId): void {
    const entry = SOUND_LIBRARY.find(sound => sound.id === `instrument-${instrument}`);
    if (entry) {
      void this.previewService.preview(entry);
    }
  }

  ngOnDestroy(): void {
    this.previewService.stop();
  }
}
