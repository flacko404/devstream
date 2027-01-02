import test from 'node:test';
import assert from 'node:assert/strict';
import { appendUnique, shouldStopPaging } from '../www/js/services/pagination.js';

test('appendUnique keeps order and skips duplicate or invalid ids', () => {
  const existing = [{ id: 1 }, { id: 2 }];
  const result = appendUnique(existing, [{ id: 2 }, { id: 3 }, { id: 1 }, { id: 4 }, null, { id: 'x' }]);
  assert.deepEqual(result.items.map((a) => a.id), [1, 2, 3, 4]);
  assert.equal(result.added, 2);
  assert.equal(existing.length, 2);
  assert.deepEqual(appendUnique([], []), { items: [], added: 0 });
  assert.deepEqual(appendUnique(null, [{ id: 5 }]), { items: [{ id: 5 }], added: 1 });
});

test('shouldStopPaging stops on empty pages, no new IDs, or the page cap', () => {
  assert.equal(shouldStopPaging({ pageCount: 0, addedCount: 0, pagesFetched: 1, pageCap: 20 }), true);
  assert.equal(shouldStopPaging({ pageCount: 5, addedCount: 0, pagesFetched: 2, pageCap: 20 }), true);
  assert.equal(shouldStopPaging({ pageCount: 5, addedCount: 5, pagesFetched: 20, pageCap: 20 }), true);
  assert.equal(shouldStopPaging({ pageCount: 1, addedCount: 1, pagesFetched: 1, pageCap: 20 }), false);
  assert.equal(shouldStopPaging({ pageCount: 5, addedCount: 2, pagesFetched: 19, pageCap: 20 }), false);
});
