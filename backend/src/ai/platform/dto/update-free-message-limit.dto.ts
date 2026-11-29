import { IsInt } from 'class-validator';

export class UpdateFreeMessageLimitDto {
  // Bounds: PlatformAiConfigService (platform-ai-limits.ts), refused with their code.
  @IsInt()
  monthly_message_limit!: number;
}
