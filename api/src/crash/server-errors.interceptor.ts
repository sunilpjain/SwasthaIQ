import {
  HttpException,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, type Observable, throwError } from 'rxjs';
import type { AuthUser } from '../auth/auth.decorators';
import { CrashReportsService } from './crash-reports.service';

/**
 * DIG-45: records the server's own unhandled errors (anything answered with 500 or more) in
 * crash_reports, with the route pattern and the error's name, then lets the error carry on.
 */
@Injectable()
export class ServerErrorsInterceptor implements NestInterceptor {
  constructor(private readonly crashes: CrashReportsService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx
      .switchToHttp()
      .getRequest<{ method: string; route?: { path?: string }; user?: AuthUser }>();
    return next.handle().pipe(
      catchError((err: unknown) => {
        const status = err instanceof HttpException ? err.getStatus() : 500;
        if (status >= 500) {
          void this.crashes.addFromApi({
            route: `${req.method} ${req.route?.path ?? '?'}`,
            status,
            userId: req.user?.id ?? null,
            error: err,
          });
        }
        return throwError(() => err);
      }),
    );
  }
}
