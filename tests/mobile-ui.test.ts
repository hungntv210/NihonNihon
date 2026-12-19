import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const globalsCss = fs.readFileSync(path.resolve('src/app/globals.css'), 'utf8');
const layoutSrc = fs.readFileSync(path.resolve('src/app/layout.tsx'), 'utf8');
const navSrc = fs.readFileSync(path.resolve('src/components/nav.tsx'), 'utf8');
const panelSrc = fs.readFileSync(path.resolve('src/components/mobile-tools-panel.tsx'), 'utf8');

test('globals.css enforces mobile touch ergonomics, safe-area insets, 100dvh fallback, and 16px inputs', () => {
  assert.match(globalsCss, /overflow-x:\s*clip/);
  assert.match(globalsCss, /-webkit-tap-highlight-color:\s*transparent/);
  assert.match(globalsCss, /touch-action:\s*manipulation/);
  assert.match(globalsCss, /min-height:\s*100vh;\s*min-height:\s*100svh;\s*min-height:\s*100dvh;/);
  assert.match(globalsCss, /env\(safe-area-inset-top\)/);
  assert.match(globalsCss, /env\(safe-area-inset-bottom\)/);
  assert.match(globalsCss, /env\(safe-area-inset-left\)/);
  assert.match(globalsCss, /env\(safe-area-inset-right\)/);
  assert.match(
    globalsCss,
    /#main\s*:is\(input:not\(\[type='checkbox'\]\):not\(\[type='radio'\]\):not\(\[type='range'\]\):not\(\[type='file'\]\),\s*select,\s*textarea\),\s*\.shared-tools\s+input\s*\{\s*font-size:\s*16px;/,
  );
  assert.match(globalsCss, /\.mobile-tools-toggle\s*\{[\s\S]*?min-height:\s*44px/);
  assert.match(globalsCss, /\.shared-tool-links\s+a\s*\{[\s\S]*?min-width:\s*44px[\s\S]*?min-height:\s*44px/);
});

test('globals.css keeps every :hover rule inside @media (hover: hover) and (pointer: fine)', () => {
  // Strip comments and check every :hover occurrence is nested inside a hover: hover media block
  const stripped = globalsCss.replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  let hoverMediaDepth: number | null = null;
  let i = 0;
  const unscoped: string[] = [];

  while (i < stripped.length) {
    if (stripped.startsWith('@media', i)) {
      const brace = stripped.indexOf('{', i);
      if (brace === -1) break;
      const header = stripped.slice(i, brace);
      depth++;
      if (/\(hover:\s*hover\)/.test(header) && hoverMediaDepth === null) {
        hoverMediaDepth = depth;
      }
      i = brace + 1;
      continue;
    }
    const ch = stripped[i];
    if (ch === '{') {
      depth++;
      i++;
      continue;
    }
    if (ch === '}') {
      if (hoverMediaDepth === depth) hoverMediaDepth = null;
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (stripped.startsWith(':hover', i)) {
      if (hoverMediaDepth === null) {
        unscoped.push(stripped.slice(Math.max(0, i - 30), i + 20).trim());
      }
      i += 6;
      continue;
    }
    i++;
  }

  assert.deepEqual(unscoped, [], `Unscoped :hover rules found: ${unscoped.join(' | ')}`);
});

test('layout.tsx preserves viewportFit cover and provides theme-aware themeColor', () => {
  assert.match(layoutSrc, /export\s+async\s+function\s+generateViewport\(/);
  assert.match(layoutSrc, /viewportFit:\s*'cover'/);
  assert.match(layoutSrc, /width:\s*'device-width'/);
  assert.match(layoutSrc, /initialScale:\s*1/);
  assert.match(layoutSrc, /themeColor:/);
});

test('mobile navigation dialog supports backdrop dismiss and mobile tools panel is accessible', () => {
  assert.match(navSrc, /e\.target===dialog\.current/);
  assert.match(navSrc, /all-navigation-sheet/);
  assert.match(panelSrc, /aria-expanded=\{open\}/);
  assert.match(panelSrc, /aria-controls="shared-tools-body"/);
});
