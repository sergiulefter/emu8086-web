import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Writes dist/LICENSES.txt: the project licence, third-party credits and the full
 * licence text of every production dependency bundled into the app (the
 * minified bundle does not keep their licence comments). Fails the build if a
 * bundled package has no licence file.
 */
function bundledLicenses(): Plugin {
  function licenseText() {
    const root = process.cwd();
    const findDir = (name: string, from: string) =>
      [join(from, 'node_modules', name), join(root, 'node_modules', name)].find((d) => existsSync(join(d, 'package.json')));
    const seen = new Map<string, { version: string; license: string; text: string }>();
    const visit = (name: string, from: string) => {
      if (seen.has(name)) return;
      const dir = findDir(name, from);
      if (!dir) throw new Error(`bundled-licenses: cannot find package ${name}`);
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
      if (!file) throw new Error(`bundled-licenses: ${name} has no LICENSE file`);
      seen.set(name, { version: pkg.version, license: pkg.license, text: readFileSync(join(dir, file), 'utf8').trim() });
      for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, dir);
    };
    const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    for (const dep of Object.keys(own.dependencies ?? {})) visit(dep, root);
    const parts = [
      'emu8086-web - licences',
      '=======================',
      '',
      'Corresponding source: ' + sourceUrl,
      '',
      readFileSync(join(root, 'ADDITIONAL_TERMS.md'), 'utf8').trim(),
      '',
      readFileSync(join(root, 'LICENSE'), 'utf8').trim(),
      '',
      'Third-party materials and their respective terms',
      '===============================================',
      '',
      'The fonts in fonts/ are The Ultimate Oldschool PC Font Pack by VileR (int10h.org), licensed under',
      'CC BY-SA 4.0 (see fonts/LICENSE-oldschool-pc-fonts.txt). The fonts are distributed unmodified.',
      'The application bundle also includes the 8x8 character bitmaps of Bm437_IBM_EGA_8x8 from the same pack,',
      'converted to a table (src/devices/vga/font8x8.ts), and 8x12 character bitmaps adapted from its',
      'Bm437_IBM_VGA_8x14 (src/ui/windows/font8x12.ts), both under the same licence.',
      '',
      'documentation/ contains the original EMU8086 4.08 documentation with a notice frame.',
      'Copyright (c) 2015 by EMU8086.COM All rights reserved. Portions Copyright 1997-2010 Barry Allyn.',
      'The emu8086 ReadMe allows reproducing it with this copyright notice and a link to http://www.emu8086.com.',
      '',
      'The application bundle includes EMU8086 4.08\'s emu8086.inc, unchanged, for INCLUDE \'emu8086.inc\'.',
      'Copyright (c) 2015 by EMU8086.COM All rights reserved. http://www.emu8086.com',
      'The emu8086-web license grants no rights in this file.',
      '',
      'The two video memory classroom examples (H and diagonal HELLO) come from university course material.',
      'Sergiu Lefter has permission to publish them as examples. Their rights remain with their respective holders.',
      '',
      'The application bundle (assets/*.js) includes the following third-party packages:',
      ...[...seen.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([name, p]) => [
        '',
        '-'.repeat(78),
        `${name} ${p.version} (${p.license})`,
        '-'.repeat(78),
        p.text,
      ]),
      '',
    ];
    return parts.join('\n');
  }

  return {
    name: 'bundled-licenses',
    configureServer(server) {
      server.middlewares.use('/LICENSES.txt', (_req, res) => {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(licenseText());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'LICENSES.txt', source: licenseText() });
    },
  };
}

/**
 * Serves the EMU8086 manual as stored, with two exceptions that preserve the upstream files on disk: pages that
 * search engines should skip get a `noindex` tag, and the two original framesets get index.html's notice frame.
 */
function documentationPages(): Plugin {
  const dir = join(process.cwd(), 'public/documentation');
  const pages = readdirSync(dir).filter(name => name.endsWith('.html') && name !== 'index.html');
  // Navigation frames and advice specific to the original Windows application.
  const noindex = new Set([
    '_documentation_index.html', 'menu.html', 'notice.html', 'start.html', 'start_unframed.html',
    'register.html', 'requirements.html', 'compatibility.html',
  ]);
  /** The served page, or null when it is the stored file. */
  function changedPage(name: string): string | null {
    const original = readFileSync(join(dir, name), 'utf8');
    let html = original;
    if (noindex.has(name)) html = html.replace(/<\/head>/i, '<meta name="robots" content="noindex">\r\n$&');
    if (/<frameset\b/i.test(html)) {
      if (!html.includes('<frameset rows="35,*">')) throw new Error(`Unknown documentation layout in ${name}`);
      html = html.replace('<frameset rows="35,*">', '<frameset rows="35,*,22">')
        .replace('</frameset>', '<frame name="notice" src="notice.html" scrolling="NO" noresize>\r\n</frameset>');
    }
    return html === original ? null : html;
  }
  return {
    name: 'documentation-pages',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0];
        const match = path?.match(/^\/documentation\/([\w-]+)(?:\.html)?$/);
        const name = match && `${match[1]}.html`;
        if (!name || !pages.includes(name)) return next();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(changedPage(name) ?? readFileSync(join(dir, name)));
      });
    },
    generateBundle() {
      for (const name of pages) {
        const source = changedPage(name);
        if (source !== null) this.emitFile({ type: 'asset', fileName: `documentation/${name}`, source });
      }
    },
  };
}

/**
 * Serves static HTML directories the way Cloudflare static assets do in production.
 * Without this the dev and preview servers answer directory URLs with the app shell.
 */
function staticPageIndexes(): Plugin {
  type Next = () => void;
  type Req = { url?: string };
  type Res = { statusCode: number; setHeader(k: string, v: string): void; end(): void };
  const handle = (req: Req, res: Res, next: Next) => {
    const [path, query = ''] = (req.url ?? '').split('?');
    const directory = ['/documentation', '/guide'].find((entry) => path === entry || path === `${entry}/`);
    if (!directory) { next(); return; }
    if (path === directory) {
      res.statusCode = 308;
      res.setHeader('Location', `${directory}/${query ? `?${query}` : ''}`);
      res.end();
      return;
    }
    req.url = `${directory}/index.html${query ? `?${query}` : ''}`;
    next();
  };
  return {
    name: 'static-page-indexes',
    configureServer(server) { server.middlewares.use(handle); },
    configurePreviewServer(server) { server.middlewares.use(handle); },
  };
}

// Pin the official hosted build to its source. Other distributors can supply an archive URL.
const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));
const repo = pkg.repository.url.replace(/^git\+|\.git$/g, '');
const commit = process.env.WORKERS_CI_COMMIT_SHA;
const sourceUrl = process.env.VITE_SOURCE_URL || (commit ? repo + '/tree/' + commit : repo);

export default defineConfig(({ command }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __SOURCE_URL__: JSON.stringify(sourceUrl),
  },
  // Production builds use relative URLs so the same dist/ works at any path,
  // e.g. Cloudflare static hosting or `npm run preview`.
  base: command === 'build' ? './' : '/',
  plugins: [react(), bundledLicenses(), documentationPages(), staticPageIndexes()],
  server: { port: 5173, strictPort: false },
  build: { chunkSizeWarningLimit: 1200 },
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/conformance/**/*.test.ts'],
    environment: 'node',
    testTimeout: 600000,
  },
}));
