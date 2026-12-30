const crypto = require('crypto');
const IORedis = require('ioredis');

const redis = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false
});

redis.on('error', (err) => {
  console.error(`[RateLimiter Redis Error] ${err.message}`);
});

// Sliding window counter: max 10 requests per minute per user/IP
async function slidingWindowRateLimiter(req, res, next) {
  const identifier = req.user ? req.user.id : req.ip;
  const key = `ratelimit:${identifier}`;
  const now = Date.now();
  const windowMs = 60 * 1000;
  const member = `${now}-${crypto.randomUUID()}`;

  try {
    const multi = redis.multi();
    multi.zremrangebyscore(key, 0, now - windowMs);
    multi.zadd(key, now, member);
    multi.zcard(key);
    multi.expire(key, 60);

    const results = await multi.exec();
    if (!results || !results[2] || results[2][0]) {
      return next(); // Fail open if Redis returns an error
    }

    const requestCount = results[2][1];
    if (requestCount > 10) {
      return res.status(429).json({
        error: 'Too Many Requests',
        message: 'Submission limit reached. Please wait before submitting again.'
      });
    }

    return next();
  } catch (err) {
    return next(); // Fallback on Redis glitch to avoid breaking availability
  }
}

// Prevents duplicate processing of GitHub webhooks
async function webhookIdempotency(req, res, next) {
  const deliveryId = req.headers['x-github-delivery'];
  if (!deliveryId) return next();

  try {
    const acquired = await redis.set(`webhook:${deliveryId}`, 'PROCESSED', 'NX', 'EX', 600);
    if (!acquired) {
      return res.status(200).json({ status: 'Ignored duplicate webhook delivery' });
    }
    return next();
  } catch (err) {
    console.error(`[Webhook Idempotency Error] ${err.message}`);
    return next();
  }
}

module.exports = { slidingWindowRateLimiter, webhookIdempotency, redis };
