import { Component, inject, ChangeDetectionStrategy } from '@angular/core';

import {
  ReactiveFormsModule,
  FormBuilder,
  FormGroup,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../auth.service';
import { VerificationService } from '../verification.service';
import { BikeServiceVerificationService } from '../bike-service-verification.service';
import { RouterModule } from '@angular/router';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterModule],
  templateUrl: './login.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./login.component.css'],
})
export class LoginComponent {
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private router = inject(Router);
  private verificationService = inject(VerificationService);
  private serviceVerificationService = inject(BikeServiceVerificationService);

  loginForm: FormGroup;
  resendVerificationForm: FormGroup;
  errorMessage: string = '';
  successMessage: string = '';
  isSubmitting: boolean = false;
  isResendingVerification: boolean = false;
  showResendVerification: boolean = false;
  verificationResendSuccess: boolean = false;
  showPassword = false;

  constructor() {
    this.loginForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required]],
    });

    this.resendVerificationForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
    });
  }

  goToRegistration() {
    this.router.navigate(['/register']);
  }

  onSubmit() {
    if (this.loginForm.valid) {
      this.isSubmitting = true;
      this.errorMessage = '';
      this.successMessage = 'Próba logowania...';

      const credentials = this.loginForm.value;

      this.authService.loginClient(credentials).subscribe({
        next: (response) => {
          this.successMessage = 'Logowanie udane!';

          // Add a delay to see the success message
          setTimeout(() => {
            console.log('User role:', this.authService.getUserRole());

            // Poprawiona logika przekierowywania z obsługą użytkowników SERVICE
            if (this.authService.isAdmin() || this.authService.isModerator()) {
              this.router.navigate(['/admin-dashboard']);
            } else if (this.authService.isService()) {
              // Dla użytkowników SERVICE sprawdź status weryfikacji
              this.checkServiceVerificationStatus();
            } else if (this.authService.isClient()) {
              this.router.navigate(['/bicycles']);
            } else {
              // Domyślne przekierowanie jeśli nie rozpoznano roli
              this.router.navigate(['/bicycles']);
            }
          }, 1000);
        },
        error: (error) => {
          console.error('Logowanie nie powiodło się', error);

          // Sprawdzenie, czy konto nie jest zweryfikowane
          if (
            error.error &&
            error.error.message &&
            (error.error.message.includes('not verified') ||
              error.error.message.includes('nie zweryfikowane') ||
              error.error.message.includes('nie zostało zweryfikowane'))
          ) {
            this.errorMessage =
              'Konto nie zostało zweryfikowane. Sprawdź swoją skrzynkę email lub kliknij poniżej, aby wysłać link weryfikacyjny ponownie.';
            this.showResendVerification = true;
            // Przenieś email z formularza logowania do formularza ponownego wysyłania
            this.resendVerificationForm.patchValue({
              email: this.loginForm.get('email')?.value,
            });
          } else if (error.status === 429) {
            // blokada po serii nieudanych prób (backend: LoginAttemptService / limit zapytań)
            this.errorMessage =
              error.error?.message ||
              error.error?.error ||
              'Zbyt wiele prób logowania. Spróbuj ponownie za kilkanaście minut.';
          } else {
            this.errorMessage =
              'Logowanie nie powiodło się. Sprawdź dane logowania.';
          }
          this.successMessage = '';
          this.isSubmitting = false;
        },
      });
    } else {
      this.markFormGroupTouched(this.loginForm);
    }
  }

  /**
   * Sprawdza status weryfikacji serwisu dla użytkowników SERVICE
   * Przekierowuje do odpowiedniej strony w zależności od statusu
   */
  private checkServiceVerificationStatus(): void {
    this.serviceVerificationService.checkVerificationStatus().subscribe({
      next: (status) => {
        console.log('Service verification status:', status);

        // Zapisz flagi do ponownego użycia (np. w kalendarzu)
        this.authService.setActiveServiceReservationAvailable(
          status.reservationAvailable ?? false,
        );
        this.authService.setActiveServiceTransportAvailable(
          status.transportAvailable ?? false,
        );

        // 1. Brak przypisanego serwisu
        if (!status.hasService) {
          console.log(
            'Service not assigned, redirecting to pending verification',
          );
          this.router.navigate(['/service-pending-verification']);
          return;
        }

        // 2. Serwis nie jest zweryfikowany (verified: false)
        if (status.verified === false) {
          console.log(
            'Service exists but not verified (verified: false), redirecting to pending verification',
          );
          this.router.navigate(['/service-pending-verification']);
          return;
        }

        // 3. Serwis jest zweryfikowany i ma suffix
        if (status.verified === true && status.suffix) {
          console.log('Service verified with suffix:', status.suffix);
          this.router.navigate([`/${status.suffix}/panel-administratora`]);
          return;
        }

        // 4. Fallback - jeśli coś jest nie tak (brak suffixu mimo weryfikacji)
        console.log('Unexpected state, redirecting to pending verification');
        this.router.navigate(['/service-pending-verification']);
      },
      error: (error) => {
        console.error('Error checking service verification status:', error);
        // W przypadku błędu przekieruj do strony oczekiwania
        this.router.navigate(['/service-pending-verification']);
      },
    });
  }

  // Metoda do ponownego wysłania maila weryfikacyjnego
  resendVerification() {
    if (this.resendVerificationForm.invalid) {
      this.markFormGroupTouched(this.resendVerificationForm);
      return;
    }

    const email = this.resendVerificationForm.get('email')?.value;
    this.isResendingVerification = true;
    this.errorMessage = '';

    this.verificationService.resendVerificationEmail(email).subscribe({
      next: (response) => {
        this.isResendingVerification = false;
        this.verificationResendSuccess = true;
        this.showResendVerification = false;
        this.successMessage =
          'Link weryfikacyjny został wysłany. Sprawdź swoją skrzynkę pocztową.';
      },
      error: (error) => {
        this.isResendingVerification = false;
        this.errorMessage =
          error.error?.message ||
          'Nie udało się wysłać linku weryfikacyjnego. Spróbuj ponownie.';
      },
    });
  }

  // Pomocnicza funkcja do zaznaczenia wszystkich pól jako dotknięte
  private markFormGroupTouched(formGroup: FormGroup) {
    Object.values(formGroup.controls).forEach((control) => {
      control.markAsTouched();
      if (control instanceof FormGroup) {
        this.markFormGroupTouched(control);
      }
    });
  }

  // Funkcja sprawdzająca, czy dane pole formularza jest nieprawidłowe
  isFieldInvalid(formGroup: FormGroup, fieldName: string): boolean {
    const control = formGroup.get(fieldName);
    return control ? control.invalid && control.touched : false;
  }

  // Włączanie/wyłączanie formularza ponownego wysyłania
  toggleResendForm() {
    this.showResendVerification = !this.showResendVerification;
    this.verificationResendSuccess = false;
  }
}
