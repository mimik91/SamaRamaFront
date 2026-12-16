import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../environments/environments';
import { ImageUtilsService } from '../core/image-utils.service';

interface UploadSlot {
  uploadUrl: string;
  photoToken: string;
}

/**
 * Wysyła zdjęcie roweru z formularza rezerwacji/transportu (także dla gościa) bezpośrednio do magazynu.
 * W zamówieniu przekazujemy tylko zwrócony token; rower dostaje zdjęcie jako główne po złożeniu zamówienia.
 */
@Injectable({ providedIn: 'root' })
export class BikePhotoUploadService {
  private http = inject(HttpClient);
  private imageUtils = inject(ImageUtilsService);

  private readonly HTTP_TIMEOUT = 15000;
  private readonly UPLOAD_TIMEOUT = 60000;

  /** @returns token zdjęcia do wysłania razem z zamówieniem */
  async upload(file: File): Promise<string> {
    const validation = this.imageUtils.validateImage(file);
    if (!validation.valid) {
      throw new Error(validation.error ?? 'Nieprawidłowe zdjęcie.');
    }
    const compressed = await this.imageUtils.compressImage(file, { maxWidth: 1600, maxHeight: 1600 });

    const slot = await firstValueFrom(
      this.http
        .post<UploadSlot>(`${environment.apiUrl}${environment.endpoints.guestOrders.bikePhotoUploadUrl}`, {
          mimeType: compressed.type,
          sizeBytes: compressed.size
        })
        .pipe(timeout(this.HTTP_TIMEOUT))
    ).catch(() => {
      throw new Error('Nie udało się przygotować wysyłania zdjęcia. Spróbuj ponownie.');
    });

    // PUT przez fetch, nie HttpClient: interceptor dopisałby nagłówek Authorization i unieważnił podpis.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.UPLOAD_TIMEOUT);
    try {
      const result = await fetch(slot.uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': compressed.type,
          'Cache-Control': 'public, max-age=31536000, immutable'
        },
        body: compressed,
        signal: controller.signal
      });
      if (!result.ok) {
        throw new Error('Wysyłanie zdjęcia nie powiodło się.');
      }
    } catch (error) {
      throw error instanceof Error && error.name !== 'AbortError'
        ? error
        : new Error('Wysyłanie zdjęcia przekroczyło limit czasu.');
    } finally {
      clearTimeout(timer);
    }
    return slot.photoToken;
  }
}
