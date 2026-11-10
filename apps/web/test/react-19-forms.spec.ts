import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function getSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...getSourceFiles(fullPath));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('React 19 Form Standards & Deprecation Invariants', () => {
  it('does not use deprecated FormEvent or FormEventHandler anywhere in apps/web/src', () => {
    const srcDir = path.resolve(__dirname, '../src');
    const files = getSourceFiles(srcDir);
    const violatingFiles: { file: string; line: number; text: string }[] = [];

    // Match FormEvent or FormEventHandler as whole word tokens
    const deprecatedPattern = /\bFormEvent(?:Handler)?\b/;

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');
      lines.forEach((line, index) => {
        if (deprecatedPattern.test(line)) {
          violatingFiles.push({
            file: path.relative(path.resolve(__dirname, '..'), file).replace(/\\/g, '/'),
            line: index + 1,
            text: line.trim(),
          });
        }
      });
    }

    expect(
      violatingFiles,
      `Found deprecated FormEvent or FormEventHandler usage in React 19 codebase:\n` +
        violatingFiles.map((v) => `  ${v.file}:${v.line} -> ${v.text}`).join('\n'),
    ).toEqual([]);
  }, 30000);
});
