import {
  Component,
  OnInit,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environments';
import { AdminServiceRegistrationService } from '../admin-service-registration.service';
import { debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { Subject } from 'rxjs';

import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AdminService } from '../admin-service';
import { BikeServiceRegisteredDto } from '../../shared/models/bike-service.models';
import { NotificationService } from '../../core/notification.service';

@Component({
  selector: 'app-admin-registered-service-edition',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './admin-registered-service-edition.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./admin-registered-service-edition.component.css'],
})
export class AdminRegisteredServiceEditionComponent implements OnInit {
  private adminService = inject(AdminService);
  private notificationService = inject(NotificationService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);
  private registrationApi = inject(AdminServiceRegistrationService);

  readonly weekDays = [
    { key: 'MONDAY', label: 'Pn' },
    { key: 'TUESDAY', label: 'Wt' },
    { key: 'WEDNESDAY', label: 'Śr' },
    { key: 'THURSDAY', label: 'Czw' },
    { key: 'FRIDAY', label: 'Pt' },
    { key: 'SATURDAY', label: 'Sob' },
    { key: 'SUNDAY', label: 'Nd' },
  ];
  acceptedDays = new Set<string>();
  districts: string[] = [];
  currentLogoUrl: string | null = null;
  logoFile: File | null = null;
  logoPreviewUrl: string | null = null;
  logoError = '';
  removeLogo = false;
  private cityInput$ = new Subject<string>();

  serviceId: number | null = null;
  loading = true;
  saving = false;
  deleting = false;

  editForm: Partial<BikeServiceRegisteredDto> = {};

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.serviceId = parseInt(id, 10);
      this.loadService();
    } else {
      this.notificationService.error('Brak ID serwisu');
      this.goBack();
    }
  }

  private loadService(): void {
    if (!this.serviceId) return;

    this.loading = true;
    this.adminService.getRegisteredServiceDetails(this.serviceId).subscribe({
      next: (service) => {
        this.editForm = { ...service };
        this.loading = false;
        this.loadExtras();
      },
      error: (error) => {
        console.error('Error loading service:', error);
        this.notificationService.error(
          'Nie udało się załadować danych serwisu',
        );
        this.loading = false;
        this.goBack();
      },
    });
  }

  private loadExtras(): void {
    if (!this.serviceId) return;
    this.adminService.getReservationAcceptedDays(this.serviceId).subscribe({
      next: (days) => (this.acceptedDays = new Set(days)),
      error: () =>
        this.notificationService.error('Nie udało się pobrać dni rezerwacji'),
    });
    this.http
      .get<{ url: string }>(
        `${environment.apiUrl}/services/${this.serviceId}/images/LOGO`,
      )
      .subscribe({
        next: (r) => (this.currentLogoUrl = r.url),
        error: () => (this.currentLogoUrl = null),
      });
    this.cityInput$
      .pipe(debounceTime(300), distinctUntilChanged())
      .subscribe((city) => {
        if (city.trim().length < 2) {
          this.districts = [];
          return;
        }
        this.registrationApi.getDistricts(city.trim()).subscribe({
          next: (d) => (this.districts = d),
          error: () => (this.districts = []),
        });
      });
    if (this.editForm.city) this.cityInput$.next(this.editForm.city);
  }

  onCityChange(): void {
    this.cityInput$.next(this.editForm.city ?? '');
  }

  toggleDay(key: string): void {
    if (this.acceptedDays.has(key)) this.acceptedDays.delete(key);
    else this.acceptedDays.add(key);
  }

  onLogoSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.logoError = '';
    if (!file) return;
    if (
      !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(
        file.type.toLowerCase(),
      )
    ) {
      this.logoError = 'Dozwolone formaty: JPG, PNG, WEBP lub GIF.';
      input.value = '';
      return;
    }
    if (file.size > 1024 * 1024) {
      this.logoError = 'Plik jest za duży. Maksymalny rozmiar: 1 MB.';
      input.value = '';
      return;
    }
    if (this.logoPreviewUrl) URL.revokeObjectURL(this.logoPreviewUrl);
    this.logoFile = file;
    this.logoPreviewUrl = URL.createObjectURL(file);
    this.removeLogo = false;
  }

  clearNewLogo(input: HTMLInputElement): void {
    if (this.logoPreviewUrl) URL.revokeObjectURL(this.logoPreviewUrl);
    this.logoFile = null;
    this.logoPreviewUrl = null;
    input.value = '';
  }

  markRemoveLogo(): void {
    this.removeLogo = true;
    this.currentLogoUrl = null;
  }

  private async saveExtras(): Promise<void> {
    const id = this.serviceId!;
    if (this.acceptedDays.size > 0) {
      await firstValueFrom(
        this.adminService.updateReservationAcceptedDays(id, [
          ...this.acceptedDays,
        ]),
      );
    }
    if (this.logoFile) {
      await this.registrationApi.uploadLogo(id, this.logoFile);
    } else if (this.removeLogo) {
      await firstValueFrom(this.registrationApi.deleteLogo(id)).catch(
        () => undefined,
      );
    }
  }

  saveService(): void {
    if (!this.serviceId || this.saving) {
      return;
    }

    // Validation
    if (!this.editForm.name || this.editForm.name.trim().length === 0) {
      this.notificationService.error('Nazwa serwisu jest wymagana');
      return;
    }

    if (!this.editForm.email || !this.isValidEmail(this.editForm.email)) {
      this.notificationService.error('Podaj poprawny adres email');
      return;
    }

    if (this.editForm.reservationAvailable && this.acceptedDays.size === 0) {
      this.notificationService.error(
        'Wybierz co najmniej jeden dzień przyjmowania rezerwacji',
      );
      return;
    }

    this.saving = true;

    const servicePayload = {
      id: this.editForm.id,
      name: this.editForm.name,
      email: this.editForm.email,
      street: this.editForm.street,
      building: this.editForm.building,
      flat: this.editForm.flat,
      postalCode: this.editForm.postalCode,
      city: this.editForm.city,
      latitude: this.editForm.latitude,
      longitude: this.editForm.longitude,
      phoneNumber: this.editForm.phoneNumber,
      transportCost: this.editForm.transportCost,
      transportAvailable: this.editForm.transportAvailable,
      suffix: this.editForm.suffix,
      isRegistered: this.editForm.isRegistered,
      facebook: this.editForm.facebook,
      instagram: this.editForm.instagram,
      tiktok: this.editForm.tiktok,
      youtube: this.editForm.youtube,
      displayEmail: this.editForm.displayEmail,
      displayPhoneNumber: this.editForm.displayPhoneNumber,
      reservationAvailable: this.editForm.reservationAvailable,
      shortName: this.editForm.shortName,
      description: this.editForm.description || null,
      contactPerson: this.editForm.contactPerson || null,
      website: this.editForm.website || null,
      district: this.editForm.district?.trim() || null,
    } as BikeServiceRegisteredDto;

    this.adminService
      .updateRegisteredBikeService(this.serviceId, servicePayload)
      .subscribe({
        next: async () => {
          try {
            await this.saveExtras();
            this.notificationService.success('Serwis został zaktualizowany');
            this.goBack();
          } catch (e) {
            this.notificationService.error(
              'Serwis zapisano, ale nie udało się zapisać dni rezerwacji lub logo',
            );
          }
          this.saving = false;
        },
        error: (error) => {
          console.error('Error updating service:', error);
          this.notificationService.error(this.extractError(error));
          this.saving = false;
        },
      });
  }

  deleteService(): void {
    if (!this.serviceId || this.deleting) {
      return;
    }

    const serviceName = this.editForm.name || 'ten serwis';
    if (
      !confirm(
        `Czy na pewno chcesz usunąć serwis "${serviceName}"?\n\nTej operacji nie można cofnąć!`,
      )
    ) {
      return;
    }

    this.deleting = true;

    this.adminService.deleteBikeService(this.serviceId).subscribe({
      next: (response) => {
        this.notificationService.success('Serwis został usunięty');
        this.deleting = false;
        this.goBack();
      },
      error: (error) => {
        console.error('Error deleting service:', error);
        this.notificationService.error('Nie udało się usunąć serwisu');
        this.deleting = false;
      },
    });
  }

  private extractError(error: any): string {
    const body = error?.error;
    const fieldNames: Record<string, string> = {
      name: 'Nazwa',
      email: 'Email',
      phoneNumber: 'Telefon',
      suffix: 'Sufiks',
      postalCode: 'Kod pocztowy',
      transportCost: 'Koszt transportu',
      street: 'Ulica',
      building: 'Nr budynku',
      flat: 'Nr mieszkania',
      city: 'Miasto',
      district: 'Dzielnica',
      website: 'Strona internetowa',
      contactPerson: 'Osoba kontaktowa',
      description: 'Opis',
      shortName: 'Krótka nazwa',
    };
    if (Array.isArray(body?.errors) && body.errors.length) {
      return (
        'Popraw pola: ' +
        body.errors
          .map((e: string) => {
            const [field, ...rest] = e.split(': ');
            return `${fieldNames[field] ?? field} (${rest.join(': ')})`;
          })
          .join(', ')
      );
    }
    return body?.message || 'Nie udało się zaktualizować serwisu';
  }

  private isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  goBack(): void {
    this.router.navigate(['/admin-services-verification']);
  }

  cancel(): void {
    if (
      confirm(
        'Czy na pewno chcesz anulować? Niezapisane zmiany zostaną utracone.',
      )
    ) {
      this.goBack();
    }
  }
}
