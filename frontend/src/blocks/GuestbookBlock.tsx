import { useGuestbook } from './guestForms'
import { GUEST_NAME_MAX, GUESTBOOK_MESSAGE_MAX } from './guestLimits'
import { GuestPrivacyNote } from './GuestPrivacyNote'

interface Props {
  invitationId: string
  interactive: boolean
}

export function GuestbookBlock({ invitationId, interactive }: Props) {
  const { entries, author, setAuthor, message, setMessage, error, busy, submit } = useGuestbook(invitationId, interactive)

  return (
    <section className="block guestbook-block">
      <p className="invitation-eyebrow">GUESTBOOK</p><h3>방명록</h3>
      {interactive && (
        <form onSubmit={submit}>
          <input placeholder="이름" value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={GUEST_NAME_MAX} required />
          <textarea
            placeholder="축하 메시지"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={GUESTBOOK_MESSAGE_MAX}
            required
          />
          <small className="guestbook-count" aria-live="polite">{message.length}/{GUESTBOOK_MESSAGE_MAX}</small>
          {error && <p className="block-error">{error}</p>}
          <GuestPrivacyNote />
          <button type="submit" disabled={busy}>{busy ? '남기는 중...' : '남기기'}</button>
        </form>
      )}
      <ul className="guestbook-list">
        {entries.map((entry) => (
          <li key={entry.id}>
            <strong>{entry.author}</strong>
            <p>{entry.message}</p>
          </li>
        ))}
        {interactive && entries.length === 0 && (
          <li className="block-placeholder">아직 작성된 방명록이 없습니다</li>
        )}
      </ul>
    </section>
  )
}
