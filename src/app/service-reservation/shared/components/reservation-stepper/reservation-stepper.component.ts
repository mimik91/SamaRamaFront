import {
  Component,
  EventEmitter,
  Input,
  Output,
  ChangeDetectionStrategy,
} from '@angular/core';

@Component({
  selector: 'app-reservation-stepper',
  standalone: true,
  imports: [],
  templateUrl: './reservation-stepper.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./reservation-stepper.component.css'],
})
export class ReservationStepperComponent {
  @Input() currentStep = 1;
  @Input() labels: string[] = ['Dane rezerwacji', 'Podsumowanie i wysyłka'];
  /** Kliknięcie ukończonego kroku — cofa do niego. */
  @Output() stepSelected = new EventEmitter<number>();

  get steps(): number[] {
    return this.labels.map((_, i) => i + 1);
  }

  isCompleted(step: number): boolean {
    return this.currentStep > step;
  }

  isActive(step: number): boolean {
    return this.currentStep === step;
  }

  select(step: number): void {
    if (this.isCompleted(step)) this.stepSelected.emit(step);
  }
}
