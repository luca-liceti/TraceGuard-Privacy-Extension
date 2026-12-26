import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DomainRegistrationDetails } from './domain-registration-details'
import { calculateSiteGrades } from '@/lib/scoring'
import type { DomainRegistration, ScoreBreakdown } from '@/lib/types'
import '@/lib/i18n'

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0)
const DAY = 24 * 60 * 60 * 1000

const PERFECT: ScoreBreakdown = {
  reputation: 100,
  tracking: 100,
  cookies: 100,
  fingerprinting: 100,
  input: 100,
  policy: 100,
}

function registration(overrides: Partial<DomainRegistration> = {}): DomainRegistration {
  return {
    status: 'found',
    createdAt: NOW - 14 * DAY,
    registrar: 'Example Registrar LLC',
    checkedAt: NOW,
    ...overrides,
  }
}

function renderBlock(
  facts: DomainRegistration,
  options: { breakdown?: ScoreBreakdown; secure?: boolean; withBreakdown?: boolean } = {},
) {
  const breakdown = options.breakdown ?? PERFECT
  const base = options.withBreakdown === false ? null : calculateSiteGrades(breakdown, { secure: options.secure }).safety
  const aged = options.withBreakdown === false ? null : calculateSiteGrades(breakdown, {
    secure: options.secure,
    domainAgeScore: facts.createdAt === null
      ? null
      : facts.createdAt <= NOW - 365 * DAY ? 100
        : facts.createdAt <= NOW - 182 * DAY ? 75
          : facts.createdAt <= NOW - 30 * DAY ? 50 : 20,
  }).safety
  render(
    <DomainRegistrationDetails
      registration={facts}
      breakdown={options.withBreakdown === false ? undefined : breakdown}
      secure={options.secure}
      safety={aged ?? base}
    />
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('DomainRegistrationDetails', () => {
  it('shows a young domain with the age factor and the lowered safety grade', () => {
    renderBlock(registration())

    expect(screen.getByRole('heading', { name: 'Domain registration' })).toBeInTheDocument()
    expect(screen.getByText('Under 30 days')).toBeInTheDocument()
    expect(screen.getByText(/Registered:/)).toBeInTheDocument()
    expect(screen.getByText(/14 days ago/)).toBeInTheDocument()
    expect(screen.getByText('Example Registrar LLC')).toBeInTheDocument()
    expect(screen.getByText(/Age score 20 of 100\./)).toBeInTheDocument()
    expect(screen.getByText(/Safe from scams: 88 instead of 100\./)).toBeInTheDocument()
  })

  it('shows unknown age as neutral without claiming a drop', () => {
    renderBlock(registration({ status: 'unavailable', createdAt: null, registrar: null, checkedAt: NOW }))

    expect(screen.getAllByText('Not available')).toHaveLength(3)
    expect(screen.getByText(/Not counted\./)).toBeInTheDocument()
    expect(screen.getByText(/Safe from scams uses reputation and forms only\./)).toBeInTheDocument()
    expect(screen.queryByText(/instead of/)).not.toBeInTheDocument()
  })

  it('shows a domain a year or older as adding no points', () => {
    renderBlock(registration({ createdAt: NOW - 800 * DAY }))

    expect(screen.getByText('Over a year')).toBeInTheDocument()
    expect(screen.getByText(/Age score 100 of 100\./)).toBeInTheDocument()
    expect(screen.getByText(/never raises the grade/)).toBeInTheDocument()
    expect(screen.queryByText(/instead of/)).not.toBeInTheDocument()
  })

  it('does not claim a drop when the age score is above the rest of the safety score', () => {
    // Base safety is 60; a 75-point age score leaves the min() at 60.
    const breakdown: ScoreBreakdown = { ...PERFECT, reputation: 60, input: 60 }
    renderBlock(registration({ createdAt: NOW - 200 * DAY }), { breakdown })

    expect(screen.getByText('Under a year')).toBeInTheDocument()
    expect(screen.getByText(/Age score 75 of 100\./)).toBeInTheDocument()
    expect(screen.getByText(/Safe from scams stays the same\./)).toBeInTheDocument()
    expect(screen.queryByText(/instead of/)).not.toBeInTheDocument()
  })
})
