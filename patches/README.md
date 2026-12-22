# Vendored modules

The `*.patch` files in this directory are applied by
[patch-package](https://github.com/ds300/patch-package) from the root
`postinstall` script. To change one, edit the file in `node_modules` and run
`npx patch-package <module>`.

## collect-v8-coverage

Used by Jest when `coverageProvider: 'v8'`. Jest makes a new `CoverageInstrumenter`
for every test file, which starts precise coverage before the file and stops it
after. The patch changes two things:

1. **No `Debugger.enable`.** Upstream enables the `Debugger` domain on the
   inspector session. Collecting coverage only needs the `Profiler`, and an
   attached debugger makes V8 run code a lot slower, which made our tests with
   coverage significantly slower.
2. **One session per process, and precise coverage stays on.** Without the
   debugger, stopping and restarting precise coverage between test files loses
   coverage when the test files run in one process (`maxWorkers: 1`, which is
   what the `nxtest` targets use). Jest caches the compiled script of a source
   file and reuses it in the next test file; after a restart V8 only reports
   part of the blocks of functions that were already compiled. For
   `@aws-cdk/lazify` that dropped branch coverage from 91% to 74% and failed the
   coverage threshold. So the first test file of a process starts precise
   coverage, and it is never stopped. Every next test file starts with a
   `Profiler.takePreciseCoverage` that throws away the counts so far, so each test
   file still only gets the coverage of its own run.

With this, the coverage is exactly the same as with upstream, and as fast as
without the debugger.

Remove this patch if upstream drops the debugger call. If you change it, check
that running a package's tests with `jest -i` gives the same coverage summary
with and without the patch.
