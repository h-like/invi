// State and submission of the guest forms, shared by every composition that draws them.
import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { GuestbookEntryItem } from '../api/types'
import { clampGuestCount } from './guestLimits'
import type { RsvpMeal, RsvpSide } from './rsvpOptions'

export function useRsvpForm(invitationId: string, interactive: boolean) {
  const [guestName, setGuestName] = useState('')
  const [attending, setAttending] = useState(true)
  // Kept as text so a cleared field stays empty while typing; a number state would put the
  // 0 back and mobile keyboards then produce "03".
  const [guestCount, setGuestCount] = useState('1')
  const [side, setSideValue] = useState<RsvpSide | null>(null)
  const [meal, setMeal] = useState<RsvpMeal | null>(null)
  const [message, setMessage] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sideMissing, setSideMissing] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!interactive || busy) return
    if (!side) { setError(null); setSideMissing(true); return }
    setError(null)
    setBusy(true)
    try {
      await api.submitRsvp(invitationId, {
        guestName,
        attending,
        guestCount: clampGuestCount(Number(guestCount)),
        message: message || undefined,
        side,
        meal: attending && meal ? meal : undefined,
      })
      setSubmitted(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : '제출에 실패했습니다')
    } finally {
      setBusy(false)
    }
  }

  return {
    guestName, setGuestName, attending, setAttending, guestCount, setGuestCount, meal, setMeal, message, setMessage,
    side, setSide: (value: RsvpSide) => { setSideValue(value); setSideMissing(false) },
    submitted, error, sideMissing, busy, submit,
  }
}

export function useGuestbook(invitationId: string, interactive: boolean) {
  const [entries, setEntries] = useState<GuestbookEntryItem[]>([])
  const [author, setAuthor] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!interactive) return
    api
      .listGuestbook(invitationId)
      .then(setEntries)
      .catch(() => {})
  }, [invitationId, interactive])

  /** Whether the entry was saved, so a sheet knows when it may close. */
  async function submit(e: FormEvent): Promise<boolean> {
    e.preventDefault()
    if (!interactive || busy) return false
    setError(null)
    setBusy(true)
    try {
      const entry = await api.submitGuestbook(invitationId, { author, message })
      setEntries((prev) => [entry, ...prev])
      setAuthor('')
      setMessage('')
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : '작성에 실패했습니다')
      return false
    } finally {
      setBusy(false)
    }
  }

  return { entries, author, setAuthor, message, setMessage, error, busy, submit }
}
