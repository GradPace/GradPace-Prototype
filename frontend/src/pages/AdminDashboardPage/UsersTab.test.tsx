import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import UsersTab from './UsersTab'
import { listUsers, type AdminUser } from '../../lib/api/admin'

vi.mock('../../lib/api/admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api/admin')>()),
  listUsers: vi.fn(),
}))

function userWithRole(role: string | null): AdminUser {
  return {
    id: 'id-ada',
    first_name: 'Ada',
    last_name: 'Lovelace',
    email: 'ada@example.com',
    role,
    date_joined: '2026-11-01T12:00:00Z',
    is_active: true,
  }
}

async function roleBadge(role: string | null, label: string) {
  vi.mocked(listUsers).mockResolvedValue({
    count: 1,
    next: null,
    previous: null,
    results: [userWithRole(role)],
  })
  render(<UsersTab />)
  return screen.findByText(label)
}

describe('UsersTab role badges', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it.each([
    ['admin', 'Admin', 'bg-amber-400/15 text-amber-200'],
    ['alumni', 'Alumni', 'bg-violet-400/15 text-violet-200'],
    ['student', 'Student', 'bg-teal-400/15 text-teal-200'],
  ])('gives %s its own tone', async (role, label, classes) => {
    expect(await roleBadge(role, label)).toHaveClass(classes)
  })

  it.each([
    ['no role', null, 'No role'],
    ['an unknown role', 'mentor', 'Mentor'],
  ])('keeps %s neutral', async (_name, role, label) => {
    expect(await roleBadge(role, label)).toHaveClass('bg-line text-ink')
  })
})
