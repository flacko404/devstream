export function formatReadingTime(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) {
    return '';
  }
  return `${Math.round(value)} min read`;
}

export function formatArticleDate(article) {
  if (!article || typeof article !== 'object') {
    return '';
  }
  const parsed = Date.parse(article.publishedAt);
  if (!Number.isNaN(parsed)) {
    try {
      return new Intl.DateTimeFormat('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(parsed));
    } catch (error) {
      // Fall through to the readable date from the API.
    }
  }
  return typeof article.readablePublishDate === 'string' ? article.readablePublishDate.trim() : '';
}

export function formatByline(article) {
  if (!article || typeof article !== 'object') {
    return '';
  }
  const author = article.author && typeof article.author === 'object' ? article.author : {};
  const authorName = (author.name || author.username || '').trim();
  const date = formatArticleDate(article);
  const readingTime = formatReadingTime(article.readingTimeMinutes);
  return [authorName, date, readingTime].filter((part) => part !== '').join(' · ');
}
