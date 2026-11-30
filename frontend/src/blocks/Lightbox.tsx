import { useEffect, useRef, useState } from 'react'

export function Lightbox({ images, start, onClose }: { images: string[]; start: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [index, setIndex] = useState(start)
  const swipeStart = useRef<number | null>(null)
  const go = (step: number) => setIndex(i => (i + step + images.length) % images.length)

  useEffect(() => {
    const el = dialog.current
    // A modal <dialog> gives focus trapping, Escape and focus return for free.
    const opener = document.activeElement as HTMLElement | null
    if (el && !el.open) el.showModal()
    document.documentElement.classList.add('invite-modal-open')
    // No close() here: it queues a `close` event that would call onClose, so a StrictMode
    // remount would shut the viewer right after opening. Unmounting removes the dialog,
    // so focus goes back to the photo by hand.
    return () => {
      document.documentElement.classList.remove('invite-modal-open')
      opener?.focus({ preventScroll: true })
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      className="gallery-lightbox"
      aria-label="사진 크게 보기"
      onClose={onClose}
      onKeyDown={e => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1) }}
      onPointerDown={e => { swipeStart.current = e.clientX }}
      onPointerUp={e => {
        if (swipeStart.current === null) return
        const dx = e.clientX - swipeStart.current
        swipeStart.current = null
        if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1)
      }}
    >
      <button type="button" className="lightbox-close" onClick={() => dialog.current?.close()} aria-label="닫기">✕</button>
      <img src={images[index]} alt={`웨딩 사진 ${index + 1}`} draggable={false} />
      {images.length > 1 && (
        <div className="lightbox-bar">
          <button type="button" onClick={() => go(-1)} aria-label="이전 사진">‹</button>
          <span aria-live="polite">{index + 1} / {images.length}</span>
          <button type="button" onClick={() => go(1)} aria-label="다음 사진">›</button>
        </div>
      )}
    </dialog>
  )
}
