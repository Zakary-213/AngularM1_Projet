import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomePageComponent } from './home-page';
import { ProjectSummary } from '../../shared/models/musical-project.model';

const project = (id: string, title: string): ProjectSummary => ({
  id,
  title,
  origin: 'create',
  bpm: 92,
  key: { root: 9, scale: 'minor' },
  trackCount: 4,
  formatVersion: 1,
  createdAt: '2026-11-20T08:00:00.000Z',
  updatedAt: '2026-11-28T09:00:00.000Z',
});
const LIST_URL = '/api/projects?page=1&limit=5';

describe('HomePage — sessions récentes', () => {
  let http: HttpTestingController;

  function render() {
    TestBed.configureTestingModule({
      imports: [HomePageComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(HomePageComponent);
    const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
    return { fixture, text };
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('invite un visiteur à ouvrir le studio sans appeler l’API des projets', () => {
    const { fixture, text } = render();
    fixture.detectChanges();
    http.expectNone(LIST_URL);
    expect(text()).toContain('Ton studio est prêt');
    expect(text()).toContain('Se connecter');
    expect(text()).not.toContain('Tous les projets');
  });

  it('affiche le dernier projet réel et les suivants dans les sessions récentes', () => {
    localStorage.setItem('gpc_token', 'jeton');
    const { fixture, text } = render();
    http.expectOne(LIST_URL).flush({ items: [project('p1', 'Nuit claire'), project('p2', 'Retour au bloc')], page: 1, limit: 5, total: 2, pages: 1 });
    fixture.detectChanges();
    expect(text()).toContain('Nuit claire');
    expect(text()).toContain('92 BPM · La mineur · 4 pistes');
    expect(text()).toContain('Reprendre « Nuit claire »');
    expect(text()).toContain('Sessions récentes');
    expect(text()).toContain('Retour au bloc');
  });

  it('propose une première session quand l’utilisateur n’a aucun projet', () => {
    localStorage.setItem('gpc_token', 'jeton');
    const { fixture, text } = render();
    http.expectOne(LIST_URL).flush({ items: [], page: 1, limit: 5, total: 0, pages: 0 });
    fixture.detectChanges();
    expect(text()).toContain('Ta première session t’attend');
    expect(text()).not.toContain('Sessions récentes');
  });

  it('signale un échec de chargement et permet de réessayer', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.setItem('gpc_token', 'jeton');
    const { fixture, text } = render();
    http.expectOne(LIST_URL).flush({ message: 'Erreur' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(text()).toContain('n’ont pas pu être chargées');
    const retry = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Réessayer')!;
    retry.click();
    http.expectOne(LIST_URL).flush({ items: [project('p1', 'Nuit claire')], page: 1, limit: 5, total: 1, pages: 1 });
    fixture.detectChanges();
    expect(text()).toContain('Nuit claire');
  });
});
