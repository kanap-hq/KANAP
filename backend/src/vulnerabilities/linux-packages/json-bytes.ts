import type { EventLoopShare } from '../../common/event-loop-share';

/** Why a JSON text cannot be walked. */
export class JsonBytesError extends Error {
  constructor(readonly reason: 'not_json' | 'too_deep') {
    super(reason);
  }
}

const DEPTH_MAX = 200;
/** What is walked at once before the other requests have their turn. */
const SLICE = 1024 * 1024;
const [QUOTE, BACKSLASH, COMMA, COLON, OPEN_LIST, CLOSE_LIST, OPEN, CLOSE] = Array.from('"\\,:[]{}', (char) => char.charCodeAt(0));

/**
 * Walks a JSON text in its bytes, for a file whose content nobody vouches for: a value is built only when
 * it is asked for, and short. `JSON.parse` on the whole would build what a few megabytes of `[],[],`
 * describe, hundreds of megabytes at once, and a process that runs out of memory stops for everybody.
 *
 * The caller goes through `entries()` or `items()` and, for each, reads the value (`value`), walks into it,
 * or passes it (`skip`). What is passed is not checked beyond its brackets and its quotes.
 */
export class JsonBytes {
  private at = 0;

  constructor(private readonly bytes: Buffer, private readonly share: EventLoopShare) {
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) this.at = 3;
  }

  /** The next value starts with this character. */
  startsWith(char: '{' | '[' | '"'): boolean {
    return this.next() === char.charCodeAt(0);
  }

  /** The keys of the object that comes, one at a time: the caller takes the value of each. */
  async *entries(): AsyncGenerator<string> {
    this.take(OPEN);
    if (this.next() === CLOSE) return void this.take(CLOSE);
    for (;;) {
      await this.share.rest();
      if (this.next() !== QUOTE) throw new JsonBytesError('not_json');
      const from = this.at;
      this.passText();
      // A key longer than any this reads is none of them.
      const key = this.at - from > 200 ? '' : this.built(from);
      this.take(COLON);
      yield String(key);
      if (this.next() !== COMMA) break;
      this.at += 1;
    }
    this.take(CLOSE);
  }

  /** One turn for each value of the list that comes. */
  async *items(): AsyncGenerator<void> {
    this.take(OPEN_LIST);
    if (this.next() === CLOSE_LIST) return void this.take(CLOSE_LIST);
    for (;;) {
      await this.share.rest();
      yield;
      if (this.next() !== COMMA) break;
      this.at += 1;
    }
    this.take(CLOSE_LIST);
  }

  /** The value that comes, or undefined when it is longer than `max` bytes. */
  async value(max: number): Promise<unknown> {
    this.next();
    const from = this.at;
    await this.skip();
    return this.at - from > max ? undefined : this.built(from);
  }

  /** Passes the value that comes. */
  async skip(): Promise<void> {
    const first = this.next();
    if (first === QUOTE) return this.passText();
    if (first !== OPEN && first !== OPEN_LIST) {
      const from = this.at;
      while (this.at < this.bytes.length && !/[\s,\]}]/.test(String.fromCharCode(this.bytes[this.at]))) {
        this.at += 1;
        if (this.at - from > 100) throw new JsonBytesError('not_json');
      }
      if (this.at === from) throw new JsonBytesError('not_json');
      return;
    }
    let depth = 0;
    let pause = this.at + SLICE;
    do {
      const byte = this.bytes[this.at];
      if (byte === undefined) throw new JsonBytesError('not_json');
      if (byte === QUOTE) this.passText();
      else {
        this.at += 1;
        if (byte === OPEN || byte === OPEN_LIST) {
          depth += 1;
          if (depth > DEPTH_MAX) throw new JsonBytesError('too_deep');
        } else if (byte === CLOSE || byte === CLOSE_LIST) depth -= 1;
      }
      if (this.at >= pause) {
        await this.share.rest();
        pause = this.at + SLICE;
      }
    } while (depth > 0);
  }

  /** Nothing follows the value read. */
  end(): void {
    if (this.next() !== undefined) throw new JsonBytesError('not_json');
  }

  private built(from: number): unknown {
    try {
      return JSON.parse(this.bytes.toString('utf8', from, this.at));
    } catch {
      throw new JsonBytesError('not_json');
    }
  }

  /** The next byte that is not a space. */
  private next(): number | undefined {
    while (this.bytes[this.at] === 32 || this.bytes[this.at] === 10 || this.bytes[this.at] === 13 || this.bytes[this.at] === 9) this.at += 1;
    return this.bytes[this.at];
  }

  private take(byte: number): void {
    if (this.next() !== byte) throw new JsonBytesError('not_json');
    this.at += 1;
  }

  private passText(): void {
    for (this.at += 1; ; this.at += 1) {
      const byte = this.bytes[this.at];
      if (byte === undefined) throw new JsonBytesError('not_json');
      if (byte === BACKSLASH) this.at += 1;
      else if (byte === QUOTE) break;
    }
    this.at += 1;
  }
}
