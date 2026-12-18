import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { CoreApiService } from './core-api.service';
import { NotificationService } from './notification.service';
import { TraductionService } from './traduction.service';

describe('NotificationService', () => {
  let service: NotificationService;
  let coreApi: {
    notifications: ReturnType<typeof vi.fn>;
    notificationsEnvoyees: ReturnType<typeof vi.fn>;
    preferencesNotification: ReturnType<typeof vi.fn>;
    majPreferencesNotification: ReturnType<typeof vi.fn>;
    marquerNotificationLue: ReturnType<typeof vi.fn>;
    marquerToutesNotificationsLues: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    coreApi = {
      notifications: vi.fn().mockReturnValue(of({ count: 0, next: null, previous: null, results: [] })),
      notificationsEnvoyees: vi.fn().mockReturnValue(of({ count: 0, next: null, previous: null, results: [] })),
      preferencesNotification: vi.fn().mockReturnValue(of({ son_actif: true })),
      majPreferencesNotification: vi.fn().mockImplementation((payload) => of(payload)),
      marquerNotificationLue: vi.fn().mockReturnValue(of({})),
      marquerToutesNotificationsLues: vi.fn().mockReturnValue(of(void 0)),
    };

    TestBed.configureTestingModule({
      providers: [
        NotificationService,
        { provide: CoreApiService, useValue: coreApi },
        {
          provide: TraductionService,
          useValue: { traduireTexte: (texte: string) => texte },
        },
      ],
    });
    service = TestBed.inject(NotificationService);
  });

  afterEach(() => {
    service.arreterSynchronisation();
  });

  it('charge et enregistre la préférence sonore', () => {
    service.chargerPreferences();
    expect(service.sonActif()).toBe(true);

    service.basculerSon();
    expect(coreApi.majPreferencesNotification).toHaveBeenCalledWith({ son_actif: false });
    expect(service.sonActif()).toBe(false);
  });

  it('ne joue le son qu’une seule fois par notification serveur quand le son est actif', () => {
    const jouerSpy = vi.spyOn(
      service as unknown as { jouerSon: (t: string) => void },
      'jouerSon',
    ).mockImplementation(() => {});

    service.chargerPreferences();
    service.chargerServeur(); // Premier chargement : mémorise l'état initial sans bruit
    expect(jouerSpy).not.toHaveBeenCalled();

    coreApi.notifications.mockReturnValue(
      of({
        count: 1,
        next: null,
        previous: null,
        results: [
          {
            id: 99,
            canal: 'interne',
            sujet: 'Nouvelle demande',
            message: 'Une demande est arrivée.',
            lue: false,
            statut: 'recu',
            date_envoi: '2026-12-06T12:00:00Z',
          },
        ],
      }),
    );

    service.chargerServeur();
    service.chargerServeur();
    expect(jouerSpy).toHaveBeenCalledTimes(1);
  });

  it('respecte la désactivation du son et marque une notification comme lue', () => {
    const jouerSpy = vi.spyOn(
      service as unknown as { jouerSon: (t: string) => void },
      'jouerSon',
    ).mockImplementation(() => {});

    service.sonActif.set(false);
    service.info('Message silencieux');
    expect(jouerSpy).not.toHaveBeenCalled();

    service.marquerLue({
      id: 12,
      type: 'info',
      message: 'Test',
      date: new Date(),
      lue: false,
      source: 'serveur',
    });
    expect(coreApi.marquerNotificationLue).toHaveBeenCalledWith(12);
  });
});
