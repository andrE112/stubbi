import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The demo's Content-Security-Policy (docker/security-headers.conf) allows only scripts and
// styles from files ("script-src 'self'; style-src 'self'"). Something written straight into
// index.html would be blocked there, while development (Vite, no policy) would still work,
// so the mistake would only show in the demo. This test catches it early.
// A file path, not a URL: in jsdom, URL is the simulated browser's, which fs can't read.
const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../index.html'), 'utf8');
const page = new DOMParser().parseFromString(html, 'text/html');

describe('index.html fits the Content-Security-Policy', () => {
  it('loads every script from a file', () => {
    const scripts = [...page.querySelectorAll('script')];
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      expect(script.getAttribute('src'), script.outerHTML).toBeTruthy();
      expect(script.textContent?.trim(), script.outerHTML).toBe('');
    }
  });

  it('has no event attributes (onclick=…) and no inline styles', () => {
    expect(page.querySelectorAll('style')).toHaveLength(0);
    for (const element of page.querySelectorAll('*')) {
      for (const { name } of element.attributes) {
        expect(name.startsWith('on') || name === 'style', `${element.tagName} ${name}`).toBe(false);
      }
    }
  });
});
