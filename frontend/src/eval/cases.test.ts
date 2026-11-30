import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pageLook, PART_OPTIONS, type PartSlot } from '../editor/model.ts'
import { caseDesign, EVAL_SLOTS, generateCases, visibleOptions } from './cases.ts'

test('cases are deterministic for a seed and differ between seeds', () => {
  assert.deepEqual(generateCases(12, 7), generateCases(12, 7))
  assert.notDeepEqual(generateCases(12, 7), generateCases(12, 8))
  assert.deepEqual(generateCases(3).map(c => c.id), ['case-001', 'case-002', 'case-003'])
})

test('every answer key is what the rendered page actually shows', () => {
  for (const c of generateCases(200, 3)) {
    const design = caseDesign(c.suggestion)
    const parts = pageLook(design).parts
    assert.equal(design.heroLayout, c.truth.heroLayout, c.id)
    assert.equal(design.fontFamily, c.truth.fontFamily, c.id)
    for (const slot of EVAL_SLOTS.filter(s => s.id in PART_OPTIONS)) {
      assert.equal(parts[slot.id as PartSlot], c.truth[slot.id], `${c.id} ${slot.id}`)
      assert.ok(visibleOptions(slot.id as PartSlot, design.heroLayout).includes(c.truth[slot.id]), `${c.id} ${slot.id} hidden by layout`)
    }
  }
})

test('every slot has a described option for each answer it can have', () => {
  for (const slot of EVAL_SLOTS) {
    const values = slot.id in PART_OPTIONS ? PART_OPTIONS[slot.id as PartSlot] as readonly string[] : Object.keys(slot.options)
    assert.deepEqual(Object.keys(slot.options).sort(), [...values].sort(), slot.id)
  }
})
