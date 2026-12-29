'use strict';

const crypto = require('crypto');
const store = require('./store');

const THEMES = [
  { id: 'temperature', label: 'Food temperature', words: ['cold', 'lukewarm', 'hot', 'warm'] },
  { id: 'queue', label: 'Queue and refill', words: ['queue', 'empty', 'refill', 'rush', 'ran out'] },
  { id: 'wifi', label: 'Hostel connectivity', words: ['wifi', 'wi-fi', 'outage', 'latency', 'signal', 'disconnect'] },
  { id: 'hygiene', label: 'Hygiene', words: ['hygiene', 'stale', 'smell', 'dirty'] },
  { id: 'taste', label: 'Taste and freshness', words: ['fresh', 'tasty', 'bland', 'spicy', 'salt'] },
];

function fingerprint(texts) {
  return crypto.createHash('sha256').update(texts.join('\n')).digest('hex').slice(0, 16);
}

function localSentiment(text) {
  const value = String(text || '').toLowerCase();
  const negative = ['cold', 'lukewarm', 'empty', 'outage', 'slow', 'stale', 'bad', 'worst', 'delay'];
  const positive = ['hot', 'fresh', 'good', 'tasty', 'clean', 'reliable', 'fast'];
  let score = 0;
  for (const word of negative) if (value.includes(word)) score -= 1;
  for (const word of positive) if (value.includes(word)) score += 1;
  if (score > 0) return 'POSITIVE';
  if (score < 0) return 'NEGATIVE';
  return 'NEUTRAL';
}

function localThemes(texts) {
  const counts = THEMES.map((theme) => ({
    id: theme.id,
    label: theme.label,
    count: texts.filter((text) => theme.words.some((word) => String(text).toLowerCase().includes(word))).length,
  }));
  return counts.filter((theme) => theme.count > 0).sort((a, b) => b.count - a.count).slice(0, 5);
}

function summarize({ source, meals, themes, sampleCount }) {
  if (!sampleCount) {
    return 'No mess comments or Wi-Fi notes are stored yet, so there is no campus brief to summarise.';
  }
  const mealBits = meals
    .filter((meal) => meal.comments > 0)
    .map((meal) => `${meal.meal}: ${meal.sentiment.toLowerCase()} across ${meal.comments} comment${meal.comments === 1 ? '' : 's'}`);
  const themeBits = themes.slice(0, 3).map((theme) => theme.label.toLowerCase());
  const themeText = themeBits.length ? ` Recurring themes: ${themeBits.join(', ')}.` : '';
  const mealText = mealBits.length ? mealBits.join('; ') : 'Comments are too few to split by meal';
  const sourceText = source === 'comprehend' ? 'Amazon Comprehend' : 'the local keyword fallback';
  return `${mealText}.${themeText} This brief was built from ${sampleCount} stored comments and notes using ${sourceText}.`;
}

async function comprehendAnalyze(texts) {
  const { ComprehendClient, DetectSentimentCommand, DetectKeyPhrasesCommand } = require('@aws-sdk/client-comprehend');
  const client = new ComprehendClient({ region: process.env.AWS_REGION || 'ap-south-1' });
  const sentiments = [];
  const phrases = [];
  for (const text of texts.slice(0, 20)) {
    const clipped = String(text).slice(0, 4500);
    if (!clipped.trim()) continue;
    const sentiment = await client.send(new DetectSentimentCommand({ Text: clipped, LanguageCode: 'en' }));
    const keys = await client.send(new DetectKeyPhrasesCommand({ Text: clipped, LanguageCode: 'en' }));
    sentiments.push(sentiment.Sentiment || 'NEUTRAL');
    for (const phrase of keys.KeyPhrases || []) {
      if (phrase.Text) phrases.push(phrase.Text);
    }
  }
  return { sentiments, phrases };
}

function mealBreakdown(reviews, sentimentFor) {
  const meals = ['breakfast', 'lunch', 'snacks', 'dinner'];
  return meals.map((meal) => {
    const rows = reviews.filter((review) => review.meal === meal && review.comment);
    const counts = { POSITIVE: 0, NEGATIVE: 0, NEUTRAL: 0, MIXED: 0 };
    for (const review of rows) {
      const sentiment = sentimentFor(review);
      counts[sentiment] = (counts[sentiment] || 0) + 1;
    }
    const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return {
      meal,
      comments: rows.length,
      sentiment: rows.length ? ranked[0][0] : 'NEUTRAL',
      counts,
    };
  });
}

async function buildBrief({ reviews, reports }) {
  const texts = [
    ...reviews.map((review) => review.comment).filter(Boolean),
    ...reports.map((report) => [report.issueTag, report.note].filter(Boolean).join('. ')).filter(Boolean),
  ];
  const hash = fingerprint(texts);
  const cached = await store.get('META', 'AI_BRIEF');
  if (cached && cached.hash === hash && cached.expiresAt > Date.now()) {
    return cached.brief;
  }

  let source = 'local-fallback';
  let sentimentByComment = new Map();
  let phrases = [];
  if (process.env.COMPREHEND_ENABLED === '1' && texts.length) {
    try {
      const analyzed = await comprehendAnalyze(texts);
      source = 'comprehend';
      texts.forEach((text, index) => sentimentByComment.set(text, analyzed.sentiments[index] || 'NEUTRAL'));
      phrases = analyzed.phrases;
    } catch (err) {
      console.error('Comprehend unavailable, using local fallback', err.message);
      source = 'local-fallback';
    }
  }

  const sentimentFor = (review) => sentimentByComment.get(review.comment) || localSentiment(review.comment);
  const meals = mealBreakdown(reviews, sentimentFor);
  const themes = source === 'comprehend' && phrases.length
    ? Object.entries(
        phrases.reduce((acc, phrase) => {
          const key = phrase.toLowerCase();
          acc[key] = (acc[key] || 0) + 1;
          return acc;
        }, {})
      )
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([label, count]) => ({ id: label, label, count }))
    : localThemes(texts);

  const brief = {
    source,
    sourceLabel: source === 'comprehend' ? 'Amazon Comprehend' : 'Local keyword fallback',
    generatedAt: new Date().toISOString(),
    sampleCount: texts.length,
    meals,
    themes,
    summary: summarize({ source, meals, themes, sampleCount: texts.length }),
  };

  await store.put({
    pk: 'META',
    sk: 'AI_BRIEF',
    entity: 'ai-brief',
    hash,
    expiresAt: Date.now() + 15 * 60 * 1000,
    brief,
    ttl: store.ttlFromNow(1),
  });
  return brief;
}

module.exports = {
  buildBrief,
  localSentiment,
  localThemes,
};
