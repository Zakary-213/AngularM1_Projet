import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal, viewChild, viewChildren } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { NOTE_NAMES, SCALE_LABELS } from '../../shared/audio/pitch/musical-scale';
import type { ProjectKeySignature, ProjectSummary } from '../../shared/models/musical-project.model';
import { PREVIEW_BARS, PREVIEW_LANES } from '../../shared/models/studio-preview';
import { AuthService } from '../../shared/services/auth.service';
import { ProjectService } from '../../shared/services/project.service';
import { AmbientSoundService } from '../../shared/services/ambient-sound.service';
import type { CinematicScene } from './scene/cinematic-scene';

/**
 * Steps of the camera move through the studio. `from`/`to` are scroll progress
 * values (0 → 1) where the caption is fully visible; they follow the camera path.
 */
const JOURNEY_STEPS = [
  { id: 'studio', number: '01', title: 'Le studio', tag: 'Ton espace', text: 'Batterie, instruments, voix et mixage au même endroit.', from: 0.14, to: 0.36 },
  { id: 'synth', number: '02', title: 'Le synthé', tag: 'Compose', text: 'Trouve la mélodie, pose les accords, programme tes drums.', from: 0.5, to: 0.72 },
  { id: 'session', number: '03', title: 'La session', tag: 'Mixe & exporte', text: 'Arrange tes pistes, mixe puis exporte ton morceau.', from: 0.86, to: 1.01 },
] as const;

/** Duration (in progress units) of a caption fading in or out. */
const CAPTION_FADE = 0.06;

/** Projets récents affichés sur l'accueil : le dernier en vedette, les suivants en liste. */
const RECENT_PROJECTS_LIMIT = 5;

const ramp = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)));

@Component({
  selector: 'app-home-page',
  imports: [RouterLink],
  providers: [AmbientSoundService],
  templateUrl: './home-page.html',
  styleUrl: './home-page.css',
})
export class HomePageComponent {
  readonly sound = inject(AmbientSoundService);
  readonly loaded = signal(false);
  readonly uiVisible = signal(false);
  readonly sceneError = signal<string | null>(null);
  readonly activeStep = signal(-1);
  readonly steps = JOURNEY_STEPS;
  readonly stepAnnouncement = computed(() => {
    const step = this.steps[this.activeStep()];
    return step ? `${step.title}. ${step.text}` : '';
  });
  readonly auth = inject(AuthService);
  readonly lanes = PREVIEW_LANES;
  readonly previewBars = PREVIEW_BARS;
  readonly bars = Array.from({ length: PREVIEW_BARS }, (_, index) => index + 1);

  /** Projets récents de l'utilisateur connecté (triés par date de modification côté serveur). */
  readonly recentProjects = signal<readonly ProjectSummary[]>([]);
  readonly projectsState = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  readonly featured = computed(() => this.recentProjects()[0] ?? null);
  readonly others = computed(() => this.recentProjects().slice(1));
  keyLabel(key: ProjectKeySignature): string {
    return `${NOTE_NAMES[key.root] ?? '?'} ${SCALE_LABELS[key.scale] ?? ''}`.trim();
  }

  readonly workflows = [
    { number: '01', title: 'Compose', description: 'Batterie en pas, éditeur de notes et instruments jouables au clavier.', link: '/studio', action: 'Créer une production' },
    { number: '02', title: 'Enregistre', description: 'Pose ta voix sur l’instrumentale au métronome, puis corrige la justesse sans toucher à la prise originale.', link: '/studio', action: 'Découvrir le studio' },
    { number: '03', title: 'Publie', description: 'Règle la table de mixage, exporte le mix final et publie-le pour le faire écouter.', link: '/publications', action: 'Voir les publications' },
  ];

  /** Charge les derniers projets ; un visiteur non connecté voit une invitation à la place. */
  loadRecentProjects(): void {
    if (!this.auth.isAuthenticated() || this.projectsState() === 'loading') return;
    this.projectsState.set('loading');
    this.projectService.list(1, RECENT_PROJECTS_LIMIT).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (page) => {
        this.recentProjects.set(page.items);
        this.projectsState.set('ready');
      },
      error: (error: unknown) => {
        console.error('Projets récents indisponibles', error);
        this.projectsState.set('error');
      },
    });
  }

  formatUpdated(iso: string): string {
    return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }

  /** Couleur de piste réutilisée pour la vignette d'une session récente. */
  laneColor(index: number): string {
    return this.lanes[index % this.lanes.length].color;
  }

  private readonly projectService = inject(ProjectService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly canvasHost = viewChild.required<ElementRef<HTMLElement>>('canvasHost');
  private readonly fade = viewChild.required<ElementRef<HTMLElement>>('fade');
  private readonly intro = viewChild.required<ElementRef<HTMLElement>>('intro');
  private readonly progressBar = viewChild.required<ElementRef<HTMLElement>>('progressBar');
  private readonly captions = viewChildren<ElementRef<HTMLElement>>('caption');
  private readonly motionPreference = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private revealObserver: IntersectionObserver | null = null;
  private scene: CinematicScene | null = null;
  private destroyed = false;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      window.removeEventListener('scroll', this.updateScroll);
      window.removeEventListener('resize', this.updateScroll);
      this.revealObserver?.disconnect();
      this.scene?.dispose();
      this.scene = null;
    });
    // Browser only, after the hero exists. three.js is loaded on demand so it stays out of the initial bundle.
    this.loadRecentProjects();
    afterNextRender(() => {
      window.addEventListener('scroll', this.updateScroll, { passive: true });
      window.addEventListener('resize', this.updateScroll);
      void this.startScene();
      this.observeReveals();
    });
  }

  setMuffled(active: boolean): void {
    this.sound.setMuffled(active);
  }

  toggleSound(): void {
    this.sound.toggle().catch((error: unknown) => {
      console.error('Son d’ambiance indisponible', error);
      this.sceneError.set('Le son d’ambiance n’a pas pu démarrer dans ce navigateur.');
    });
  }

  /** Scrolls to the middle of a step (keyboard and screen-reader friendly navigation). */
  goToStep(index: number): void {
    const stage = this.stage().nativeElement;
    const range = stage.offsetHeight - window.innerHeight;
    const step = this.steps[index];
    const top = stage.offsetTop + range * Math.min(1, (step.from + step.to) / 2);
    window.scrollTo({ top, behavior: this.motionPreference?.matches ? 'auto' : 'smooth' });
  }

  /**
   * Fait apparaître les sections qui suivent la scène au fil du défilement.
   * Sans IntersectionObserver ou avec la réduction des animations, tout reste visible d'emblée.
   */
  private observeReveals(): void {
    if (this.motionPreference?.matches || typeof IntersectionObserver !== 'function') return;
    const hostElement = this.host.nativeElement;
    const elements = Array.from(hostElement.querySelectorAll('.reveal'));
    this.revealObserver = new IntersectionObserver((entries, observer) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        // Un saut de défilement (touche Fin, ancre) peut passer un bloc sans qu'il croise l'écran :
        // on révèle donc aussi tous les blocs placés avant celui qui apparaît.
        for (const element of elements.slice(0, elements.indexOf(entry.target) + 1)) {
          element.classList.add('is-visible');
          observer.unobserve(element);
        }
      }
    }, { rootMargin: '0px 0px -12% 0px' });
    elements.forEach((element) => this.revealObserver?.observe(element));
    hostElement.classList.add('reveal-ready');
  }

  private async startScene(): Promise<void> {
    try {
      const { CinematicScene } = await import('./scene/cinematic-scene');
      if (this.destroyed) return;
      this.scene = new CinematicScene(this.canvasHost().nativeElement, {
        reducedMotion: () => this.motionPreference?.matches ?? false,
        onFirstFrame: () => this.loaded.set(true),
        onIntroDone: () => this.uiVisible.set(true),
        onFrame: (progress, fade) => this.renderOverlay(progress, fade),
      });
      this.updateScroll();
    } catch (error: unknown) {
      // WebGL unavailable or chunk failed: keep the page usable with the static background.
      console.error('Scène 3D indisponible', error);
      this.sceneError.set('L’animation 3D n’est pas disponible sur cet appareil.');
      this.loaded.set(true);
      this.uiVisible.set(true);
      this.updateScroll();
    }
  }

  /** Per-frame overlay update, written straight to the DOM to avoid a change detection per frame. */
  private renderOverlay(progress: number, fade: number): void {
    const reduceMotion = this.motionPreference?.matches ?? false;
    this.fade().nativeElement.style.opacity = fade.toFixed(3);

    const introOpacity = reduceMotion ? Number(progress < 0.1) : 1 - ramp(progress, 0.03, 0.1);
    const introElement = this.intro().nativeElement;
    introElement.style.opacity = introOpacity.toFixed(3);
    introElement.style.visibility = introOpacity < 0.01 ? 'hidden' : 'visible';

    let active = -1;
    this.captions().forEach((caption, index) => {
      const step = this.steps[index];
      const opacity = reduceMotion
        ? Number(progress >= step.from && progress <= step.to)
        : ramp(progress, step.from - CAPTION_FADE, step.from) * (1 - ramp(progress, step.to, step.to + CAPTION_FADE));
      if (opacity > 0.5) active = index;
      const element = caption.nativeElement;
      element.style.opacity = opacity.toFixed(3);
      element.style.transform = reduceMotion ? 'none' : `translateY(${((1 - opacity) * 18).toFixed(1)}px)`;
      element.style.visibility = opacity < 0.01 ? 'hidden' : 'visible';
    });
    if (active !== this.activeStep()) this.activeStep.set(active);
    this.progressBar().nativeElement.style.transform = `scaleX(${progress.toFixed(4)})`;
  }

  private readonly updateScroll = (): void => {
    const bounds = this.stage().nativeElement.getBoundingClientRect();
    const range = bounds.height - window.innerHeight;
    const progress = range > 0 ? Math.min(1, Math.max(0, -bounds.top / range)) : 0;
    if (this.scene) {
      this.scene.setScrollProgress(progress);
    } else if (this.loaded()) {
      this.renderOverlay(progress, 0);
    }
  };
}
