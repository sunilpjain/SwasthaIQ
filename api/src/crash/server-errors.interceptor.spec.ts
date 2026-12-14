import { BadRequestException, type CallHandler, type ExecutionContext } from '@nestjs/common';
import { lastValueFrom, throwError } from 'rxjs';
import type { CrashReportsService } from './crash-reports.service';
import { ServerErrorsInterceptor } from './server-errors.interceptor';

const ctx = {
  getType: () => 'http',
  switchToHttp: () => ({
    getRequest: () => ({ method: 'POST', route: { path: '/visits/:id/sign' }, user: { id: 'u1' } }),
  }),
} as unknown as ExecutionContext;
const failWith = (err: unknown): CallHandler => ({ handle: () => throwError(() => err) });

describe('server errors are recorded (DIG-45)', () => {
  it('records an unexpected error with the route pattern and rethrows it', async () => {
    const addFromApi = jest.fn().mockResolvedValue(undefined);
    const i = new ServerErrorsInterceptor({ addFromApi } as unknown as CrashReportsService);
    const boom = new TypeError('x is undefined');
    await expect(lastValueFrom(i.intercept(ctx, failWith(boom)))).rejects.toBe(boom);
    expect(addFromApi).toHaveBeenCalledWith({
      route: 'POST /visits/:id/sign',
      status: 500,
      userId: 'u1',
      error: boom,
    });
  });

  it('leaves expected answers such as 400 alone', async () => {
    const addFromApi = jest.fn();
    const i = new ServerErrorsInterceptor({ addFromApi } as unknown as CrashReportsService);
    await expect(lastValueFrom(i.intercept(ctx, failWith(new BadRequestException())))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(addFromApi).not.toHaveBeenCalled();
  });
});
