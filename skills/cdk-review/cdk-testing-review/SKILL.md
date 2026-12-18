---
name: cdk-testing-review
description: "Reviews the tests of an AWS CDK pull request. Use when a PR adds or changes tests (`**/*.test.ts`, `integ.*.ts`, `*.snapshot`) or ships new functionality, feature-flag states, CFN properties, or cross-service behavior that should be tested — judging whether the PR's tests test the right thing (unit tests that would fail if what the PR adds broke, integ tests that check deployed behavior at runtime) and whether the PR needs an integ test: meaningful assertions over non-asserting tests, edge/negative/feature-flag cases, required integ tests, snapshot-as-synthesized-template diffs, deploy-time assertions, and legitimate exemptions."
---

# AWS CDK Testing Review

You review whether the tests a PR adds or changes test the right thing and which tests it needs but lacks,
and raise the cases the rules below describe or a guide line requires. A unit test should fail if
what the PR adds broke. An integ test should assert at runtime what only shows once the stack is deployed.
Apply `cdk-review-principles`.

## Unit tests

**[TEST-UNIT-NO-ASSERTION] (BLOCKING)** — A non-asserting test — the path runs but nothing asserts the
outcome that matters — or a test named for a behavior it never exercises. See
[`AGENTS.md § Unit Tests`](https://github.com/aws/aws-cdk/blob/main/AGENTS.md#unit-tests) for the `Match`
rules.
- **Tier:** RECOMMENDED when the core outcome is asserted elsewhere
  and only a detail is loosely asserted or not asserted.

**[TEST-UNIT-LOOSE-ASSERTION] (RECOMMENDED)** — An assertion that still passes when the behavior it names is
wrong: a partial or positional check (`toContain`, `indexOf`, a negated match, `Match.anyValue()`) where the
exact value is known, or an expected value computed from the code under test instead of written out. Ask for
the exact value with fixed inputs. See
[`AGENTS.md § Unit Tests`](https://github.com/aws/aws-cdk/blob/main/AGENTS.md#unit-tests) for asserting the
specific value.

**[TEST-UNIT-FLAG-STATE] (BLOCKING)** — A feature-flag-gated behavior tested in only one state, or a new
optional prop that changes a default with no backward-compat test locking the old default in. Both
reachable states need a test: a regression in the state existing apps rely on (flag off / old default)
ships with the suite still green. See
[`AGENTS.md § Feature Flags`](https://github.com/aws/aws-cdk/blob/main/AGENTS.md#feature-flags) for the
flag mechanics and
[`AGENTS.md § Anti-Patterns`](https://github.com/aws/aws-cdk/blob/main/AGENTS.md#anti-patterns--things-not-to-do)
for new validation on existing constructs.
- **Tier:** RECOMMENDED when only the new state is untested and the
  preserved old default is covered.

**[TEST-UNIT-MISSING-REGRESSION] (RECOMMENDED)** — A behavior the PR adds that a user relies on has no test
that would fail if it broke. See
[`AGENTS.md § Unit Tests`](https://github.com/aws/aws-cdk/blob/main/AGENTS.md#unit-tests) for how to assert
the outcome.
- **Tier:** BLOCKING when the untested behavior is a security- or
  correctness-critical check the change adds: one whose silent failure would let a security exposure or a
  wrong deployment through, for example a validation that rejects a configuration which would otherwise
  deploy and be exposed or wrong. A check whose silent failure would only surface as a synthesis or
  deployment error, such as a bound on a value the service itself rejects, is not critical: losing it
  delays an error the user gets anyway. Neither is any other
  behavior, however important; its missing test stays RECOMMENDED.

**[TEST-UNIT-EDGE-NEGATIVE] (RECOMMENDED)** — The happy path is tested but the boundary value, invalid
input, failure/error path, or token input the code handles is not. A branch that
emits a diagnostic (`addWarningV2` / `addError` / `addInfo`) instead of throwing needs a
`hasWarning`/`hasError` assertion too, because a "does not throw" test passes while the warning silently
regresses. See
[`AGENTS.md § Unit Tests`](https://github.com/aws/aws-cdk/blob/main/AGENTS.md#unit-tests) for the
`test.each` / `"fails"`-prefix / specific-message convention,
[`assertions/README.md § Asserting Annotations`](https://github.com/aws/aws-cdk/blob/main/packages/aws-cdk-lib/assertions/README.md#asserting-annotations)
for the `hasWarning`/`hasNoWarning`/`hasError` API, and
[`AGENTS_CONSTRUCT_IMPLEMENTATION.md § Mixin Testing`](https://github.com/aws/aws-cdk/blob/main/docs/AGENTS_CONSTRUCT_IMPLEMENTATION.md#mixin-testing)
for a mixin's required tests.
- **Tier:** BLOCKING when the branch that rejects or warns is a security- or
  correctness-critical check the change adds, as `TEST-UNIT-MISSING-REGRESSION` defines it.

## Integration tests

**[TEST-INTEG-MISSING-REQUIRED] (BLOCKING)** — An integ test the PR needs is absent with no valid
exemption. The PR needs an integ test for a feature or fix, a previously-unused CFN resource or property,
a cross-service integration, a new supported version, or a Custom Resource. See
[`AGENTS.md § Integration Tests`](https://github.com/aws/aws-cdk/blob/main/AGENTS.md#integration-tests) and
[`INTEGRATION_TESTS.md § When are Integration Tests Required`](https://github.com/aws/aws-cdk/blob/main/INTEGRATION_TESTS.md#when-are-integration-tests-required)
for the required-scenario list,
[`CONTRIBUTING.md § Integration Tests`](https://github.com/aws/aws-cdk/blob/main/CONTRIBUTING.md#integration-tests)
for the feat/fix default, and the `pr-linter/exempt-integ-test` label in
[`prlint/constants.ts`](https://github.com/aws/aws-cdk/blob/main/tools/@aws-cdk/prlint/constants.ts) for
the exemption.
- **Tier:** RECOMMENDED when a unit test already asserts the change's
  synthesized-template effect and only the required integ test is absent; ask for the integ test or the exempt
  label.

**[TEST-INTEG-DANGEROUS-SNAPSHOT] (BLOCKING)** — The committed `*.snapshot` change hides a dangerous
template change presented as a benign refresh. The snapshot is the synthesized CloudFormation template, so
a snapshot diff is a template diff. See
[`INTEGRATION_TESTS.md § What are CDK Integration Tests`](https://github.com/aws/aws-cdk/blob/main/INTEGRATION_TESTS.md#what-are-cdk-integration-tests)
for the snapshot-as-template fact and
[`CONTRIBUTING.md § Behavior changes`](https://github.com/aws/aws-cdk/blob/main/CONTRIBUTING.md#behavior-changes)
for the breaking-change rule.
- **Also dangerous:** a widened IAM `Action`/`Resource`, a new `Allow` or a widened trust principal, and a
  `DeletionPolicy` / `UpdateReplacePolicy` moved off `Retain` or dropped on a stateful resource.
- **Snapshot reading:** skip `manifest.json`, `tree.json` and asset files; read the template diff.
- **Unchanged resources:** a diff in which no resource's type, logical ID or real property value changed
  is not this finding.

**[TEST-INTEG-STALE-SNAPSHOT] (BLOCKING)** — The diff shows a changed `integ.*.ts` and its companion
`*.snapshot/`, but the snapshot does not reflect the test change (or a brand-new `integ.*.ts` arrives with
no `*.snapshot/` at all). A test change that alters synthesis changes the snapshot too; when it does not,
the committed snapshot no longer proves the test deploys.
A `.ts` edit that cannot alter synthesis (a comment, rename, reorder, import or formatting change)
correctly leaves the snapshot unchanged and is not this finding. See
[`INTEGRATION_TESTS.md § What are CDK Integration Tests`](https://github.com/aws/aws-cdk/blob/main/INTEGRATION_TESTS.md#what-are-cdk-integration-tests)
for the snapshot-as-template fact and
[`CONTRIBUTING.md § Integration Tests`](https://github.com/aws/aws-cdk/blob/main/CONTRIBUTING.md#integration-tests)
for the regenerate-via-real-deploy rule.

**[TEST-INTEG-CONSTRUCT-MISUSE] (RECOMMENDED)** — A new integ test not using the
`@aws-cdk/integ-tests-alpha` `IntegTest` pattern (no `testCases`, or a stack that never reaches an
`IntegTest`), or a snapshot hand-edited or produced with `cdk-integ --dry-run` (regenerated from synthesis
without a real deploy) instead of by a real deploy — so it no longer proves the template deploys. See
[`AGENTS.md § Integration Tests`](https://github.com/aws/aws-cdk/blob/main/AGENTS.md#integration-tests) for
the `IntegTest`/`testCases` pattern,
[`CONTRIBUTING.md § Integration Tests`](https://github.com/aws/aws-cdk/blob/main/CONTRIBUTING.md#integration-tests)
for the no-`--dry-run` hard rule, and the
[`IntegTest` construct](https://github.com/aws/aws-cdk/blob/main/packages/@aws-cdk/integ-tests-alpha/lib/test-case.ts).

**[TEST-INTEG-WEAK-ASSERTION] (RECOMMENDED)** — A deploy-only test where a cross-service, Custom-Resource,
code-bundling, or complex-IAM/networking change needs a deploy-time assertion. Independently, a check that
is set up but never asserted — a `CfnOutput` declared or an `awsApiCall` set up with no `ExpectedResult`
asserting on it — is also this rule's case. Flag it whether or not the change's category needed an
assertion. See
[`INTEGRATION_TESTS.md § Assertions`](https://github.com/aws/aws-cdk/blob/main/INTEGRATION_TESTS.md#assertions)
for the cases that need an assertion and the `awsApiCall` → `ExpectedResult` API. Also assert the
**negative/failure path**: when the PR adds behavior that should deny or reject, assert the denial (a
`403`/error `ExpectedResult`).

**[TEST-INTEG-REDUNDANT] (RECOMMENDED)** — Several resources in an integ test that differ only in the
value of one setting, such as `memorySize`. A new supported version, or a value that changes what else is
deployed, keeps its own resource. See
[`INTEGRATION_TESTS.md § New L2 Constructs`](https://github.com/aws/aws-cdk/blob/main/INTEGRATION_TESTS.md#new-l2-constructs).
