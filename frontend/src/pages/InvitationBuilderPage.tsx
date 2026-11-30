import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FocusEvent, type SyntheticEvent } from 'react'
import { Link, useBlocker, useParams, type BlockerFunction } from 'react-router-dom'
import { api } from '../api/client'
import { PageRenderer } from '../blocks/PageRenderer'
import { CoEditorPanel } from '../editor/CoEditorPanel'
import { ACCESS_LOST, createInvitationPersistence, refusalMessage } from '../editor/persistence'
import { autosaveGate, createAutosave, draftAfterSave, type AutosaveAttempt, type AutosaveStatus } from '../editor/autosave'
import { createManualWrites } from '../editor/manualWrites'
import { CoverPhotoEditor } from '../editor/CoverPhotoEditor'
import { GalleryPhotoEditor } from '../editor/GalleryPhotoEditor'
import { LookEditor } from '../editor/LookEditor'
import { ReferenceLookPanel } from '../editor/ReferenceLookPanel'
import { VenueSearch } from '../editor/VenueSearch'
import { manualAddressPatch, placeContentPatch, readMapPlace } from '../blocks/mapPlace'
import { followPreviewBlock } from '../editor/previewFollow'
import { canSaveBeforeLeave, createSaveBeforeLeave, leaveDialogMode, needsLeaveWarning, preventEditorUnload, shouldBlockEditorNavigation, type LeaveDialogMode } from '../editor/navigation'
import { ACCOUNT_ROLE_LABELS, emptyAccountContent, type AccountEntry, type AccountRole, type Block, type Invitation, type PageData, type PageDesign } from '../api/types'
import { BLOCK_LABELS, createEmptyPage, DESIGN_PRESETS, getPageDesign, GREETING_SAMPLES, HERO_LAYOUTS, isImageUrl, MAX_GALLERY_IMAGES, moodPatch, moveBlock, orderBlocks, pageLook, pageMood, patchContent, publishIssues, sealShowsInitials, splitGalleryImages, themeMoods, updateBlock, withDesign, withGalleryImages } from '../editor/model'
import { BRIDE_RELATIONS, DEFAULT_RELATION, formatParentLine, GROOM_RELATIONS, MONOGRAM_MAX, normalizeMonogram, pageMonogram, PARENT_FIELDS, parentLine, PARENT_NAME_MAX, RELATION_MAX, type HeroSide } from '../blocks/heroDetails'

// Chosen by leaveDialogMode(); pending photos cannot be saved, so that copy offers only staying or discarding.
const LEAVE_COPY: Record<LeaveDialogMode, { title: string; description: string }> = {
  busy: { title: '처리 중인 작업이 있습니다.', description: '저장 또는 공개가 끝나기 전에는 이동할 수 없습니다. 계속 편집을 선택하면 이동만 취소됩니다.' },
  photos: { title: '처리 중인 사진이 있어요.', description: '업로드가 끝나지 않았거나 실패한 사진은 저장할 수 없어 이동하면 사라집니다. 편집을 계속해 사진을 마무리하거나 저장하지 않고 이동할 수 있어요.' },
  unsaved: { title: '저장하지 않은 변경 사항이 있어요.', description: '지금 이동하면 저장하지 않은 내용이 사라집니다. 저장하고 이동하거나 편집을 계속할 수 있어요.' },
  clean: { title: '변경 사항이 저장됐습니다.', description: '선택한 페이지로 이동할까요?' },
}

const PARENT_SIDES: { side: HeroSide; title: string; relations: string[]; nameKey: string }[] = [
  { side: 'groom', title: '신랑측', relations: GROOM_RELATIONS, nameKey: 'groomName' },
  { side: 'bride', title: '신부측', relations: BRIDE_RELATIONS, nameKey: 'brideName' },
]
const GROOM_ROLES: AccountRole[] = ['groom', 'groomFather', 'groomMother']
const BRIDE_ROLES: AccountRole[] = ['bride', 'brideFather', 'brideMother']
type Panel = 'content' | 'design' | 'sections'

function text(block: Block | undefined, key: string): string {
  return typeof block?.content[key] === 'string' ? block.content[key] as string : ''
}

export function InvitationBuilderPage() {
  const { id } = useParams<{ id: string }>()
  return <InvitationBuilder key={id} id={id} />
}

function InvitationBuilder({ id }: { id: string | undefined }) {
  const [invitation, setInvitation] = useState<Invitation | null>(null)
  const [draft, setDraft] = useState<PageData | null>(null)
  const [baseline, setBaseline] = useState('')
  const [panel, setPanel] = useState<Panel>('content')
  const [previewOnly, setPreviewOnly] = useState(false)
  const [busy, setBusy] = useState(false)
  const [photoPending, setPhotoPending] = useState(false)
  const photoPendingRef = useRef({ cover: false, gallery: false })
  function photoPendingChange(source: 'cover' | 'gallery', pending: boolean) {
    photoPendingRef.current[source] = pending
    setPhotoPending(photoPendingRef.current.cover || photoPendingRef.current.gallery)
  }
  function hasPendingPhotos() { return photoPendingRef.current.cover || photoPendingRef.current.gallery }
  const [persistence] = useState(() => createInvitationPersistence(api))
  // Timers and async writes read the latest copy from refs: a closure from an earlier render
  // would send an old version (a stale refusal by this tab's own save) or an old draft.
  const invitationRef = useRef<Invitation | null>(null)
  const draftRef = useRef<PageData | null>(null)
  const baselineRef = useRef('')
  useLayoutEffect(() => { draftRef.current = draft }, [draft])
  function adoptInvitation(next: Invitation | ((prev: Invitation) => Invitation)) {
    const value = typeof next === 'function' ? (invitationRef.current ? next(invitationRef.current) : null) : next
    if (!value) return
    invitationRef.current = value
    setInvitation(value)
  }
  function adoptBaseline(json: string) {
    baselineRef.current = json
    setBaseline(json)
  }
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>('idle')
  const [autosaveError, setAutosaveError] = useState('')
  // A refused autosave: kept apart from `error`, which every edit clears, because autosave stays
  // off until a save goes through and the user must not lose sight of that while typing on.
  const [autosaveRefusal, setAutosaveRefusal] = useState<string | null>(null)
  const [autosave] = useState(() => createAutosave({ onStatus: setAutosaveStatus }))
  // Save, publish, date, unpublish, loading the latest copy: one at a time, each after any
  // autosave in flight, reading the latest copy from the refs inside the write.
  const [writes] = useState(() => createManualWrites(autosave))
  const [failedAction, setFailedAction] = useState<boolean | null>(null)
  // Another tab or device saved first: saving again would be refused, so offer the latest copy.
  const [stale, setStale] = useState(false)
  const [loadingLatest, setLoadingLatest] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [shareOpen, setShareOpen] = useState(false)
  const [copyStatus, setCopyStatus] = useState('')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const followedRef = useRef<string | null>(null)
  const [dateInput, setDateInput] = useState('')
  const [dateSaving, setDateSaving] = useState(false)
  const [dateStatus, setDateStatus] = useState('')
  const [unpublishing, setUnpublishing] = useState(false)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewStatus, setReviewStatus] = useState('')
  // The review link lives apart from `invitation`: link changes skip the save guard, so a page
  // save answered before them must not put the old token back on screen.
  const [reviewToken, setReviewToken] = useState<string | null>(null)
  const unsaved = draft !== null && JSON.stringify(draft) !== baseline
  // Drafts only: a published page's saves go live at once, and a half-typed account number or
  // greeting must not reach guests. Published edits still wait for [저장하고 공유].
  const autosaveOn = invitation !== null && invitation.status !== 'PUBLISHED'
  // An unpublish or autosave holds the save guard too: leaving or saving-and-leaving must wait for it.
  const writeBusy = busy || unpublishing || autosaveStatus === 'saving'
  const leaveState = { dirty: unsaved, busy: writeBusy, photoPending }
  const leaveMode = leaveDialogMode(leaveState)
  const shouldBlock = useCallback<BlockerFunction>(({ currentLocation, nextLocation }) =>
    shouldBlockEditorNavigation({ dirty: unsaved, busy: writeBusy, photoPending }, currentLocation, nextLocation), [unsaved, writeBusy, photoPending])
  const blocker = useBlocker(shouldBlock)
  const blockerRef = useRef(blocker)
  const leaveDialogRef = useRef<HTMLDialogElement>(null)
  const [leaveGate] = useState(() => createSaveBeforeLeave())

  useEffect(() => {
    let active = true
    if (id) api.getInvitation(id).then(inv => {
      if (!active) return
      const page = inv.pageData ?? createEmptyPage()
      adoptInvitation(inv)
      setReviewToken(inv.reviewToken ?? null)
      setDateInput(inv.weddingDate)
      setDraft(page)
      adoptBaseline(JSON.stringify(page))
    }).catch(err => { if (active) setError(err instanceof Error ? err.message : '청첩장을 불러오지 못했습니다.') })
    return () => { active = false }
  }, [id])

  useEffect(() => {
    const state = { dirty: unsaved, busy: writeBusy, photoPending }
    if (!needsLeaveWarning(state)) return
    function warn(event: BeforeUnloadEvent) { preventEditorUnload(event, state) }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved, writeBusy, photoPending])

  useEffect(() => { blockerRef.current = blocker }, [blocker])

  useEffect(() => { autosave.attach(); return () => autosave.detach() }, [autosave])
  // Every change re-arms the debounce while the draft differs from the stored copy.
  useEffect(() => {
    if (unsaved && autosaveOn && !photoPending && !stale && !busy && !loadingLatest) autosave.schedule()
  }, [autosave, draft, unsaved, autosaveOn, photoPending, stale, busy, loadingLatest])
  // Mobile browsers may discard a hidden tab without another event: save as soon as it hides.
  useEffect(() => {
    const flush = () => autosave.flush()
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)
    window.addEventListener('online', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('online', flush)
    }
  }, [autosave])

  /**
   * One autosave, through the same guard as every other write. The draft on screen is left as
   * it is (the user may have typed on while this was in flight); only the baseline moves to
   * what was sent, so later edits stay unsaved and get the follow-up save.
   */
  async function autosaveOnce(): Promise<AutosaveAttempt> {
    const inv = invitationRef.current, page = draftRef.current
    if (!inv || !page) return 'clean'
    const sent = JSON.stringify(page)
    const gate = autosaveGate({ published: inv.status === 'PUBLISHED', photosPending: hasPendingPhotos(), draftJson: sent, baselineJson: baselineRef.current })
    if (gate === 'clean') {
      // Nothing left to save (e.g. the edits were undone): an earlier refusal no longer applies,
      // and [저장] is disabled, so the banner must not stay with no way to clear it.
      setAutosaveError('')
      setAutosaveRefusal(null)
    }
    if (gate !== 'save') return gate
    const result = await persistence.run(inv, page, false)
    if (result.kind === 'busy') return 'busy'
    if (result.kind === 'stale') {
      // Nothing was written; no overwrite in the MVP, same as a manual save.
      setError(result.detail + ' 자동 저장을 멈췄고, 지금 화면의 내용은 그대로 남아 있습니다.')
      setAutosaveRefusal(null) // the conflict banner takes over
      setFailedAction(null) // retrying an earlier failed save would only be refused again
      setStale(true)
      return 'stale'
    }
    if (result.kind === 'save-failed') {
      setAutosaveError(result.detail)
      if (!result.rejected) return 'failed'
      // Refused (expired login, removed co-editor, ...): retrying on a timer would be refused again, so say why.
      setAutosaveRefusal(refusalMessage(result))
      return 'rejected'
    }
    adoptInvitation(result.kind === 'publish-failed' ? result.saved : result.invitation)
    adoptBaseline(sent)
    setAutosaveError('')
    setAutosaveRefusal(null)
    setError(previous => previous === ACCESS_LOST ? null : previous) // access is back
    return 'saved'
  }
  useEffect(() => { autosave.setSave(autosaveOnce) })
  useEffect(() => () => leaveGate.cancel(), [leaveGate])

  useEffect(() => {
    if (shareOpen && dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal()
    if (!shareOpen && dialogRef.current?.open) dialogRef.current.close()
  }, [shareOpen])

  useEffect(() => {
    if (blocker.state === 'blocked' && leaveDialogRef.current && !leaveDialogRef.current.open) leaveDialogRef.current.showModal()
    if (blocker.state !== 'blocked' && leaveDialogRef.current?.open) leaveDialogRef.current.close()
  }, [blocker.state])

  function cancelNavigation() {
    leaveGate.cancel()
    if (blocker.state === 'blocked') blocker.reset()
  }

  function discardAndLeave() {
    if (writeBusy || persistence.isRunning() || blocker.state !== 'blocked') return
    leaveGate.cancel()
    blocker.proceed()
  }

  if (!invitation || !draft) return <main className="page">{error ? <><p className="form-error" role="alert">{error}</p><Link to="/invitations">내 청첩장으로</Link></> : '청첩장을 불러오는 중...'}</main>

  const hero = draft.blocks.find(b => b.type === 'hero')
  const map = draft.blocks.find(b => b.type === 'map')
  const gallery = draft.blocks.find(b => b.type === 'gallery')
  const account = draft.blocks.find(b => b.type === 'account')
  const design = getPageDesign(draft)
  const sortedBlocks = [...draft.blocks].sort((a, b) => a.order - b.order)
  const moods = themeMoods(design.theme)
  // Offered, never applied on its own: the couple may have ordered the sections themselves.
  const templateOrder = DESIGN_PRESETS.find(p => p.design.theme === design.theme)?.order
  const suggestedOrder = templateOrder && orderBlocks(draft, templateOrder).blocks.some((b, i) => b.id !== sortedBlocks[i].id) ? templateOrder : undefined
  const { images } = splitGalleryImages(gallery?.content.images)
  const accounts = emptyAccountContent()
  for (const role of [...GROOM_ROLES, ...BRIDE_ROLES]) {
    const entry = account?.content[role] as Partial<AccountEntry> | undefined
    if (entry) accounts[role] = { ...accounts[role], ...entry }
  }
  const publicUrl = window.location.origin + '/i/' + invitation.slug
  const reviewUrl = reviewToken ? window.location.origin + '/r/' + reviewToken : ''
  const writing = busy || loadingLatest || dateSaving || unpublishing

  // 미리보기 따라가기: focus inside a section tagged with data-preview-block scrolls the preview to that block.
  function followPreview(e: FocusEvent<HTMLFieldSetElement>) {
    const section = (e.target as HTMLElement).closest<HTMLElement>('[data-preview-block]')
    const blockId = section?.dataset.previewBlock
    const container = previewRef.current
    if (!blockId || !container || previewOnly) return
    followedRef.current = followPreviewBlock(container, blockId, section.dataset.previewAnchor?.split(' ') ?? [], followedRef.current)
  }

  function changeContent(block: Block | undefined, patch: Record<string, unknown>) {
    if (!block) return
    setDraft(prev => prev ? patchContent(prev, block.id, patch) : prev)
    setNotice('')
    setError(null)
  }
  function changeDesign(patch: Partial<PageDesign>) {
    setDraft(prev => prev ? withDesign(prev, patch) : prev)
    setNotice('')
    setError(null)
  }
  function move(id: string, target: string) {
    setDraft(prev => prev ? moveBlock(prev, id, target) : prev)
    setNotice('')
  }
  function updateAccount(role: AccountRole, patch: Partial<AccountEntry>) {
    if (!account) return
    setDraft(prev => {
      if (!prev) return prev
      const existing = prev.blocks.find(b => b.id === account.id)?.content[role] as Partial<AccountEntry> | undefined
      return patchContent(prev, account.id, { [role]: { ...emptyAccountContent()[role], ...existing, ...patch } })
    })
    setNotice('')
  }

  /** Replaces this screen's copy with the stored one; asks first because unsaved edits are lost. */
  async function loadLatest() {
    if (!id || loadingLatest || writes.isRunning()) return
    // An upload finishing after the swap would patch the new copy with the old gallery.
    if (hasPendingPhotos()) { setError('사진 업로드를 마치거나 취소한 뒤 최신 내용을 불러와 주세요.'); return }
    if (!window.confirm('최신 내용을 불러오면 이 화면에서 저장하지 않은 변경 사항은 사라집니다. 불러올까요?')) return
    setLoadingLatest(true)
    try {
      // No autosave may go out from the old copy while the latest one loads.
      await writes.run(async () => {
        try {
          const latest = await api.getInvitation(id)
          const page = latest.pageData ?? createEmptyPage()
          adoptInvitation(latest)
          setReviewToken(latest.reviewToken ?? null)
          setDateInput(latest.weddingDate)
          setDraft(page)
          draftRef.current = page
          adoptBaseline(JSON.stringify(page))
          setStale(false)
          autosave.resume()
          autosave.reset()
          setAutosaveError('')
          setAutosaveRefusal(null)
          setError(null)
          setNotice('최신 내용을 불러왔습니다.')
        } catch (err) {
          setError('최신 내용을 불러오지 못했습니다. 지금 화면의 내용은 그대로 남아 있습니다. ' + (err instanceof Error ? err.message : ''))
        }
      })
    } finally {
      setLoadingLatest(false)
    }
  }

  // Saved immediately, apart from the draft: free invitations are deleted 10 days after this date.
  async function saveWeddingDate() {
    if (!invitation || dateSaving || loadingLatest || writes.isRunning() || !dateInput || dateInput === invitation.weddingDate) return
    setDateSaving(true)
    setDateStatus('')
    try {
      // Waits for an autosave in flight instead of reporting "busy"; none starts until it ends.
      await writes.run(async () => {
        // Shares the page save's guard, so a page save cannot run while this one is in flight.
        // The ref: an autosave that just finished moved the version past this render's copy.
        const result = await persistence.saveWeddingDate(invitationRef.current ?? invitation, dateInput)
        // Never silent: free invitations are deleted by the stored date, not the one on screen.
        if (result.kind === 'busy') { setDateStatus('다른 저장이 진행 중이라 예식일을 저장하지 못했어요. 잠시 후 다시 눌러 주세요.'); return }
        if (result.kind === 'failed') { setDateStatus(result.detail); return }
        const saved = result.invitation
        // `own`: only this tab's writes are in the returned version, possibly including a lost page
        // save or publish, so take the copy whole (status, page) as a page save does. Otherwise
        // another tab or device saved too: keep the old version so the next page save is stale.
        adoptInvitation(prev => result.own ? saved : { ...prev, weddingDate: saved.weddingDate })
        setDateStatus('예식일을 변경했습니다.')
      })
    } finally {
      setDateSaving(false)
    }
  }

  async function persist(publish: boolean): Promise<boolean> {
    // While the latest copy loads, a save would go out from the old one and its edits be replaced.
    if (!invitation || !draft || loadingLatest || writes.isRunning()) return false
    if (hasPendingPhotos()) { setError('새 사진의 업로드를 완료하거나 실패한 사진을 재시도·삭제한 뒤 저장·공개해 주세요.'); return false }
    setError(null)
    setFailedAction(null)
    // `stale` stays until a save succeeds or the latest copy loads: autosave is stopped until
    // then, and the banner's [최신 내용으로 바꾸기] must stay reachable.
    setNotice('')
    if (publish) {
      const issues = publishIssues(draft)
      if (issues.length) { setError(issues.join(' ')); setPanel('content'); setPreviewOnly(false); return false }
    }
    setShareOpen(false)
    setBusy(true)
    try {
      // Takes the guard from autosave: waits for one in flight, and none starts until done.
      return await writes.run(() => persistLatest(publish)) ?? false
    } finally {
      setBusy(false)
    }
  }

  /** Runs inside `writes.run`, after any autosave in flight: reads the latest copy from the refs. */
  async function persistLatest(publish: boolean): Promise<boolean> {
    const current = invitationRef.current, page = draftRef.current
    if (!current || !page) return false
    try {
      const result = await persistence.run(current, page, publish)
      if (result.kind === 'busy') return false
      if (result.kind === 'stale') {
        // Nothing was written and the draft stays on screen; no overwrite option in the MVP.
        setError(result.detail + ' 지금 화면의 내용은 그대로 남아 있습니다.')
        setStale(true)
        autosave.stop()
        return false
      }
      if (result.kind === 'save-failed') {
        // Do not replace draft or baseline: the user's unsaved input stays intact.
        if (result.denied) { setError(ACCESS_LOST); return false }
        setError('저장 완료를 확인하지 못했습니다. 입력 내용은 현재 화면에 남아 있습니다. ' + result.detail)
        setFailedAction(publish)
        return false
      }
      const saved = result.kind === 'publish-failed' ? result.saved : result.invitation
      adoptInvitation(saved)
      // Edits typed while this save was in flight stay on screen as unsaved changes.
      const stored = saved.pageData ?? page
      const next = draftAfterSave(page, draftRef.current, stored)
      if (next !== draftRef.current) { setDraft(next); draftRef.current = next }
      adoptBaseline(JSON.stringify(stored))
      // Saved on top of the latest version, so autosave may run again after a stale stop.
      setStale(false)
      autosave.resume()
      autosave.reset()
      setAutosaveError('')
      setAutosaveRefusal(null)
      if (result.kind === 'publish-failed') {
        setNotice('내용 저장 완료 · 공개 확인 필요')
        setError('내용은 저장했지만 공개 완료를 확인하지 못했습니다. 다시 시도해 주세요. ' + result.detail)
        setFailedAction(true)
        return false
      }
      if (result.shared) {
        setCopyStatus('')
        setShareOpen(true)
        setNotice('저장하고 공개했습니다.')
      } else setNotice('변경 사항을 저장했습니다.')
      return true
    } catch {
      setError('처리 결과를 확인하지 못했습니다. 현재 화면의 내용을 확인하고 다시 시도해 주세요.')
      setFailedAction(publish)
      return false
    }
  }

  async function saveAndLeave() {
    if (blocker.state !== 'blocked' || writeBusy || persistence.isRunning()) return
    const destinationKey = blocker.location.key
    await leaveGate.run(
      () => persist(false),
      () => blockerRef.current.state === 'blocked' && blockerRef.current.location.key === destinationKey,
      () => { if (blockerRef.current.state === 'blocked') blockerRef.current.proceed() },
    )
  }

  /** Shares the page-save guard: it bumps the version, so it must not race this tab's saves. */
  async function unpublish() {
    if (!invitation || writing || writes.isRunning()) return
    // The review link works whatever the status, so closing the guest link does not close it.
    const reviewLinkOpen = reviewToken !== null
    const reviewWarning = reviewLinkOpen ? '\n\n확인 링크는 계속 열려 있어서, 링크를 아는 사람은 계좌를 포함한 저장 내용을 볼 수 있어요. 막으려면 [링크 끄기]도 눌러 주세요.' : ''
    if (!window.confirm('비공개로 바꾸면 하객이 청첩장 링크를 열어도 볼 수 없어요. 받은 참석 응답과 방명록은 그대로 남고, 언제든 다시 공개할 수 있어요.' + reviewWarning + '\n\n비공개로 바꿀까요?')) return
    setUnpublishing(true)
    setError(null)
    setFailedAction(null)
    // Not `setStale(false)`: unpublishing does not bring this copy up to date, so autosave stays
    // stopped and the banner keeps [최신 내용으로 바꾸기].
    setNotice('')
    try {
      await writes.run(async () => {
        const result = await persistence.unpublish(invitationRef.current ?? invitation)
        // Never silent: the couple would think the guest link is closed.
        if (result.kind === 'busy') { setError('다른 저장이 진행 중이라 비공개로 바꾸지 못했어요. 하객 링크는 아직 열려 있어요. 잠시 후 다시 눌러 주세요.'); return }
        if (result.kind === 'failed') { setError('비공개로 바꾸지 못했습니다. 하객 링크가 아직 열려 있을 수 있어요. ' + result.detail); return }
        const saved = result.invitation
        // Not `own`: another tab or device saved too, so keep the old version (the next save is stale).
        adoptInvitation(prev => result.own ? saved : { ...prev, status: saved.status })
        setNotice(reviewLinkOpen ? '비공개로 바꿨습니다 · 확인 링크는 열려 있어요' : '비공개로 바꿨습니다.')
      })
    } finally {
      setUnpublishing(false)
    }
  }

  // Review links never bump the version, so they need no save guard.
  async function makeReviewLink() {
    if (!invitation || reviewBusy) return
    setReviewBusy(true)
    setReviewStatus('')
    try {
      const { token } = await api.issueReviewLink(invitation.id)
      setReviewToken(token)
      setReviewStatus('확인 링크를 만들었어요. 복사해서 보내 주세요.')
    } catch (err) {
      setReviewStatus('확인 링크를 만들지 못했습니다. ' + (err instanceof Error ? err.message : ''))
    } finally {
      setReviewBusy(false)
    }
  }

  async function revokeReviewLink() {
    if (!invitation || reviewBusy) return
    if (!window.confirm('링크를 끄면 지금 주소로는 더 이상 볼 수 없어요. 다시 만들면 새 주소가 생겨요. 끌까요?')) return
    setReviewBusy(true)
    setReviewStatus('')
    try {
      await api.revokeReviewLink(invitation.id)
      setReviewToken(null)
      setReviewStatus('확인 링크를 껐어요.')
    } catch (err) {
      setReviewStatus('확인 링크를 끄지 못했습니다. ' + (err instanceof Error ? err.message : ''))
    } finally {
      setReviewBusy(false)
    }
  }

  async function copyReviewLink() {
    try { await navigator.clipboard.writeText(reviewUrl); setReviewStatus('확인 링크를 복사했습니다.') }
    catch { setReviewStatus('자동 복사가 차단되었습니다. 위 주소를 선택해 직접 복사해 주세요.') }
  }

  const showAutosaveRetry = autosaveOn && autosaveStatus === 'error' && !busy && !photoPending && !stale
  // Shown until a save goes through; not while a conflict or a published page makes it moot.
  const refusalShown = autosaveRefusal !== null && autosaveOn && !stale
  function saveStateLabel(): string {
    if (busy || (autosaveOn && autosaveStatus === 'saving')) return '저장 중…'
    if (photoPending) return '새 사진 처리 · 확인 필요'
    if (showAutosaveRetry) return '저장 실패 · '
    if (notice) return notice
    if (!autosaveOn) return unsaved ? '저장하지 않은 변경 사항' : '모든 변경 사항 저장됨'
    if (stale || autosaveStatus === 'stopped') return '자동 저장 멈춤'
    return unsaved ? '저장 대기 중' : '모두 저장됨'
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(publicUrl); setCopyStatus('링크를 복사했습니다.') }
    catch { setCopyStatus('자동 복사가 차단되었습니다. 위 주소를 선택해 직접 복사해 주세요.') }
  }

  return (
    <main className={'builder-page' + (previewOnly ? ' is-preview-only' : '')}>
      <header className="builder-header">
        <Link className="builder-brand" to="/" aria-label="invi 홈">invi<span className="builder-brand-dot">.</span><small>우리의 시작을 담다</small></Link>
        <div className="builder-header-actions">
          <span className="save-state" role="status">{saveStateLabel()}{showAutosaveRetry && <button type="button" className="save-state-retry" title={autosaveError || undefined} onClick={() => autosave.retryNow()}>다시 시도</button>}</span>
          <button type="button" className="secondary-button" disabled={photoPending} onClick={() => setPreviewOnly(!previewOnly)}>{previewOnly ? '편집으로 돌아가기' : '미리보기'}</button>
          <button type="button" className="secondary-button" disabled={writing || photoPending || !unsaved} onClick={() => void persist(false)}>저장</button>
          <button type="button" className="publish-button" disabled={writing || photoPending} onClick={() => void persist(true)}>{busy ? '처리 중...' : invitation.status === 'PUBLISHED' ? '저장하고 공유' : '공개 · 공유'}</button>
        </div>
      </header>
      {(error || stale || refusalShown) && <div className="builder-feedback"><div className="builder-error" role="alert"><p>{error ?? (stale ? '다른 곳에서 먼저 저장된 내용이 있어 저장을 멈췄습니다. 지금 화면의 내용은 그대로 남아 있습니다.' : autosaveRefusal)}</p>{error && refusalShown && autosaveRefusal !== error && <p>{autosaveRefusal}</p>}{refusalShown && <button type="button" className="secondary-button" disabled={autosaveStatus === 'saving'} onClick={() => autosave.retryNow()}>{autosaveStatus === 'saving' ? '저장 중…' : '다시 시도'}</button>}{failedAction !== null && <button type="button" className="secondary-button" disabled={busy || loadingLatest} onClick={() => void persist(failedAction)}>{failedAction ? '저장하고 공개 다시 시도' : '저장 다시 시도'}</button>}{stale && <><button type="button" className="secondary-button" onClick={() => window.open('/e/' + invitation.id, '_blank', 'noopener')}>최신 내용 새 탭에서 보기</button><button type="button" className="secondary-button" disabled={busy || dateSaving || loadingLatest || photoPending} onClick={() => void loadLatest()}>{loadingLatest ? '불러오는 중...' : '최신 내용으로 바꾸기'}</button></>}</div></div>}
      <div className="builder-layout">
        <aside className="builder-panel" aria-label="청첩장 편집">
          <div className="builder-intro"><p className="builder-eyebrow">YOUR WEDDING, YOUR MOOD</p><h1>우리다운 초대장</h1><p>하나씩 채우면, 오른쪽에서 바로 완성돼요.</p></div>
          <ol className="builder-steps" aria-label="제작 순서"><li>1 디자인</li><li>2 내용 편집</li><li>3 저장 · 공유</li></ol>
          <nav className="builder-tabs" aria-label="편집 설정">
            {([['content', '내용'], ['design', '디자인'], ['sections', '섹션 구성']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={panel === value} disabled={photoPending} onClick={() => setPanel(value)}>{label}</button>)}
          </nav>
          <fieldset className="builder-fields" disabled={busy || loadingLatest} onFocus={followPreview}>
            <legend className="sr-only">청첩장 편집 항목</legend>
            {panel === 'content' && <>
              {hero && <section className="editor-section" data-preview-block={hero.id}><h2>두 사람의 이름</h2><div className="form-columns">
                <label>신랑 이름<input value={text(hero, 'groomName')} maxLength={50} onChange={e => changeContent(hero, { groomName: e.target.value })} placeholder="신랑 이름" /></label>
                <label>신부 이름<input value={text(hero, 'brideName')} maxLength={50} onChange={e => changeContent(hero, { brideName: e.target.value })} placeholder="신부 이름" /></label>
              </div><div className="form-columns"><label>예식일<span className="date-change"><input type="date" value={dateInput} min={todayIso()} onChange={e => { setDateInput(e.target.value); setDateStatus('') }} aria-describedby="date-hint" /><button type="button" className="secondary-button" disabled={writing || !dateInput || dateInput === invitation.weddingDate} onClick={() => void saveWeddingDate()}>{dateSaving ? '변경 중...' : '변경'}</button></span></label><label>예식 시간<input type="time" value={text(hero, 'weddingTime')} onChange={e => changeContent(hero, { weddingTime: e.target.value })} /></label></div>
                <p className="editor-section-hint" id="date-hint">예식일은 [변경]을 누르면 바로 저장됩니다. 무료 청첩장은 예식일 10일 뒤 삭제됩니다.</p>{dateStatus && <p className="editor-section-hint" role="status">{dateStatus}</p>}
                <CoverPhotoEditor invitationId={invitation.id} currentUrl={isImageUrl(text(hero, 'coverImage')) ? text(hero, 'coverImage') : ''} disabled={busy} onChange={url => changeContent(hero, { coverImage: url })} onPendingChange={pending => photoPendingChange('cover', pending)} />
                <details className="cover-photo-url"><summary>이미지 주소로 직접 입력</summary><label>대표 사진 URL<input type="url" disabled={photoPending} value={text(hero, 'coverImage')} onChange={e => changeContent(hero, { coverImage: e.target.value })} placeholder="https://.../photo.jpg" /></label>
                {text(hero, 'coverImage') && !isImageUrl(text(hero, 'coverImage')) && <p className="form-error">http 또는 https 이미지 주소를 입력해 주세요. 올바른 주소만 표시됩니다.</p>}</details>
              </section>}
              {hero && <section className="editor-section" data-preview-block={hero.id} data-preview-anchor="parents greeting"><h2>혼주 <small>선택</small></h2><p className="editor-section-hint">부모님 성함을 입력하면 초대의 글 아래에 표시합니다. 신랑·신부 이름은 위에서 입력한 이름을 그대로 씁니다. 비워 두면 표시하지 않아요.</p>
                {PARENT_SIDES.map(({ side, title, relations, nameKey }) => { const f = PARENT_FIELDS[side]; const preview = parentLine(hero.content, side, text(hero, nameKey)); return <div key={side}><p className="editor-section-sub">{title}</p><div className="form-columns form-columns-3">
                  <label>아버지<input value={text(hero, f.father)} maxLength={PARENT_NAME_MAX} onChange={e => changeContent(hero, { [f.father]: e.target.value })} placeholder="아버지 성함" /></label>
                  <label>어머니<input value={text(hero, f.mother)} maxLength={PARENT_NAME_MAX} onChange={e => changeContent(hero, { [f.mother]: e.target.value })} placeholder="어머니 성함" /></label>
                  <label>관계<input list={'relations-' + side} value={text(hero, f.relation)} maxLength={RELATION_MAX} onChange={e => changeContent(hero, { [f.relation]: e.target.value })} placeholder={DEFAULT_RELATION[side]} /></label>
                  <datalist id={'relations-' + side}>{relations.map(r => <option key={r} value={r} />)}</datalist>
                </div><p className="editor-section-hint">{preview ? '표시: ' + formatParentLine(preview) : '표시 안 함'}</p></div> })}
              </section>}
              {hero && sealShowsInitials(pageLook(design)) && <section className="editor-section"><h2>실링 이니셜 <small>봉투 인트로</small></h2><label>봉투 실링에 새길 영문 이니셜<MonogramInput value={text(hero, 'monogram')} onChange={monogram => changeContent(hero, { monogram })} /></label><p className="editor-section-hint" id="monogram-hint">영문·&·공백으로 최대 {MONOGRAM_MAX}자. 비워 두면 &로 표시됩니다. 하객 화면의 봉투에서 볼 수 있어요.</p></section>}
              {hero && <section className="editor-section" data-preview-block={hero.id} data-preview-anchor="greeting"><h2>초대의 글</h2><label>인사말<textarea rows={6} maxLength={1500} value={text(hero, 'greeting')} onChange={e => changeContent(hero, { greeting: e.target.value })} placeholder="소중한 분들께 전할 초대의 글을 써 주세요." /></label>
                <p className="editor-section-hint">샘플 문구를 선택하면 현재 인사말을 바꿉니다.</p><div className="sample-buttons">{GREETING_SAMPLES.map(sample => <button type="button" key={sample.name} onClick={() => { if (!text(hero, 'greeting') || window.confirm('현재 인사말을 샘플 문구로 바꿀까요?')) changeContent(hero, { greeting: sample.text }) }}>{sample.name}</button>)}</div>
              </section>}
              {map && <section className="editor-section" data-preview-block={map.id}><h2>오시는 길</h2><VenueSearch content={map.content} onPick={result => changeContent(map, placeContentPatch(result, text(map, 'venueName'), readMapPlace(map.content)))} onManualAddress={address => changeContent(map, manualAddressPatch(address))} /><label>식장 이름<input value={text(map, 'venueName')} maxLength={150} onChange={e => changeContent(map, { venueName: e.target.value })} placeholder="웨딩홀 · 층 · 홀 이름" /></label><p className="editor-section-hint">검색한 장소 이름 뒤에 층·홀 이름을 덧붙여도 됩니다.</p><label>교통 · 주차 안내<textarea rows={3} maxLength={1500} value={text(map, 'directions')} onChange={e => changeContent(map, { directions: e.target.value })} placeholder="지하철 출구, 셔틀버스, 주차 정보를 안내해 주세요." /></label></section>}
              {gallery && <section className="editor-section" data-preview-block={gallery.id}><h2>웨딩 갤러리 <small>{images.length} / {MAX_GALLERY_IMAGES}</small></h2>{pageLook(design).parts.composition === 'classic' ? <label>사진 배치<select value={String(gallery.content.layout ?? 'grid-2')} onChange={e => changeContent(gallery, { layout: e.target.value })}><option value="grid-2">2열 그리드</option><option value="grid-3">3열 그리드</option><option value="slider">가로 슬라이드</option></select></label> : <p className="editor-section-hint">앞의 사진 3장이 크게 보이고, 4장부터는 사진 보기에서 넘겨 봅니다. 마지막 사진은 맺음 화면에 쓰입니다.</p>}<GalleryPhotoEditor invitationId={invitation.id} images={images} disabled={busy} onChange={next => changeContent(gallery, { images: withGalleryImages(gallery.content.images, next) })} onPendingChange={pending => photoPendingChange('gallery', pending)} /></section>}
              {account && <section className="editor-section" data-preview-block={account.id}><h2>마음 전하실 곳</h2><p className="editor-section-hint">비워 둔 분은 표시하지 않습니다. 계좌 대신 메시지도 전할 수 있어요.</p>{([['신랑측', GROOM_ROLES], ['신부측', BRIDE_ROLES]] as const).map(([title, roles]) => <div key={title}><p className="editor-section-sub">{title}</p>{roles.map(role => <AccountRoleEditor key={role} role={role} entry={accounts[role]} onChange={patch => updateAccount(role, patch)} />)}</div>)}</section>}
            </>}
            {panel === 'design' && <>
              <ReferenceLookPanel design={design} onApply={next => changeDesign({ look: undefined, mood: undefined, ...next })} />
              <section className="editor-section"><h2>두 사람의 분위기</h2><p className="editor-section-hint">디자인만 바뀌고 입력한 내용과 사진은 그대로 유지됩니다.</p><div className="design-grid">{DESIGN_PRESETS.map(preset => <button key={preset.design.theme} type="button" className={'design-card' + (design.theme === preset.design.theme ? ' selected' : '')} aria-pressed={design.theme === preset.design.theme} onClick={() => { if (design.theme !== preset.design.theme) changeDesign({ ...preset.design, fontSize: design.fontSize, look: undefined, mood: undefined }) }}><span className={'design-swatch swatch-' + preset.design.theme} style={{ background: preset.design.backgroundColor, color: preset.design.accentColor }}>Our<br />Wedding</span><strong>{preset.name}</strong><small>{preset.description}</small></button>)}</div></section>
              {moods.length > 0 && <section className="editor-section"><h2>하루 중 언제의 빛인가요</h2><p className="editor-section-hint">배경과 글자, 섹션마다 달라지는 색이 함께 바뀝니다.</p><div className="design-grid mood-grid">{moods.map(mood => <button key={mood.id} type="button" className={'design-card' + (pageMood(design)?.id === mood.id ? ' selected' : '')} aria-pressed={pageMood(design)?.id === mood.id} onClick={() => changeDesign(moodPatch(design.theme, mood.id))}><span className="mood-swatch" aria-hidden="true">{[mood.design.backgroundColor, mood.tokens.warm, mood.tokens.dusk, mood.tokens.sunset, mood.design.accentColor].map((background, i) => <span key={i} style={{ background }} />)}</span><strong>{mood.name}</strong><small>{mood.description}</small></button>)}</div>
                <label>글자 크기<select value={design.fontSize} onChange={e => changeDesign({ fontSize: e.target.value as PageDesign['fontSize'] })}><option value="normal">보통</option><option value="large">크게</option><option value="larger">더 크게</option></select></label></section>}
              {moods.length === 0 && <section className="editor-section"><h2>색상과 글자</h2><div className="form-columns"><label>배경 색상<input type="color" value={design.backgroundColor} onChange={e => changeDesign({ backgroundColor: e.target.value })} /></label><label>강조 색상<input type="color" value={design.accentColor} onChange={e => changeDesign({ accentColor: e.target.value })} /></label></div><label>첫 화면 구성<select value={design.heroLayout} onChange={e => changeDesign({ heroLayout: e.target.value as PageDesign['heroLayout'] })}>{HERO_LAYOUTS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}</select></label><label>글꼴<select value={design.fontFamily} onChange={e => changeDesign({ fontFamily: e.target.value as PageDesign['fontFamily'] })}><option value="serif">클래식 명조</option><option value="sans">모던 고딕</option></select></label><label>글자 크기<select value={design.fontSize} onChange={e => changeDesign({ fontSize: e.target.value as PageDesign['fontSize'] })}><option value="normal">보통</option><option value="large">크게</option><option value="larger">더 크게</option></select></label><p className="editor-section-hint">배경과 대비가 낮은 글자색은 읽기 편한 색으로 자동 보정합니다.</p></section>}
              {moods.length === 0 && <LookEditor design={design} monogram={pageMonogram(draft)} onChange={look => changeDesign({ look })} />}
            </>}
            {panel === 'sections' && <section className="editor-section"><h2>보여주고 싶은 순서대로</h2><p className="editor-section-hint">행을 드래그하거나 위·아래 버튼으로 순서를 바꾸세요. 숨긴 내용도 저장됩니다.</p>{suggestedOrder && <button type="button" className="secondary-button" disabled={busy} onClick={() => { setDraft(prev => prev ? orderBlocks(prev, suggestedOrder) : prev); setNotice('') }}>이 템플릿의 추천 순서로</button>}<ol className="section-list">{sortedBlocks.map((block, index) => <li key={block.id} className={block.visible ? '' : 'section-hidden'} draggable={!busy} onDragStart={e => { e.dataTransfer.setData('text/plain', block.id); e.dataTransfer.effectAllowed = 'move' }} onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }} onDrop={e => { e.preventDefault(); move(e.dataTransfer.getData('text/plain'), block.id) }}><span className="drag-handle" aria-hidden="true">⠿</span><label><input type="checkbox" checked={block.visible} onChange={e => { const visible = e.target.checked; setDraft(prev => prev ? updateBlock(prev, block.id, { visible }) : prev); setNotice('') }} />{BLOCK_LABELS[block.type] ?? block.type}</label><div className="order-buttons"><button type="button" aria-label={(BLOCK_LABELS[block.type] ?? block.type) + ' 위로'} disabled={index === 0} onClick={() => move(block.id, sortedBlocks[index - 1].id)}>↑</button><button type="button" aria-label={(BLOCK_LABELS[block.type] ?? block.type) + ' 아래로'} disabled={index === sortedBlocks.length - 1} onClick={() => move(block.id, sortedBlocks[index + 1].id)}>↓</button></div></li>)}</ol></section>}
          </fieldset>
          <section className="builder-share-status" aria-labelledby="share-status-title">
            <div className="share-status-row">
              <h2 id="share-status-title">공개 상태</h2>
              <span className={'share-status-badge' + (invitation.status === 'PUBLISHED' ? ' is-published' : '')}>{invitation.status === 'PUBLISHED' ? '공개 중' : '비공개'}</span>
            </div>
            {invitation.status === 'PUBLISHED'
              ? <div className="share-status-public"><p className="editor-section-hint">하객 링크로 누구나 볼 수 있어요. <a href={publicUrl} target="_blank" rel="noreferrer">하객 화면 열기</a></p><p className="editor-section-hint">공개 중에는 자동 저장하지 않아요. 고친 내용은 [저장하고 공유]를 눌러야 하객 화면에 반영돼요.</p><button type="button" className="secondary-button" disabled={writing || photoPending} onClick={() => void unpublish()}>{unpublishing ? '바꾸는 중...' : '비공개로 전환'}</button><p className="editor-section-hint">하객 링크만 닫혀요. 받은 참석 응답·방명록은 그대로 남고, 언제든 다시 공개할 수 있어요.{reviewToken && ' 아래 확인 링크는 따로 꺼야 닫혀요.'}</p></div>
              : <p className="editor-section-hint">아직 하객은 볼 수 없어요. 준비가 끝나면 [공개 · 공유]를 눌러 주세요.{reviewToken && ' 아래 확인 링크를 아는 사람은 저장된 내용을 볼 수 있어요.'}</p>}
            <h3>공개 전에 먼저 보여주기</h3>
            <p className="editor-section-hint">예비 배우자나 가족에게 확인받을 때 쓰는 링크예요. 링크를 아는 사람만 <strong>마지막으로 저장된</strong> 청첩장을 하객 화면 그대로 볼 수 있고, 참석 응답·방명록은 받지 않아요.</p>
            {reviewUrl
              ? <><label>확인 링크<input value={reviewUrl} readOnly onFocus={e => e.target.select()} /></label><div className="share-actions"><button type="button" disabled={reviewBusy} onClick={() => void copyReviewLink()}>링크 복사</button><a className="button-link" href={reviewUrl} target="_blank" rel="noreferrer">열어 보기</a><button type="button" className="secondary-button" disabled={reviewBusy} onClick={() => void revokeReviewLink()}>링크 끄기</button></div>{unsaved && <p className="editor-section-hint share-status-warn">{autosaveOn ? '입력을 멈추면 곧 자동 저장돼 링크에도 보여요.' : '저장하지 않은 변경 사항은 [저장하고 공유]를 눌러야 링크에 보여요.'}</p>}</>
              : <button type="button" className="secondary-button" disabled={reviewBusy} onClick={() => void makeReviewLink()}>{reviewBusy ? '만드는 중...' : '확인 링크 만들기'}</button>}
            {reviewStatus && <p role="status" className="editor-section-hint">{reviewStatus}</p>}
            <CoEditorPanel invitationId={invitation.id} />
          </section>
          <footer className="builder-panel-footer"><Link to={`/e/${invitation.id}/guests`}>참석 응답 · 방명록 관리</Link><p>저장 전 미리보기에서는 하객 응답을 전송하지 않습니다.</p></footer>
        </aside>
        <section className="builder-preview-area" aria-label="청첩장 실시간 미리보기"><div className="preview-caption"><span>LIVE PREVIEW</span><span>변경 사항이 바로 반영됩니다</span></div><div className="preview-phone"><div className="preview-phone-bar" aria-hidden="true"><span />invi invitation</div><div className="preview-phone-content" ref={previewRef}><PageRenderer pageData={draft} weddingDate={invitation.weddingDate} invitationId={invitation.id} interactive={false} /></div></div><p className="preview-footnote">하객에게도 같은 디자인으로 보여집니다.</p></section>
      </div>
      <dialog className="share-dialog" ref={dialogRef} aria-labelledby="share-title" onCancel={() => setShareOpen(false)} onClose={() => setShareOpen(false)}><p className="builder-eyebrow">READY TO SHARE</p><h2 id="share-title">두 사람의 초대장이 완성됐어요.</h2><p>링크를 복사해 소중한 분들께 전해 주세요.</p><label>공개 청첩장 주소<input value={publicUrl} readOnly onFocus={e => e.target.select()} /></label><div className="share-actions"><button type="button" onClick={() => void copyLink()}>링크 복사</button><a className="button-link" href={publicUrl} target="_blank" rel="noreferrer">청첩장 열기</a></div><p role="status" className="editor-section-hint">{copyStatus}</p><button className="secondary-button" type="button" onClick={() => setShareOpen(false)}>편집 계속하기</button></dialog>
      <dialog className="share-dialog leave-dialog" ref={leaveDialogRef} aria-labelledby="leave-title" aria-describedby="leave-description" onCancel={event => { event.preventDefault(); cancelNavigation() }} onClose={() => { if (blockerRef.current.state === 'blocked') cancelNavigation() }}>
        <p className="builder-eyebrow">BEFORE YOU LEAVE</p>
        <h2 id="leave-title">{LEAVE_COPY[leaveMode].title}</h2>
        <p id="leave-description">{LEAVE_COPY[leaveMode].description}</p>
        {error && <p className="leave-error" role="alert">{error}</p>}
        <div className="leave-actions">
          <button type="button" className="secondary-button" onClick={cancelNavigation}>계속 편집</button>
          {canSaveBeforeLeave(leaveState) && <button type="button" disabled={writeBusy} onClick={() => void saveAndLeave()}>{busy ? '저장 중...' : '저장하고 이동'}</button>}
          <button type="button" className="secondary-button" disabled={writeBusy} onClick={discardAndLeave}>{leaveMode === 'clean' ? '이동' : '저장하지 않고 이동'}</button>
        </div>
      </dialog>
    </main>
  )
}

function AccountRoleEditor({ role, entry, onChange }: { role: AccountRole; entry: AccountEntry; onChange: (patch: Partial<AccountEntry>) => void }) {
  const label = ACCOUNT_ROLE_LABELS[role]
  const input = (key: keyof AccountEntry) => (e: ChangeEvent<HTMLInputElement>) => onChange({ [key]: e.target.value })
  return <div className="account-role-editor"><p className="account-role-label">{label}</p><div className="account-editor-row"><input aria-label={label + ' 예금주'} value={entry.holder} onChange={input('holder')} placeholder="예금주" maxLength={100} /><input aria-label={label + ' 은행'} value={entry.bank} onChange={input('bank')} placeholder="은행" maxLength={50} /><input aria-label={label + ' 계좌번호'} value={entry.accountNumber} onChange={input('accountNumber')} placeholder="계좌번호" maxLength={100} /></div><input aria-label={label + ' 계좌 대신 메시지'} value={entry.message} onChange={input('message')} placeholder="계좌 대신 표시할 메시지" maxLength={300} /></div>
}

// Mobile keyboards compose text (Hangul, and Latin words on some Android keyboards), and
// rewriting a controlled value mid-composition breaks it. While composing the field shows the
// raw text locally; only normalized values reach the draft, so nothing else is ever saved.
function MonogramInput({ value, onChange }: { value: string; onChange: (monogram: string) => void }) {
  const [composing, setComposing] = useState<string | null>(null)
  const commit = (e: SyntheticEvent<HTMLInputElement>) => { setComposing(null); onChange(normalizeMonogram(e.currentTarget.value)) }
  return <input
    value={composing ?? value}
    maxLength={MONOGRAM_MAX}
    onCompositionEnd={commit}
    onChange={e => { if ((e.nativeEvent as InputEvent).isComposing) setComposing(e.target.value); else commit(e) }}
    onBlur={e => { if (composing !== null) commit(e) }}
    placeholder="D&S"
    aria-describedby="monogram-hint"
    autoCapitalize="characters"
  />
}

function todayIso() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
