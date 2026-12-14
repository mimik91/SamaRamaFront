import {
  Component,
  EventEmitter,
  Input,
  Output,
  ChangeDetectionStrategy,
} from '@angular/core';

/** Karta pakietu serwisowego: pozycja cennika (tylko podgląd) albo wybieralna opcja. */
@Component({
  selector: 'app-package-card',
  standalone: true,
  imports: [],
  templateUrl: './package-card.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./package-card.component.css'],
})
export class PackageCardComponent {
  @Input({ required: true }) title = '';
  @Input() description: string | null = null;
  @Input({ required: true }) price = 0;
  @Input() selectable = false;
  @Input() selected = false;
  @Output() picked = new EventEmitter<void>();

  onClick(): void {
    if (this.selectable) this.picked.emit();
  }
}
