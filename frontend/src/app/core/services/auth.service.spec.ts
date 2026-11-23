import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        AuthService,
      ],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('submits the reset token and new password to the confirmation endpoint', () => {
    const payload = {
      uid: 'MTQ',
      token: 'signed-token',
      nouveau_mot_de_passe: 'NouveauMdp456!',
    };
    let completed = false;

    service.confirmerReinitialisation(payload).subscribe(() => {
      completed = true;
    });

    const request = http.expectOne('/api/auth/password-reset/confirm/');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(payload);
    request.flush(null, { status: 204, statusText: 'No Content' });
    expect(completed).toBe(true);
  });

  it('requests and confirms an email change through the dedicated endpoints', () => {
    service.demanderChangementEmail('nadia.new@example.org').subscribe();
    const demande = http.expectOne('/api/auth/change-email/');
    expect(demande.request.method).toBe('POST');
    expect(demande.request.body).toEqual({ email: 'nadia.new@example.org' });
    demande.flush(
      { detail: 'Confirmation sent.' },
      { status: 202, statusText: 'Accepted' },
    );

    service.confirmerChangementEmail('single-use-confirmation-token').subscribe();
    const confirmation = http.expectOne('/api/auth/change-email/confirm/');
    expect(confirmation.request.method).toBe('POST');
    expect(confirmation.request.body).toEqual({
      token: 'single-use-confirmation-token',
    });
    confirmation.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('loads account security information', () => {
    service.securiteCompte().subscribe((info) => {
      expect(info.sessions_actives).toBe(2);
      expect(info.compte_actif).toBe(true);
    });

    const request = http.expectOne('/api/auth/security/');
    expect(request.request.method).toBe('GET');
    request.flush({
      compte_actif: true,
      date_inscription: '2026-01-01T10:00:00Z',
      derniere_connexion: '2026-11-22T10:00:00Z',
      sessions_actives: 2,
      email_en_attente: null,
    });
  });

  it('submits a public registration request without logging the user in', () => {
    const payload = {
      username: 'nadia-test',
      email: 'nadia@example.org',
      first_name: 'Nadia',
      last_name: 'Test',
      password: 'S3cur!tyRaven_94',
    };

    service.inscrire(payload).subscribe();

    const request = http.expectOne('/api/auth/register/');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(payload);
    request.flush({ detail: 'Demande reçue.' }, { status: 202, statusText: 'Accepted' });
    expect(service.isAuthenticated()).toBe(false);
  });
});
