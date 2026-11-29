// Dev-only: renders one evaluation case (?case=<json DesignSuggestion>) the way a guest
// sees it, with the envelope shown above the page when it is on, for screenshots.
import { createRoot } from 'react-dom/client'
import '../tokens.css'
import '../index.css'
import '../App.css'
import '../editor/builder.css'
import type { PageData } from '../api/types'
import { EnvelopePreview } from '../blocks/EnvelopePreview'
import { scriptFamily } from '../blocks/fonts'
import { PageRenderer } from '../blocks/PageRenderer'
import { createEmptyPage, envelopeColor, pageLook, themeFeatures } from '../editor/model'
import type { DesignSuggestion } from '../editor/referenceLook'
import { caseDesign } from './cases'

const photo = location.origin + '/src/eval/cover.svg'
const content: Record<string, Record<string, unknown>> = {
  hero: { groomName: '김민수', brideName: '이지영', weddingTime: '13:00', coverImage: photo, groomFather: '김철수', groomMother: '박영희', brideFather: '이영호', brideMother: '최미숙', greeting: '서로의 하루에 가장 편안한 사람이 되었습니다.\n이제 같은 계절을 함께 걸어가려 합니다.' },
  gallery: { images: [photo, photo, photo, photo] },
  map: { venueName: '더채플 앳 청담', address: '서울 강남구 청담동 1', directions: '지하철 7호선 청담역 9번 출구' },
}

const suggestion = JSON.parse(new URLSearchParams(location.search).get('case') ?? '{"theme":"classic"}') as DesignSuggestion
const design = caseDesign(suggestion)
const look = pageLook(design)
const blank = createEmptyPage()
const page: PageData = { ...blank, design, blocks: blank.blocks.map(b => ({ ...b, content: content[b.type] ?? {} })) }

createRoot(document.getElementById('root')!).render(<div style={{ width: 390, background: '#e9e6e1' }}>
  {themeFeatures(look).envelopeIntro && <div style={{ padding: '16px 24px 8px' }}><EnvelopePreview paper={design.backgroundColor} wine={envelopeColor(design, look)} parts={look.parts} monogram="M&J" script={scriptFamily(look.fonts)} /></div>}
  <PageRenderer pageData={page} weddingDate="2026-12-12" invitationId="eval" interactive={false} />
</div>)
document.fonts.ready.then(() => { document.title = 'ready' })
