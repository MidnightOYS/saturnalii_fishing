// Measure each request separately. A sparse trickle must not keep restarting
// a silence timer, and a long download with useful throughput is still fine.
export function transferWatch() {
  let start = 0;
  let previousBytes = 0;
  let lastByte = 0;
  let seen = 0;
  return (elapsedMs: number, loaded: number, total: number) => {
    if (loaded > seen) {
      seen = loaded;
      lastByte = elapsedMs;
    }
    if (elapsedMs - lastByte >= 22000) return 'stalled';
    if (loaded >= total) return;
    const windowMs = elapsedMs - start;
    if (windowMs < 12000) return;
    const bytes = loaded - previousBytes;
    previousBytes = loaded;
    start = elapsedMs;
    if (!bytes) return;
    const perSecond = bytes * 1000 / windowMs;
    // Allow a nearly complete transfer to use another window to finish.
    if (perSecond < 48 * 1024 && total - loaded > perSecond * 12) return 'slow';
  };
}
