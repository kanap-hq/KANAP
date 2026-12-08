import { BadRequestException } from '@nestjs/common';

/** A plan step reaches `prepareCreatePreview` without the Zod schema: the keys are checked here too. */
export function assertKnownKeys(value: Record<string, unknown>, allowed: readonly string[], toolName: string): void {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw new BadRequestException(`Unknown field "${unknown[0]}" for ${toolName}. Allowed: ${allowed.join(', ')}.`);
  }
}
