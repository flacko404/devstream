import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPICS, findTopic } from '../www/js/topics.js';

test('Explore topics match the initial topics and tag slugs from the spec', () => {
  assert.deepEqual(TOPICS, [
    { name: 'JavaScript', slug: 'javascript' },
    { name: 'Python', slug: 'python' },
    { name: 'Android', slug: 'android' },
    { name: 'AI', slug: 'ai' },
    { name: 'Web development', slug: 'webdev' },
    { name: 'CSS', slug: 'css' },
    { name: 'Web3', slug: 'web3' },
    { name: 'Cybersecurity', slug: 'cybersecurity' },
  ]);
});

test('findTopic resolves known slugs and returns null otherwise', () => {
  assert.equal(findTopic('android').name, 'Android');
  assert.equal(findTopic('missing'), null);
});
