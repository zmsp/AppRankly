const axios = require('axios');
const { GoogleAuth } = require('google-auth-library');
const { db } = require('./db');
const { getPlayReviews, getAppleReviewsRSS } = require('./aso/scraper');
const { broadcastAlert } = require('./notifier');
const { getBaseConfig, resolveKeyFilePath } = require('./config');
const { generateJSON } = require('./ai');

/**
 * Checks for negative reviews (rating <= maxRating) across configured apps
 * and dispatches notifications via broadcastAlert if not already alerted.
 *
 * @param {Object} options
 * @param {Array<{ packageName: string, platform: string, appleId?: string }>} options.apps
 * @param {Object} options.notifierConfig - Notifier settings (webhookUrl, telegram, ntfy, etc.)
 * @param {number} [options.maxRating=3] - Max star rating to consider negative (default 3)
 * @returns {Promise<{ checked: number, newAlerts: number, alerts: Array }>}
 */
async function checkAndAlertReviews({ apps = [], notifierConfig = {}, maxRating = 3 } = {}) {
  const results = {
    checked: 0,
    newAlerts: 0,
    alerts: []
  };

  if (!db) {
    console.warn('[ReviewWatcher] SQLite DB unavailable, skipping review watch.');
    return results;
  }

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO negative_review_alerts 
    (review_id, package_name, platform, rating, author, title, body, alerted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);

  const existsStmt = db.prepare(`
    SELECT review_id FROM negative_review_alerts WHERE review_id = ?
  `);

  for (const app of apps) {
    const { packageName, platform = 'google', appleId } = app;
    if (!packageName) continue;
    const isApple = platform === 'apple' || platform === 'ios';

    let reviews = [];
    try {
      if (isApple) {
        const identifier = appleId || packageName;
        reviews = await getAppleReviewsRSS(identifier);
      } else {
        reviews = await getPlayReviews(packageName, 30);
      }
    } catch (err) {
      console.warn(`[ReviewWatcher] Failed fetching reviews for ${packageName} (${platform}):`, err.message);
      continue;
    }

    results.checked += reviews.length;

    for (const rev of reviews) {
      const rating = Number(rev.rating) || 5;
      if (rating > maxRating) continue;

      const reviewId = String(rev.id || `${platform}_${packageName}_${rev.author}_${rev.reviewDate || Date.now()}`);
      const alreadyAlerted = existsStmt.get(reviewId);

      if (!alreadyAlerted) {
        const author = rev.author || rev.userName || 'Anonymous';
        const title = rev.title || '';
        const body = rev.body || rev.text || '';

        insertStmt.run(
          reviewId,
          packageName,
          platform,
          rating,
          author,
          title,
          body
        );

        const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
        const alertTitle = `🚨 [${platform.toUpperCase()}] ${rating}★ Review for ${packageName}`;
        const alertMessage = `${stars}\nAuthor: ${author}${title ? `\n"${title}"` : ''}\n${body.substring(0, 300)}`;

        // Dispatch alert via notifier
        try {
          await broadcastAlert({
            title: alertTitle,
            message: alertMessage,
            topic: notifierConfig.topic,
            webhookUrl: notifierConfig.webhookUrl,
            slackWebhookUrl: notifierConfig.slackWebhookUrl,
            telegram: notifierConfig.telegram,
            baseConfig: notifierConfig.baseConfig,
            eventType: 'negativeReviews'
          });
        } catch (dispatchErr) {
          console.warn(`[ReviewWatcher] Alert dispatch failed for review ${reviewId}:`, dispatchErr.message);
        }

        const alertItem = {
          reviewId,
          packageName,
          platform,
          rating,
          author,
          title,
          body
        };

        results.alerts.push(alertItem);
        results.newAlerts++;
      }
    }
  }

  return results;
}

/**
 * Retrieves negative review alerts from SQLite.
 *
 * @param {Object} filter
 * @param {string} [filter.packageName]
 * @param {string} [filter.platform]
 * @param {number} [filter.limit=50]
 * @returns {Array}
 */
function getRecentAlerts({ packageName, platform, limit = 50 } = {}) {
  if (!db) return [];

  let query = 'SELECT * FROM negative_review_alerts WHERE 1=1';
  const params = [];

  if (packageName) {
    query += ' AND package_name = ?';
    params.push(packageName);
  }
  if (platform) {
    query += ' AND platform = ?';
    params.push(platform);
  }

  query += ' ORDER BY alerted_at DESC LIMIT ?';
  params.push(limit);

  return db.prepare(query).all(...params);
}

const ALLOWED_TONES = new Set(['empathetic', 'concise', 'professional', 'friendly']);

const REPLY_DRAFT_SCHEMA = {
  type: 'object',
  properties: {
    detectedLanguage: { type: 'string' },
    replyText: { type: 'string' }
  },
  required: ['detectedLanguage', 'replyText'],
  additionalProperties: false
};

async function generateReviewReplyDraft({
  review,
  packageName = '',
  appTitle = '',
  tone = 'empathetic',
  provider,
  customModel,
  customApiKey
} = {}) {
  if (!review || (!review.body && !review.title)) {
    throw new Error('Review text is required to generate a reply draft.');
  }
  const cleanTone = ALLOWED_TONES.has(String(tone).toLowerCase()) ? String(tone).toLowerCase() : 'empathetic';

  const system = [
    'You are an Android app developer support specialist writing Google Play review replies.',
    'Detect the language of the user review and write the reply in that exact same language.',
    `Adopt a ${cleanTone} tone.`,
    'Keep the reply under 350 characters, specific to the user feedback, and never invent unverified features or promises.'
  ].join(' ');

  const prompt = JSON.stringify({
    appTitle: appTitle || packageName || 'App',
    rating: review.rating || 5,
    author: review.author || 'User',
    title: review.title || '',
    body: review.body || ''
  });

  const aiResult = await generateJSON({
    system,
    prompt,
    schema: REPLY_DRAFT_SCHEMA,
    provider,
    customModel,
    customApiKey,
    maxTokens: 512
  });

  const replyText = String(aiResult.data?.replyText || '').trim().slice(0, 350);
  const detectedLanguage = String(aiResult.data?.detectedLanguage || 'en').trim();

  if (db && review.id && packageName) {
    db.prepare(`
      INSERT INTO aso_review (id, package_name, platform, store, rating, title, body, author, review_date, reply_draft, replied)
      VALUES (?, ?, 'google', 'play', ?, ?, ?, ?, ?, ?, 0)
      ON CONFLICT(id, store) DO UPDATE SET reply_draft = excluded.reply_draft
    `).run(
      String(review.id),
      packageName,
      Number(review.rating) || 5,
      review.title || '',
      review.body || '',
      review.author || 'Anonymous',
      review.reviewDate || new Date().toISOString(),
      replyText
    );
  }

  return {
    replyText,
    detectedLanguage,
    tone: cleanTone,
    provider: aiResult.provider,
    model: aiResult.model
  };
}

function findPlayKeyFile(packageName, explicitKeyPath) {
  if (explicitKeyPath) {
    const resolved = resolveKeyFilePath(explicitKeyPath);
    if (resolved) return resolved;
  }
  const cfg = getBaseConfig();
  if (!cfg) return null;
  const candidates = [];
  if (cfg.keyFile) candidates.push(cfg.keyFile);
  if (Array.isArray(cfg.projects)) {
    for (const p of cfg.projects) {
      if (p.packageName === packageName && p.keyFile) candidates.unshift(p.keyFile);
      else if (p.keyFile) candidates.push(p.keyFile);
    }
  }
  for (const c of candidates) {
    const resolved = resolveKeyFilePath(c);
    if (resolved) return resolved;
  }
  return null;
}

async function publishPlayReviewReply({ packageName, reviewId, replyText, keyFilePath = null, httpClient = axios } = {}) {
  if (!packageName || !reviewId || !replyText || !String(replyText).trim()) {
    throw new Error('packageName, reviewId, and replyText are required.');
  }
  const trimmedReply = String(replyText).trim().slice(0, 350);
  const resolvedKey = findPlayKeyFile(packageName, keyFilePath);
  if (!resolvedKey) {
    throw new Error('Google Play service account keyFile not found in config.');
  }

  const auth = new GoogleAuth({
    keyFile: resolvedKey,
    scopes: ['https://www.googleapis.com/auth/androidpublisher']
  });
  const client = await auth.getClient();
  const tokenResponse = await client.getAccessToken();
  const accessToken = typeof tokenResponse === 'string' ? tokenResponse : tokenResponse?.token;
  if (!accessToken) {
    throw new Error('Failed to acquire Google Play OAuth access token.');
  }

  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/reviews/${encodeURIComponent(reviewId)}:reply`;
  const resp = await httpClient.post(
    url,
    { replyText: trimmedReply },
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      timeout: 10000
    }
  );

  if (db) {
    db.prepare(`
      UPDATE aso_review SET reply_draft = ?, replied = 1
      WHERE id = ? AND store = 'play'
    `).run(trimmedReply, String(reviewId));
  }

  return {
    published: true,
    packageName,
    reviewId: String(reviewId),
    replyText: trimmedReply,
    result: resp.data?.result || null
  };
}

module.exports = {
  checkAndAlertReviews,
  getRecentAlerts,
  generateReviewReplyDraft,
  publishPlayReviewReply
};
