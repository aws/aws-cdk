/**
 * A file designed to be used with Vitest's `setupFiles`, to only show what a test writes to stdout and stderr if it fails.
 *
 * (Vitest does the same for `console.log()` and friends if it is configured with `silent: 'passed-only'`)
 */

// A global when Vitest runs with `globals: true`
declare const onTestFailed: (callback: () => void) => void;

type Callback = (error?: Error | null) => void;

let buffered = new Array<() => void>();

for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream);
  stream.write = function (chunk: Buffer | string, enccb?: BufferEncoding | Callback, cb?: Callback): boolean {
    buffered.push(() => write(chunk));
    (typeof enccb === 'function' ? enccb : cb)?.();
    return true;
  } as typeof stream.write;
}

beforeEach(() => {
  buffered = [];
  onTestFailed(() => buffered.forEach((write) => write()));
});
