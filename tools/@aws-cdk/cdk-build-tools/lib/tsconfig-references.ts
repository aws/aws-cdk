import * as fs from 'fs';
import * as path from 'path';
import { currentPackageJson } from './package-info';

/**
 * Add a project reference to tsconfig.json for every dependency that is a composite TypeScript project in this repo.
 *
 * Without the reference, `tsc` compiles the dependency's `.ts` sources (they sit next to the `.d.ts` files)
 * instead of consuming its declarations. Existing references are kept; the file is only written when something changed.
 */
export function updateTsconfigReferences(packageDir: string = process.cwd()): void {
  const tsconfigPath = path.join(packageDir, 'tsconfig.json');
  if (!fs.existsSync(tsconfigPath)) {
    return;
  }

  const pkg = currentPackageJson();
  const deps = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}),
  ]);

  const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, 'utf-8'));
  const references: Array<{ path: string }> = tsconfig.references ?? [];
  const existing = new Set(references.map(r => path.resolve(packageDir, r.path)));

  let changed = false;
  for (const dep of [...deps].sort()) {
    const depDir = findWorkspaceDependency(packageDir, dep);
    if (!depDir || existing.has(depDir) || !isCompositeProject(depDir)) {
      continue;
    }
    references.push({ path: path.relative(packageDir, depDir) });
    existing.add(depDir);
    changed = true;
  }

  if (changed) {
    tsconfig.references = references;
    fs.writeFileSync(tsconfigPath, JSON.stringify(tsconfig, undefined, 2) + '\n');
  }
}

/**
 * Return the real directory of a dependency if it is symlinked into node_modules from this repo (not installed from npm)
 */
function findWorkspaceDependency(fromDir: string, dep: string): string | undefined {
  for (let dir = fromDir; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', dep);
    if (fs.existsSync(candidate)) {
      const real = fs.realpathSync(candidate);
      return real.split(path.sep).includes('node_modules') ? undefined : real;
    }
    if (path.dirname(dir) === dir) {
      return undefined;
    }
  }
}

function isCompositeProject(dir: string): boolean {
  const tsconfigPath = path.join(dir, 'tsconfig.json');
  return fs.existsSync(tsconfigPath) && JSON.parse(fs.readFileSync(tsconfigPath, 'utf-8')).compilerOptions?.composite === true;
}
