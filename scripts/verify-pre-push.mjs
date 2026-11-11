import { execSync } from 'node:child_process';

const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf-8' }).trim();

if (branch === 'main' || branch === 'master') {
  console.error('\n❌ ERROR: Direct push to \'' + branch + '\' is prohibited by repository branch protection rules!');
  console.error('Please push to a feature branch (\'feat/*\', \'fix/*\', \'chore/*\') and submit a Pull Request.\n');
  process.exit(1);
}

console.log('🔍 Branch \'' + branch + '\' verified. Running pre-push typecheck...');
execSync('npm run typecheck', { stdio: 'inherit' });
