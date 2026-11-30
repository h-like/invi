import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ACCOUNT_ROLE_LABELS, ACCOUNT_ROLES, type AccountEntry, type AccountRole, type Block, type PageDesign } from '../api/types'
import { isImageUrl, MAX_GALLERY_IMAGES, type ThemeLook } from '../editor/model'
import { calendarWeeks, countdownParts, googleCalendarUrl, koreanTime, parseWeddingMoment, WEDDING_TIME_ZONE } from './calendar'
import { closingWhen, dayGround, dayStop, dayVars, nameUnits, splitGreeting } from './daylight'
import { GuestPrivacyNote } from './GuestPrivacyNote'
import { useGuestbook, useRsvpForm } from './guestForms'
import { clampGuestCount, GUEST_COUNT_MAX, GUEST_NAME_MAX, GUESTBOOK_MESSAGE_MAX, RSVP_MESSAGE_MAX } from './guestLimits'
import { parentLine, relationPhrase, type HeroSide } from './heroDetails'
import { Lightbox } from './Lightbox'
import { mapLinks } from './mapPlace'
import type { RsvpMeal, RsvpSide } from './rsvpOptions'
import { Segmented } from './Segmented'
import './daylight.css'

// The "daylight" composition: the page is one afternoon, from a bright window to dusk.
// Same blocks, data and guest forms as the classic sections; only the markup differs.

interface Props {
  blocks: Block[]
  design: PageDesign
  look: ThemeLook
  weddingDate: string
  invitationId: string
  interactive: boolean
  guestWrites: boolean
}

const text = (block: Block | undefined, key: string) => typeof block?.content[key] === 'string' ? (block.content[key] as string).trim() : ''

const galleryImages = (block: Block | undefined) => Array.isArray(block?.content.images) ? block.content.images.filter(isImageUrl).slice(0, MAX_GALLERY_IMAGES) : []
/** Photos the gallery shows before "모두 보기". */
const GALLERY_SHOWN = 3

const GROOM_ROLES: AccountRole[] = ['groom', 'groomFather', 'groomMother']
const BRIDE_ROLES: AccountRole[] = ['bride', 'brideFather', 'brideMother']
function accountEntry(block: Block | undefined, role: AccountRole): AccountEntry | null {
  const entry = block?.content[role] as Partial<AccountEntry> | undefined
  if (!entry || typeof entry !== 'object') return null
  const str = (value: unknown) => typeof value === 'string' ? value.trim() : ''
  const clean = { holder: str(entry.holder), bank: str(entry.bank), accountNumber: str(entry.accountNumber), message: str(entry.message) }
  return Object.values(clean).some(Boolean) ? clean : null
}

function isUnfilled(block: Block): boolean {
  if (block.type === 'gallery') return !galleryImages(block).length
  return block.type === 'account' && !ACCOUNT_ROLES.some(role => accountEntry(block, role))
}

export function DaylightPage({ blocks: visible, design, look, weddingDate, invitationId, interactive, guestWrites }: Props) {
  // "Not added yet" notes are for the couple; guests just don't get the section.
  const blocks = interactive ? visible.filter(b => !isUnfilled(b)) : visible
  const hero = blocks.find(b => b.type === 'hero')
  const map = blocks.find(b => b.type === 'map')
  const account = blocks.find(b => b.type === 'account')
  const gallery = galleryImages(blocks.find(b => b.type === 'gallery'))
  const time = text(hero, 'weddingTime')
  const vars = (name: Parameters<typeof dayGround>[0]) => dayVars(dayGround(name, design, look.tokens), design, look.tokens) as CSSProperties
  const card = vars('card')
  const sections = blocks.filter(b => b.type !== 'hero')
  const links = [
    ...(map ? [{ target: 'map', label: '오시는 길' }] : []),
    ...(blocks.some(b => b.type === 'rsvp') ? [{ target: 'rsvp', label: '참석 회신' }] : []),
    ...(account && !isUnfilled(account) ? [{ target: 'account', label: '마음 전하기' }] : []),
  ]
  // A photo the gallery does not already show; otherwise the closing is just light.
  const closingPhoto = gallery.length > GALLERY_SHOWN ? gallery[gallery.length - 1] : ''
  return <>
    {blocks.map(block => {
      let body: ReactNode
      switch (block.type) {
        case 'hero': body = <Hero block={block} weddingDate={weddingDate} venue={text(map, 'venueName')} links={links} interactive={interactive} />; break
        case 'countdown': body = <DateSection hero={hero} weddingDate={weddingDate} time={time} place={[text(map, 'venueName'), text(map, 'address')].filter(Boolean).join(', ')} interactive={interactive} />; break
        case 'map': body = <MapSection block={block} interactive={interactive} />; break
        case 'gallery': body = <GallerySection images={galleryImages(block)} interactive={interactive} />; break
        case 'rsvp': body = <RsvpSection invitationId={invitationId} interactive={guestWrites} card={card} />; break
        case 'account': body = <AccountSection block={block} interactive={interactive} />; break
        case 'guestbook': body = <GuestbookSection invitationId={invitationId} interactive={guestWrites} card={card} />; break
        default: return null
      }
      if (block.type === 'hero') return <div key={block.id} data-block-id={block.id}>{body}</div>
      const index = sections.indexOf(block)
      const stop = dayStop(index, sections.length)
      const continued = index > 0 && dayStop(index - 1, sections.length) === stop
      return <div key={block.id} data-block-id={block.id} data-day-target={block.type} className={'day-ground' + (continued ? ' is-continued' : '')} style={vars(stop)}>{body}</div>
    })}
    {blocks.length > 0 && <section className={'day-ground day-closing' + (closingPhoto ? ' has-photo' : '')} style={vars('sunset')}>
      {closingPhoto ? <img src={closingPhoto} alt="" loading="lazy" /> : <Panes />}
      <p>{closingWhen(time)}<br />뵙겠습니다.</p>
    </section>}
  </>
}

/** Light falling through a window, drawn with CSS. */
function Panes({ tall = false }: { tall?: boolean }) {
  return <span className={'day-panes' + (tall ? ' is-tall' : '')} aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>
}

function Hero({ block, weddingDate, venue, links, interactive }: { block: Block; weddingDate: string; venue: string; links: { target: string; label: string }[]; interactive: boolean }) {
  const groom = text(block, 'groomName') || '신랑', bride = text(block, 'brideName') || '신부'
  const cover = isImageUrl(text(block, 'coverImage')) ? text(block, 'coverImage') : ''
  // A landscape photo would lose both people in the tall frame, so it gets a wide one.
  const [wide, setWide] = useState('')
  const measure = (img: HTMLImageElement | null) => { if (img?.naturalWidth) setWide(img.naturalWidth > img.naturalHeight ? cover : '') }
  const moment = parseWeddingMoment(weddingDate, text(block, 'weddingTime'))
  const dateLabel = moment ? new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', timeZone: WEDDING_TIME_ZONE }).format(moment.at) : '결혼식 날짜'
  const shape = !cover ? 'is-empty' : wide === cover ? 'is-wide' : 'is-tall'
  const { lead, rest } = splitGreeting(text(block, 'greeting') || '소중한 여러분을 저희의 결혼식에 초대합니다.')
  // Real names only: the '신랑'/'신부' fallbacks are role words, not the child's name.
  const parents = ([['groom', text(block, 'groomName')], ['bride', text(block, 'brideName')]] as [HeroSide, string][]).flatMap(([side, child]) => {
    const line = parentLine(block.content, side, child)
    return line ? [{ side, ...line }] : []
  })
  return <>
    <section className={'day-hero ' + shape}>
      <Panes tall={!cover} />
      <div className="day-hero-stage">
        {cover && <span className="day-hero-photo"><img src={cover} alt="두 사람의 웨딩 사진" ref={measure} onLoad={e => measure(e.currentTarget)} /></span>}
        <h1 className="day-names">
          <span style={{ '--day-name': nameUnits(groom) } as CSSProperties}><small className="hero-role">신랑 </small>{groom}</span>
          <i aria-hidden="true" />
          <span style={{ '--day-name': nameUnits(bride) } as CSSProperties}><small className="hero-role">신부 </small>{bride}</span>
        </h1>
      </div>
      <div className="day-hero-when">
        <p className="day-hero-date">{dateLabel}</p>
        <p className="day-hero-place">{[koreanTime(text(block, 'weddingTime')), venue].filter(Boolean).join(', ')}</p>
      </div>
      {links.length > 0 && <nav className="day-links" aria-label="바로가기">
        {links.map(link => interactive
          ? <button key={link.target} type="button" onClick={e => jump(e.currentTarget, link.target)}>{link.label}</button>
          : <span key={link.target}>{link.label}</span>)}
      </nav>}
    </section>
    <section className="day-section day-greeting">
      <Panes />
      <div className="day-greeting-text" data-preview-anchor="greeting">
        {lead && <h2>{lead}</h2>}
        {rest && <p>{rest}</p>}
      </div>
      {parents.length > 0 && <div className="day-parents" data-preview-anchor="parents">
        {parents.map(line => <p key={line.side}><span>{line.parents}</span><span><small>{relationPhrase(line)}</small>{line.child && <> <strong>{line.child}</strong></>}</span></p>)}
      </div>}
    </section>
  </>
}

function jump(from: HTMLElement, target: string) {
  const section = from.closest('.page-renderer')?.querySelector<HTMLElement>(`[data-day-target="${target}"]`)
  section?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

function DateSection({ hero, weddingDate, time, place, interactive }: { hero: Block | undefined; weddingDate: string; time: string; place: string; interactive: boolean }) {
  const moment = parseWeddingMoment(weddingDate, time)
  const [now, setNow] = useState(() => Date.now())
  // Only the day count shows, so a minute is close enough.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  if (!moment) return <section className="day-section"><p className="day-body">결혼식 날짜를 입력해 주세요</p></section>
  const { year, month, day } = moment
  const { daysLeft } = countdownParts(moment.at, now)
  const weekday = new Intl.DateTimeFormat('ko-KR', { weekday: 'long', timeZone: WEDDING_TIME_ZONE }).format(moment.at)
  const names = [text(hero, 'groomName'), text(hero, 'brideName')].filter(Boolean).join(' · ')
  return <section className="day-section day-date">
    <div className="day-date-head">
      <p className="day-numeral" aria-hidden="true">{day}</p>
      <p><span aria-hidden="true">{year}년 {month}월</span><span className="hero-role">{year}년 {month}월 {day}일</span><br />{weekday}{time && koreanTime(time) && <><br />{koreanTime(time)}</>}</p>
    </div>
    <table className="day-calendar" aria-label={`${year}년 ${month}월 달력, ${day}일 예식`}>
      <thead><tr>{WEEKDAYS.map((d, i) => <th key={d} scope="col" className={i === 0 ? 'is-sunday' : undefined}>{d}</th>)}</tr></thead>
      <tbody>{calendarWeeks(year, month).map((week, w) => <tr key={w}>{week.map((d, i) =>
        <td key={i} className={[i === 0 && 'is-sunday', d === day && 'is-wedding-day'].filter(Boolean).join(' ') || undefined} aria-current={d === day ? 'date' : undefined}>{d && <span>{d}</span>}</td>)}</tr>)}</tbody>
    </table>
    <div className="day-date-foot">
      <p className="day-left">{daysLeft > 0 ? `D-${daysLeft}` : daysLeft === 0 ? '오늘입니다' : '결혼식을 마쳤습니다'}</p>
      {daysLeft >= 0 && (interactive
        ? <a className="day-button" href={googleCalendarUrl(moment, (names ? names + ' ' : '') + '결혼식', place)} target="_blank" rel="noopener noreferrer">구글 캘린더에 추가</a>
        : <span className="day-button">구글 캘린더에 추가</span>)}
    </div>
  </section>
}

function useCopied() {
  const [copied, setCopied] = useState<{ key: string; ok: boolean } | null>(null)
  const copy = async (key: string, value: string) => {
    let ok = true
    try { await navigator.clipboard.writeText(value) } catch { ok = false }
    setCopied({ key, ok })
    setTimeout(() => setCopied(null), 1800)
  }
  const label = (key: string, idle: string) => copied?.key !== key ? idle : copied.ok ? '복사됨' : '복사 안 됨'
  return { copy, label }
}

function MapSection({ block, interactive }: { block: Block; interactive: boolean }) {
  const { copy, label } = useCopied()
  const address = text(block, 'address')
  // Most guests use Kakao, so it leads here.
  const links = address ? [...mapLinks(block.content, address)].reverse() : []
  return <section className="day-section day-map">
    <Panes />
    <p className="day-label">오시는 길</p>
    <h2>{text(block, 'venueName') || '식장 이름을 입력해 주세요'}</h2>
    <p className="day-body day-address">{address || '주소를 입력해 주세요'}</p>
    {address && <div className="day-actions is-three">
      {links.map(link => interactive
        ? <a key={link.name} className="day-button is-solid" href={link.url} target="_blank" rel="noopener noreferrer">{link.name}</a>
        : <span key={link.name} className="day-button is-solid">{link.name}</span>)}
      {interactive
        ? <button type="button" className="day-button" aria-live="polite" onClick={() => void copy('address', address)}>{label('address', '주소 복사')}</button>
        : <span className="day-button">주소 복사</span>}
    </div>}
    {text(block, 'directions') && <p className="day-body day-directions">{text(block, 'directions')}</p>}
  </section>
}

function GallerySection({ images, interactive }: { images: string[]; interactive: boolean }) {
  const [open, setOpen] = useState<number | null>(null)
  const title = <h2>우리의<br />계절</h2>
  if (!images.length) return <section className="day-section">{title}<p className="day-body">사진을 아직 추가하지 않았습니다</p></section>
  const photo = (i: number) => interactive
    ? <button type="button" className="day-photo" onClick={() => setOpen(i)} aria-label={`웨딩 사진 ${i + 1} 크게 보기`}><img src={images[i]} alt="" loading="lazy" /></button>
    : <span className="day-photo"><img src={images[i]} alt={'웨딩 사진 ' + (i + 1)} loading="lazy" /></span>
  const all = images.length > 1 && (interactive
    ? <button type="button" className="day-link" onClick={() => setOpen(0)}>사진 {images.length}장 보기</button>
    : <span className="day-link">사진 {images.length}장 보기</span>)
  return <section className="day-gallery">
    {photo(0)}
    <div className={'day-gallery-pair' + (images.length > 1 ? '' : ' is-single')}>
      <div>{title}{all}</div>
      {images.length > 1 && photo(1)}
    </div>
    {images.length > 2 && photo(2)}
    {open !== null && <Lightbox images={images} start={Math.min(open, images.length - 1)} onClose={() => setOpen(null)} />}
  </section>
}

/** A full-window form. Stays mounted only while open, so what is typed lives in the section. */
function Sheet({ title, card, onClose, children }: { title: string; card: CSSProperties; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const el = dialog.current
    const opener = document.activeElement as HTMLElement | null
    if (el && !el.open) el.showModal()
    document.documentElement.classList.add('invite-modal-open')
    // Same reason as Lightbox: no close() here, so focus goes back by hand.
    return () => {
      document.documentElement.classList.remove('invite-modal-open')
      opener?.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={dialog} className="day-sheet day-ground" style={card} aria-labelledby={titleId} onClose={onClose}>
    <div className="day-sheet-body">
      <button type="button" className="day-link" onClick={() => dialog.current?.close()}>청첩장으로 돌아가기</button>
      <h2 id={titleId} tabIndex={-1}>{title}</h2>
      {children}
    </div>
  </dialog>
}

const SIDES = [{ value: 'GROOM', label: '신랑' }, { value: 'BRIDE', label: '신부' }] as const satisfies readonly { value: RsvpSide; label: string }[]
const ATTENDING = [{ value: 'yes', label: '참석하겠습니다' }, { value: 'no', label: '마음으로 축하하겠습니다' }] as const
const MEALS = [{ value: 'YES', label: '합니다' }, { value: 'NO', label: '안 합니다' }, { value: 'UNDECIDED', label: '미정' }] as const satisfies readonly { value: RsvpMeal; label: string }[]

function RsvpSection({ invitationId, interactive, card }: { invitationId: string; interactive: boolean; card: CSSProperties }) {
  const form = useRsvpForm(invitationId, interactive)
  const [open, setOpen] = useState(false)
  const ids = { name: useId(), message: useId(), side: useId() }
  const start = (attending: boolean) => { form.setAttending(attending); setOpen(true) }
  const count = Math.max(1, clampGuestCount(Number(form.guestCount)))
  const step = (by: number) => form.setGuestCount(String(Math.max(1, clampGuestCount(count + by))))
  return <section className="day-section day-rsvp">
    <div className="day-card day-ground" style={card}>
      <h2>{form.submitted ? <>회신을 잘 받았습니다.<br />고맙습니다.</> : <>함께해 주실지<br />알려 주세요.</>}</h2>
      {!form.submitted && <>
        <p className="day-body">정성껏 자리를 준비하겠습니다.</p>
        <div className="day-actions">
          <button type="button" className="day-button is-accent" disabled={!interactive} onClick={() => start(true)}>참석하겠습니다</button>
          <button type="button" className="day-button is-accent-line" disabled={!interactive} onClick={() => start(false)}>마음으로 축하하겠습니다</button>
        </div>
      </>}
    </div>
    {open && <Sheet title={form.submitted ? '회신을 잘 받았습니다' : '참석 회신'} card={card} onClose={() => setOpen(false)}>
      {form.submitted ? <p className="day-body" role="status">전해 주신 마음 고맙습니다.</p> : <form className="day-form" onSubmit={form.submit}>
        <div className="day-field">
          <Segmented legend="저는" name="side" options={SIDES} value={form.side} onChange={form.setSide} disabled={form.busy} required errorId={form.sideMissing ? ids.side : undefined} />
          <div className="day-sentence">
            <label htmlFor={ids.name}>측 하객</label>
            <input id={ids.name} type="text" placeholder="성함" autoComplete="name" value={form.guestName} onChange={e => form.setGuestName(e.target.value)} maxLength={GUEST_NAME_MAX} required />
            <span>입니다.</span>
          </div>
        </div>
        <div className="day-field is-stacked"><Segmented legend="결혼식에" name="attending" options={ATTENDING} value={form.attending ? 'yes' : 'no'} onChange={v => form.setAttending(v === 'yes')} disabled={form.busy} /></div>
        {form.attending && <>
          <div className="day-sentence" role="group" aria-label="참석 인원">
            <span>저까지 모두</span>
            <button type="button" className="day-step" aria-label="인원 줄이기" disabled={count <= 1} onClick={() => step(-1)}>−</button>
            <output aria-live="polite">{count}</output>
            <button type="button" className="day-step" aria-label="인원 늘리기" disabled={count >= GUEST_COUNT_MAX} onClick={() => step(1)}>+</button>
            <span>명</span>
          </div>
          <div className="day-field"><Segmented legend="식사는" name="meal" options={MEALS} value={form.meal} onChange={form.setMeal} disabled={form.busy} /></div>
        </>}
        <div className="day-field">
          <label htmlFor={ids.message}>전할 말 <small>선택</small></label>
          <textarea id={ids.message} rows={3} value={form.message} onChange={e => form.setMessage(e.target.value)} maxLength={RSVP_MESSAGE_MAX} />
        </div>
        {form.sideMissing && <p id={ids.side} className="day-error" role="alert">신랑측·신부측 중 하나를 선택해 주세요.</p>}
        {form.error && <p className="day-error" role="alert">{form.error}</p>}
        <GuestPrivacyNote />
        <button type="submit" className="day-button is-solid" disabled={form.busy}>{form.busy ? '보내는 중...' : '회신 보내기'}</button>
      </form>}
    </Sheet>}
  </section>
}

function AccountSection({ block, interactive }: { block: Block; interactive: boolean }) {
  const { copy, label } = useCopied()
  const groups = [{ title: '신랑 측', roles: GROOM_ROLES }, { title: '신부 측', roles: BRIDE_ROLES }]
    .map(group => ({ title: group.title, rows: group.roles.flatMap(role => { const entry = accountEntry(block, role); return entry ? [{ role, entry }] : [] }) }))
    .filter(group => group.rows.length)
  return <section className="day-section day-account">
    <h2>마음 전하실 곳</h2>
    {groups.length === 0 ? <p className="day-body">계좌번호를 아직 추가하지 않았습니다</p> : <div className="day-account-groups">
      {groups.map(group => <details key={group.title}>
        <summary>{group.title} 계좌번호</summary>
        {group.rows.map(({ role, entry }) => {
          const hasAccount = Boolean(entry.bank && entry.accountNumber)
          return <div key={role} className="day-account-row">
            <p><strong>{ACCOUNT_ROLE_LABELS[role]} {entry.holder}</strong><span>{hasAccount ? `${entry.bank} ${entry.accountNumber}` : entry.message}</span></p>
            {hasAccount && <button type="button" className="day-button" aria-live="polite" aria-label={label(role, `${ACCOUNT_ROLE_LABELS[role]} 계좌번호 복사`)} disabled={!interactive} onClick={() => void copy(role, entry.accountNumber)}>{label(role, '복사')}</button>}
          </div>
        })}
      </details>)}
    </div>}
  </section>
}

const GUESTBOOK_SHOWN = 2

function GuestbookSection({ invitationId, interactive, card }: { invitationId: string; interactive: boolean; card: CSSProperties }) {
  const form = useGuestbook(invitationId, interactive)
  const [writing, setWriting] = useState(false)
  const [all, setAll] = useState(false)
  const ids = { author: useId(), message: useId() }
  const { entries } = form
  const more = entries.length > GUESTBOOK_SHOWN
  return <section className="day-section day-guestbook">
    <h2>축하의 말</h2>
    {entries.length === 0
      ? <p className="day-body">{interactive ? '첫 축하의 말을 남겨 주세요.' : '하객이 남긴 축하의 말이 여기에 보입니다.'}</p>
      : <ul>{(all ? entries : entries.slice(0, GUESTBOOK_SHOWN)).map(entry => <li key={entry.id}><p>{entry.message}</p><small>{entry.author}</small></li>)}</ul>}
    <div className={'day-actions' + (more ? ' is-two' : '')}>
      <button type="button" className="day-button is-solid" disabled={!interactive} onClick={() => setWriting(true)}>축하 글 쓰기</button>
      {more && <button type="button" className="day-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '접기' : `모두 보기 (${entries.length})`}</button>}
    </div>
    {writing && <Sheet title="축하의 말" card={card} onClose={() => setWriting(false)}>
      <form className="day-form" onSubmit={async e => { if (await form.submit(e)) setWriting(false) }}>
        <div className="day-field"><label htmlFor={ids.author}>성함</label><input id={ids.author} type="text" autoComplete="name" value={form.author} onChange={e => form.setAuthor(e.target.value)} maxLength={GUEST_NAME_MAX} required /></div>
        <div className="day-field"><label htmlFor={ids.message}>축하 메시지 <small aria-live="polite">{form.message.length}/{GUESTBOOK_MESSAGE_MAX}</small></label><textarea id={ids.message} rows={6} value={form.message} onChange={e => form.setMessage(e.target.value)} maxLength={GUESTBOOK_MESSAGE_MAX} required /></div>
        {form.error && <p className="day-error" role="alert">{form.error}</p>}
        <GuestPrivacyNote />
        <button type="submit" className="day-button is-solid" disabled={form.busy}>{form.busy ? '남기는 중...' : '남기기'}</button>
      </form>
    </Sheet>}
  </section>
}
