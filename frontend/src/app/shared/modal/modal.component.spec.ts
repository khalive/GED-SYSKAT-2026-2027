import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ModalComponent } from './modal.component';

@Component({
  imports: [ModalComponent],
  template: `
    <button id="declencheur" type="button" (click)="ouverte = true">Ouvrir</button>
    <app-modal [open]="ouverte" title="Test" (closed)="ouverte = false">
      <button id="premier" type="button">Premier</button>
      <button id="dernier" type="button">Dernier</button>
    </app-modal>
  `,
})
class HoteModalComponent {
  ouverte = false;
}

describe('ModalComponent', () => {
  it('ferme avec Échap, boucle le focus et le restitue au déclencheur', async () => {
    await TestBed.configureTestingModule({ imports: [HoteModalComponent] }).compileComponents();
    const fixture = TestBed.createComponent(HoteModalComponent);
    fixture.detectChanges();

    const declencheur = fixture.nativeElement.querySelector('#declencheur') as HTMLButtonElement;
    declencheur.focus();
    declencheur.click();
    await fixture.whenStable();

    const fermeture = fixture.nativeElement.querySelector('.fermer') as HTMLButtonElement;
    const dernier = fixture.nativeElement.querySelector('#dernier') as HTMLButtonElement;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true }));
    expect(document.activeElement).toBe(dernier);

    dernier.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
    expect(document.activeElement).toBe(fermeture);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await fixture.whenStable();
    expect(fixture.componentInstance.ouverte).toBe(false);
    expect(document.activeElement).toBe(declencheur);

    fixture.destroy();
  });
});
