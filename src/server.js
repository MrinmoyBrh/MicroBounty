require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const Submission = require('./models/Submission');
const { submissionQueue, connection: queueConnection } = require('./queues/submissionQueue');
const {
  slidingWindowRateLimiter,
  webhookIdempotency,
  redis: rateLimitRedis
} = require('./middleware/rateLimiter');

const SUPPORTED_LANGUAGES = ['javascript'];
const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Health Check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', timestamp: new Date() });
});

// Enqueue Code Submission
app.post('/api/submissions', slidingWindowRateLimiter, async (req, res) => {
  try {
    const { language, code, testScript } = req.body || {};

    if (!code || !testScript) {
      return res.status(400).json({ error: 'Code and testScript are required.' });
    }

    const selectedLanguage = language || 'javascript';
    if (!SUPPORTED_LANGUAGES.includes(selectedLanguage)) {
      return res.status(400).json({
        error: `Unsupported language '${selectedLanguage}'. Supported: ${SUPPORTED_LANGUAGES.join(', ')}`
      });
    }

    const submission = await Submission.create({
      language: selectedLanguage,
      code,
      testScript,
      status: 'PENDING'
    });

    const job = await submissionQueue.add('execute-submission', {
      submissionId: submission._id.toString(),
      language: submission.language,
      code: submission.code,
      testScript: submission.testScript
    });

    return res.status(202).json({
      message: 'Submission enqueued successfully.',
      submissionId: submission._id,
      jobId: job.id
    });
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(400).json({ error: error.message });
    }
    return res.status(500).json({ error: error.message });
  }
});

// GitHub Webhook Endpoint (idempotent via x-github-delivery header)
app.post('/api/webhooks/github', webhookIdempotency, (req, res) => {
  const event = req.headers['x-github-event'] || 'unknown';
  const deliveryId = req.headers['x-github-delivery'] || null;

  return res.status(200).json({
    status: 'Accepted',
    event,
    deliveryId
  });
});

// List Recent Submissions
app.get('/api/submissions', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
    const submissions = await Submission.find()
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('language code testScript status outputLogs executionTimeMs createdAt updatedAt');
    return res.status(200).json(submissions);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

// Check Submission Result
app.get('/api/submissions/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid submission ID format.' });
    }

    const submission = await Submission.findById(req.params.id);
    if (!submission) return res.status(404).json({ error: 'Submission not found' });
    return res.status(200).json(submission);
  } catch (error) {
    if (error.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid submission ID format.' });
    }
    return res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();
  const server = app.listen(PORT, () => {
    console.log(`[Server] API Gateway running on port ${PORT}`);
  });

  const shutdown = async (signal) => {
    console.log(`[Server] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await submissionQueue.close().catch(() => { });
      await queueConnection.quit().catch(() => { });
      await rateLimitRedis.quit().catch(() => { });
      await mongoose.connection.close().catch(() => { });
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

startServer();
