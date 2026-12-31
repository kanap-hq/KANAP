import {
  applyDecorators,
  CallHandler,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  NestInterceptor,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { InjectThrottlerStorage, ThrottlerStorage } from '@nestjs/throttler';
import { catchError, from, Observable, switchMap, throwError } from 'rxjs';
import { Features } from '../config/features';
import { RATE_LIMITS } from '../common/rate-limit';
import { giveBackRateLimit, RateLimitBudget, RateLimitTake, TakenRateLimit, takeRateLimit } from '../common/rate-limit.guard';

export const INVITATIONS_PER_USER: RateLimitBudget = { name: 'invitations-user', ...RATE_LIMITS.invitationsPerUser };
export const INVITATIONS_PER_TENANT: RateLimitBudget = { name: 'invitations-tenant', ...RATE_LIMITS.invitationsPerTenant };

type InvitationRequest = { tenant?: { id?: string }; user?: { sub?: string }; invitationTaken?: TakenRateLimit[] };

/**
 * Takes one invitation from the person's hour (both modes) and, in multi-tenant mode, from the
 * tenant's: 429 `INVITATIONS_RATE_LIMITED` when either is used up, and nothing is taken.
 */
@Injectable()
export class InvitationRateLimitGuard implements CanActivate {
  constructor(@InjectThrottlerStorage() private readonly storage: ThrottlerStorage) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<InvitationRequest>();
    const tenantId = String(req.tenant?.id ?? '-');
    const takes: RateLimitTake[] = [{ budget: INVITATIONS_PER_USER, tracker: `${tenantId}:${req.user?.sub ?? '-'}`, amount: 1 }];
    if (!Features.SINGLE_TENANT) takes.push({ budget: INVITATIONS_PER_TENANT, tracker: tenantId, amount: 1 });
    const outcome = await takeRateLimit(this.storage, takes);
    if (!outcome.ok) {
      throw new HttpException(
        {
          code: 'INVITATIONS_RATE_LIMITED',
          message: 'You have reached the number of invitations allowed in one hour. Wait up to an hour, then try again.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    req.invitationTaken = outcome.taken;
    return true;
  }
}

/**
 * Gives the invitation back when the request is refused before its e-mail is queued. One the mail
 * service could not send (`INVITATION_EMAIL_NOT_SENT`) went through the queue: it counts.
 */
@Injectable()
export class InvitationRateLimitInterceptor implements NestInterceptor {
  constructor(@InjectThrottlerStorage() private readonly storage: ThrottlerStorage) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<InvitationRequest>();
    return next.handle().pipe(
      catchError((error: unknown) => {
        const answer = error instanceof HttpException ? error.getResponse() : null;
        const queued = (answer as { code?: unknown } | null)?.code === 'INVITATION_EMAIL_NOT_SENT';
        const givenBack = queued ? Promise.resolve() : giveBackRateLimit(this.storage, req.invitationTaken ?? []);
        return from(givenBack).pipe(switchMap(() => throwError(() => error)));
      }),
    );
  }
}

/**
 * The limit of a route that e-mails an invitation, one count for all of them. Place it above the
 * route's `@UseGuards(PermissionGuard)`: the permission check runs first.
 */
export function InvitationRateLimit() {
  return applyDecorators(UseGuards(InvitationRateLimitGuard), UseInterceptors(InvitationRateLimitInterceptor));
}
