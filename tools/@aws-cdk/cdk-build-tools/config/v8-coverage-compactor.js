// @ts-check
const { mergeScriptCovs } = require('@bcoe/v8-coverage');

/**
 * Jest reporter that keeps the memory of V8 coverage collection bounded.
 *
 * Jest's built-in CoverageReporter holds on to the raw V8 coverage of every
 * test file until the end of the run, including a copy of the transformed and
 * original source of every loaded file (`codeTransformResult`). For a package
 * with many test files that each load a large part of the library (aws-cdk-lib)
 * that runs the main process out of heap.
 *
 * This reporter must run before the CoverageReporter (Jest always adds custom
 * reporters first). It merges each test file's coverage into a running total,
 * keeps one `codeTransformResult` per file, and empties the per-test arrays.
 * The CoverageReporter retains a reference to the first array it sees; at the
 * end of the run we fill that one with the merged totals.
 */
class V8CoverageCompactor {
  onRunStart() {
    /** @type {Map<string, { result: any; codeTransformResult: any }>} */
    this.merged = new Map();
    /** @type {any[] | undefined} */
    this.sink = undefined;
  }

  /**
   * @param {unknown} _test
   * @param {{ v8Coverage?: Array<{ result: any; codeTransformResult?: any }> }} testResult
   */
  onTestResult(_test, testResult) {
    const cov = testResult.v8Coverage;
    if (!cov || !this.merged) {
      return;
    }
    for (const { result, codeTransformResult } of cov) {
      const existing = this.merged.get(result.url);
      this.merged.set(result.url, existing
        ? { result: mergeScriptCovs([existing.result, result]), codeTransformResult: existing.codeTransformResult ?? codeTransformResult }
        : { result, codeTransformResult });
    }
    cov.length = 0;
    this.sink ??= cov;
  }

  onRunComplete() {
    if (this.sink && this.merged) {
      this.sink.push(...this.merged.values());
      this.merged.clear();
    }
  }
}

module.exports = V8CoverageCompactor;
