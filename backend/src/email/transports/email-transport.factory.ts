import { Logger } from '@nestjs/common';
import { chooseEmailTransport, type EmailLogLine, type EmailTransportChoice, resolvedEmailSettings } from '../email-config';
import type { InstallationSettingsSnapshot } from '../../installation/installation-settings.snapshot';
import type { EmailTransport } from './email-transport.interface';
import { DisabledEmailTransport } from './disabled-email.transport';
import { ResendTransport } from './resend.transport';
import { SmtpTransport, type SmtpTimeouts } from './smtp.transport';

/** The transport of a choice; `timeouts` for a test, which waits less than the queue. */
export function buildEmailTransport(choice: EmailTransportChoice, timeouts?: SmtpTimeouts): EmailTransport {
  switch (choice.kind) {
    case 'smtp':
      return new SmtpTransport(choice.smtp, timeouts);
    case 'resend':
      return new ResendTransport(choice.apiKey, choice.from);
    case 'disabled':
      return new DisabledEmailTransport(choice.message);
  }
}

export function logEmailTransportChoice(logger: Pick<Logger, 'log' | 'warn'>, lines: readonly EmailLogLine[]): void {
  for (const line of lines) {
    if (line.level === 'warn') logger.warn(line.message);
    else logger.log(line.message);
  }
}

/** The transport the e-mail settings call for now, with its log lines. Throws the start-up arrests of the file. */
export function createEmailTransport(logger: Logger, snapshot?: InstallationSettingsSnapshot): EmailTransport {
  const choice = chooseEmailTransport(resolvedEmailSettings(snapshot));
  logEmailTransportChoice(logger, choice.lines);
  return buildEmailTransport(choice);
}
