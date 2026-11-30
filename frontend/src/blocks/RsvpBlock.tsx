import { useId } from 'react'
import { useRsvpForm } from './guestForms'
import { GUEST_COUNT_MAX, guestCountDraft, GUEST_NAME_MAX, RSVP_MESSAGE_MAX } from './guestLimits'
import { RSVP_MEAL_OPTIONS, RSVP_SIDE_OPTIONS } from './rsvpOptions'
import { GuestPrivacyNote } from './GuestPrivacyNote'
import { Segmented } from './Segmented'

interface Props {
  invitationId: string
  interactive: boolean
}

export function RsvpBlock({ invitationId, interactive }: Props) {
  const { guestName, setGuestName, attending, setAttending, guestCount, setGuestCount, side, setSide, meal, setMeal, message, setMessage, submitted, error, sideMissing, busy, submit } = useRsvpForm(invitationId, interactive)
  const sideErrorId = useId()

  if (submitted) {
    return (
      <section className="block rsvp-block">
        <p className="block-success">참석 여부가 전달되었습니다. 감사합니다!</p>
      </section>
    )
  }

  return (
    <section className="block rsvp-block">
      <p className="invitation-eyebrow">R.S.V.P.</p><h3>참석 여부 전달</h3>
      <form onSubmit={submit}>
        <input
          placeholder="이름"
          value={guestName}
          onChange={(e) => setGuestName(e.target.value)}
          maxLength={GUEST_NAME_MAX}
          required
          disabled={!interactive}
        />
        <Segmented
          legend="어느 분의 하객이신가요?"
          name="side"
          options={RSVP_SIDE_OPTIONS}
          value={side}
          onChange={setSide}
          disabled={!interactive}
          required
          errorId={sideMissing ? sideErrorId : undefined}
        />
        <Segmented legend="참석 여부" name="attending" options={ATTENDING_OPTIONS} value={attending ? 'yes' : 'no'} onChange={v => setAttending(v === 'yes')} disabled={!interactive} />
        {attending && <Segmented legend="식사 여부" name="meal" options={RSVP_MEAL_OPTIONS} value={meal} onChange={setMeal} disabled={!interactive} />}
        <input
          inputMode="numeric"
          placeholder={`인원 수 (최대 ${GUEST_COUNT_MAX}명)`}
          value={guestCount}
          onChange={(e) => setGuestCount(guestCountDraft(e.target.value))}
          disabled={!interactive}
        />
        <textarea
          placeholder="전달할 말 (선택)"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={RSVP_MESSAGE_MAX}
          disabled={!interactive}
        />
        {sideMissing && <p id={sideErrorId} className="block-error">신랑측·신부측 중 하나를 선택해 주세요.</p>}
        {error && <p className="block-error">{error}</p>}
        {interactive && <GuestPrivacyNote />}
        <button type="submit" disabled={!interactive || busy}>
          {busy ? '전달하는 중...' : '전달하기'}
        </button>
      </form>
    </section>
  )
}

const ATTENDING_OPTIONS = [{ value: 'yes', label: '참석' }, { value: 'no', label: '불참' }] as const
