import {
  Injectable,
  CanActivate,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { isDemoModeEnabled } from '../utils/demo.util.js';

/**
 * Blocks demo-only routes before request DTO validation or handler execution
 * when interactive demo mode is disabled (`DEMO_MODE !== 'true'`).
 *
 * Returns `404 Not Found` in production to avoid advertising disabled routes,
 * and `403 Forbidden` in non-production environments for explicit developer feedback.
 */
@Injectable()
export class DemoModeGuard implements CanActivate {
  canActivate(): boolean {
    if (isDemoModeEnabled()) {
      return true;
    }

    if (process.env.NODE_ENV === 'production') {
      throw new NotFoundException();
    }

    throw new ForbiddenException('Interactive demo mode is disabled');
  }
}
