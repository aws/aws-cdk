// A vitest reporter that writes how long every test file took, in seconds, to $CDK_TEST_GROUP_TIMINGS_FILE
//
// Not the 'json' reporter: its times leave out loading the modules, which is most of the time of a CDK test file.
import * as fs from 'node:fs';

export default class TimingsReporter {
  seconds = {};

  onTestModuleEnd(testModule) {
    const d = testModule.diagnostic();
    this.seconds[testModule.moduleId] = (d.environmentSetupDuration + d.prepareDuration + d.collectDuration + d.setupDuration + d.duration) / 1000;
  }

  onTestRunEnd() {
    fs.writeFileSync(process.env.CDK_TEST_GROUP_TIMINGS_FILE, JSON.stringify(this.seconds));
  }
}
