import { TestBed } from '@angular/core/testing';

import { LangueService } from './langue.service';
import { TraductionService } from './traduction.service';

describe('LangueService and TraductionService', () => {
  let langue: LangueService;
  let traductions: TraductionService;

  beforeEach(() => {
    localStorage.removeItem('ged.langue');
    TestBed.configureTestingModule({});
    langue = TestBed.inject(LangueService);
    traductions = TestBed.inject(TraductionService);
  });

  afterEach(() => {
    localStorage.removeItem('ged.langue');
    document.documentElement.lang = 'fr';
    document.documentElement.dir = 'ltr';
  });

  it('defaults to French and translates dictionary keys', () => {
    expect(langue.langue()).toBe('fr');
    expect(traductions.traduire('auth.forgot.title')).toBe('Mot de passe oublié');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('persists Arabic and switches the document to right-to-left', () => {
    langue.appliquer('ar');

    expect(localStorage.getItem('ged.langue')).toBe('ar');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(traductions.traduire('auth.forgot.title')).toBe('نسيت كلمة المرور');
  });

  it('persists English and translates keys while keeping the interface left-to-right', () => {
    langue.appliquer('en');

    expect(localStorage.getItem('ged.langue')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(traductions.traduire('users.title')).toBe('Users');
    expect(traductions.traduire('users.confirm.disable', { username: 'test-user' }))
      .toBe('Disable the account for test-user?');
  });

  it('translates the new workflow and system screens in all supported languages', () => {
    expect(traductions.traduire('requests.title')).toBe('Demandes administratives');
    expect(traductions.traduire('system.title')).toBe('Sauvegardes');
    expect(traductions.traduire('alumni.register.title')).toBe('Retrouvons votre parcours');

    langue.appliquer('ar');
    expect(traductions.traduire('requests.title')).toBe('الطلبات الإدارية');
    expect(traductions.traduire('system.title')).toBe('النسخ الاحتياطية');
    expect(traductions.traduire('alumni.register.title')).toBe('لنتحقق من مسارك الدراسي');

    langue.appliquer('en');
    expect(traductions.traduire('requests.title')).toBe('Administrative requests');
    expect(traductions.traduire('system.title')).toBe('Backups');
    expect(traductions.traduire('alumni.register.title')).toBe('Let’s verify your academic history');
  });
});
