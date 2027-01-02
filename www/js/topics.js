/** Initial Explore topics and DEV.to tag slugs (SPEC.md 4.2). */
export const TOPICS = [
  { name: 'JavaScript', slug: 'javascript' },
  { name: 'Python', slug: 'python' },
  { name: 'Android', slug: 'android' },
  { name: 'AI', slug: 'ai' },
  { name: 'Web development', slug: 'webdev' },
  { name: 'CSS', slug: 'css' },
  { name: 'Web3', slug: 'web3' },
  { name: 'Cybersecurity', slug: 'cybersecurity' },
];

export function findTopic(slug) {
  return TOPICS.find((topic) => topic.slug === slug) || null;
}
