import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStorage, createStorage } from '../www/js/storage.js';

test('memory storage behaves like a minimal key/value store', () => {
  const memory = createMemoryStorage();
  assert.equal(memory.getItem('missing'), null);
  memory.setItem('a', '1');
  assert.equal(memory.getItem('a'), '1');
  memory.removeItem('a');
  assert.equal(memory.getItem('a'), null);
});

test('storage wrapper reads, writes and removes values', () => {
  const storage = createStorage(createMemoryStorage());
  assert.equal(storage.get('key'), null);
  assert.equal(storage.set('key', 'value'), true);
  assert.equal(storage.get('key'), 'value');
  assert.equal(storage.remove('key'), true);
  assert.equal(storage.get('key'), null);
});

test('storage wrapper swallows backend errors', () => {
  const broken = {
    getItem() {
      throw new Error('read failed');
    },
    setItem() {
      throw new Error('quota exceeded');
    },
    removeItem() {
      throw new Error('remove failed');
    },
  };
  const storage = createStorage(broken);
  assert.equal(storage.get('key'), null);
  assert.equal(storage.set('key', 'value'), false);
  assert.equal(storage.remove('key'), false);
});
