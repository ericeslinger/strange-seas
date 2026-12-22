// Bundles packages/admin-functions into lib/index.js with esbuild.
// Runtime dependencies declared in packages/admin-functions/package.json stay
// external and are installed by Cloud Build during deploy; workspace code
// (@nightsky/schema and its zod dependency) is bundled in.
//
// Single source of truth used by `npm run build -w @nightsky/admin-functions`,
// `scripts/deploy-functions.sh`, and `firebase.json` predeploy so local builds
// and cloud deploys can never drift.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = resolve(root, 'packages/admin-functions/package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const external = Object.keys(pkg.dependencies ?? {}).flatMap((d) => [d, `${d}/*`]);

await build({
  entryPoints: [resolve(root, 'packages/admin-functions/src/index.ts')],
  outfile: resolve(root, 'packages/admin-functions/lib/index.js'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  tsconfig: resolve(root, 'packages/admin-functions/tsconfig.json'),
  external,
  logLevel: 'warning',
});
