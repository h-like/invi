import { useEffect, useRef, useState } from 'react'
import type { PageDesign } from '../api/types'
import { DESIGN_PRESETS, type DesignPreset } from './model'
import { PHOTO_ACCEPT } from './photoPolicy'
import { analyzePalette, applySuggestion, canUndoSuggestion, nearestMood, suggestionFromColors, undoAfterApply, type ColorAnalysis, type PaletteColor, type SuggestionUndo } from './referenceLook'

const CANDIDATES = 3

function readReference(file: File, signal: AbortSignal): Promise<PaletteColor[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./reference.worker.ts', import.meta.url), { type: 'module' })
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); worker.terminate() }
    const fail = (error: unknown) => { cleanup(); reject(error) }
    const abort = () => fail(new DOMException('취소했습니다.', 'AbortError'))
    const timer = setTimeout(() => fail(new Error('이미지를 읽는 데 시간이 오래 걸려요. 다른 이미지로 다시 시도해 주세요.')), 45_000)
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }: MessageEvent<{ palette?: PaletteColor[]; error?: string }>) => {
      if (data.error) fail(new Error(data.error))
      else { cleanup(); resolve(data.palette ?? []) }
    }
    worker.onerror = event => { event.preventDefault(); fail(new Error('이미지를 읽지 못했습니다. 최신 브라우저에서 다시 시도해 주세요.')) }
    worker.postMessage(file)
  })
}

/**
 * "Start from a reference image": suggests the closest preset with the image's ground and
 * accent colours. The image is read in a worker on this device and never uploaded.
 */
export function ReferenceLookPanel({ design, onApply }: { design: PageDesign; onApply: (design: PageDesign) => void }) {
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [analysis, setAnalysis] = useState<ColorAnalysis | null>(null)
  const [theme, setTheme] = useState('')
  // Kept across another image or [다른 이미지]: comparing suggestions must not lose the way back.
  const [undo, setUndo] = useState<SuggestionUndo | null>(null)
  const [justApplied, setJustApplied] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => () => controllerRef.current?.abort(), [])
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl) }, [imageUrl])

  async function choose(file: File | undefined) {
    if (!file) return
    // Cleared at once so the same file can be picked again after a failed read.
    if (inputRef.current) inputRef.current.value = ''
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setReading(true); setError(''); setAnalysis(null); setJustApplied(false)
    setImageUrl(URL.createObjectURL(file))
    try {
      const result = analyzePalette(await readReference(file, controller.signal))
      if (controller.signal.aborted) return
      if (!result) throw new Error('이미지에서 색을 찾지 못했습니다. 다른 이미지를 골라 주세요.')
      setAnalysis(result)
      setTheme(result.ranking[0])
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '이미지를 분석하지 못했습니다.')
    } finally {
      if (controllerRef.current === controller) { controllerRef.current = null; setReading(false) }
    }
  }

  function apply() {
    if (!analysis) return
    const applied = applySuggestion(design, suggestionFromColors(analysis, theme))
    setUndo(undoAfterApply(undo, design, applied))
    setJustApplied(true)
    onApply(applied)
  }

  function undoApply(before: PageDesign) {
    onApply(before)
    setUndo(null); setJustApplied(false)
  }

  function reset() {
    controllerRef.current?.abort()
    setAnalysis(null); setError(''); setImageUrl(''); setJustApplied(false)
    if (inputRef.current) inputRef.current.value = ''
  }

  const canUndo = canUndoSuggestion(undo, design)
  // A template with moods is applied in its nearest mood, so it shows that instead of the image's colours.
  const swatch = (preset: DesignPreset) => {
    const colors = preset.moods ? nearestMood(preset.moods, analysis!.backgroundColor).design : analysis!
    return { background: colors.backgroundColor, color: colors.accentColor }
  }
  const candidates = analysis ? analysis.ranking.slice(0, CANDIDATES).map(code => DESIGN_PRESETS.find(p => p.design.theme === code)!) : []

  return <section className="editor-section reference-look">
    <h2>참고 이미지로 시작</h2>
    <p className="editor-section-hint">마음에 드는 청첩장 이미지를 고르면 색과 분위기가 가까운 템플릿을 골라 드려요. 이미지는 이 기기에서만 읽고 어디에도 올리지 않으며, 그림과 문구는 가져오지 않아요.</p>
    <input ref={inputRef} type="file" accept={PHOTO_ACCEPT} hidden onChange={e => void choose(e.target.files?.[0])} />
    {!analysis && <button type="button" className="reference-pick" disabled={reading} onClick={() => inputRef.current?.click()}>{reading ? '이미지를 읽고 있어요…' : '참고 이미지 고르기'}</button>}
    {error && <p className="reference-error" role="alert">{error}</p>}
    {analysis && <div className="reference-result">
      <div className="reference-read">
        {imageUrl && <img src={imageUrl} alt="고른 참고 이미지" onError={e => { e.currentTarget.hidden = true }} />}
        <div>
          <p className="editor-section-sub">이렇게 읽었어요</p>
          <ul className="reference-palette" aria-label="이미지의 주요 색">
            {analysis.palette.map(color => <li key={color.hex} title={color.hex}><span style={{ background: color.hex }} />{Math.round(color.share * 100)}%</li>)}
          </ul>
          <p className="reference-picked"><span style={{ background: analysis.backgroundColor }} />배경 {analysis.backgroundColor}<span style={{ background: analysis.accentColor }} />강조 {analysis.accentColor}</p>
        </div>
      </div>
      <p className="editor-section-sub">가까운 템플릿</p>
      <div className="design-grid reference-candidates">
        {candidates.map(preset => <button key={preset.design.theme} type="button" className={'design-card' + (theme === preset.design.theme ? ' selected' : '')} aria-pressed={theme === preset.design.theme} onClick={() => setTheme(preset.design.theme)}>
          <span className={'design-swatch swatch-' + preset.design.theme} style={swatch(preset)}>Our<br />Wedding</span>
          <strong>{preset.name}</strong>
        </button>)}
      </div>
      <p className="editor-section-hint">적용하면 템플릿과 색이 바뀌고 세부 꾸미기는 초기화돼요. 입력한 내용과 사진은 그대로예요.</p>
      <div className="reference-actions">
        <button type="button" onClick={apply}>이 디자인 적용</button>
        {canUndo && <button type="button" className="secondary-button" onClick={() => undoApply(undo.before)}>되돌리기</button>}
        <button type="button" className="secondary-button" onClick={reset}>다른 이미지</button>
      </div>
      {canUndo && justApplied && <p className="editor-section-hint" role="status">적용했어요. 미리보기에서 확인해 보세요. 되돌리면 처음 디자인으로 돌아가요.</p>}
    </div>}
    {!analysis && !reading && canUndo && <div className="reference-actions reference-undo">
      <button type="button" className="secondary-button" onClick={() => undoApply(undo.before)}>추천 적용 전 디자인으로 되돌리기</button>
    </div>}
  </section>
}
