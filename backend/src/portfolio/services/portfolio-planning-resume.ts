import { ConflictException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'crypto';
import { requireJwtSecret } from '../../common/env';
import { PlanningRoadmapResponse, RoadmapExploration, RoadmapExplorationSchema } from '../dto/planning-roadmap.dto';
import type { RoadmapReader } from './portfolio-planning-reading';

// The fragment carries assumptions only. It never grants access, persists a draft or sends
// contributor ids in clear text. A different user or workspace cannot open it.
function key(reader: RoadmapReader) {
  return createHmac('sha256', requireJwtSecret())
    .update(JSON.stringify(['kanap:v1:roadmap-resume', reader.tenantId, reader.userId])).digest();
}

export function unavailableSimulation() {
  return new ConflictException({ code: 'roadmap_simulation_unavailable', message: 'This simulation can no longer be reproduced.' });
}

export function fingerprint({ today, ...visible }: PlanningRoadmapResponse) {
  // A new day within the same planning week is fine if the result is identical.
  return createHash('sha256').update(JSON.stringify(visible)).digest('base64url');
}

export function sealSimulation(reader: RoadmapReader, input: RoadmapExploration, result: PlanningRoadmapResponse) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(reader), iv);
  const text = JSON.stringify({ input, digest: fingerprint(result) });
  const payload = Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  const token = payload.toString('base64url');
  return token.length <= 64000 ? token : undefined;
}

export function readSimulation(reader: RoadmapReader, token: unknown) {
  if (typeof token !== 'string' || token.length > 64000 || !/^[a-zA-Z0-9_-]+$/.test(token)) throw unavailableSimulation();
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.toString('base64url') !== token) throw unavailableSimulation();
    const decipher = createDecipheriv('aes-256-gcm', key(reader), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(-16));
    const { input, digest } = JSON.parse(Buffer.concat([decipher.update(raw.subarray(12, -16)), decipher.final()]).toString('utf8'));
    return { input: RoadmapExplorationSchema.parse(input), digest: String(digest) };
  } catch {
    throw unavailableSimulation();
  }
}
