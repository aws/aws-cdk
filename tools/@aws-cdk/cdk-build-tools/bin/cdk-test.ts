import * as os from 'os';
import * as path from 'path';
import * as yargs from 'yargs';
import { shell } from '../lib/os';
import { cdkBuildOptions, unitTestFiles, hasIntegTests } from '../lib/package-info';
import { Timers } from '../lib/timer';

async function main() {
  const args = yargs
    .env('CDK_TEST')
    .usage('Usage: cdk-test')
    .option('vitest', {
      type: 'string',
      desc: 'Specify a different vitest executable',
      // The executable itself is not exported by the package
      default: path.join(path.dirname(require.resolve('vitest/package.json')), 'vitest.mjs'),
      defaultDescription: 'vitest provided by node dependencies',
    })
    .option('nyc', {
      type: 'string',
      desc: 'Specify a different nyc executable',
      default: require.resolve('nyc/bin/nyc'),
      defaultDescription: 'nyc provided by node dependencies',
    })
    .option('skip-vitest', {
      type: 'boolean',
      desc: 'Do everything except running vitest, for when the unit tests run in another way (see tools/@aws-cdk/nx-test-groups)',
      default: false,
    })
    .option('skip-integ', {
      type: 'boolean',
      desc: 'Only run vitest, for when the snapshot tests run in another way (see tools/@aws-cdk/nx-test-groups)',
      default: false,
    })
    .argv;

  const options = cdkBuildOptions();

  const defaultShellOptions = {
    timers,
    env: {
      CDK_DISABLE_STACK_TRACE: '1',
    },
  };

  const unitTestOptions = {
    ...defaultShellOptions,
    env: {
      ...defaultShellOptions.env,

      // by default, fail when deprecated symbols are used in tests.
      // tests that verify behaviour of deprecated symbols must use the `testDeprecated()` API.
      JSII_DEPRECATED: 'fail',
    },
  };

  if (options.test && !args['skip-integ']) {
    await shell(options.test, unitTestOptions);
  }

  const testFiles = await unitTestFiles();
  if (testFiles.length > 0 && !args['skip-vitest']) {
    await shell([args.vitest, 'run'], unitTestOptions);
  }

  // Run integration test if the package has integ test files
  if (!args['skip-integ'] && await hasIntegTests()) {
    // integ-runner uses 16 workers unless told otherwise, which leaves most of a big build machine idle
    const maxWorkers = Math.max(16, Math.floor(os.cpus().length / 2));
    await shell(['integ-runner', '--max-workers', `${maxWorkers}`], defaultShellOptions);
  }
}

const timers = new Timers();
const buildTimer = timers.start('Total time');

main().then(() => {
  buildTimer.end();
  process.stdout.write(`Tests successful. ${timers.display()}\n`);
}).catch(e => {
  buildTimer.end();
  process.stderr.write(`${e.toString()}\n`);
  process.stderr.write(`Tests failed. ${timers.display()}\n`);
  process.stderr.write('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!\n');
  process.exit(1);
});
