import { execFileSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs-extra';
import { getConventionalCommitsFromGitHistory } from './conventional-commits';
import { defaults } from './defaults';
import { bump } from './lifecycles/bump';
import { runBumpHooks } from './lifecycles/bumphooks';
import { writeChangelogs } from './lifecycles/changelog';
import { commit } from './lifecycles/commit';
import { debug, debugObject } from './private/print';
import type { PackageInfo, ReleaseOptions } from './types';
import { readVersion } from './versions';

export * from './release-notes';

export async function createRelease(opts: ReleaseOptions): Promise<void> {
  // handle the default options
  const args: ReleaseOptions = {
    ...defaults,
    ...opts,
  };
  debugObject(args, 'options are (including defaults)', args);

  if (!args.repoRoot) {
    throw new Error('repoRoot is required');
  }

  const currentVersion = readVersion(args.versionFile);
  debugObject(args, 'Current version info', currentVersion);

  const newVersion = await bump(args, currentVersion);
  debugObject(args, 'New version is', newVersion);

  debug(args, 'Reading Git commits');
  const commits = await getConventionalCommitsFromGitHistory(args, `v${currentVersion.stableVersion}`);

  const packages = getProjectPackageInfos(args.repoRoot);

  debug(args, 'Writing Changelog');
  const changelogResults = await writeChangelogs({ ...args, currentVersion, newVersion, commits, packages });

  debug(args, 'Running "on-bump" hooks');
  const bumpHookedFiles = await runBumpHooks({ ...args, packages });

  debug(args, 'Committing result');
  await commit(args, newVersion.stableVersion, [
    args.versionFile,
    ...changelogResults.map(r => r.filePath),
    ...bumpHookedFiles,
  ]);
}

function getProjectPackageInfos(repoRoot: string): PackageInfo[] {
  const packages: Array<{ location: string }> = JSON.parse(execFileSync(process.execPath,
    [path.join(repoRoot, 'scripts', 'list-workspace-packages.js'), '--all', '--json'],
    { cwd: repoRoot, encoding: 'utf-8' }));

  return packages.map(({ location }) => {
    const pkg = fs.readJsonSync(path.join(location, 'package.json'));
    const alpha = pkg.name.startsWith('@aws-cdk/')
      && (pkg.maturity === 'experimental' || pkg.maturity === 'developer-preview');

    return {
      name: pkg.name,
      location,
      alpha,
    };
  });
}
