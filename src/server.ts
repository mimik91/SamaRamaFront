import { CommonEngine } from '@angular/ssr/node';
import { RenderMode } from '@angular/ssr';
import express from 'express';
import compression from 'compression';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import bootstrap from './main.server';
import { environment } from './app/environments/environments';
import { SSR_RESPONSE } from './app/core/ssr-tokens';
import { serverRoutes } from './app/app.routes.server';

const env = environment;
const backendBase = process.env['BACKEND_ORIGIN'] || new URL(env.apiUrl).origin;

const serverDistFolder = dirname(fileURLToPath(import.meta.url));
const browserDistFolder = resolve(serverDistFolder, '../browser');
const indexHtml = join(browserDistFolder, 'index.html');
// Czysty CSR shell. Po `heroku-postbuild` index.html == index.csr.html, ale przy lokalnym buildzie
// index.html może być prerenderowaną stroną główną — dlatego preferujemy jawnie index.csr.html.
const csrIndexHtml = existsSync(join(browserDistFolder, 'index.csr.html'))
  ? join(browserDistFolder, 'index.csr.html')
  : indexHtml;

const app = express();
/**
 * Hosty, dla których wolno renderować serwerowo (ochrona Angulara przed SSRF / fałszowaniem nagłówka Host).
 * Nieznany host = tylko renderowanie w przeglądarce (CSR), a SEO traci SSR - dlatego produkcyjne domeny
 * MUSZĄ tu być. Dodatkowe hosty (np. domena testowa hostingu) można dopisać w zmiennej środowiskowej
 * SSR_ALLOWED_HOSTS (lista po przecinku).
 */
const allowedHosts = [
  'www.cyclopick.pl',
  'cyclopick.pl',
  'localhost',
  '127.0.0.1',
  ...(process.env['SSR_ALLOWED_HOSTS'] ?? '').split(',').map((h) => h.trim()).filter(Boolean),
];
const commonEngine = new CommonEngine({ allowedHosts });

app.set('trust proxy', true);

app.use(compression());

/**
 * Nagłówki bezpieczeństwa (HTML renderowany przez SSR nie miał żadnych).
 * CSP w wersji wymuszanej obejmuje tylko dyrektywy, które nie ryzykują zepsucia strony; pełna polityka
 * (skrypty, style, połączenia) działa na razie w trybie Report-Only - naruszenia widać w konsoli
 * przeglądarki, a po sprawdzeniu, że nic prawowitego nie jest blokowane, można ją wymusić.
 */
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://consent.cookiebot.com https://consentcdn.cookiebot.com https://connect.facebook.net https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://*.r2.cloudflarestorage.com https://*.r2.dev https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://consent.cookiebot.com https://consentcdn.cookiebot.com https://www.facebook.com",
  "frame-src https://www.youtube.com https://www.google.com https://consentcdn.cookiebot.com https://www.facebook.com",
  "worker-src 'self' blob:",
].join('; ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), payment=(self)');
  res.setHeader('Content-Security-Policy', "base-uri 'self'; object-src 'none'; frame-ancestors 'self'");
  res.setHeader('Content-Security-Policy-Report-Only', CSP_REPORT_ONLY);
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});

/**
 * Canonical URL redirect (301) - only non-www to www
 * Cloudflare handles HTTP->HTTPS redirects
 */
app.use((req, res, next) => {
  const host = req.headers.host || '';

  if (host.includes('localhost') || host.includes('127.0.0.1')) {
    return next();
  }

  const hostname = host.split(':')[0];
  if (hostname === 'cyclopick.pl') {
    return res.redirect(301, `https://www.cyclopick.pl${req.originalUrl}`);
  }

  next();
});

/**
 * Legacy URL redirect (301) - /reserve-service/:suffix -> /:suffix/zarezerwuj.
 * Czysta transformacja ścieżki (suffix już jest w URL, nie trzeba pytać backendu),
 * więc robimy to tutaj, przed renderowaniem Angulara - szybciej i z prawdziwym
 * sygnałem przekierowania dla crawlerów, zamiast renderować całą aplikację po to,
 * żeby ta sama kazała przeglądarce nawigować gdzie indziej.
 */
app.get('/reserve-service/:suffix', (req, res) => {
  res.redirect(301, `/${req.params['suffix']}/zarezerwuj`);
});

/**
 * Zmiana adresu (301) - /skradzione-rowery -> /rejestr-rowerow (z zachowaniem query stringa).
 * Robimy to w Expressie, żeby crawlery dostały prawdziwe 301, a nie przekierowanie po stronie Angulara.
 */
app.get(['/skradzione-rowery', '/skradzione-rowery/'], (req, res) => {
  const queryIndex = req.originalUrl.indexOf('?');
  const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
  res.redirect(301, `/rejestr-rowerow${query}`);
});

/**
 * Proxy /sitemap.xml do backendu (dynamicznie generowany z bazy)
 * Musi być PRZED express.static, żeby statyczny plik nie wygrał
 */
app.get('/sitemap.xml', (req, res) => {
  const url = `${backendBase}/sitemap.xml`;
  const client = url.startsWith('https') ? https : http;

  client.get(url, (backendRes) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    backendRes.pipe(res);
  }).on('error', () => {
    res.status(503).send('Sitemap temporarily unavailable');
  });
});

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * JSON-LD structured data for static pages.
 * Angular SSR does not serialize dynamically added <script> tags,
 * so we inject them after rendering.
 */
const ROUTE_JSONLD: Record<string, object> = {
  '/dla-serwisow': {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    'name': 'Usługi dla serwisów rowerowych',
    'description': 'Zarejestruj swój serwis rowerowy w CycloPick. Zyskaj widoczność na mapie, profesjonalną wizytówkę i nowych klientów.',
    'url': 'https://www.cyclopick.pl/dla-serwisow',
    'mainEntity': {
      '@type': 'Service',
      'name': 'CycloPick - platforma dla serwisów rowerowych',
      'description': 'Platforma łącząca serwisy rowerowe z klientami. Oferujemy mapę serwisów, wizytówki online i narzędzia promocyjne.',
      'provider': {
        '@type': 'Organization',
        'name': 'CycloPick',
        'url': 'https://www.cyclopick.pl',
        'logo': 'https://www.cyclopick.pl/assets/images/logo-cyclopick.png',
      },
      'areaServed': { '@type': 'Country', 'name': 'Polska' },
      'serviceType': 'Platforma dla serwisów rowerowych',
      'hasOfferCatalog': {
        '@type': 'OfferCatalog',
        'name': 'Usługi dla warsztatów rowerowych',
        'itemListElement': [
          { '@type': 'Offer', 'itemOffered': { '@type': 'Service', 'name': 'Interaktywna mapa serwisów rowerowych', 'description': 'Wyróżnij swój warsztat na mapie z unikalną pinezką i wyższą pozycją w wynikach' } },
          { '@type': 'Offer', 'itemOffered': { '@type': 'Service', 'name': 'Wizytówka SEO dla serwisu rowerowego', 'description': 'Profesjonalna strona-wizytówka z galerią zdjęć i ofertą, zoptymalizowana pod wyszukiwarki' } },
          { '@type': 'Offer', 'itemOffered': { '@type': 'Service', 'name': 'Optymalizacja pod AI (AIO)', 'description': 'Dane zoptymalizowane dla chatbotów AI jak ChatGPT i Copilot' } },
          { '@type': 'Offer', 'itemOffered': { '@type': 'Service', 'name': 'Zaawansowane filtry usług', 'description': 'System filtrowania pozwalający klientom znaleźć serwis oferujący konkretne naprawy' } },
        ],
      },
    },
  },
  '/cooperation': {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    'name': 'Współpraca z CycloPick',
    'description': 'Dołącz do CycloPick - startupu zmieniającego branżę rowerową w Polsce. Szukamy osób do współpracy w obszarach: rozwój aplikacji, marketing, biznes, organizacja eventów rowerowych.',
    'url': 'https://www.cyclopick.pl/cooperation',
    'publisher': {
      '@type': 'Organization',
      'name': 'CycloPick',
      'url': 'https://www.cyclopick.pl',
      'logo': 'https://www.cyclopick.pl/assets/images/logo-cyclopick.png',
    },
  },
};

/**
 * CommonEngine (legacy API) renderuje serwerowo KAŻDĄ trasę i ignoruje provideServerRoutesConfig(),
 * więc RenderMode.Client z app.routes.server.ts nie miał żadnego efektu: strony zalogowanych
 * (panel serwisu, admin, login) były renderowane bez tokenu, dostawały 401 i czekały ~5 s na
 * timer powiadomienia (logi Heroku 2026-09-08). Tu czytamy tę samą konfigurację i dla tras
 * Client oddajemy CSR shell bez SSR. Dopasowanie: literal > :param > ** (jak w routerze Angulara).
 */
interface RoutePattern {
  segments: string[];
  renderMode: RenderMode | undefined;
}

const ROUTE_PATTERNS: RoutePattern[] = serverRoutes.map(route => ({
  segments: route.path.split('/').filter(Boolean),
  renderMode: route.renderMode,
}));

function matchScore(pattern: string[], segments: string[]): number | null {
  let score = 0;
  for (let i = 0; i < pattern.length; i++) {
    const part = pattern[i];
    if (part === '**') {
      return score;
    }
    if (i >= segments.length) {
      return null;
    }
    if (part.startsWith(':')) {
      score += 1;
    } else if (part === segments[i]) {
      score += 10;
    } else {
      return null;
    }
  }
  return pattern.length === segments.length ? score : null;
}

function isClientOnlyRoute(path: string): boolean {
  const segments = path.split('/').filter(Boolean);
  let best: RoutePattern | null = null;
  let bestScore = -1;
  for (const route of ROUTE_PATTERNS) {
    const score = matchScore(route.segments, segments);
    if (score !== null && score > bestScore) {
      best = route;
      bestScore = score;
    }
  }
  return best?.renderMode === RenderMode.Client;
}

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use('/**', (req, res, next) => {
  const { protocol, originalUrl, headers } = req;
  const path = originalUrl.split('?')[0];

  if (isClientOnlyRoute(path)) {
    res.sendFile(csrIndexHtml);
    return;
  }

  commonEngine
    .render({
      bootstrap,
      documentFilePath: indexHtml,
      url: `${protocol}://${headers.host}${originalUrl}`,
      publicPath: browserDistFolder,
      providers: [{ provide: 'REQUEST', useValue: req }, { provide: SSR_RESPONSE, useValue: res }],
    })
    .then((html) => {
      const schema = ROUTE_JSONLD[path];
      if (schema) {
        html = html.replace('</head>', `<script type="application/ld+json">${JSON.stringify(schema)}</script>\n</head>`);
      }
      res.send(html);
    })
    .catch((err) => {
      // Host spoza allowedHosts: zamiast błędu 500 oddajemy zwykły shell CSR (strona działa, tylko bez SSR)
      if (String(err?.message ?? '').includes('is not allowed')) {
        console.warn(`SSR pominięty - host spoza allowedHosts: ${headers.host}`);
        res.sendFile(csrIndexHtml);
        return;
      }
      console.error('Angular SSR Error:', err);
      next(err);
    });
});

/**
 * Start the server
 */
const port = process.env['PORT'] || 4000;
app.listen(port, () => {
  console.log(`Node Express server listening on http://localhost:${port}`);
});
