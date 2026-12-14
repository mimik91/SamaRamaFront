import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { AuthService } from './auth.service';
import { environment } from '../environments/environments';

// Token dołączamy tylko do własnego API - nie do zewnętrznych adresów, do których front mógłby kiedyś wysłać żądanie
const isOwnApiRequest = (url: string): boolean =>
  url.startsWith(environment.apiUrl) || url.startsWith('/api/');

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).getToken();

  if (token && isOwnApiRequest(req.url)) {
    return next(req.clone({
      setHeaders: { Authorization: `Bearer ${token}` },
    }));
  }

  return next(req);
};
