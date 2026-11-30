import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api/client'
import type { CoEditorInvitePreview } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { SiteHeader } from '../discovery/SiteHeader'
import '../discovery/flow.css'

/**
 * The partner opens the owner's co-editor link here, logged in (RequireAuth sends them through
 * login and back). Accepting binds the invitation to this account and closes the link.
 */
export function JoinCoEditorPage() {
  const { token } = useParams<{ token: string }>()
  const { member } = useAuth()
  const navigate = useNavigate()
  const [preview, setPreview] = useState<CoEditorInvitePreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [accepting, setAccepting] = useState(false)

  // The link is a key to edit rights: keep it out of search results.
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])

  useEffect(() => {
    if (!token) return
    let active = true
    api.previewCoEditorInvite(token)
      .then(value => { if (active) setPreview(value) })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : '초대 링크를 열지 못했습니다.') })
    return () => { active = false }
  }, [token])

  async function accept() {
    if (!token || accepting) return
    setAccepting(true)
    setError(null)
    try {
      const { invitationId } = await api.acceptCoEditorInvite(token)
      navigate('/e/' + invitationId, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : '초대를 받지 못했습니다.')
      setAccepting(false)
    }
  }

  const couple = preview ? [preview.groomName, preview.brideName].filter(Boolean).join(' & ') : ''
  return (
    <div className="discovery-shell">
      <SiteHeader />
      <main className="discovery-container flow-main">
        <section className="flow-state join-card">
          <p className="flow-eyebrow">CO-EDITOR INVITE</p>
          {error && !preview
            ? <><h1>초대 링크를 열 수 없어요</h1><p role="alert">{error}</p><Link className="discovery-button" to="/invitations">내 청첩장으로</Link></>
            : !preview
              ? <p role="status">초대 내용을 확인하고 있어요.</p>
              : preview.ownInvitation
                ? <><h1>직접 만든 청첩장의 초대 링크예요</h1><p>이 링크는 함께 편집할 분께 보내 주세요. 받은 분이 로그인해서 열면 공동 편집자가 돼요.</p><Link className="discovery-button" to={'/e/' + preview.invitationId}>편집으로 돌아가기</Link></>
                : <>
                  <h1>{preview.ownerName}님이 함께 편집하자고 초대했어요</h1>
                  <p>{couple ? <><strong>{couple}</strong> · </> : null}{preview.weddingDate} 예식 청첩장</p>
                  <p className="flow-muted">수락하면 지금 로그인한 계정({member?.name})으로 이 청첩장을 고치고, 공개하고, 참석 응답·방명록을 볼 수 있어요. 초대 링크는 수락하면 바로 닫혀요.</p>
                  {error && <p role="alert" className="form-error">{error}</p>}
                  <button type="button" className="discovery-button" disabled={accepting} onClick={() => void accept()}>{accepting ? '수락하는 중...' : '초대 수락하고 편집하기'}</button>
                </>}
        </section>
      </main>
    </div>
  )
}
