import { detectPhotoFormat } from './photoPolicy'
import { checkReferenceFile, extractPalette } from './referenceLook'

// Reads a reference image into its main colours. The image stays in this worker: it is
// shrunk to a thumbnail's worth of pixels, read, and dropped; nothing is uploaded.
const SAMPLE_EDGE = 120

type WorkerScope = { onmessage: ((event: MessageEvent<File>) => void) | null; postMessage: (message: unknown) => void }
const scope = self as unknown as WorkerScope

scope.onmessage = async ({ data: file }) => {
  let bitmap: ImageBitmap | undefined
  try {
    checkReferenceFile(file)
    if (detectPhotoFormat(new Uint8Array(await file.slice(0, 128).arrayBuffer())) === 'heic') {
      const { heicTo } = await import('heic-to/next')
      bitmap = await heicTo({ blob: file, type: 'bitmap' })
    } else {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    }
    const scale = Math.min(1, SAMPLE_EDGE / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale))
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('이미지를 읽을 수 없습니다. 최신 브라우저에서 다시 시도해 주세요.')
    context.imageSmoothingQuality = 'medium'
    context.drawImage(bitmap, 0, 0, width, height)
    scope.postMessage({ palette: extractPalette(context.getImageData(0, 0, width, height).data) })
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : '이미지를 분석하지 못했습니다. 다른 이미지로 다시 시도해 주세요.' })
  } finally {
    bitmap?.close()
  }
}
