import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduledTasksModule } from '../admin/scheduled-tasks/scheduled-tasks.module';
import { AuditModule } from '../audit/audit.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { TechnologiesModule } from '../technologies/technologies.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { Tenant } from '../tenants/tenant.entity';
import { UsersModule } from '../users/users.module';
import { ApplicationContainersService } from './application-containers.service';
import { CveListFeedService } from './cve-list-feed.service';
import { KadratisFeedService } from './kadratis-feed.service';
import { LinuxAdvisoriesFeedService } from './linux-packages/linux-advisories-feed.service';
import { LinuxPackagesService } from './linux-packages/linux-packages.service';
import { NvdFeedService } from './nvd-feed.service';
import { VulnerabilitySignalsService } from './vulnerability-signals.service';
import {
  ApplicationContainersController,
  ApplicationVulnerabilitiesController,
  AssetVulnerabilitiesController,
  TechnologyVulnerabilitiesController,
  VulnerabilitiesController,
  VulnerabilityFeedGuard,
} from './vulnerabilities.controller';
import { VulnerabilitiesService } from './vulnerabilities.service';
import { VulnerabilityMatchService } from './vulnerability-match.service';
import { VulnerabilityReachService } from './vulnerability-reach.service';
import { VulnerabilityNotificationsService } from './vulnerability-notifications.service';
import { VulnerabilityUpdatesService } from './vulnerability-updates.service';
import { VulnerabilitySettingsController } from './vulnerability-settings.controller';
import { VulnerabilitySettingsService } from './vulnerability-settings.service';

/**
 * Vulnerabilities (lot T6a): the NVD feed into the platform cache, the CVE.org list, the Kadratis
 * advisories feed, what the Linux distributions publish of their packages (`linux-packages/`), the matching
 * with each tenant's technologies, the exploitation signals (lot K2a) and the routes. Gated by
 * `VULNERABILITY_FEED_ENABLED`.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Tenant]), AuditModule, NotificationsModule, PermissionsModule, forwardRef(() => UsersModule), ScheduledTasksModule, TechnologiesModule],
  controllers: [VulnerabilitiesController, TechnologyVulnerabilitiesController, AssetVulnerabilitiesController, ApplicationVulnerabilitiesController, ApplicationContainersController, VulnerabilitySettingsController],
  providers: [ApplicationContainersService, VulnerabilitySignalsService, CveListFeedService, KadratisFeedService, LinuxAdvisoriesFeedService, LinuxPackagesService, NvdFeedService, VulnerabilitiesService, VulnerabilityMatchService, VulnerabilityReachService, VulnerabilityUpdatesService, VulnerabilityNotificationsService, VulnerabilitySettingsService, VulnerabilityFeedGuard],
  exports: [VulnerabilitiesService, VulnerabilityMatchService, VulnerabilityReachService, VulnerabilityUpdatesService],
})
export class VulnerabilitiesModule {}
