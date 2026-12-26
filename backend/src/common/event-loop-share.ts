/**
 * Lets the other requests through during a long computation: `await share.rest()` in its loops costs
 * nothing until the computation has held the event loop for `sliceMs`, then hands it over once.
 * Anything may run meanwhile: use it on data the computation has already read and nobody else changes.
 */
export class EventLoopShare {
  private since = performance.now();

  constructor(private readonly sliceMs = 20) {}

  rest(): Promise<void> | undefined {
    if (performance.now() - this.since < this.sliceMs) return undefined;
    return new Promise((resolve) => {
      setImmediate(() => {
        this.since = performance.now();
        resolve();
      });
    });
  }
}
