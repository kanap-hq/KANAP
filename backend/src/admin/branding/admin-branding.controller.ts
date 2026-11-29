import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  NotFoundException,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { codedForbidden } from '../../auth/module-right-required';
import { FileInterceptor } from '@nestjs/platform-express';
import { EntityManager } from 'typeorm';
import * as path from 'path';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionGuard } from '../../auth/permission.guard';
import { RequireLevel } from '../../auth/require-level.decorator';
import { TenantsService } from '../../tenants/tenants.service';
import { brandingLogoPaths, Tenant, TenantBranding } from '../../tenants/tenant.entity';
import { StorageService } from '../../common/storage/storage.service';
import { fixMulterFilename, inlineImageMulterOptions } from '../../common/upload';
import {
  codedUploadRefusal,
  hasInlineImageSignature,
  INLINE_IMAGE_TYPE_MESSAGE,
  UPLOAD_IMAGE_TYPE,
  validateUploadedFile,
} from '../../common/upload-validation';
import { ReservedToUnscopedDataAccess } from '../../data-access/reserved-operations';
import { AuditService } from '../../audit/audit.service';

/** Display name only. The slug is the workspace address and is never written here. */
const ORGANIZATION_NAME_MAX = 120;

type LogoVariant = 'light' | 'dark';

/** Where each logo is recorded in `branding` and stored under the tenant's files. */
const LOGO_VARIANTS: Record<LogoVariant, {
  field: 'logo_storage_path' | 'logo_dark_storage_path';
  fileName: string;
  /** The audit flag of a logo replaced by another file: `has_logo` stays true on both sides. */
  replacedFlag: 'logo_replaced' | 'dark_logo_replaced';
}> = {
  light: { field: 'logo_storage_path', fileName: 'logo', replacedFlag: 'logo_replaced' },
  dark: { field: 'logo_dark_storage_path', fileName: 'logo-dark', replacedFlag: 'dark_logo_replaced' },
};

/**
 * What the audit log records of the branding, as the page shows it: never a storage path, a file
 * name or the logo version.
 */
type AuditedBranding = {
  name?: string;
  primary_color_light: string | null;
  primary_color_dark: string | null;
  use_logo_in_dark: boolean;
  use_workspace_name: boolean;
  has_logo: boolean;
  has_dark_logo: boolean;
};

/** The keys that changed, before and after, with the writer's flags in `after`; null when nothing changed. */
function auditedChange(
  before: AuditedBranding,
  after: AuditedBranding,
  flags: Record<string, true> = {},
): { before: Record<string, unknown>; after: Record<string, unknown> } | null {
  const changedBefore: Record<string, unknown> = {};
  const changedAfter: Record<string, unknown> = {};
  for (const key of Object.keys(after) as Array<keyof AuditedBranding>) {
    if (before[key] === after[key]) continue;
    changedBefore[key] = before[key];
    changedAfter[key] = after[key];
  }
  Object.assign(changedAfter, flags);
  return Object.keys(changedAfter).length > 0 ? { before: changedBefore, after: changedAfter } : null;
}

/** No variant is the light-mode logo, as before the dark one existed. */
function parseLogoVariant(value: unknown): LogoVariant {
  if (value === undefined || value === '' || value === 'light') return 'light';
  if (value === 'dark') return 'dark';
  throw new BadRequestException('Logo variant must be light or dark');
}

class UpdateBrandingSettingsDto {
  @IsOptional()
  @ValidateIf((_obj, value) => value !== null)
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  primary_color_light?: string | null;

  @IsOptional()
  @ValidateIf((_obj, value) => value !== null)
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  primary_color_dark?: string | null;

  @IsOptional()
  @IsBoolean()
  use_logo_in_dark?: boolean;

  /** Absent: the choice stays. Present: a boolean, never null. */
  @ValidateIf((_obj, value) => value !== undefined)
  @IsBoolean()
  use_workspace_name?: boolean;

  /** Absent: the name stays. Present: trimmed, 1 to 120 characters. */
  @ValidateIf((_obj, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(ORGANIZATION_NAME_MAX)
  name?: string;
}

/**
 * Admin › Branding. Reading needs `organization:reader` (the page opens read-only); every write
 * needs `organization:admin` and is reserved to people with access to all data. The read is not
 * reserved: it carries no budget data. Every write that changes something writes one audit entry
 * on the workspace (`tenants`), with the keys it changed.
 */
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('admin/branding')
export class AdminBrandingController {
  private readonly logger = new Logger(AdminBrandingController.name);

  constructor(
    private readonly tenants: TenantsService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  @Get('settings')
  @RequireLevel('organization', 'reader')
  async getSettings(@Req() req: any) {
    const tenant = await this.getTenantFromRequest(req, req?.queryRunner?.manager);
    const branding = this.normalizeBranding(tenant.branding);
    return {
      name: tenant.name,
      ...this.logoState(branding),
      primary_color_light: branding.primary_color_light ?? null,
      primary_color_dark: branding.primary_color_dark ?? null,
    };
  }

  @Post('logo')
  @ReservedToUnscopedDataAccess()
  @RequireLevel('organization', 'admin')
  @UseInterceptors(FileInterceptor('file', inlineImageMulterOptions))
  async uploadLogo(
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
    @Query('variant') variantParam?: string,
  ) {
    const { field, fileName, replacedFlag } = LOGO_VARIANTS[parseLogoVariant(variantParam)];
    const manager = req?.queryRunner?.manager;
    const tenant = await this.getTenantFromRequest(req, manager);
    if (!file) throw new BadRequestException('No file uploaded');

    const buf = Buffer.isBuffer(file.buffer) ? file.buffer : Buffer.from(file.buffer as any);
    const decodedName = fixMulterFilename(file.originalname);
    const validated = validateUploadedFile({
      originalName: decodedName,
      mimeType: file.mimetype,
      buffer: buf,
      size: file.size,
    }, { scope: 'inline-image' });
    // A logo is shown on every page, the sign-in page and the e-mails: a file whose content is no
    // image of the accepted formats (a text file under an image name) is refused.
    if (!hasInlineImageSignature(buf)) throw codedUploadRefusal(INLINE_IMAGE_TYPE_MESSAGE, UPLOAD_IMAGE_TYPE);

    const key = path.posix.join('files', tenant.id, 'branding', `${fileName}${validated.extension || '.png'}`);
    await this.storage.putObject({
      key,
      body: buf,
      contentType: validated.mimeType,
      contentLength: validated.size,
      sse: 'AES256',
    });

    // Merged after the storage calls, from the stored branding: a colour saved
    // meanwhile is kept.
    const merged = await this.tenants.mergeBranding(tenant.id, { set: { [field]: key }, bumpLogoVersion: true }, { manager });
    const prior = this.normalizeBranding(merged.before);
    const stored = this.normalizeBranding(merged.after);
    await this.writeAudit(req, manager, 'update', auditedChange(
      this.auditedBranding(prior),
      this.auditedBranding(stored),
      prior[field] ? { [replacedFlag]: true } : {},
    ));
    // The file the stored branding named, read under the row's lock: another extension leaves no orphan.
    const oldPath = prior[field];
    if (oldPath && oldPath !== key) await this.deleteFiles([oldPath]);

    return { ok: true, ...this.logoState(stored) };
  }

  @Delete('logo')
  @ReservedToUnscopedDataAccess()
  @RequireLevel('organization', 'admin')
  async deleteLogo(@Req() req: any, @Query('variant') variantParam?: string) {
    const { field } = LOGO_VARIANTS[parseLogoVariant(variantParam)];
    const manager = req?.queryRunner?.manager;
    const tenant = await this.getTenantFromRequest(req, manager);
    const branding = this.normalizeBranding(tenant.branding);

    // No such logo: nothing to remove, nothing written (the version stays).
    if (!branding[field]) return { ok: true, ...this.logoState(branding) };

    const merged = await this.tenants.mergeBranding(tenant.id, { unset: [field], bumpLogoVersion: true }, { manager });
    const prior = this.normalizeBranding(merged.before);
    const stored = this.normalizeBranding(merged.after);
    await this.writeAudit(req, manager, 'update', auditedChange(this.auditedBranding(prior), this.auditedBranding(stored)));
    const oldPath = prior[field];
    if (oldPath) await this.deleteFiles([oldPath]);

    return { ok: true, ...this.logoState(stored) };
  }

  @Patch('settings')
  @ReservedToUnscopedDataAccess()
  @RequireLevel('organization', 'admin')
  async updateSettings(@Body() body: UpdateBrandingSettingsDto, @Req() req: any) {
    const manager = req?.queryRunner?.manager;
    const tenant = await this.getTenantFromRequest(req, manager);
    // Only the keys sent are written.
    const set: Partial<TenantBranding> = {};

    if (Object.prototype.hasOwnProperty.call(body, 'primary_color_light')) {
      set.primary_color_light = this.normalizeHexOrNull(body.primary_color_light);
    }
    if (Object.prototype.hasOwnProperty.call(body, 'primary_color_dark')) {
      set.primary_color_dark = this.normalizeHexOrNull(body.primary_color_dark);
    }
    if (Object.prototype.hasOwnProperty.call(body, 'use_logo_in_dark')) {
      set.use_logo_in_dark = body.use_logo_in_dark !== false;
    }
    if (body.use_workspace_name !== undefined) {
      set.use_workspace_name = body.use_workspace_name === true;
    }

    // Name is its own column. Passing `name` only: a slug in the body is not a
    // field of this DTO, and updateTenant never receives one.
    let current = tenant;
    let nameBefore = tenant.name;
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || body.name.length < 1 || body.name.length > ORGANIZATION_NAME_MAX) {
        throw new BadRequestException('Workspace name must be 1 to 120 characters');
      }
      // The name before, read under the row's lock: a rename that waited on another one records it.
      if (manager) {
        const [locked] = await manager.query(`SELECT name FROM tenants WHERE id = $1 FOR NO KEY UPDATE`, [tenant.id]);
        if (typeof locked?.name === 'string') nameBefore = locked.name;
      }
      current = await this.tenants.updateTenant(tenant.id, { name: body.name }, { manager });
    }

    const merged = Object.keys(set).length > 0 ? await this.tenants.mergeBranding(tenant.id, { set }, { manager }) : null;
    const branding = this.normalizeBranding(merged ? merged.after : current.branding);
    const prior = merged ? this.normalizeBranding(merged.before) : branding;
    await this.writeAudit(req, manager, 'update', auditedChange(
      { name: nameBefore, ...this.auditedBranding(prior) },
      { name: current.name, ...this.auditedBranding(branding) },
    ));

    return {
      ok: true,
      name: current.name,
      ...this.logoState(branding),
      primary_color_light: branding.primary_color_light ?? null,
      primary_color_dark: branding.primary_color_dark ?? null,
    };
  }

  @Post('reset')
  @ReservedToUnscopedDataAccess()
  @RequireLevel('organization', 'admin')
  async reset(@Req() req: any) {
    const manager = req?.queryRunner?.manager;
    const tenant = await this.getTenantFromRequest(req, manager);
    const merged = await this.tenants.mergeBranding(
      tenant.id,
      {
        unset: ['logo_storage_path', 'logo_dark_storage_path'],
        set: { use_logo_in_dark: true, use_workspace_name: false, primary_color_light: null, primary_color_dark: null },
        bumpLogoVersion: true,
      },
      { manager },
    );
    const stored = this.normalizeBranding(merged.after);
    // The name is not part of the visual identity: it stays, and the entry does not name it.
    await this.writeAudit(req, manager, 'restored', auditedChange(
      this.auditedBranding(this.normalizeBranding(merged.before)),
      this.auditedBranding(stored),
    ));
    await this.deleteFiles(brandingLogoPaths(merged.before));

    return {
      ok: true,
      ...this.logoState(stored),
      primary_color_light: null,
      primary_color_dark: null,
    };
  }

  /**
   * Removes the files of logos the branding no longer names, last: once the row is written and the
   * audit entry with it, so a refused write keeps the file its stored path names. The request's
   * transaction commits after the handler, and nothing in the repository runs after that commit.
   * Best effort: a storage failure is logged, never thrown; the orphan cleanup catches what is left.
   */
  private async deleteFiles(paths: string[]) {
    for (const key of paths) {
      try {
        await this.storage.deleteObject(key);
      } catch (error: any) {
        this.logger.warn(`Failed to delete storage object "${key}": ${error?.message || 'Unknown error'}`);
      }
    }
  }

  /** One audit entry for the gesture, on the workspace; none when it changed nothing. */
  private async writeAudit(
    req: any,
    manager: EntityManager | undefined,
    action: 'update' | 'restored',
    change: ReturnType<typeof auditedChange>,
  ) {
    if (!change) return;
    await this.audit.log(
      { table: 'tenants', recordId: req.tenant.id, action, before: change.before, after: change.after, userId: req?.user?.sub ?? null },
      { manager },
    );
  }

  private auditedBranding(branding: TenantBranding): AuditedBranding {
    return {
      primary_color_light: branding.primary_color_light ?? null,
      primary_color_dark: branding.primary_color_dark ?? null,
      use_logo_in_dark: branding.use_logo_in_dark !== false,
      use_workspace_name: branding.use_workspace_name === true,
      has_logo: !!branding.logo_storage_path,
      has_dark_logo: !!branding.logo_dark_storage_path,
    };
  }

  private logoState(branding: TenantBranding) {
    return {
      has_logo: !!branding.logo_storage_path,
      has_dark_logo: !!branding.logo_dark_storage_path,
      logo_version: branding.logo_version,
      use_logo_in_dark: branding.use_logo_in_dark,
      use_workspace_name: branding.use_workspace_name === true,
    };
  }

  private async getTenantFromRequest(req: any, manager?: EntityManager): Promise<Tenant> {
    if (req?.isPlatformHost) {
      throw codedForbidden('BRANDING_NOT_ON_PLATFORM_HOST', 'Branding is not available on the platform admin host');
    }
    const tenantMeta = req?.tenant;
    if (!tenantMeta?.id) {
      throw new BadRequestException('TENANT_REQUIRED');
    }
    const tenant = await this.tenants.findById(tenantMeta.id, { manager });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    return tenant;
  }

  private normalizeBranding(raw: TenantBranding | Record<string, any> | null | undefined): TenantBranding {
    const source = raw && typeof raw === 'object' ? { ...(raw as Record<string, any>) } : {};
    const logoVersion = Number(source.logo_version);

    return {
      logo_storage_path: typeof source.logo_storage_path === 'string' ? source.logo_storage_path : undefined,
      logo_dark_storage_path: typeof source.logo_dark_storage_path === 'string' ? source.logo_dark_storage_path : undefined,
      logo_version: Number.isFinite(logoVersion) && logoVersion >= 0 ? logoVersion : 0,
      use_logo_in_dark: source.use_logo_in_dark !== false,
      use_workspace_name: source.use_workspace_name === true,
      primary_color_light: this.normalizeHexOrNull(source.primary_color_light),
      primary_color_dark: this.normalizeHexOrNull(source.primary_color_dark),
    };
  }

  private normalizeHexOrNull(value: unknown): string | null {
    if (value == null) return null;
    const text = String(value).trim();
    if (!/^#[0-9A-Fa-f]{6}$/.test(text)) return null;
    return text.toUpperCase();
  }
}
