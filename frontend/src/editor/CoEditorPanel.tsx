import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import type { CoEditorStatus } from '../api/types'

function message(err: unknown): string {
  return err instanceof Error ? err.message : ''
}

/**
 * "함께 편집" in the editor's share panel. The owner makes a single-use invite link for one
 * co-editor (usually the partner), and can remove them; the co-editor sees who owns it and can
 * leave. None of this changes the invitation's version, so it needs no save guard.
 */
export function CoEditorPanel({ invitationId }: { invitationId: string }) {
  const navigate = useNavigate()
  const [status, setStatus] = useState<CoEditorStatus | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  // Re-read on focus: the partner accepts the link in another app, then the owner comes back.
  useEffect(() => {
    let active = true
    function load() {
      api.getCoEditor(invitationId)
        .then(value => { if (active) { setStatus(value); setLoadError('') } })
        .catch(err => { if (active) setLoadError('함께 편집 정보를 불러오지 못했습니다. ' + message(err)) })
    }
    load()
    window.addEventListener('focus', load)
    return () => { active = false; window.removeEventListener('focus', load) }
  }, [invitationId])

  async function act(run: () => Promise<CoEditorStatus | null>, done: string, failed: string) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      const next = await run()
      if (next) setStatus(next)
      setNotice(done)
    } catch (err) {
      setNotice(failed + ' ' + message(err))
    } finally {
      setBusy(false)
    }
  }

  if (loadError) return <><h3>함께 편집</h3><p className="editor-section-hint" role="alert">{loadError}</p></>
  if (!status) return null

  const inviteUrl = status.inviteToken ? window.location.origin + '/join/' + status.inviteToken : ''
  const current = status

  async function copyInvite() {
    try { await navigator.clipboard.writeText(inviteUrl); setNotice('초대 링크를 복사했습니다.') }
    catch { setNotice('자동 복사가 차단되었습니다. 위 주소를 선택해 직접 복사해 주세요.') }
  }

  if (current.role === 'EDITOR') {
    return <>
      <h3>함께 편집</h3>
      <p className="editor-section-hint"><strong>{current.ownerName}</strong>님이 만든 청첩장을 함께 편집하고 있어요. 저장한 내용은 두 분 모두에게 바로 보여요.</p>
      <div className="share-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => {
        if (!window.confirm('이 청첩장에서 나갈까요? 다시 편집하려면 새 초대 링크가 필요해요.')) return
        void act(async () => { await api.removeCoEditor(invitationId); navigate('/invitations', { replace: true }); return null }, '', '나가지 못했습니다.')
      }}>함께 편집 그만두기</button></div>
      {notice && <p role="status" className="editor-section-hint">{notice}</p>}
    </>
  }

  return <>
    <h3>함께 편집</h3>
    {current.coEditorName
      ? <>
        <p className="editor-section-hint"><strong>{current.coEditorName}</strong>님과 함께 편집하고 있어요. 같은 내용을 동시에 고치면 나중에 저장한 쪽이 최신 내용을 확인하게 돼요.</p>
        <div className="share-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => {
          if (!window.confirm(current.coEditorName + '님을 공동 편집자에서 내보낼까요? 지금까지 고친 내용은 그대로 남아요.')) return
          void act(async () => { await api.removeCoEditor(invitationId); return { ...current, coEditorName: null } }, '공동 편집자를 내보냈어요.', '내보내지 못했습니다.')
        }}>공동 편집자 내보내기</button></div>
      </>
      : <>
        <p className="editor-section-hint">예비 배우자를 초대하면 각자 로그인한 계정으로 같은 청첩장을 고칠 수 있어요. 링크는 <strong>한 번만</strong> 쓸 수 있어요.</p>
        {inviteUrl
          ? <><label>초대 링크<input value={inviteUrl} readOnly onFocus={e => e.target.select()} /></label><div className="share-actions"><button type="button" disabled={busy} onClick={() => void copyInvite()}>링크 복사</button><button type="button" className="secondary-button" disabled={busy} onClick={() => void act(async () => { await api.revokeCoEditorInvite(invitationId); return { ...current, inviteToken: null } }, '초대 링크를 껐어요.', '초대 링크를 끄지 못했습니다.')}>링크 끄기</button></div></>
          : <div className="share-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => void act(async () => { const { token } = await api.openCoEditorInvite(invitationId); return { ...current, inviteToken: token } }, '초대 링크를 만들었어요. 복사해서 보내 주세요.', '초대 링크를 만들지 못했습니다.')}>{busy ? '만드는 중...' : '공동 편집자 초대 링크 만들기'}</button></div>}
      </>}
    {notice && <p role="status" className="editor-section-hint">{notice}</p>}
  </>
}
