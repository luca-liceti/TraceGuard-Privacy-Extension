import { describe, expect, it } from 'vitest'

import {
  removalMailtoUrl,
  removalRequestSubject,
  removalRequestText,
  type RemovalTranslate,
} from './removal-request'

// Minimal stand-in for i18next: keeps the English key and fills the domain.
const t: RemovalTranslate = (key, options) =>
  options ? key.replace('{{domain}}', String(options.domain ?? '')) : key

describe('removal request message', () => {
  it('prepares the same message for the clipboard, with a subject line', () => {
    const text = removalRequestText('old.example', t)

    expect(text).toContain('Subject: Request to delete my personal data')
    expect(text).toContain('old.example')
    expect(text).toContain('Hello,')
    expect(text).toContain('Thank you.')
  })

  it('builds a mailto link with an encoded subject and body', () => {
    const url = removalMailtoUrl('privacy@example.com', 'old.example', t)

    expect(url).not.toBeNull()
    expect(url).toContain('mailto:privacy@example.com?subject=')
    const parsed = new URL(url!)
    expect(parsed.searchParams.get('subject')).toBe(removalRequestSubject(t))
    expect(parsed.searchParams.get('body')).toContain('old.example')
    expect(parsed.searchParams.get('body')).not.toContain('Subject:')
  })

  it('refuses an address that could inject a header or add query fields', () => {
    expect(removalMailtoUrl('privacy@example.com\r\nBcc: other@example.com', 'old.example', t)).toBeNull()
    expect(removalMailtoUrl('not-an-address', 'old.example', t)).toBeNull()
    expect(removalMailtoUrl('privacy@example.com&cc=evil.com', 'old.example', t)).toBeNull()
    expect(removalMailtoUrl('privacy@example.com?subject=other', 'old.example', t)).toBeNull()
    expect(removalMailtoUrl('privacy@example.com#fragment', 'old.example', t)).toBeNull()
    expect(removalMailtoUrl('privacy@example.com%0d%0a', 'old.example', t)).toBeNull()
  })
})
