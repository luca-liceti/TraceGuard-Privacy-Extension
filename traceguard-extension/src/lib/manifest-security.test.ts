import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('extension manifest security', () => {
    const manifest = JSON.parse(
        readFileSync(join(process.cwd(), 'manifest.json'), 'utf8'),
    ) as {
        content_security_policy?: { extension_pages?: string };
    };

    it('allows local Ollama over HTTP and remote pages over HTTPS only', () => {
        const policy = manifest.content_security_policy?.extension_pages ?? '';

        expect(policy).toContain("connect-src 'self' http://localhost:11434 https:;");
        expect(policy).not.toMatch(/connect-src[^;]*\shttp:\s/);
    });
});
