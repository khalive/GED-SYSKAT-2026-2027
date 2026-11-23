import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TraductionPipe } from '../../shared/traduction.pipe';

@Component({
  selector: 'app-help',
  imports: [RouterLink, TraductionPipe],
  template: `
    <main class="page">
      <header class="heading" id="guide">
        <span class="kicker">{{ 'help.guide-title' | t }}</span>
        <h1>{{ 'help.title' | t }}</h1>
        <p>{{ 'help.description' | t }}</p>
      </header>

      <section class="grid" [attr.aria-label]="'help.guide-title' | t">
        <article class="card">
          <h2>{{ 'help.search-title' | t }}</h2>
          <p>{{ 'help.search-text' | t }}</p>
          <a routerLink="/documents">{{ 'shell.documents' | t }}</a>
        </article>
        <article class="card">
          <h2>{{ 'help.access-title' | t }}</h2>
          <p>{{ 'help.access-text' | t }}</p>
          <a routerLink="/profil">{{ 'shell.my-account' | t }}</a>
        </article>
        <article class="card">
          <h2>{{ 'help.account-title' | t }}</h2>
          <p>{{ 'help.account-text' | t }}</p>
          <a routerLink="/profil">{{ 'shell.my-account' | t }}</a>
        </article>
        <article class="card">
          <h2>{{ 'help.password-title' | t }}</h2>
          <p>{{ 'help.password-text' | t }}</p>
          <a routerLink="/login">{{ 'auth.login.title' | t }}</a>
        </article>
        <article class="card">
          <h2>{{ 'help.notifications-title' | t }}</h2>
          <p>{{ 'help.notifications-text' | t }}</p>
        </article>
      </section>

      <section class="card faq" id="faq">
        <h2>{{ 'help.faq-title' | t }}</h2>
        <details>
          <summary>{{ 'help.faq.search-question' | t }}</summary>
          <p>{{ 'help.search-text' | t }}</p>
        </details>
        <details>
          <summary>{{ 'help.faq.reset-question' | t }}</summary>
          <p>{{ 'help.faq.reset-answer' | t }}</p>
        </details>
        <details>
          <summary>{{ 'help.faq.access-question' | t }}</summary>
          <p>{{ 'help.access-text' | t }}</p>
        </details>
      </section>

      <section class="card contact" id="contact">
        <h2>{{ 'help.contact-title' | t }}</h2>
        <p>{{ 'help.contact-text' | t }}</p>
        <a routerLink="/profil">{{ 'shell.my-account' | t }}</a>
      </section>

      <section class="card about" id="about">
        <h2>{{ 'help.about-title' | t }}</h2>
        <p>{{ 'help.about-text' | t }}</p>
      </section>
    </main>
  `,
  styles: `
    :host { display:block; }
    .page { max-width:1100px; padding:2rem clamp(1rem,3vw,2.5rem); }
    .heading { margin-bottom:1.5rem; }
    .heading h1 { margin:.3rem 0; }
    .heading p,.card p { color:var(--muted); line-height:1.65; }
    .kicker { color:var(--brand); font-size:.78rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr)); gap:1rem; }
    .card h2 { margin-top:0; font-size:1.05rem; }
    .faq,.contact,.about { margin-top:1rem; scroll-margin-top:2rem; }
    .faq details { padding:.85rem 0; border-top:1px solid var(--border); }
    .faq summary { cursor:pointer; font-weight:600; }
  `,
})
export class HelpComponent {}
