import * as fs from 'fs';
import * as path from 'path';

// Regression guard for the "No route" settings bug: Expo Router resolves a
// relative href like './student-setting' against the current segments,
// which include route groups, producing /student/(home)/student-setting —
// a route that does not exist. Every router href must be absolute and
// must name a real route file under app/.

const root = path.join(__dirname, '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function routePaths(): Set<string> {
  const routes = new Set<string>(['/']);
  for (const file of walk(path.join(root, 'app'))) {
    const rel = path.relative(path.join(root, 'app'), file).replace(/\.(ts|tsx)$/, '');
    const segments = rel
      .split(path.sep)
      .filter((segment) => !(segment.startsWith('(') && segment.endsWith(')')))
      .filter((segment) => segment !== 'index' && segment !== '_layout');
    if (segments.some((segment) => segment.startsWith('+'))) continue;
    routes.add(`/${segments.join('/')}`);
  }
  return routes;
}

describe('router links', () => {
  const sources = ['src', 'app', 'components'].flatMap((dir) => walk(path.join(root, dir)));

  it('uses no relative router hrefs', () => {
    const offenders: string[] = [];
    for (const file of sources) {
      const text = fs.readFileSync(file, 'utf8');
      if (/router\.(push|replace|navigate)\(\s*['"`]\./.test(text) || /pathname:\s*['"`]\./.test(text)) {
        offenders.push(path.relative(root, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it('every absolute router href names a real route', () => {
    const routes = routePaths();
    const missing: string[] = [];
    const hrefPattern = /(?:router\.(?:push|replace|navigate)\(\s*|pathname:\s*|route:\s*)['"`](\/[^'"`?]*)/g;
    for (const file of sources) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(hrefPattern)) {
        if (match[1].includes('${')) continue; // area-templated, checked below
        const href = match[1].replace(/\/$/, '') || '/';
        if (!routes.has(href)) missing.push(`${path.relative(root, file)} -> ${href}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('shared support routes exist in both student and expert areas', () => {
    const routes = routePaths();
    for (const area of ['student', 'expert']) {
      for (const route of ['emergency', 'learning', 'mood-playlists', 'support']) {
        expect(routes.has(`/${area}/${route}`)).toBe(true);
      }
    }
  });

  it('has a not-found screen so unknown routes never land on Help', () => {
    expect(fs.existsSync(path.join(root, 'app', '+not-found.tsx'))).toBe(true);
  });
});
