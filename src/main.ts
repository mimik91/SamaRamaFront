import { isDevMode, provideZoneChangeDetection } from "@angular/core";
import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from './app/app.component';
import { appConfig } from './app/app.config';
import { initKlaro } from './klaro-config';

// Produkcja: wyciszamy console.log/info/debug (wypisywały m.in. dane sesji i adresy e-mail).
// console.warn i console.error zostają - są potrzebne do diagnozy.
if (!isDevMode()) {
  console.log = console.info = console.debug = () => {};
}

bootstrapApplication(AppComponent, {...appConfig, providers: [provideZoneChangeDetection(), ...appConfig.providers]})
  .then(() => {
    initKlaro();
  })
  .catch((err) => console.error(err));
