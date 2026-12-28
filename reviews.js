// Each Google request can cost money, so reviews are kept in memory briefly and shared between visitors.
const cacheMinutes = Math.min(Math.max(Number(process.env.REVIEWS_CACHE_MINUTES) || 60, 5), 24 * 60);
const failureMinutes = 5;
const cache = new Map();
export function getReviews(language) {
  const cached = cache.get(language);
  if (cached && cached.expires > Date.now()) return cached.result;
  const result = fetchReviews(language).catch(() => ({ status: 502, data: { error: 'Google reviews are temporarily unavailable.' } }));
  cache.set(language, { result, expires: Date.now() + cacheMinutes * 60 * 1000 });
  result.then(value => {
    if (value.status !== 200 && cache.get(language)?.result === result) {
      cache.set(language, { result, expires: Date.now() + failureMinutes * 60 * 1000 });
    }
  });
  return result;
}
async function fetchReviews(language) {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  const placeId = process.env.GOOGLE_PLACE_ID;
  if (!key || !placeId) return { status: 503, data: { error: 'Reviews are not connected yet.' } };
  const response = await fetch('https://places.googleapis.com/v1/places/' + encodeURIComponent(placeId) + '?languageCode=' + language, {
    headers: {
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'rating,userRatingCount,googleMapsUri,reviews,attributions',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return { status: 502, data: { error: 'Google reviews are temporarily unavailable.' } };
  const data = await response.json();
  return {
    status: 200,
    data: {
      rating: data.rating, count: data.userRatingCount, url: data.googleMapsUri,
      attributions: data.attributions || [],
      reviews: newestFirst(data.reviews || []).slice(0, 5).map(review => ({
        rating: review.rating,
        text: review.originalText?.text || review.text?.text || '',
        language: review.originalText?.languageCode || review.text?.languageCode,
        author: review.authorAttribution,
        url: review.googleMapsUri,
        published: review.publishTime,
      })),
    },
  };
}

// Google returns reviews in its own "most relevant" order and this API has no sort option, so the site shows them
// newest first. Reviews without a valid date go last; equal dates keep Google's order.
export function newestFirst(reviews) {
  const time = review => { const value = Date.parse(review.publishTime); return Number.isNaN(value) ? -Infinity : value; };
  return [...reviews].sort((a, b) => time(b) - time(a));
}
