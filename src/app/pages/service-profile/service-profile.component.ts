import {
  Component,
  OnInit,
  OnDestroy,
  inject,
  PLATFORM_ID,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Meta } from '@angular/platform-browser';
import { Subject, takeUntil } from 'rxjs';
import { ServiceProfileResolvedData } from './service-profile.resolver';
import { I18nService } from '../../core/i18n.service';
import { ServiceProfileService } from './service-profile.service';
import { SeoService } from '../../core/seo.service';
import { SSR_RESPONSE } from '../../core/ssr-tokens';
import {
  SchemaOrgHelper,
  BikeRepairShopData,
  SchemaDayOfWeek,
  SchemaOpeningHours,
} from '../../core/schema-org.helper';
import { environment } from '../../environments/environments';
import {
  BikeServicePublicInfo,
  ServiceActiveStatus,
  ServiceReviewsOverviewDto,
} from '../../shared/models/bike-service-common.models';
import { formatServiceDurationBucket } from '../../service-records/service-duration.util';
import {
  OpeningHoursWithInfoDto,
  DAY_NAMES_PL,
  DayOfWeek,
  DayInterval,
} from '../../shared/models/opening-hours.models';
import {
  ServicePricelistDto,
  CategoryWithItemsDto,
} from '../../shared/models/service-pricelist.models';
import {
  ServicePackagesConfigDto,
  ServicePackageDto,
  PackageLevel,
  filterPackagesByBikeType,
} from '../../shared/models/service-packages.models';
import { ServiceLocationMapComponent } from './service-location-map/service-location-map.component';
import { BreadcrumbComponent } from '../../shared/components/breadcrumb/breadcrumb.component';

@Component({
  selector: 'app-service-profile-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    FormsModule,
    ServiceLocationMapComponent,
    BreadcrumbComponent,
  ],
  templateUrl: './service-profile.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./service-profile.component.css'],
})
export class ServiceProfilePageComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private profileService = inject(ServiceProfileService);
  private i18n = inject(I18nService);
  private seoService = inject(SeoService);
  private platformId = inject(PLATFORM_ID);
  private meta = inject(Meta);
  private serverResponse = inject(SSR_RESPONSE, { optional: true });

  // Subject do unsubscribe przy destroy
  private destroy$ = new Subject<void>();

  // Flaga czy jesteśmy w przeglądarce
  private isBrowser = isPlatformBrowser(this.platformId);

  // Stan ładowania
  isLoading = true;
  error: string = '';

  // Dane serwisu
  serviceId: number | null = null;
  suffix: string = '';
  publicInfo: BikeServicePublicInfo | null = null;
  activeStatus: ServiceActiveStatus | null = null;
  reviews: ServiceReviewsOverviewDto | null = null;

  // Dane opcjonalne (ładowane warunkowo)
  openingHours: OpeningHoursWithInfoDto | null = null;
  pricelist: ServicePricelistDto | null = null;
  availableItems: CategoryWithItemsDto[] = [];

  // Pakiety serwisowe
  packagesConfig: ServicePackagesConfigDto | null = null;
  packages: ServicePackageDto[] = [];
  bikeTypes: string[] = [];
  selectedBikeType: string | null = null;
  filteredPackages: ServicePackageDto[] = [];

  // Akordeony cennika — domyślnie wszystkie zwinięte
  expandedCategories = new Set<string>();

  toggleCategory(name: string): void {
    if (this.expandedCategories.has(name)) {
      this.expandedCategories.delete(name);
    } else {
      this.expandedCategories.add(name);
    }
  }

  isCategoryExpanded(name: string): boolean {
    return this.expandedCategories.has(name);
  }

  // Obrazy serwisu (null = jeszcze nie załadowane, użyj skeleton)
  logoUrl: string | null = null;
  aboutUsImageUrl: string | null = null;
  openingHoursImageUrl: string | null = null;

  // Flagi ładowania obrazów
  imagesLoading = true;

  // Domyślne obrazy (fallback gdy serwis nie ma własnych)
  private readonly defaultLogoUrl =
    'https://www.cyclopick.pl/assets/images/logo-cyclopick.webp';
  private readonly defaultAboutUsUrl =
    'assets/images/pictures/vertical/przerzutka-rowerowa.webp';
  private readonly defaultOpeningHoursUrl =
    'assets/images/pictures/vertical/rower.webp';

  // Dni tygodnia
  daysOfWeek: Array<{ key: DayOfWeek; label: string }> = [
    { key: 'monday', label: DAY_NAMES_PL.monday },
    { key: 'tuesday', label: DAY_NAMES_PL.tuesday },
    { key: 'wednesday', label: DAY_NAMES_PL.wednesday },
    { key: 'thursday', label: DAY_NAMES_PL.thursday },
    { key: 'friday', label: DAY_NAMES_PL.friday },
    { key: 'saturday', label: DAY_NAMES_PL.saturday },
    { key: 'sunday', label: DAY_NAMES_PL.sunday },
  ];

  // Poziomy pakietów do wyświetlenia
  packageLevels: PackageLevel[] = [
    PackageLevel.BASIC,
    PackageLevel.ADVANCED,
    PackageLevel.FULL,
  ];

  ngOnInit(): void {
    // Pobierz suffix z URL
    this.suffix = this.route.snapshot.paramMap.get('suffix') || '';

    if (!this.suffix) {
      this.error = this.i18n.instant('service_profile.errors.invalid_url');
      this.isLoading = false;
      return;
    }

    this.route.data.pipe(takeUntil(this.destroy$)).subscribe((data) => {
      const profileData = data[
        'profileData'
      ] as ServiceProfileResolvedData | null;
      if (profileData) {
        this.initializeFromResolvedData(profileData);
      } else {
        // Serwis nie istnieje pod tym adresem - renderujemy stan błędu w miejscu (żadnej
        // nawigacji: podczas SSR router.navigate()/setTimeout(...navigate) blokuje
        // renderowanie na kilka sekund, patrz historia tego pliku). Zamiast tego: prawdziwy
        // status 404 (jak send404() w guest-reservation-form.component.ts) + noindex.
        this.error = this.i18n.instant(
          'service_profile.errors.service_not_found',
        );
        this.isLoading = false;
        this.serverResponse?.status(404);
        this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
      }
    });
  }

  /**
   * Inicjalizuje komponent danymi z resolvera
   * Resolver pobiera dane PRZED renderowaniem, więc AI crawlery widzą pełny HTML
   */
  private initializeFromResolvedData(data: ServiceProfileResolvedData): void {
    this.serviceId = data.serviceId;
    this.publicInfo = data.publicInfo;
    this.activeStatus = data.activeStatus;
    this.openingHours = data.openingHours;
    this.pricelist = data.pricelist;
    this.availableItems = data.availableItems;
    this.packagesConfig = data.packagesConfig;
    this.bikeTypes = data.bikeTypes;
    this.logoUrl = data.logoUrl;
    this.reviews = data.reviews;

    // Wyciągnij pakiety z config
    if (this.packagesConfig?.packages) {
      this.packages = this.packagesConfig.packages;
    }

    // Ustaw domyślny typ roweru
    if (
      this.packagesConfig?.defaultBikeType &&
      this.bikeTypes.includes(this.packagesConfig.defaultBikeType)
    ) {
      this.selectedBikeType = this.packagesConfig.defaultBikeType;
    } else if (this.bikeTypes.length > 0) {
      this.selectedBikeType = this.bikeTypes[0];
    }
    this.updateFilteredPackages();

    this.isLoading = false;
    this.updateSeoForSection();
    this.updateStructuredData();

    // Obrazy ładujemy tylko w przeglądarce (nie blokują SSR)
    if (this.isBrowser) {
      this.loadServiceImages();
    }
  }

  private updateSeoForSection(): void {
    if (!this.publicInfo || !this.suffix) return;

    const serviceName = this.publicInfo.name;
    const city = this.publicInfo.city;
    const district = this.publicInfo.district;
    const locationLabel = district ? `${city} ${district}` : city;
    const title = `${serviceName} – serwis rowerowy ${locationLabel} | CycloPick`;

    const keywords: string[] = [
      'serwis rowerowy',
      `serwis rowerowy ${city}`,
      'naprawa rowerów',
      `naprawa rowerów ${city}`,
      serviceName,
      'warsztat rowerowy',
      'mechanik rowerowy',
      'kontakt',
      'adres serwisu',
    ];
    if (district) {
      keywords.push(
        `serwis rowerowy ${locationLabel}`,
        `naprawa rowerów ${district}`,
      );
    }

    const parts: string[] = [
      `${serviceName} – serwis rowerowy ${locationLabel}.`,
    ];
    if (
      this.activeStatus?.pricelistActive ||
      this.activeStatus?.packagesActive
    ) {
      parts.push('Sprawdź cennik i pakiety serwisowe.');
      keywords.push('cennik serwisu rowerowego', 'ceny naprawy rowerów');
    }
    if (this.activeStatus?.openingHoursActive) {
      parts.push('Godziny otwarcia.');
      keywords.push('godziny otwarcia');
    }
    if (this.publicInfo.transportAvailable) {
      parts.push('Odbiór roweru z domu.');
      keywords.push('odbiór roweru z domu', 'transport roweru');
    }
    if (this.publicInfo.reservationAvailable) {
      parts.push('Rezerwacja online.');
      keywords.push('rezerwacja serwisu online');
    }
    const description = parts.join(' ');

    this.seoService.updateFullSeoTags(
      {
        title,
        description,
        image: this.logoUrl || this.defaultLogoUrl,
        type: 'profile',
        keywords,
      },
      `/${this.suffix}`,
    );
  }

  private async loadServiceImages(): Promise<void> {
    if (!this.serviceId) {
      // Brak serviceId - użyj domyślnych obrazów od razu
      this.logoUrl = this.defaultLogoUrl;
      this.aboutUsImageUrl = this.defaultAboutUsUrl;
      this.openingHoursImageUrl = this.defaultOpeningHoursUrl;
      this.imagesLoading = false;
      return;
    }

    // Załaduj wszystkie obrazy równolegle
    const [logoResult, aboutUsResult, openingHoursResult] =
      await Promise.allSettled([
        this.profileService.getServiceImage(this.serviceId, 'LOGO').toPromise(),
        this.profileService
          .getServiceImage(this.serviceId, 'ABOUT_US')
          .toPromise(),
        this.profileService
          .getServiceImage(this.serviceId, 'OPENING_HOURS')
          .toPromise(),
      ]);

    // Ustaw LOGO (lub domyślne)
    if (logoResult.status === 'fulfilled' && logoResult.value?.url) {
      this.logoUrl = logoResult.value.url;
    } else {
      this.logoUrl = this.defaultLogoUrl;
    }

    // Ustaw ABOUT_US (lub domyślne)
    if (aboutUsResult.status === 'fulfilled' && aboutUsResult.value?.url) {
      this.aboutUsImageUrl = aboutUsResult.value.url;
    } else {
      this.aboutUsImageUrl = this.defaultAboutUsUrl;
    }

    // Ustaw OPENING_HOURS (lub domyślne)
    if (
      openingHoursResult.status === 'fulfilled' &&
      openingHoursResult.value?.url
    ) {
      this.openingHoursImageUrl = openingHoursResult.value.url;
    } else {
      this.openingHoursImageUrl = this.defaultOpeningHoursUrl;
    }

    // Zakończ ładowanie
    this.imagesLoading = false;
  }

  // Czas oczekiwania na wykonanie serwisu w przedziałach — ta sama wartość co na kartach listy
  formatWaitingTime(hours: number | null | undefined): string {
    return formatServiceDurationBucket(hours);
  }

  formatReviewDate(dateStr: string): string {
    return new Date(dateStr).toLocaleDateString('pl-PL', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }

  // Zwykły href="#opinie" nawigowałby do "/" + hash (<base href="/"> rozstrzyga bare fragment
  // względem base, nie bieżącej ścieżki) — dlatego scrollujemy ręcznie
  scrollToReviews(event: Event): void {
    event.preventDefault();
    if (!this.isBrowser) return;
    document
      .getElementById('opinie')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Parametry opinii (courtesy/priceTransparency/turnaround/repairQuality) to średnia z odpowiedzi
  // tak/nie o różnej maksymalnej wadze (0.5 albo 1) — przeliczamy na % pozytywnych odpowiedzi.
  scoreToPercent(
    avgScore: number | null | undefined,
    maxScore: number,
  ): number | null {
    if (avgScore == null) return null;
    return Math.round((avgScore / maxScore) * 100);
  }

  // totalScore (suma 5 odpowiedzi tak/nie po 0.5 i oceny końcowej) to już skala gwiazdek 0-5 —
  // zaokrąglamy tylko do jednego miejsca po przecinku
  scoreToStars(totalScore: number | null | undefined): number | null {
    if (totalScore == null) return null;
    return Math.round(totalScore * 10) / 10;
  }

  // Metoda do zmiany typu roweru w pakietach
  onBikeTypeChange(bikeType: string): void {
    this.selectedBikeType = bikeType;
    this.updateFilteredPackages();
  }

  private updateFilteredPackages(): void {
    this.filteredPackages = filterPackagesByBikeType(
      this.packages,
      this.selectedBikeType,
    );
  }

  // Pobiera pakiet dla danego poziomu
  getPackageForLevel(level: PackageLevel): ServicePackageDto | null {
    return this.filteredPackages.find((p) => p.packageLevel === level) || null;
  }

  /** Pakiety widoczne dla wybranego typu roweru — od 0 do 3 (po jednym na poziom) */
  get visiblePackages(): ServicePackageDto[] {
    return this.packageLevels
      .map((level) => this.getPackageForLevel(level))
      .filter((pkg): pkg is ServicePackageDto => pkg !== null);
  }

  /** Opis pakietu rozbity na linie — kilka linii wyświetlamy jako listę z ptaszkami */
  getPackageLines(pkg: ServicePackageDto): string[] {
    return (pkg.description || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  /** Najniższa cena aktywnego pakietu — "Przegląd od" w nagłówku profilu */
  get cheapestPackagePrice(): number | null {
    if (!this.activeStatus?.packagesActive) return null;
    const prices = this.packages
      .filter((pkg) => pkg.active && pkg.price > 0)
      .map((pkg) => pkg.price);
    return prices.length > 0 ? Math.min(...prices) : null;
  }

  // ===== NAGŁÓWEK PROFILU (hero) =====

  /** Czy opis serwisu jest na tyle długi, że zwijamy go z przyciskiem "Czytaj więcej" */
  descriptionExpanded = false;

  get isLongDescription(): boolean {
    return (this.publicInfo?.description?.length ?? 0) > 420;
  }

  /** Ocena do pokazania w nagłówku: z sekcji opinii, a gdy jej nie ma — ze statystyk serwisu */
  get heroRating(): { value: number; count: number } | null {
    const fromReviews = this.scoreToStars(this.reviews?.avgTotalScore);
    if (fromReviews != null && this.reviews && this.reviews.reviewCount > 0) {
      return { value: fromReviews, count: this.reviews.reviewCount };
    }
    if (this.publicInfo?.reviewCount && this.publicInfo.averageRating != null) {
      return {
        value: this.publicInfo.averageRating,
        count: this.publicInfo.reviewCount,
      };
    }
    return null;
  }

  /** "★★★★☆" — zaokrąglone do pełnych gwiazdek */
  starString(value: number | null | undefined): string {
    const full = Math.max(0, Math.min(5, Math.round(value ?? 0)));
    return '★'.repeat(full) + '☆'.repeat(5 - full);
  }

  /** "1 opinia" / "2 opinie" / "5 opinii" */
  reviewCountLabel(count: number): string {
    if (count === 1) return '1 opinia';
    const lastDigit = count % 10;
    const lastTwo = count % 100;
    if (lastDigit >= 2 && lastDigit <= 4 && !(lastTwo >= 12 && lastTwo <= 14))
      return `${count} opinie`;
    return `${count} opinii`;
  }

  /** Dzisiejszy dzień tygodnia w Polsce (serwer SSR i przeglądarka liczą to tak samo) */
  private get todayKey(): DayOfWeek {
    const weekday = new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      timeZone: 'Europe/Warsaw',
    });
    return weekday.toLowerCase() as DayOfWeek;
  }

  isToday(dayKey: DayOfWeek): boolean {
    return dayKey === this.todayKey;
  }

  /** "Dziś otwarte 11:00–18:30" / "Dziś zamknięte" — null, gdy serwis nie podaje godzin otwarcia */
  get todayHoursLabel(): string | null {
    if (!this.activeStatus?.openingHoursActive || !this.openingHours)
      return null;
    const interval = this.getDayInterval(this.todayKey);
    return interval
      ? `Dziś otwarte ${interval.openTime}–${interval.closeTime}`
      : 'Dziś zamknięte';
  }

  get isOpenToday(): boolean {
    return !!this.getDayInterval(this.todayKey);
  }

  /** Ulica i numer — do nagłówka profilu */
  get shortAddress(): string {
    if (!this.publicInfo?.street) return '';
    const number = [
      this.publicInfo.building,
      this.publicInfo.flat ? `/${this.publicInfo.flat}` : '',
    ]
      .filter(Boolean)
      .join('');
    return `${this.publicInfo.street} ${number}`.trim();
  }

  // Zwraca nazwę wyświetlaną pakietu
  getPackageDisplayName(pkg: ServicePackageDto): string {
    return pkg.customName || pkg.packageLevelDisplayName;
  }

  // Pomocnicza metoda do formatowania cennika
  getPricelistByCategories(): Array<{
    category: string;
    items: Array<{ name: string; price: number }>;
  }> {
    if (!this.pricelist || !this.availableItems) return [];

    return this.availableItems
      .map((categoryData) => {
        const items = categoryData.items
          .filter((item: any) => this.pricelist!.items[item.id])
          .map((item: any) => ({
            name: item.name,
            price: this.pricelist!.items[item.id],
          }));

        return {
          category: categoryData.category.name,
          items: items,
        };
      })
      .filter((cat) => cat.items.length > 0);
  }

  // Pomocnicze metody dla wyświetlania danych
  // Slug strony miasta (/serwisy/{slug}) — tylko dla miast z listy seoCities
  private findCitySlug(
    cityName: string | undefined | null,
  ): string | undefined {
    if (!cityName) return undefined;
    return environment.settings.seoCities.find(
      (c) => c.name.toLowerCase() === cityName.trim().toLowerCase(),
    )?.slug;
  }

  get breadcrumbItems(): { label: string; url?: string }[] {
    const items: { label: string; url?: string }[] = [
      { label: 'Strona główna', url: '/' },
    ];

    const cityName = this.publicInfo?.city;
    const citySlug = this.findCitySlug(cityName);
    if (cityName && citySlug) {
      // SEO: anchor z frazą "Serwis rowerowy {miasto}" wzmacnia stronę miasta
      items.push({
        label: `Serwis rowerowy ${cityName.trim()}`,
        url: `/serwisy/${citySlug}`,
      });
    } else {
      items.push({ label: 'Serwisy rowerowe', url: '/serwisy' });
      if (cityName) items.push({ label: cityName });
    }

    if (this.publicInfo) {
      items.push({ label: this.publicInfo.name });
    }

    return items;
  }

  getFullAddress(): string {
    if (!this.publicInfo) return '';

    const parts = [
      this.publicInfo.street,
      this.publicInfo.building,
      this.publicInfo.flat,
      this.publicInfo.postalCode,
      this.publicInfo.city,
    ].filter(Boolean);

    return parts.join(', ');
  }

  hasContactInfo(): boolean {
    if (!this.publicInfo) return false;
    return !!(
      this.publicInfo.email ||
      this.publicInfo.phoneNumber ||
      this.publicInfo.website
    );
  }

  hasSocialMedia(): boolean {
    if (!this.publicInfo) return false;
    return !!(
      this.publicInfo.facebook ||
      this.publicInfo.instagram ||
      this.publicInfo.tiktok ||
      this.publicInfo.youtube ||
      this.publicInfo.website
    );
  }

  navigateToServiceOnMap(): void {
    if (!this.publicInfo?.latitude || !this.publicInfo?.longitude) return;
    this.router.navigate(['/mapa-serwisow'], {
      queryParams: {
        lat: this.publicInfo.latitude,
        lng: this.publicInfo.longitude,
        zoom: 16,
        serviceId: this.serviceId,
      },
    });
  }

  getDayInterval(dayKey: DayOfWeek): DayInterval | null {
    if (!this.openingHours) return null;

    // Sprawdź czy są intervals (format z intervals object)
    if (this.openingHours.intervals) {
      const upperKey = dayKey.toUpperCase();
      if (this.openingHours.intervals[upperKey]) {
        return this.openingHours.intervals[upperKey];
      }
    }

    // Sprawdź czy są bezpośrednie pola (format: monday, tuesday, etc.)
    const dayHours = this.openingHours[dayKey];
    if (dayHours && !dayHours.closed && dayHours.open && dayHours.close) {
      return {
        openTime: dayHours.open,
        closeTime: dayHours.close,
      };
    }

    return null;
  }

  getWebsiteUrl(url: string): string {
    if (!url) return '';
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      return 'https://' + url;
    }
    return url;
  }

  getInstagramUrl(handle: string): string {
    if (!handle) return '';
    if (handle.startsWith('http://') || handle.startsWith('https://')) {
      return handle;
    }
    const username = handle.startsWith('@') ? handle.slice(1) : handle;
    return `https://www.instagram.com/${username}`;
  }

  // Metoda pomocnicza do tłumaczeń (dla template)
  t(key: string): string {
    return this.i18n.instant(key);
  }

  /**
   * ✅ NOWA METODA: Aktualizacja SEO i JSON-LD Structured Data
   *
   * Używa zrefaktoryzowanego SchemaOrgHelper z BikeRepairShop
   */
  private updateStructuredData(): void {
    if (!this.publicInfo) {
      console.warn(
        '[ServiceProfile] Brak publicInfo - pomijam structured data',
      );
      return;
    }

    const serviceName = this.publicInfo.name;
    const city = this.publicInfo.city || 'Polska';
    const description = this.publicInfo.description;

    // 1. Przygotuj dane dla BikeRepairShop schema
    const bikeShopData: BikeRepairShopData = {
      name: serviceName,
      description:
        description || `Profesjonalny serwis rowerowy ${serviceName}`,
      image: this.logoUrl ?? undefined,
      address: {
        street: `${this.publicInfo.street} ${this.publicInfo.building}${this.publicInfo.flat ? '/' + this.publicInfo.flat : ''}`,
        city: this.publicInfo.city || 'Polska',
        postalCode: this.publicInfo.postalCode || '00-000',
        country: 'PL',
      },
      url: `https://www.cyclopick.pl/${this.suffix}`,
      telephone: this.publicInfo.phoneNumber || undefined,
      email: this.publicInfo.email || undefined,
    };

    // 2. Dodaj współrzędne geograficzne (jeśli dostępne)
    if (this.publicInfo.latitude && this.publicInfo.longitude) {
      bikeShopData.geo = {
        latitude: this.publicInfo.latitude,
        longitude: this.publicInfo.longitude,
      };
    }

    // 3. Dodaj godziny otwarcia (jeśli dostępne)
    if (this.openingHours && this.activeStatus?.openingHoursActive) {
      bikeShopData.openingHours = this.convertOpeningHoursToSchema();
    }

    // 4. Dodaj zakres cenowy (uwzględnia cennik i pakiety)
    bikeShopData.priceRange = this.estimatePriceRange();

    // 5. Dodaj ocenę (jeśli dostępna) — te same dane co w widocznej sekcji opinii na stronie
    const totalScore = this.reviews?.avgTotalScore;
    if (totalScore != null && this.reviews && this.reviews.reviewCount > 0) {
      bikeShopData.aggregateRating = {
        ratingValue: this.scoreToStars(totalScore)!,
        reviewCount: this.reviews.reviewCount,
      };
    }

    // 6. Dodaj linki do social media jako sameAs
    const sameAs: string[] = [];
    if (this.publicInfo.facebook) {
      sameAs.push(this.getWebsiteUrl(this.publicInfo.facebook));
    }
    if (this.publicInfo.instagram) {
      sameAs.push(this.getWebsiteUrl(this.publicInfo.instagram));
    }
    if (this.publicInfo.tiktok) {
      sameAs.push(this.getWebsiteUrl(this.publicInfo.tiktok));
    }
    if (this.publicInfo.youtube) {
      sameAs.push(this.getWebsiteUrl(this.publicInfo.youtube));
    }
    if (this.publicInfo.website) {
      sameAs.push(this.getWebsiteUrl(this.publicInfo.website));
    }
    if (sameAs.length > 0) {
      bikeShopData.sameAs = sameAs;
    }

    // 7. Dodaj pakiety serwisowe jako offers
    if (
      this.packages &&
      this.packages.length > 0 &&
      this.activeStatus?.packagesActive
    ) {
      bikeShopData.offers = this.packages
        .filter((pkg) => pkg.active)
        .map((pkg) => ({
          name: pkg.customName || pkg.displayName,
          description: pkg.description || undefined,
          price: pkg.price,
        }));
    }

    // 8. Generuj schema i dodaj do DOM
    const serviceUrl = `https://www.cyclopick.pl/${this.suffix}`;
    const bookingUrl = this.publicInfo.reservationAvailable
      ? `https://www.cyclopick.pl/${this.suffix}/zarezerwuj`
      : undefined;

    const bikeShopSchema = SchemaOrgHelper.generateBikeRepairShop(
      bikeShopData,
      bookingUrl,
    );

    if (bikeShopSchema) {
      // Ten sam układ co widoczny breadcrumb (breadcrumbItems)
      const citySlug = this.findCitySlug(city);
      const cityCrumb = citySlug
        ? {
            name: `Serwis rowerowy ${city.trim()}`,
            url: `https://www.cyclopick.pl/serwisy/${citySlug}`,
          }
        : { name: 'Serwisy rowerowe', url: 'https://www.cyclopick.pl/serwisy' };

      const breadcrumb = SchemaOrgHelper.generateBreadcrumb([
        { name: 'Strona główna', url: 'https://www.cyclopick.pl/' },
        cityCrumb,
        { name: serviceName, url: serviceUrl },
      ]);

      const schemas: any[] = [bikeShopSchema];

      if (breadcrumb) {
        schemas.push(breadcrumb);
      }

      this.seoService.addMultipleStructuredData(schemas);
    }
  }

  /**
   * Konwertuje godziny otwarcia z API na format Schema.org
   */
  private convertOpeningHoursToSchema(): SchemaOpeningHours[] {
    if (!this.openingHours) return [];

    const schemaHours: SchemaOpeningHours[] = [];

    const dayMapping: { [key: string]: SchemaDayOfWeek } = {
      monday: SchemaDayOfWeek.Monday,
      tuesday: SchemaDayOfWeek.Tuesday,
      wednesday: SchemaDayOfWeek.Wednesday,
      thursday: SchemaDayOfWeek.Thursday,
      friday: SchemaDayOfWeek.Friday,
      saturday: SchemaDayOfWeek.Saturday,
      sunday: SchemaDayOfWeek.Sunday,
    };

    this.daysOfWeek.forEach(({ key }) => {
      const interval = this.getDayInterval(key);

      if (interval && interval.openTime && interval.closeTime) {
        const schemaDay = dayMapping[key];

        if (schemaDay) {
          schemaHours.push({
            dayOfWeek: schemaDay,
            opens: interval.openTime,
            closes: interval.closeTime,
          });
        }
      }
    });

    return schemaHours;
  }

  /**
   * Estymuje zakres cenowy na podstawie cennika i pakietów
   * Zwraca format "PLN min-max" dla najlepszej precyzji
   *
   * @returns Zakres cenowy w formacie "PLN 50-300" lub "$$" jako fallback
   */
  private estimatePriceRange(): string {
    if (!this.packages || this.packages.length === 0) {
      return '$$';
    }

    const prices = this.packages
      .filter((pkg) => pkg.active && pkg.price > 0)
      .map((pkg) => pkg.price);

    if (prices.length === 0) {
      return '$$';
    }

    const min = Math.round(Math.min(...prices));
    const max = Math.round(Math.max(...prices));
    return `PLN ${min}-${max}`;
  }

  /**
   * Cleanup przy niszczeniu komponentu
   */
  ngOnDestroy(): void {
    // Usuń JSON-LD structured data przy przechodzeniu do innej strony
    this.seoService.removeStructuredData();

    // Cleanup subskrypcji
    this.destroy$.next();
    this.destroy$.complete();
  }
}
