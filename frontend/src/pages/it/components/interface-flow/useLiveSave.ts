import React from 'react';
import { useAutosaveQueue, type AutosaveStatus } from '../../../../hooks/useAutosave';

/** What became of a change: written, given up at its confirmation, or refused with its reason. */
export type Outcome = 'saved' | 'dropped' | { error: string };

const isText = (target: EventTarget) => target instanceof HTMLTextAreaElement
  || (target instanceof HTMLInputElement && target.type === 'text' && target.getAttribute('role') !== 'combobox');

/**
 * A window whose fields save themselves: a choice at once, a text when its field is left. One write at a
 * time, and no field is locked meanwhile: what changes during a write goes next. `command` is null while
 * nothing differs or something is still missing. A refused change stays on screen, and goes again once edited.
 */
export function useLiveSave<C extends object>({ command, send, onClose }: {
  command: C | null; send: (command: C) => Promise<Outcome>; onClose: () => void;
}) {
  const queue = useAutosaveQueue();
  const [typing, setTyping] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  /** What waits for the write on its way: the window closing, or moving to another transfer. */
  const [leaving, setLeaving] = React.useState<() => void>();
  const [sent, setSent] = React.useState('');
  const [error, setError] = React.useState('');
  const [status, setStatus] = React.useState<AutosaveStatus>('idle');
  const key = command ? JSON.stringify(command) : '';
  const waiting = !!key && !typing && key !== sent;

  React.useEffect(() => {
    if (running) return;
    if (!key && sent) {
      setSent('');
      setError('');
      if (error) setStatus('idle');
    }
    if (!waiting) return;
    setSent(key);
    setRunning(true);
    // The last refusal stays until the answer: gone as the pointer goes down, it would move what is being clicked.
    setStatus('saving');
    void queue.run(async () => {
      const outcome = await send(command!);
      if (outcome === 'dropped') {
        setSent('');
        setLeaving(undefined);
      }
      setStatus(outcome === 'saved' ? 'saved' : outcome === 'dropped' ? 'idle' : 'error');
      setError(typeof outcome === 'object' ? outcome.error : '');
      setRunning(false);
    });
  });
  // A refusal keeps the window where it is, once, to be read.
  React.useEffect(() => {
    if (!leaving || running || waiting) return;
    setLeaving(undefined);
    if (!error) leaving();
  });
  const leave = (then: () => void) => { if (running || waiting) setLeaving(() => then); else then(); };

  const inside = (event: React.SyntheticEvent) => event.currentTarget.contains(event.target as Node);
  return {
    error, running,
    status: typing && key && !running ? 'pending' as const : status,
    /** Another write of the same window, after the one on its way. */
    after: <T,>(task: () => Promise<T>) => {
      let result!: T;
      return queue.run(async () => { result = await task(); }).then(() => result);
    },
    /** Escape gives up the text being typed, as in every window; leaving its field saves it. */
    close: () => leave(onClose),
    leave,
    retry: () => setSent(''),
    fields: {
      onChange: (event: React.FormEvent) => { if (inside(event) && isText(event.target)) setTyping(true); },
      onBlur: () => setTyping(false),
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === 'Enter' && inside(event) && event.target instanceof HTMLInputElement) setTyping(false);
      },
    },
  };
}
