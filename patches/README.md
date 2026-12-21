# Vendored modules

The `*.patch` files in this directory are applied by
[patch-package](https://github.com/ds300/patch-package) from the root
`postinstall` script. To change one, edit the file in `node_modules` and run
`npx patch-package <module>`.

## collect-v8-coverage

Used by Jest when `coverageProvider: 'v8'`. Upstream calls `Debugger.enable` on
the inspector session before starting precise coverage. Collecting coverage
only needs the `Profiler` domain, but having the debugger attached makes V8
execute code a lot slower, which made running our tests with coverage
significantly slower. The patch removes the `Debugger.enable` /
`Debugger.disable` calls.

Remove this patch if upstream drops the debugger call, or if coverage reports
turn out to be missing files (the debugger keeps scripts alive for the
inspector, so without it short-lived scripts could in theory be garbage
collected before their coverage is taken).
