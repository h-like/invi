import { useState } from 'react'
import type { Block } from '../api/types'
import { isImageUrl, MAX_GALLERY_IMAGES } from '../editor/model'
import { Lightbox } from './Lightbox'

export function GalleryBlock({ block, interactive }: { block: Block; interactive: boolean }) {
  const images = Array.isArray(block.content.images) ? block.content.images.filter(isImageUrl).slice(0, MAX_GALLERY_IMAGES) : []
  const layout = ['grid-3', 'slider'].includes(String(block.content.layout)) ? String(block.content.layout) : 'grid-2'
  // The lightbox covers the whole window, so editor and template previews keep plain images.
  const [open, setOpen] = useState<number | null>(null)
  return (
    <section className="block gallery-block">
      <p className="invitation-eyebrow">OUR MOMENTS</p><h3>우리의 순간</h3>
      {images.length === 0 ? <p className="block-placeholder">사진을 아직 추가하지 않았습니다</p> : <>
        <div className={'gallery-grid gallery-' + layout} tabIndex={layout === 'slider' ? 0 : undefined} aria-label={layout === 'slider' ? '웨딩 사진, 좌우로 스크롤할 수 있습니다' : '웨딩 사진'}>
          {images.map((src, i) => interactive
            ? <button key={i + '-' + src} type="button" className="gallery-open" onClick={() => setOpen(i)} aria-label={`웨딩 사진 ${i + 1} 크게 보기`}><img src={src} alt="" loading="lazy" /></button>
            : <img key={i + '-' + src} src={src} alt={'웨딩 사진 ' + (i + 1)} loading="lazy" />)}
        </div>
        {layout === 'slider' && <p className="block-sub">좌우로 넘겨 사진을 감상해 주세요.</p>}
        {interactive && layout !== 'slider' && <p className="block-sub">사진을 누르면 크게 볼 수 있어요.</p>}
      </>}
      {open !== null && images.length > 0 && <Lightbox images={images} start={Math.min(open, images.length - 1)} onClose={() => setOpen(null)} />}
    </section>
  )
}
