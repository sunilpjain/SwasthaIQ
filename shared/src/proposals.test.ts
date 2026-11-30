import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptAllIds, fieldLabel, replacesCurrent, type FieldProposal } from './index';

const p = (o: Partial<FieldProposal>): FieldProposal => ({
  id: 'p',
  visitId: 'v',
  batchId: 'b',
  source: 'dictated',
  attachmentId: null,
  section: 'plan',
  key: 'advice',
  value: 'Avoid spicy food',
  confidence: 0.95,
  alternatives: [],
  current: null,
  createdAt: '',
  ...o,
});

test('replacesCurrent: only when the note already has different text', () => {
  assert.equal(replacesCurrent(p({})), false);
  assert.equal(replacesCurrent(p({ current: ' ' })), false);
  assert.equal(replacesCurrent(p({ current: 'Avoid spicy food ' })), false);
  assert.equal(replacesCurrent(p({ current: 'Walk daily' })), true);
});

test('acceptAllIds: confident proposals that overwrite nothing', () => {
  const ids = acceptAllIds([
    p({ id: 'a' }),
    p({ id: 'b', confidence: 0.6 }),
    p({ id: 'c', current: 'Walk daily' }),
    p({ id: 'd', confidence: 0.85 }),
  ]);
  assert.deepEqual(ids, ['a', 'd']);
});

test('fieldLabel: known fields, per-eye fields and others', () => {
  assert.equal(fieldLabel('complaint', 'chief_complaint'), 'Complaint and history');
  assert.equal(fieldLabel('eye', 're_lens'), 'Lens (OD)');
  assert.equal(fieldLabel('eye', 'le_iop'), 'Iop (OS)');
  assert.equal(fieldLabel('gastro', 'pa_findings'), 'Pa findings');
});
