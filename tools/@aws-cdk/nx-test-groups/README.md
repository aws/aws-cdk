# Test groups

`build.sh` runs many Nx tasks at a time. If every vitest run then also starts workers of
its own, there are far more threads than cores. So there are two ways to run the unit
tests of a package:

- **The `test` script** (`yarn test`, `npx vitest`, `nx run <package>:test`): plain vitest,
  with its own workers. This is for working on one package.
- **The `nxtest` target** (`build.sh`, `lerna run nxtest`): for running the tests of many
  packages at a time. The test files of a package are divided over groups. Every group
  is an Nx target (`nxtest--1`, `nxtest--2`, ...) that runs its files in a vitest
  process with a single worker. The `nxtest` target depends on all groups and finishes
  up after them: it merges the blob reports of the groups (`vitest --merge-reports`) to
  write the coverage reports and check the coverage thresholds, and checks that the
  groups ran the same files vitest would have. It also does whatever else the `test`
  script does besides vitest, such as the snapshot tests of `cdk-test`.

`nxtest` only exists in Nx, the plugin in this directory creates it. A package gets
groups if its `test` script is `vitest run` or `cdk-test`, its `vitest.config.mjs` uses the
config from `cdk-build-tools`, and it has more than 12 test files. For any other
package, `nxtest` runs the `test` script.

## Groups and the profile

Starting vitest takes a few seconds, so a group holds 12 test files on average rather
than one (about 30 seconds of tests in `aws-cdk-lib`). The number of groups of a package only depends on how many test files it has.

Which files go into which group is decided when the groups run, so that all groups take
about equally long. To know how long a file takes, a package can have a profile in
`scripts/test-profiles`, named after the package (`@aws-cdk/foo` is `aws-cdk-foo.json`),
with the median run time of its test files, and the run time of the files that take
more than 3 times as long. Any file not in the profile is assumed to take the median,
so the profile doesn't have to be kept up to date with every change. Without a profile,
all files are assumed to take equally long.

A new profile makes Nx run the tests of that package again, since the groups are
different, but not build it again.

To write the profile, run the tests through Nx with `CDK_COLLECT_TEST_PROFILE=1`, and
commit the files in `scripts/test-profiles` that changed:

```console
$ CDK_COLLECT_TEST_PROFILE=1 npx lerna run nxtest --scope aws-cdk-lib
```

After a run, `nxtest` warns if a group took more than twice as long as expected, compared
to the other groups of that run. That is a sign of a slow test file that isn't in the
profile yet.

## Files

- `plugin.js`: the Nx plugin (see `plugins` in `nx.json`) that finds the test files and
  creates the group targets.
- `cli.js`: what those targets run.
