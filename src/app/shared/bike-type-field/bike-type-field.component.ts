import { ChangeDetectionStrategy, Component, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { EnumerationService } from '../../core/enumeration.service';

/**
 * Typ roweru: pole tekstowe z rozwijaną listą typów ze słownika (można wybrać z listy albo wpisać własny).
 * Wygląd jak pole „Marka roweru"; wariant `transport` pasuje do formularza zamówienia transportu.
 */
@Component({
  selector: 'app-bike-type-field',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './bike-type-field.component.html',
  styleUrls: ['./bike-type-field.component.css']
})
export class BikeTypeFieldComponent implements OnInit {
  @Input({ required: true }) control!: AbstractControl | null;
  @Input() inputId = 'bike-type';
  @Input() placeholder = 'np. szosa, gravel, MTB';
  /** Etykieta pływająca wewnątrz pola, jak przy marce roweru; pusta = bez etykiety. */
  @Input() label = '';
  @Input() variant: 'reservation' | 'transport' = 'reservation';

  private enumerations = inject(EnumerationService);

  types: string[] = [];
  filtered: string[] = [];
  showDropdown = false;
  focused = false;

  get floating(): boolean {
    return this.focused || !!this.formControl.value;
  }

  get formControl(): FormControl {
    return (this.control ?? new FormControl('')) as FormControl;
  }

  ngOnInit(): void {
    this.enumerations.getEnumeration('BIKE_TYPE').subscribe(values => (this.types = values));
  }

  onInput(): void {
    this.filter(this.formControl.value ?? '');
  }

  onFocus(): void {
    this.focused = true;
    this.filter(this.formControl.value ?? '');
  }

  onBlur(): void {
    this.focused = false;
    setTimeout(() => (this.showDropdown = false), 200);
  }

  toggle(event: Event): void {
    event.preventDefault();
    if (this.showDropdown) {
      this.showDropdown = false;
      return;
    }
    this.filtered = [...this.types];
    this.showDropdown = this.filtered.length > 0;
  }

  select(type: string): void {
    this.formControl.setValue(type);
    this.formControl.markAsDirty();
    this.showDropdown = false;
  }

  private filter(query: string): void {
    const q = query.trim().toLowerCase();
    this.filtered = q ? this.types.filter(t => t.toLowerCase().includes(q)) : [...this.types];
    this.showDropdown = this.filtered.length > 0;
  }
}
