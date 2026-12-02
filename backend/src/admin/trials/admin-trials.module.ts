import { Module } from '@nestjs/common';
import { PlatformAdminGuard } from '../../auth/platform-admin.guard';
import { StripeConfigService } from '../../billing/stripe/stripe.config';
import { DiscoveryCallModule } from '../../discovery-call/discovery-call.module';
import { AdminTrialsController } from './admin-trials.controller';
import { AdminTrialsService } from './admin-trials.service';

// The trial funnel of platform administration (`doc/trial-funnel.md`).
@Module({
  imports: [DiscoveryCallModule],
  controllers: [AdminTrialsController],
  // StripeConfigService reads the environment only (whether the trial deletion applies), as in TrialMailsModule.
  providers: [AdminTrialsService, PlatformAdminGuard, StripeConfigService],
})
export class AdminTrialsModule {}
