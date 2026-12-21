import { IMAGE_CONFIG } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import {
  type ApplicationConfig,
  ErrorHandler,
  isDevMode,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';

import { provideRouter, withComponentInputBinding, withHashLocation } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { provideToastr, ToastNoAnimation } from '@openng/ngx-toastr';
import { AppErrorHandler } from './app-error-handler';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideToastr({
      positionClass: 'toast-top-full-width',
      closeButton: true,
      progressBar: true,
      toastComponent: ToastNoAnimation,
    }),
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(routes, withHashLocation(), withComponentInputBinding()),
    provideHttpClient(),
    {
      provide: ErrorHandler,
      useClass: AppErrorHandler,
    },
    provideServiceWorker(
      'ngsw-worker.js',
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- angular/angular#72263
      {
        enabled: !isDevMode(),
        registrationStrategy: 'registerWhenStable:30000',
      }),
    {
      provide: IMAGE_CONFIG,
      useValue: {
        disableImageSizeWarning: true,
      },
    },
  ],
};
