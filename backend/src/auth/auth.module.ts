import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '../users/users.module';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { PermissionGuard } from './permission.guard';
import { PermissionsModule } from '../permissions/permissions.module';
import { BillingModule } from '../billing/billing.module';
import { EmailModule } from '../email/email.module';
import { CurrencyModule } from '../currency/currency.module';
import { TenantsModule } from '../tenants/tenants.module';
import { EntraAuthModule } from './entra-auth.module';
import { EntraController } from './entra.controller';
import { AdminAuthController } from './admin-auth.controller';
import { AiProviderSupportModule } from '../ai/ai-provider-support.module';
import { AdminOidcController } from './oidc/admin-oidc.controller';
import { OidcController } from './oidc/oidc.controller';
import { OidcProtocolService } from './oidc/oidc-protocol.service';
import { OidcSettingsService } from './oidc/oidc-settings.service';
import { EntraDisconnectService } from './entra-disconnect.service';
import { EntraDirectorySyncService } from './entra-directory-sync.service';
import { RefreshToken } from './refresh-token.entity';
import { PasswordResetToken } from './password-reset-token.entity';
import { RateLimitGuard } from '../common/rate-limit.guard';
import { loginAttemptLimitProvider } from './login-attempt-limit';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PortfolioModule } from '../portfolio/portfolio.module';

@Module({
  imports: [
    ConfigModule,
    // No ThrottlerModule here: RateLimitGuard counts in the one storage of app.module.ts (the
    // database with several API processes), like every other rate-limited route.
    TypeOrmModule.forFeature([RefreshToken, PasswordResetToken]),
    UsersModule,
    PermissionsModule,
    BillingModule,
    EmailModule,
    CurrencyModule,
    TenantsModule,
    EntraAuthModule,
    AuditModule,
    NotificationsModule,
    // The directory sync writes the contributor reporting line.
    PortfolioModule,
    // The cipher of the OpenID Connect client secret.
    AiProviderSupportModule,
  ],
  providers: [AuthService, JwtAuthGuard, RolesGuard, PermissionGuard, RateLimitGuard, EntraDirectorySyncService, EntraDisconnectService, OidcProtocolService, OidcSettingsService, loginAttemptLimitProvider],
  controllers: [AuthController, EntraController, AdminAuthController, OidcController, AdminOidcController],
  exports: [JwtAuthGuard, RolesGuard, PermissionGuard, AuthService],
})
export class AuthModule {}
