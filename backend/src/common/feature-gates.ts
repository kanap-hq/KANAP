import {
  CanActivate,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Features } from '../config/features';

export class FeatureDisabledError extends Error {
  readonly code = 'FEATURE_DISABLED';
  constructor(
    public readonly feature: string,
    message?: string,
  ) {
    super(message || `${feature} is not available in this deployment.`);
  }
}

export function throwNotAvailableInMode(): never {
  throw new NotFoundException();
}

/**
 * The sentence a person reads for a feature turned off, when the feature's code would mean nothing
 * to them (the code stays in `feature`). The others keep the generic sentence.
 */
const FEATURE_DISABLED_MESSAGES: Readonly<Record<string, string>> = {
  vulnerabilityFeed: 'Vulnerability tracking is turned off in this deployment.',
};

/** `message`: the sentence of one use of the feature, when the feature's own does not fit it (a read, not a change). */
export function throwFeatureDisabled(feature: string, message?: string): never {
  throw new ForbiddenException({
    code: 'FEATURE_DISABLED',
    feature,
    message: message ?? FEATURE_DISABLED_MESSAGES[feature] ?? `${feature} is not available in this deployment.`,
  });
}

@Injectable()
export class MultiTenantOnlyGuard implements CanActivate {
  canActivate(): boolean {
    if (Features.SINGLE_TENANT) throw new NotFoundException();
    return true;
  }
}

/** The route exists on site only: 404 in the cloud. */
@Injectable()
export class SingleTenantOnlyGuard implements CanActivate {
  canActivate(): boolean {
    if (!Features.SINGLE_TENANT) throw new NotFoundException();
    return true;
  }
}
