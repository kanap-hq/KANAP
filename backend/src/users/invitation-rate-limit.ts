import { applyDecorators, CallHandler, ExecutionContext, HttpException, HttpStatus, Injectable, NestInterceptor, UseInterceptors } from '@nestjs/common';
import { InjectThrottlerStorage, ThrottlerStorage } from '@nestjs/throttler';
import { catchError, from, Observable, switchMap, throwError } from 'rxjs';
import { Features } from '../config/features';
import { RATE_LIMITS } from '../common/rate-limit';
import { giveBackRateLimit, RateLimitBudget, RateLimitTake, TakenRateLimit, takeRateLimit } from '../common/rate-limit.guard';

export const INVITATIONS_PER_USER: RateLimitBudget = { name: 'invitations-user', ...RATE_LIMITS.invitationsPerUser };
export const INVITATIONS_PER_TENANT: RateLimitBudget = { name: 'invitations-tenant', ...RATE_LIMITS.invitationsPerTenant };

type InvitationRequest = { tenant?: { id?: string }; user?: { sub?: string } };

/**
 * Takes one invitation from the person's hour (both modes) and, in multi-tenant mode, from the
 * tenant's: 429 `INVITATIONS_RATE_LIMITED` when either is used up, and nothing is taken. An
 * interceptor, because it runs after the checks of the person's rights and data access: someone who
 * may not invite never uses the tenant's hour.
 *
 * The invitation is given back when the request is refused before its e-mail is queued. One the mail
 * service could not send (`INVITATION_EMAIL_NOT_SENT`) went through the queue: it counts.
 */
@Injectable()
export class InvitationRateLimitInterceptor implements NestInterceptor {
  constructor(@InjectThrottlerStorage() private readonly storage: ThrottlerStorage) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<InvitationRequest>();
    return from(this.take(req)).pipe(switchMap((taken) => next.handle().pipe(
      catchError((error: unknown) => {
        const answer = error instanceof HttpException ? error.getResponse() : null;
        const queued = (answer as { code?: unknown } | null)?.code === 'INVITATION_EMAIL_NOT_SENT';
        const givenBack = queued ? Promise.resolve() : giveBackRateLimit(this.storage, taken);
        return from(givenBack).pipe(switchMap(() => throwError(() => error)));
      }),
    )));
  }

  private async take(req: InvitationRequest): Promise<TakenRateLimit[]> {
    const tenantId = String(req.tenant?.id ?? '-');
    const takes: RateLimitTake[] = [{ budget: INVITATIONS_PER_USER, tracker: `${tenantId}:${req.user?.sub ?? '-'}`, amount: 1 }];
    if (!Features.SINGLE_TENANT) takes.push({ budget: INVITATIONS_PER_TENANT, tracker: tenantId, amount: 1 });
    const outcome = await takeRateLimit(this.storage, takes);
    if (outcome.ok) return outcome.taken;
    throw new HttpException(
      {
        code: 'INVITATIONS_RATE_LIMITED',
        message: 'You have reached the number of invitations allowed in one hour. Wait up to an hour, then try again.',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

/** The limit of a route that e-mails an invitation, one count for all of them. */
export function InvitationRateLimit() {
  return applyDecorators(UseInterceptors(InvitationRateLimitInterceptor));
}
