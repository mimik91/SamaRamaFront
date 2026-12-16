import { ChangeDetectionStrategy, ChangeDetectorRef, Component, HostListener, Input, OnDestroy, inject } from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { BikePhotoUploadService } from '../bike-photo-upload.service';

/** Pole zdjęcia roweru: wybór/aparat, podgląd i usunięcie. Do kontrolki trafia token zdjęcia. */
@Component({
  selector: 'app-bike-photo-field',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './bike-photo-field.component.html',
  styleUrls: ['./bike-photo-field.component.css']
})
export class BikePhotoFieldComponent implements OnDestroy {
  /** Kontrolka przechowująca token zdjęcia (string albo pusta). */
  @Input({ required: true }) control!: AbstractControl | null;
  @Input() inputId = 'bike-photo';
  /** Przycisk na całą szerokość kontenera (np. pod kolumnę formularza). */
  @Input() fullWidth = false;

  private uploader = inject(BikePhotoUploadService);
  private cdr = inject(ChangeDetectorRef);

  previewUrl: string | null = null;
  uploading = false;
  previewOpen = false;
  error: string | null = null;

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    this.error = null;
    this.uploading = true;
    try {
      const token = await this.uploader.upload(file);
      this.revokePreview();
      this.previewUrl = URL.createObjectURL(file);
      this.control?.setValue(token);
      this.control?.markAsDirty();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Nie udało się wysłać zdjęcia.';
    } finally {
      this.uploading = false;
      this.cdr.markForCheck();
    }
  }

  openPreview(): void {
    this.previewOpen = true;
  }

  @HostListener('document:keydown.escape')
  closePreview(): void {
    this.previewOpen = false;
  }

  remove(): void {
    this.previewOpen = false;
    this.revokePreview();
    this.control?.setValue(null);
    this.error = null;
  }

  ngOnDestroy(): void {
    this.revokePreview();
  }

  private revokePreview(): void {
    if (this.previewUrl) {
      URL.revokeObjectURL(this.previewUrl);
      this.previewUrl = null;
    }
  }
}
