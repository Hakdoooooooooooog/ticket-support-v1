import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(process.cwd(), '../..');

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

describe('CI/CD Gating & Sentry Release Invariants', () => {
  it('disables ungated auto-deploy on main in render.yaml and declares isolated SENTRY_API_* env keys', () => {
    const renderYaml = readRepoFile('render.yaml');
    expect(renderYaml).toContain('branch: main');
    expect(renderYaml).toContain('autoDeployTrigger: off');
    expect(renderYaml).not.toContain('ticketsupport-db');
    expect(renderYaml).toMatch(/- key: DATABASE_URL\r?\n\s+sync: false/);
    expect(renderYaml).toMatch(/- key: SENTRY_API_DSN\r?\n\s+sync: false/);
    expect(renderYaml).toContain('key: SENTRY_API_ENVIRONMENT');
    expect(renderYaml).toContain('key: SENTRY_API_TRACES_SAMPLE_RATE');
    expect(renderYaml).not.toContain('key: NEXT_PUBLIC_SENTRY_DSN');
  });

  it('disables ungated main-branch Git deploys in apps/web/vercel.json while keeping PR previews active', () => {
    const vercelConfig = JSON.parse(readRepoFile('apps/web/vercel.json')) as {
      git?: { deploymentEnabled?: Record<string, boolean> | boolean };
    };
    expect(vercelConfig.git).toEqual({
      deploymentEnabled: {
        main: false,
      },
    });
  });

  it('keeps CI Pipeline Status Gate in ci.yml and wires cd.yml to trigger only after CI passes on main', () => {
    const ciYml = readRepoFile('.github/workflows/ci.yml');
    expect(ciYml).toContain('name: CI');
    expect(ciYml).toContain('name: CI Pipeline Status Gate');

    const cdYml = readRepoFile('.github/workflows/cd.yml');
    expect(cdYml).toContain('workflow_run:');
    expect(cdYml).toContain("workflows: ['CI']");
    expect(cdYml).toContain('WORKFLOW_EVENT" != "push"');
    expect(cdYml).toContain('WORKFLOW_BRANCH" != "main"');
    expect(cdYml).toContain('WORKFLOW_CONCLUSION" != "success"');
    expect(cdYml).toContain('CI Pipeline Status Gate');
    expect(cdYml).toContain('group: cd-production');
    expect(cdYml).toContain('cancel-in-progress: false');
    expect(cdYml.match(/environment: production/g)?.length).toBeGreaterThanOrEqual(5);
    expect(cdYml).toContain('getsentry/action-release@v3');
    expect(cdYml.match(/release: \$\{\{ needs\.gate-and-prepare\.outputs\.sha \}\}/g)?.length).toBe(2);
    expect(cdYml).not.toContain('version: ${{ needs.gate-and-prepare.outputs.sha }}');
    expect(cdYml).toContain('SENTRY_PROJECT_API');
    expect(cdYml).toContain('SENTRY_PROJECT_WEB');
  });
});
