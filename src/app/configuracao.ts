import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { credenciaisInterceptor } from './interceptadores/credenciais.interceptor';
import { rotas } from './rotas';

export const configuracao: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([credenciaisInterceptor])),
    provideRouter(rotas),
  ],
};
