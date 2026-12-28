import { Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { SkipTenantTransaction } from '../../common/skip-tenant-transaction.decorator';
import type { AiExecutionContext } from '../ai.types';
import { AiTechnologyVersionsService } from './ai-technology-versions.service';

/**
 * Kad in the "Suggest versions" window of a technology. No transaction of the request: the service opens
 * its own, none while the model answers. The rights are checked there (`AiPolicyService.assertWriteAccess`).
 */
@Controller('ai/technology-versions')
@UseGuards(JwtAuthGuard)
@SkipTenantTransaction()
export class AiTechnologyVersionsController {
  constructor(private readonly versions: AiTechnologyVersionsService) {}

  private contextOf(req: any): AiExecutionContext {
    return {
      tenantId: String(req?.tenant?.id || ''),
      userId: String(req?.user?.sub || ''),
      isPlatformHost: req?.isPlatformHost === true,
      surface: 'chat',
      authMethod: 'jwt',
      requestId: req?.id ?? null,
      aiApiKeyId: null,
    };
  }

  /** `{ available, web_search }`: whether this person can ask, and whether Kad would search the web. */
  @Get()
  state(@Req() req: any) {
    return this.versions.state(this.contextOf(req));
  }

  /** `{ versions: [{ label, source_url }], web_search }`. Writes nothing on the technology. */
  @Post(':technologyId')
  suggest(@Req() req: any, @Param('technologyId') technologyId: string) {
    return this.versions.suggest(this.contextOf(req), technologyId);
  }
}
