// src/app/transport-orders/transport-order-form.component.ts
import {
  Component,
  OnInit,
  OnDestroy,
  inject,
  PLATFORM_ID,
  HostListener,
  ChangeDetectionStrategy,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import {
  ReactiveFormsModule,
  FormBuilder,
  FormGroup,
  FormArray,
  FormControl,
  Validators,
  AbstractControl,
  ValidationErrors,
} from '@angular/forms';
import { ActivatedRoute, Router, NavigationStart } from '@angular/router';
import { Meta } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { NotificationService } from '../core/notification.service';
import { SSR_RESPONSE } from '../core/ssr-tokens';
import { TransportOrderService } from './transport-order.service';
import { EnumerationService } from '../core/enumeration.service';
import { I18nService } from '../core/i18n.service';
import { SessionSyncService } from '../core/session-sync.service';
import { environment } from '../environments/environments';
import { BicycleFormData, BicycleData } from '../shared/models/bicycle.model';
import { OfficeAddressDto } from '../shared/models/office-address.model';
import { TRANSPORT_PRICING } from '../shared/constants/transport-pricing.constants';
import { DiscountService } from '../shared/services/discount.service';
import { BikeTypeFieldComponent } from '../shared/bike-type-field/bike-type-field.component';
import { BikePhotoFieldComponent } from '../shared/bike-photo-field/bike-photo-field.component';

type PickupType = 'ADDRESS' | 'OFFICE';

@Component({
  selector: 'app-transport-order-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, BikeTypeFieldComponent, BikePhotoFieldComponent],
  templateUrl: './transport-order-form.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./transport-order-form.component.css'],
})
export class TransportOrderFormComponent implements OnInit, OnDestroy {
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private notificationService = inject(NotificationService);
  private transportOrderService = inject(TransportOrderService);
  private enumerationService = inject(EnumerationService);
  private i18n = inject(I18nService);
  private sessionSyncService = inject(SessionSyncService);
  private platformId = inject(PLATFORM_ID);
  private discountService = inject(DiscountService);
  private meta = inject(Meta);
  private serverResponse = inject(SSR_RESPONSE, { optional: true });

  /** UWAGA: nigdy nie wywołuj router.navigate()/setTimeout(...navigate) w ścieżce
   * ładowania danych bez isPlatformBrowser - podczas SSR blokuje renderowanie na kilka
   * sekund. Przy "nie znaleziono" ustaw this.error (szablon ma już *ngIf="error && !loading")
   * i wywołaj notFound404() poniżej, zamiast nawigować. */
  private notFound404(): void {
    this.serverResponse?.status(404);
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
  }

  private routerSub: Subscription | null = null;
  private sessionSyncSent = false;

  // Multi-step form management
  currentStep = 1;
  totalSteps = 3;

  // Data
  selectedServiceInfo: any = {};
  bicyclesList: BicycleData[] = [];
  actualTransportCost: number | null = null;
  brands: string[] = [];
  loadingBrands = true;
  cities: string[] = [];
  loadingCities = true;

  // Date constraints
  minDate: string;
  maxDate: string;

  // Forms for each step
  bicyclesForm: FormGroup;
  contactAndTransportForm: FormGroup;

  // Terms acceptance control
  termsAcceptedControl = new FormControl(false, [Validators.requiredTrue]);

  // Discount Coupon Properties
  discountCouponControl = new FormControl('');
  isApplyingCoupon = false;
  couponMessage: string | null = null;
  isCouponInvalid = false;
  finalTransportPrice: number | null = null;
  // Cena JEDNEJ dodatkowej roweru po rabacie — ustawione tylko gdy kupon WHOLE_ORDER obniża też
  // cenę dodatkowych rowerów; w przeciwnym razie dodatkowe rowery kosztują tyle co bez kuponu.
  discountedAdditionalBikePrice: number | null = null;

  // Brand autocomplete
  activeBrandDropdown: number | null = null;
  filteredBrands: string[] = [];
  showAllBrands = false;

  // State
  loading = false;
  submitting = false;
  error: string | null = null;

  // Suffix serwisu (do nawigacji)
  serviceSuffix: string | null = null;

  // Transport availability states
  transportNotAvailable = false; // serwis za daleko (transportAvailable = false && city != Kraków)
  transportComingSoon = false; // serwis w Krakowie ale transport jeszcze niedostępny

  // Pickup type selection
  pickupType: PickupType = 'ADDRESS';

  // Office address autocomplete
  officeAddresses: OfficeAddressDto[] = [];
  filteredOffices: OfficeAddressDto[] = [];
  showOfficeDropdown = false;
  selectedOffice: OfficeAddressDto | null = null;
  officeNameControl = new FormControl('');

  // Expose environment links for template
  readonly links = environment.links;

  constructor() {
    // Ustawienie dat z environment
    const tomorrow = new Date();
    tomorrow.setDate(
      tomorrow.getDate() + environment.settings.transport.minDaysInAdvance,
    );
    this.minDate = tomorrow.toISOString().split('T')[0];

    const maxDate = new Date();
    maxDate.setDate(
      maxDate.getDate() + environment.settings.transport.maxDaysInAdvance,
    );
    this.maxDate = maxDate.toISOString().split('T')[0];

    // Initialize forms
    this.bicyclesForm = this.fb.group({
      bicycles: this.fb.array([]),
    });

    this.contactAndTransportForm = this.fb.group({
      // Dane kontaktowe
      clientFirstName: ['', [Validators.required, Validators.minLength(2)]],
      clientLastName: ['', [Validators.required, Validators.minLength(2)]],
      clientEmail: ['', [Validators.required, Validators.email]],
      clientPhone: [
        '',
        [
          Validators.required,
          Validators.pattern(
            new RegExp(
              `^\\d{${environment.settings.validation.phoneNumberLength}}$`,
            ),
          ),
        ],
      ],

      // Szczegóły transportu
      pickupDate: ['', [Validators.required, this.dateValidator.bind(this)]],

      // ROZBITY ADRES
      pickupStreet: [
        '',
        [
          Validators.required,
          Validators.minLength(environment.settings.validation.minModelLength),
        ],
      ],
      pickupBuildingNumber: ['', [Validators.required]],
      pickupCity: ['', [Validators.required]],
      pickupPostalCode: [
        '',
        [Validators.pattern(environment.settings.validation.postalCodePattern)],
      ],

      additionalNotes: [''],
    });
  }

  // Validator sprawdzający czy wybrana data to niedziela-czwartek
  dateValidator(control: AbstractControl): ValidationErrors | null {
    if (!control.value) {
      return null;
    }

    const selectedDate = new Date(control.value + 'T00:00:00');
    const dayOfWeek = selectedDate.getDay();

    // Sprawdź czy dzień jest w dozwolonych dniach z environment
    if (!environment.settings.transport.allowedDays.includes(dayOfWeek)) {
      return { invalidDay: true };
    }

    return null;
  }

  ngOnInit(): void {
    this.loadServiceInfo();
    this.loadBrands();
    this.loadCities();
    this.loadOfficeAddresses();
    this.addBicycleToForm();

    if (isPlatformBrowser(this.platformId)) {
      this.routerSub = this.router.events
        .pipe(filter((e) => e instanceof NavigationStart))
        .subscribe(() => this.sendSessionSync());
    }
  }

  private loadServiceInfo(): void {
    const suffix = this.route.snapshot.paramMap.get('suffix');

    if (suffix) {
      this.serviceSuffix = suffix;
      this.loadServiceBySuffix(suffix);
    } else if (isPlatformBrowser(this.platformId)) {
      // Fallback dla starych URL-i: /order-transport?serviceId=X. Wymaga zapytania do
      // backendu (serviceId -> suffix), więc nie da się tego bezpiecznie przekierować
      // podczas SSR bez większej przebudowy - ograniczone do przeglądarki (te URL-e
      // z query-param praktycznie nie mają wartości SEO/backlinków).
      this.route.queryParams.subscribe((params) => {
        const serviceId = params['serviceId'];
        if (serviceId) {
          this.transportOrderService
            .getSuffixByServiceId(+serviceId)
            .subscribe({
              next: (response) => {
                if (response.suffix) {
                  this.router.navigate(
                    ['/', response.suffix, 'zamow-transport'],
                    { replaceUrl: true },
                  );
                } else {
                  this.loadServiceDetails(serviceId);
                }
              },
              error: () => {
                // Serwis niezarejestrowany — brak sufixu, ładuj szczegóły bezpośrednio po serviceId
                this.loadServiceDetails(serviceId);
              },
            });
        } else {
          this.selectedServiceInfo = { id: null, name: '', address: '' };
          this.notificationService.error(
            this.i18n.instant('transport_order.service_info.error_no_service'),
          );
        }
      });
    }
  }

  private loadServiceBySuffix(suffix: string): void {
    this.loading = true;
    this.transportOrderService.getServiceIdBySuffix(suffix).subscribe({
      next: (response) => {
        if (response.id) {
          this.loadServiceDetails(response.id.toString());
        } else {
          const message = this.i18n.instant(
            'transport_order.service_info.error_service_not_found',
          );
          this.error = message;
          this.notificationService.error(message);
          this.notFound404();
          this.loading = false;
        }
      },
      error: (error) => {
        console.error('Error loading service by suffix:', error);
        const message = this.i18n.instant(
          'transport_order.service_info.error_service_not_found',
        );
        this.error = message;
        this.notificationService.error(message);
        this.notFound404();
        this.loading = false;
      },
    });
  }

  private loadServiceDetails(serviceId: string): void {
    this.loading = true;
    this.transportOrderService.getServiceDetails(+serviceId).subscribe({
      next: (serviceDetails) => {
        if (serviceDetails) {
          // Przekieruj na rezerwację jeśli dostępna
          if (serviceDetails.reservationAvailable && this.serviceSuffix) {
            this.router.navigate(['/', this.serviceSuffix, 'zarezerwuj'], {
              replaceUrl: true,
            });
            return;
          }

          // Sprawdź dostępność transportu
          if (!serviceDetails.transportAvailable) {
            const isKrakow = serviceDetails.city?.toLowerCase() === 'kraków';
            if (isKrakow) {
              // Serwis w Krakowie - transport będzie dostępny wkrótce
              this.transportComingSoon = true;
              this.selectedServiceInfo = {
                id: serviceDetails.id,
                name: serviceDetails.name,
                address: this.formatServiceAddress(serviceDetails),
                logoUrl: serviceDetails.logoUrl || null,
              };
            } else {
              // Serwis za daleko
              this.transportNotAvailable = true;
              this.selectedServiceInfo = {
                id: serviceDetails.id,
                name: serviceDetails.name,
                address: this.formatServiceAddress(serviceDetails),
                logoUrl: serviceDetails.logoUrl || null,
              };
            }
            this.loading = false;
            return;
          }

          this.selectedServiceInfo = {
            id: serviceDetails.id,
            name: serviceDetails.name,
            address: this.formatServiceAddress(serviceDetails),
            logoUrl: serviceDetails.logoUrl || null,
          };
          this.actualTransportCost = serviceDetails.transportCost || null;
          console.log('Service details loaded:', this.selectedServiceInfo);
          console.log('Transport cost:', this.actualTransportCost);
        } else {
          const message = this.i18n.instant(
            'transport_order.service_info.error_service_not_found',
          );
          this.error = message;
          this.notificationService.error(message);
          this.notFound404();
        }
        this.loading = false;
      },
      error: (error) => {
        console.error('Error loading service details:', error);
        const message = this.i18n.instant(
          'transport_order.service_info.error_loading',
        );
        this.error = message;
        this.notificationService.error(message);
        this.notFound404();
        this.loading = false;
      },
    });
  }

  private formatServiceAddress(serviceDetails: any): string {
    let address = serviceDetails.street || '';
    if (serviceDetails.building) address += ' ' + serviceDetails.building;
    if (serviceDetails.flat) address += '/' + serviceDetails.flat;
    if (serviceDetails.city) address += ', ' + serviceDetails.city;
    if (serviceDetails.postalCode) address += ' ' + serviceDetails.postalCode;
    return address.trim();
  }

  private loadBrands(): void {
    this.loadingBrands = true;
    this.enumerationService.getEnumeration('BRAND').subscribe({
      next: (brands) => {
        this.brands = brands;
        this.loadingBrands = false;
      },
      error: () => {
        this.loadingBrands = false;
        this.brands = environment.settings.fallback.brands;
      },
    });
  }

  private loadCities(): void {
    this.loadingCities = true;
    this.enumerationService.getCities().subscribe({
      next: (cities) => {
        this.cities = this.sortCitiesKrakowFirst(cities);
        this.loadingCities = false;
      },
      error: () => {
        this.loadingCities = false;
        this.cities = this.sortCitiesKrakowFirst(
          environment.settings.fallback.cities,
        );
      },
    });
  }

  private loadOfficeAddresses(): void {
    this.transportOrderService.getOfficeAddresses().subscribe({
      next: (offices) => {
        this.officeAddresses = offices;
      },
      error: () => {
        this.officeAddresses = [];
      },
    });
  }

  setPickupType(type: PickupType): void {
    this.pickupType = type;
    this.selectedOffice = null;
    this.officeNameControl.setValue('');
    this.showOfficeDropdown = false;
    this.contactAndTransportForm.get('pickupStreet')?.setValue('');
    this.contactAndTransportForm.get('pickupBuildingNumber')?.setValue('');
    this.contactAndTransportForm.get('pickupCity')?.setValue('');
    this.contactAndTransportForm.get('pickupPostalCode')?.setValue('');
  }

  onOfficeInput(event: Event): void {
    const q = (event.target as HTMLInputElement).value;
    this.officeNameControl.setValue(q, { emitEvent: false });
    if (q.length >= 3) {
      this.filteredOffices = this.officeAddresses.filter((o) =>
        o.name.toLowerCase().includes(q.toLowerCase()),
      );
      this.showOfficeDropdown = this.filteredOffices.length > 0;
    } else {
      this.showOfficeDropdown = false;
      this.filteredOffices = [];
    }
    if (this.selectedOffice) {
      this.selectedOffice = null;
      this.contactAndTransportForm.get('pickupStreet')?.setValue('');
      this.contactAndTransportForm.get('pickupBuildingNumber')?.setValue('');
      this.contactAndTransportForm.get('pickupCity')?.setValue('');
      this.contactAndTransportForm.get('pickupPostalCode')?.setValue('');
    }
  }

  onOfficeBlur(): void {
    setTimeout(() => {
      this.showOfficeDropdown = false;
    }, 200);
  }

  clearOfficeSelection(): void {
    this.selectedOffice = null;
    this.officeNameControl.setValue('');
    this.showOfficeDropdown = false;
    this.filteredOffices = [];
    this.contactAndTransportForm.get('pickupStreet')?.setValue('');
    this.contactAndTransportForm.get('pickupBuildingNumber')?.setValue('');
    this.contactAndTransportForm.get('pickupCity')?.setValue('');
    this.contactAndTransportForm.get('pickupPostalCode')?.setValue('');
  }

  selectOffice(office: OfficeAddressDto): void {
    this.selectedOffice = office;
    this.officeNameControl.setValue(office.name);
    this.contactAndTransportForm.get('pickupStreet')?.setValue(office.street);
    this.contactAndTransportForm
      .get('pickupBuildingNumber')
      ?.setValue(office.building);
    this.contactAndTransportForm.get('pickupCity')?.setValue(office.city);
    this.contactAndTransportForm
      .get('pickupPostalCode')
      ?.setValue(office.postalCode || '');
    this.showOfficeDropdown = false;
  }

  private sortCitiesKrakowFirst(cities: string[]): string[] {
    return [...cities].sort((a, b) => {
      if (a === 'Kraków') return -1;
      if (b === 'Kraków') return 1;
      return a.localeCompare(b, 'pl');
    });
  }

  // Step navigation
  nextStep(): void {
    if (this.isCurrentStepValid()) {
      if (this.currentStep < this.totalSteps) {
        this.currentStep++;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else {
      this.markCurrentFormTouched();
      this.notificationService.warning(
        this.i18n.instant('transport_order.validation.fill_required_fields'),
      );
    }
  }

  prevStep(): void {
    if (this.currentStep > 1) {
      this.currentStep--;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  goToStep(step: number): void {
    if (step <= this.getMaxAccessibleStep()) {
      this.currentStep = step;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  getMaxAccessibleStep(): number {
    if (!this.isStepValid(1)) return 1;
    if (!this.isStepValid(2)) return 2;
    return 3;
  }

  isCurrentStepValid(): boolean {
    switch (this.currentStep) {
      case 1:
        return this.isStepValid(1);
      case 2:
        return this.isStepValid(2);
      case 3:
        return (
          this.isStepValid(1) &&
          this.isStepValid(2) &&
          this.termsAcceptedControl.valid
        );
      default:
        return false;
    }
  }

  isStepValid(step: number): boolean {
    switch (step) {
      case 1:
        return this.bicyclesForm.valid && this.bicyclesArray.length > 0;
      case 2:
        return (
          this.contactAndTransportForm.valid &&
          (this.pickupType !== 'OFFICE' ||
            !!this.officeNameControl.value?.trim())
        );
      case 3:
        return true;
      default:
        return false;
    }
  }

  markCurrentFormTouched(): void {
    switch (this.currentStep) {
      case 1:
        this.markFormGroupTouched(this.bicyclesForm);
        break;
      case 2:
        this.markFormGroupTouched(this.contactAndTransportForm);
        break;
      case 3:
        this.termsAcceptedControl.markAsTouched();
        break;
    }
  }

  private markFormGroupTouched(formGroup: FormGroup | FormArray): void {
    Object.values(formGroup.controls).forEach((control) => {
      if (control instanceof FormGroup || control instanceof FormArray) {
        this.markFormGroupTouched(control);
      } else {
        control?.markAsTouched();
      }
    });
  }

  // Bicycle management
  get bicyclesArray(): FormArray {
    return this.bicyclesForm.get('bicycles') as FormArray;
  }

  addBicycleToForm(): void {
    this.bicyclesArray.push(
      this.fb.group({
        brand: ['', [Validators.required]],
        model: [''],
        type: [''],
        photoToken: [null as string | null],
        description: [''],
      }),
    );
  }

  removeBicycleFromForm(index: number): void {
    if (this.bicyclesArray.length > 1) {
      this.bicyclesArray.removeAt(index);
    }
  }

  // Brand autocomplete methods
  onBrandInput(index: number): void {
    const value = this.bicyclesArray.at(index)?.get('brand')?.value || '';
    this.showAllBrands = false;
    if (value.length >= 3) {
      this.filteredBrands = this.brands.filter((b) =>
        b.toLowerCase().includes(value.toLowerCase()),
      );
      this.activeBrandDropdown = index;
    } else {
      this.filteredBrands = [];
      this.activeBrandDropdown = null;
    }
  }

  onBrandFocus(index: number): void {
    const value = this.bicyclesArray.at(index)?.get('brand')?.value || '';
    if (value.length >= 3) {
      this.filteredBrands = this.brands.filter((b) =>
        b.toLowerCase().includes(value.toLowerCase()),
      );
      this.activeBrandDropdown = index;
    }
  }

  onBrandBlur(index: number): void {
    setTimeout(() => {
      if (this.activeBrandDropdown === index) {
        this.activeBrandDropdown = null;
        this.filteredBrands = [];
        this.showAllBrands = false;
      }
    }, 200);
  }

  toggleBrandDropdown(index: number, event: Event): void {
    event.preventDefault();
    if (this.activeBrandDropdown === index && this.showAllBrands) {
      this.activeBrandDropdown = null;
      this.filteredBrands = [];
      this.showAllBrands = false;
    } else {
      this.showAllBrands = true;
      this.filteredBrands = [...this.brands];
      this.activeBrandDropdown = index;
    }
  }

  selectBrand(index: number, brand: string): void {
    this.bicyclesArray.at(index)?.get('brand')?.setValue(brand);
    this.activeBrandDropdown = null;
    this.filteredBrands = [];
    this.showAllBrands = false;
  }

  getEstimatedTransportCost(): number {
    const selectedCount = this.getSelectedBicyclesCount();
    if (selectedCount === 0) return 0;
    if (this.actualTransportCost !== null && this.actualTransportCost === 0) {
      return 0;
    }
    const baseCost = this.actualTransportCost ?? 0;
    if (selectedCount === 1) {
      return baseCost;
    }
    return (
      baseCost + (selectedCount - 1) * TRANSPORT_PRICING.additionalBikeCost
    );
  }

  getBaseTransportCost(): number {
    if (this.actualTransportCost !== null && this.actualTransportCost === 0) {
      return 0;
    }
    return this.actualTransportCost ?? 0;
  }

  // Darmowy transport skonfigurowany na serwisie (transportCost === 0) obejmuje wszystkie rowery —
  // dodatkowe rowery nie generują dopłaty w tym przypadku (patrz też getFinalPriceToSend/applyDiscountCoupon).
  getAdditionalBikesCost(): number {
    if (this.actualTransportCost !== null && this.actualTransportCost === 0) {
      return 0;
    }
    const selectedCount = this.getSelectedBicyclesCount();
    if (selectedCount <= 1) return 0;
    return (selectedCount - 1) * TRANSPORT_PRICING.additionalBikeCost;
  }

  getFinalPriceToSend(): number {
    if (this.actualTransportCost !== null && this.actualTransportCost === 0) {
      return 0;
    }
    if (this.finalTransportPrice !== null) {
      const additionalBikes = Math.max(0, this.getSelectedBicyclesCount() - 1);
      const additionalBikeUnitPrice =
        this.discountedAdditionalBikePrice ??
        TRANSPORT_PRICING.additionalBikeCost;
      return (
        this.finalTransportPrice + additionalBikes * additionalBikeUnitPrice
      );
    }
    return this.getEstimatedTransportCost();
  }

  applyDiscountCoupon(): void {
    const couponCode = this.discountCouponControl.value?.trim();
    // Transport już darmowy dla wszystkich rowerów — kupon nie ma nic do obniżenia.
    if (!couponCode || this.isApplyingCoupon || this.actualTransportCost === 0)
      return;

    this.isApplyingCoupon = true;
    this.couponMessage = null;
    this.isCouponInvalid = false;

    const orderDate = this.contactAndTransportForm.get('pickupDate')?.value;
    if (!orderDate) {
      this.notificationService.warning(
        this.i18n.instant('transport_order.discount.select_date_first'),
      );
      this.isApplyingCoupon = false;
      return;
    }

    const baseCost = this.getBaseTransportCost();
    const remainderPrice = this.getAdditionalBikesCost();

    this.discountService
      .applyDiscount({
        coupon: couponCode,
        scope: 'TRANSPORT',
        firstUnitPrice: baseCost,
        remainderPrice,
        orderDate: orderDate,
      })
      .subscribe({
        next: (res) => {
          this.finalTransportPrice = res.firstUnitPrice;
          const additionalBikes = Math.max(
            0,
            this.getSelectedBicyclesCount() - 1,
          );
          this.discountedAdditionalBikePrice =
            additionalBikes > 0 ? res.remainderPrice / additionalBikes : null;
          this.couponMessage = this.i18n.instant(
            'transport_order.discount.coupon_applied',
            { coupon: couponCode },
          );
          this.isCouponInvalid = false;
          this.isApplyingCoupon = false;
        },
        error: () => {
          this.finalTransportPrice = null;
          this.discountedAdditionalBikePrice = null;
          this.couponMessage = this.i18n.instant(
            'transport_order.discount.coupon_invalid',
          );
          this.isCouponInvalid = true;
          this.isApplyingCoupon = false;
        },
      });
  }

  // Form submission
  onSubmit(): void {
    if (
      !this.isStepValid(1) ||
      !this.isStepValid(2) ||
      !this.termsAcceptedControl.valid
    ) {
      this.termsAcceptedControl.markAsTouched();
      this.notificationService.warning(
        this.i18n.instant('transport_order.validation.fill_all_and_accept'),
      );
      return;
    }

    if (!this.selectedServiceInfo.id) {
      this.notificationService.error(
        this.i18n.instant('transport_order.validation.no_service_selected'),
      );
      return;
    }

    const bicyclesData = this.bicyclesForm.value.bicycles as BicycleFormData[];
    const contactAndTransportData = this.contactAndTransportForm.value;

    const bicycleInfo = bicyclesData
      .map(
        (bike, index) =>
          `${this.i18n.instant('transport_order.bicycle_form.bicycle_number')} ${index + 1}: ${bike.brand} ${bike.model || ''} (${bike.type || 'brak typu'})`,
      )
      .join('\n');

    const finalPrice = this.getFinalPriceToSend();

    const userNotes = contactAndTransportData.additionalNotes?.trim() || '';
    const officeLabel =
      this.pickupType === 'OFFICE'
        ? this.officeNameControl.value?.trim()
        : null;
    const officePart = officeLabel
      ? `***** ${officeLabel.toUpperCase()} *****`
      : '';
    const transportNotes = officePart
      ? userNotes
        ? `${officePart}\n${userNotes}`
        : officePart
      : userNotes;

    const orderData: Record<string, unknown> = {
      bicycles: bicyclesData.map((bike) => ({
        brand: bike.brand,
        model: bike.model || '',
        type: bike.type?.trim() || undefined,
        photoToken: bike.photoToken || undefined,
        additionalInfo: bike.description || '',
      })),
      email: contactAndTransportData.clientEmail,
      phone: contactAndTransportData.clientPhone,
      firstName: contactAndTransportData.clientFirstName?.trim() || '',
      lastName: contactAndTransportData.clientLastName?.trim() || '',
      pickupStreet: contactAndTransportData.pickupStreet,
      pickupBuildingNumber: contactAndTransportData.pickupBuildingNumber,
      pickupCity: contactAndTransportData.pickupCity,
      pickupPostalCode: contactAndTransportData.pickupPostalCode,
      pickupDate: contactAndTransportData.pickupDate,
      targetServiceId: this.selectedServiceInfo.id,
      transportPrice: finalPrice,
      transportNotes,
      additionalNotes: bicycleInfo,
      discountCoupon:
        this.finalTransportPrice !== null
          ? this.discountCouponControl.value
          : null,
    };

    if (finalPrice === 0) {
      this.submitting = true;
      this.transportOrderService
        .createGuestTransportOrder(orderData)
        .subscribe({
          next: (response) => {
            this.submitting = false;
            const ids = response.orderIds ?? (response.id ? [response.id] : []);
            this.router.navigate(['/ordersummary'], {
              queryParams: {
                orderIds: ids.join(','),
                token: response.summaryToken,
              },
            });
          },
          error: () => {
            this.submitting = false;
            this.notificationService.error(
              this.i18n.instant('transport_order.validation.submit_error'),
            );
          },
        });
      return;
    }

    this.router.navigate(['/platnosc/podsumowanie'], {
      state: {
        orderType: 'TRANSPORT',
        orderData,
        totalPrice: finalPrice,
        bikeCount: this.getSelectedBicyclesCount(),
      },
    });
  }

  // Helper and display methods
  getFullPickupAddress(): string {
    const form = this.contactAndTransportForm.value;
    return `${form.pickupStreet} ${form.pickupBuildingNumber}, ${form.pickupCity} ${form.pickupPostalCode || ''}`.trim();
  }

  getBicyclesData(): any[] {
    return this.bicyclesArray.value || [];
  }

  getSelectedBicyclesCount(): number {
    return this.getBicyclesData().length;
  }

  goBack(): void {
    this.router.navigate([environment.links.homepage]);
  }

  getBicycleTypes(): string[] {
    return this.i18n.instant('transport_order.bicycle_types') as string[];
  }

  getFrameMaterials(): string[] {
    return this.i18n.instant('transport_order.frame_materials') as string[];
  }

  isFieldInvalid(fieldName: string, formGroup?: FormGroup): boolean {
    const form = formGroup || this.getCurrentForm();
    const field = form.get(fieldName);
    return !!(field?.invalid && (field.dirty || field.touched));
  }

  isBicycleFieldInvalid(i: number, fieldName: string): boolean {
    const field = this.bicyclesArray.at(i)?.get(fieldName);
    return !!(field?.invalid && (field.dirty || field.touched));
  }

  getCurrentForm(): FormGroup {
    return this.currentStep === 1
      ? this.bicyclesForm
      : this.contactAndTransportForm;
  }

  isStepCompleted(step: number): boolean {
    return this.currentStep > step && this.isStepValid(step);
  }

  isStepActive(step: number): boolean {
    return this.currentStep === step;
  }

  isStepAccessible(step: number): boolean {
    return step <= this.getMaxAccessibleStep();
  }

  getStepTitle(step: number): string {
    const stepKeys: { [key: number]: string } = {
      1: 'transport_order.steps.bicycle_data',
      2: 'transport_order.steps.contact_transport',
      3: 'transport_order.steps.summary',
    };
    return this.i18n.instant(stepKeys[step] || '');
  }

  getStepDescription(step: number): string {
    const stepKeys: { [key: number]: string } = {
      1: 'transport_order.step_descriptions.bicycle_data',
      2: 'transport_order.step_descriptions.contact_transport',
      3: 'transport_order.step_descriptions.summary',
    };
    return this.i18n.instant(stepKeys[step] || '');
  }

  // Translation helper for template
  t(key: string, params?: any): string {
    return this.i18n.instant(key, params);
  }

  @HostListener('window:beforeunload')
  onBeforeUnload(): void {
    this.sendSessionSync();
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
  }

  private sendSessionSync(): void {
    if (this.sessionSyncSent) return;
    if (!isPlatformBrowser(this.platformId)) return;
    this.sessionSyncSent = true;

    const contact = this.contactAndTransportForm.value;
    this.sessionSyncService.send({
      firstName: contact.clientFirstName?.trim() || '',
      lastName: contact.clientLastName?.trim() || '',
      email: contact.clientEmail?.trim() || '',
      phone: contact.clientPhone?.trim() || '',
    });
  }
}
