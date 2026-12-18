import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ASSETS } from '../js/config/assets.js';

const root = new URL('../', import.meta.url);

test('central brand asset resolves to an existing replaceable SVG', async () => {
    const logoPath = fileURLToPath(ASSETS.brand.logo);
    await access(logoPath);
    const svg = await readFile(logoPath, 'utf8');
    assert.match(svg, /<svg\b/);
    assert.match(svg, /viewBox="0 0 128 128"/);
});

test('HTML favicon and UI consumers share the stable brand asset contract', async () => {
    const html = await readFile(new URL('index.html', root), 'utf8');
    const main = await readFile(new URL('js/main.js', root), 'utf8');
    assert.match(html, /rel="icon"[^>]+href="\.\/assets\/brand\/logo\.svg"/);
    assert.ok((html.match(/class="[^"]*brand-logo[^"]*"/g) || []).length >= 2);
    assert.match(main, /ASSETS\.brand\.logo/);
});
