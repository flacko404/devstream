/** Appends articles whose id has not been seen yet, preserving existing order. */
export function appendUnique(existing, incoming) {
  const seen = new Set((existing || []).map((article) => article.id));
  const items = [...(existing || [])];
  let added = 0;
  for (const article of incoming || []) {
    if (!article || !Number.isInteger(article.id) || seen.has(article.id)) {
      continue;
    }
    seen.add(article.id);
    items.push(article);
    added += 1;
  }
  return { items, added };
}

/**
 * Stop conditions shared by paginated lists (SPEC.md 4.3):
 * an empty page, a page that adds no new article ids, or the page cap.
 */
export function shouldStopPaging({ pageCount, addedCount, pagesFetched, pageCap }) {
  return pageCount === 0 || addedCount === 0 || pagesFetched >= pageCap;
}
