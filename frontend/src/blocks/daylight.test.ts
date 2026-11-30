import assert from 'node:assert/strict'
import test from 'node:test'
import { contrastRatio, DESIGN_PRESETS, pageLook } from '../editor/model.ts'
import { closingWhen, dayGround, dayStop, dayVars, splitGreeting } from './daylight.ts'

test('the light only moves forward, however many sections show', () => {
  const rank = ['noon', 'warm', 'dusk', 'sunset']
  assert.deepEqual(Array.from({ length: 6 }, (_, i) => dayStop(i, 6)), ['noon', 'warm', 'dusk', 'dusk', 'dusk', 'sunset'])
  for (let count = 2; count <= 8; count++) {
    const ranks = Array.from({ length: count }, (_, i) => rank.indexOf(dayStop(i, count)))
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b))
    assert.equal(ranks[0], 0)
    assert.equal(ranks[count - 1], 3)
  }
  assert.equal(dayStop(0, 1), 'noon')
})

test('section text stays readable on every mood ground and on templates without grounds', () => {
  for (const preset of DESIGN_PRESETS) for (const mood of preset.moods ?? [undefined]) {
    const design = { ...preset.design, ...mood?.design, ...(mood ? { mood: mood.id } : {}) }
    const { tokens } = pageLook(design)
    for (const name of ['noon', 'warm', 'dusk', 'sunset', 'card'] as const) {
      const ground = dayGround(name, design, tokens)
      const vars = dayVars(ground, design, tokens)
      for (const key of ['--invite-ink', '--invite-soft', '--invite-accent']) assert.ok(contrastRatio(vars[key], ground) >= 4.5, `${preset.code} ${mood?.id} ${name} ${key}`)
    }
  }
})

test('the greeting opens with its first sentence, or first short line', () => {
  assert.deepEqual(splitGreeting('서로의 하루에 가장 편안한 사람이 되었습니다.\n이제 같은 계절을 함께 걸어가려 합니다.'), { lead: '서로의 하루에 가장 편안한 사람이 되었습니다.', rest: '이제 같은 계절을 함께 걸어가려 합니다.' })
  assert.deepEqual(splitGreeting('함께 웃고, 함께 자라는 두 사람이\r\n부부라는 이름으로 시작을 합니다.\r\n초대합니다.'), { lead: '함께 웃고, 함께 자라는 두 사람이\n부부라는 이름으로 시작을 합니다.', rest: '초대합니다.' })
  assert.deepEqual(splitGreeting('첫 줄은 짧고\n\n둘째 문단은 마침표 없이 길게 이어지는 문장이라서 크게 쓰기에는 어울리지 않는 글'), { lead: '첫 줄은 짧고', rest: '둘째 문단은 마침표 없이 길게 이어지는 문장이라서 크게 쓰기에는 어울리지 않는 글' })
  const long = '가'.repeat(80)
  assert.deepEqual(splitGreeting(long), { lead: '', rest: long })
  // No word is lost either way.
  assert.deepEqual(splitGreeting('초대합니다.'), { lead: '초대합니다.', rest: '' })
})

test('the closing names the part of day only when the time is known', () => {
  assert.deepEqual(['11:00', '12:00', '17:59', '18:00', '', '25:00'].map(closingWhen), ['그날의 오전에', '그날의 오후에', '그날의 오후에', '그날의 저녁에', '그날', '그날'])
})
