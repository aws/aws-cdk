# Patches to dependencies

The files in this directory are applied by [patch-package](https://github.com/ds300/patch-package)
after every `yarn install` (the `postinstall` script in the root `package.json`).

To change a patch: edit the file in `node_modules`, then run `npx patch-package <package>`.
Commit the new `.patch` file.

## `nx+<version>.patch`: task priorities

**What.** Adds one thing to the Nx task scheduler (`nx/dist/src/tasks-runner/tasks-schedule.js`):
a target can set `metadata.priority` (a number, default `0`). Of the tasks that are ready to
run, the ones with a higher priority start first. Without a priority, Nx behaves exactly as
before.

We use it in one place, `packages/@aws-cdk-testing/framework-integ/package.json`, on the
two tasks of the critical path that come after `aws-cdk-lib:build`:

```json
"nx": {
  "targets": {
    "build": { "metadata": { "priority": 100 } },
    "nxtest--integ": { "metadata": { "priority": 100 } }
  }
}
```

**Why.** `build.sh` runs a few thousand tasks with a fixed number of them at a time. Most
tasks are short, but the snapshot tests of `framework-integ` (`nxtest--integ`) take a long
time, and they can only start late: they need `framework-integ:build`, which needs
`aws-cdk-lib:build`. So they are on the critical path: every minute they wait for a free
slot is a minute added to the whole build. They should start the moment their dependencies
are done.

Nx doesn't do that. When a slot frees up, it takes the first task from its list of ready
tasks, sorted by (`sortScheduledTasks()` in `tasks-schedule.js`):

1. The number of tasks that directly depend on the task, most first. Every task that is
   still waiting for it counts.
2. Then, the number of *projects* that depend on the task's project (directly or
   indirectly), most first.
3. Then, how long the task took in earlier runs, longest first. Tasks without a history
   go first.

None of this is about the critical path. Rule 1 only looks one step ahead, and every test
group has exactly one dependent (`nxtest`), so they all tie. Rule 2 then puts the tests of
`aws-cdk-lib`, on which almost every project depends, ahead of those of `framework-integ`,
on which nothing depends. So when `framework-integ` is built, `nxtest--integ` waits behind
all the test and lint groups of `aws-cdk-lib` (and of other packages) that are ready at that
moment, even though those are not on the critical path at all. Rule 3 doesn't help either:
on CI there is no task history (and with the cache skipped, Nx can't know anyway). Nx has
no setting to change the order.

The patch puts the priority before rule 1, so it wins over all of them. A priority is the
simplest thing that lets us say "this one first". We set it on a target in `package.json`
rather than in the plugin in `tools/@aws-cdk/nx-test-groups`, because which task is on the
critical path is about this one package, not about how tests are split.

A priority only changes the order among tasks that are *ready*: it can't make a task start
before its dependencies are done. That is why `framework-integ:build` has one too: it
becomes ready at the same moment as the builds, tests and lints of all other packages that
only need `aws-cdk-lib`, and without a priority it could wait behind them, which delays
`nxtest--integ` just as much. (Nx merges this `metadata` into the target, the rest of the
`build` target still comes from `targetDefaults` in `nx.json`.)

**When updating Nx.** The patch file is named after the Nx version it was made for. If it
no longer applies, `yarn install` prints an error (and fails on CI). Then:

1. Check whether Nx now has something for this (task priorities, or scheduling on the
   critical path). If so, use that and delete the patch.
2. Otherwise, make the same change to the new `tasks-schedule.js`: read `metadata.priority`
   of every task's target, and compare it first in `sortScheduledTasks()`. Run
   `npx patch-package nx` and delete the old patch file.
3. Check that the priority still reaches the scheduler:
   `npx nx show project @aws-cdk-testing/framework-integ --json` must list
   `"priority": 100` in the `metadata` of `build` and `nxtest--integ`.
