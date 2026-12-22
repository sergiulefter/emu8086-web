import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { build } from 'vite';

const read = (path: string) => readFileSync(path, 'utf8');
const attribution = 'Original emu8086-web by Sergiu Lefter';

describe('project licence', () => {
  it('keeps the GPLv3 template separate from the project terms', () => {
    // GitHub's GPL-3.0 template, normalised for Windows checkouts.
    const license = read('LICENSE').replaceAll('\r\n', '\n');
    expect(createHash('sha256').update(license).digest('hex')).toBe(
      '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986',
    );
    const terms = read('ADDITIONAL_TERMS.md');
    expect(terms).toContain(attribution);
    expect(terms).toContain('7b');
    expect(terms).toContain('7c');
    for (const path of ['src/main.tsx', 'src/cpu/cpu.ts', 'src/assembler/assembler.ts']) {
      const header = read(path).split('\n')[0];
      expect(header, path).toContain('GPL-3.0-only');
      expect(header, path).toContain('ADDITIONAL_TERMS.md');
    }
  });

  it('identifies GPLv3 only in package metadata and links the notices', () => {
    expect(JSON.parse(read('package.json')).license).toBe('GPL-3.0-only');
    expect(JSON.parse(read('package-lock.json')).packages[''].license).toBe('GPL-3.0-only');
    for (const file of ['README.md', 'CONTRIBUTING.md']) {
      expect(read(file)).toContain('](LICENSE)');
      expect(read(file)).toContain('](ADDITIONAL_TERMS.md)');
    }
  });

  it('presents the contribution grant before a pull request is submitted', () => {
    expect(read('README.md')).toContain('](CONTRIBUTING.md)');
    const template = read('.github/pull_request_template.md');
    expect(template).toContain('/blob/main/LICENSE)');
    expect(template).toContain('/blob/main/CONTRIBUTING.md)');
    expect(template).toMatch(/^- \[ \] .*commercial sublicensing and relicensing/m);
  });

  it('ships the complete project licence followed by the independent third-party notices', async () => {
    const result = await build({ build: { write: false }, logLevel: 'silent' });
    const files = (Array.isArray(result) ? result : [result]).flatMap(r => 'output' in r ? r.output : []);
    const notices = files.find(file => file.fileName === 'LICENSES.txt');
    if (notices?.type !== 'asset') throw new Error('Missing LICENSES.txt');

    const [project, thirdParty] = String(notices.source).split('Third-party materials and their respective terms');
    expect(project).toContain(read('LICENSE').trim());
    expect(project).toContain(read('ADDITIONAL_TERMS.md').trim());
    expect(project).toContain('Corresponding source: ');
    for (const credit of ['CC BY-SA 4.0', 'VileR', 'fonts/LICENSE-oldschool-pc-fonts.txt', 'Bm437_IBM_EGA_8x8', 'Bm437_IBM_VGA_8x14', 'EMU8086.COM',
      'http://www.emu8086.com', 'Barry Allyn', 'emu8086.inc', 'classroom examples']) {
      expect(thirdParty).toContain(credit);
    }
    for (const pkg of ['react', '@codemirror/view']) {
      expect(thirdParty).toContain(read(`node_modules/${pkg}/LICENSE`).trim());
    }
  });
});
