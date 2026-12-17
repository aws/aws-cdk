# Test groups

`build.sh` runs many Nx tasks at a time. If every jest run then also starts workers of
its own, there are far more threads than cores. So there are two ways to run the unit
tests of a package:

- **The `test` script** (`yarn test`, `npx jest`, `nx run <package>:test`): plain jest,
  with its own workers. This is for working on one package.
- **The `nxtest` target** (`build.sh`, `lerna run nxtest`): for running the tests of many
  packages at a time. The test files of a package are divided over groups. Every group
  is an Nx target (`nxtest--1`, `nxtest--2`, ...) that runs its files in a single jest
  process. The `nxtest` target depends on all groups and finishes up after them: it
  writes the coverage reports, checks the coverage thresholds, and checks that the
  groups ran the same files jest would have. It also does whatever else the `test`
  script does besides jest.

The snapshot tests of a `cdk-test` package (its `integ.*.ts` files) are tasks of their
own, so that they run at the same time as jest. They are divided over groups of about 24
tests too (`nxtest--integ-1`, `nxtest--integ-2`, ...), and every group runs
`integ-runner --max-workers 1`: Nx already runs many groups at a time. There is no
profile for them, a snapshot test takes about a second. `nxtest` depends on all of them.

A group gets whole directories under `test/` (or all of `test/`, if there are snapshot
tests directly in it), and runs `integ-runner --directory` in each. integ-runner looks at
every file under the directory it runs in, while running tests make and remove
directories next to them. Two groups in the same directory make integ-runner fail.
If such a package has too few test files for unit test groups, its unit tests are still a task of
their own, `nxtest--1`, which runs the `test` script without the snapshot tests, and
`nxtest` does nothing but depend on all the groups.

`nxtest` only exists in Nx, the plugin in this directory creates it. A package gets
groups if its `test` script is `jest` or `cdk-test`, its `jest.config.js` uses the
config from `cdk-build-tools`, and it has more than 12 test files. For any other
package, `nxtest` runs the `test` script.

## Groups and the profile

Starting jest takes a few seconds, so a group holds 12 test files on average rather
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

## Lint groups

eslint works the same way, behind the `nxlint` target (`build.sh`, `lerna run nxlint`).
The `lint` script (`yarn lint`) is untouched.

A package gets lint groups if its `lint` script is `cdk-lint`, eslint is not disabled
in its `cdk-build` options, and it has more than 500 files to lint. Every group
(`nxlint--1`, `nxlint--2`, ...) runs eslint on a range of neighbouring files. Starting
eslint with type information costs ~10 seconds and ~3GB, which is why the groups are
this big. Next to the groups, `nxlint--others` runs the rest of the `lint` script
(`cdk-lint --skip-eslint`: pkglint, markdownlint, awslint). `nxlint` itself does nothing
but depend on all of them. For any other package, `nxlint` runs the `lint` script.

There is no profile: lint time per file is about the same everywhere.

## Files

- `plugin.js`: the Nx plugin (see `plugins` in `nx.json`) that finds the test files and
  creates the test and lint group targets.
- `cli.js`: what those targets run.
