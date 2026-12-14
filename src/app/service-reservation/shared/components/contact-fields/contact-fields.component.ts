import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { FormGroup, ReactiveFormsModule } from '@angular/forms';

/** Karta „Dane kontaktowe" (imię, nazwisko, e-mail, telefon) — niewidoczna dla zalogowanego klienta. */
@Component({
  selector: 'app-contact-fields',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './contact-fields.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../../reservation-form.shared.css'],
})
export class ContactFieldsComponent {
  @Input({ required: true }) form!: FormGroup;
  /** Numer karty w nagłówku. */
  @Input() cardNumber: number | null = null;

  isInvalid(field: string): boolean {
    const f = this.form.get(field);
    return !!(f?.invalid && (f.dirty || f.touched));
  }
}
