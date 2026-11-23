import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService } from '../services/auth.service';

/** Protège une route à partir du code de permission métier déclaré dans ses données. */
export const permissionGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const permission = route.data['permission'];
  const permissions = route.data['permissions'];
  return (typeof permission === 'string' && auth.hasPermission(permission))
    || (Array.isArray(permissions)
      && permissions.some((code: unknown) =>
        typeof code === 'string' && auth.hasPermission(code),
      ))
    ? true
    : router.createUrlTree(['/accueil']);
};
