# Test groups

`build.sh` runs many Nx tasks at a time. If every jest run then also starts workers of
its own, there are far more threads than cores. So the unit tests run differently
depending on who starts them:

- **By hand** (`yarn test`, `npx jest`): plain jest, with its own workers.
- **By Nx** (`lerna run test`, `build.sh`): the test files of a package are divided over
  groups. Every group is an Nx target (`test--1`, `test--2`, ...) that runs its files in
  a single jest process. The `test` target depends on all groups and finishes up after
  them: it writes the coverage reports, checks the coverage thresholds, and checks that
  the groups ran the same files jest would have.

A package gets groups if its `test` script is `cdk-test`, or
`node <path to>/nx-test-groups/cli.js test`, and its `jest.config.js` uses the config
from `cdk-build-tools`.

## Groups and the profile

Starting jest takes a few seconds, so a group holds about 30 seconds of tests rather
than one file. To know how long a file takes, a package can have a `test-profile.json`
with the median run time of its test files, and the run time of the files that take
more than 3 times as long. Any file not in the profile is assumed to take the median,
so the profile doesn't have to be kept up to date with every change. Without a profile,
every file is assumed to take 3 seconds.

To write the profile, run the tests with Nx and then the `profile` command, without
changing the profile in between:

```console
$ npx lerna run test --scope aws-cdk-lib
$ cd packages/aws-cdk-lib
$ node ../../scripts/nx-test-groups/cli.js profile
```

After a run, `test` warns if a group took more than twice as long as expected, compared
to the other groups of that run. That is a sign of a slow test file that isn't in the
profile yet.

## Files

- `plugin.js`: the Nx plugin (see `plugins` in `nx.json`) that finds the test files and
  creates the group targets.
- `cli.js`: what those targets, and the `test` script, run.
