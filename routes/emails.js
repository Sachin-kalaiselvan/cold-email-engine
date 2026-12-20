const express = require('express');
const router = express.Router();
const Email = require('../models/Email');
const { authenticateToken } = require('../middleware/auth');

const { emailMetrics, sentRecord } = require('../lib/emailMetrics');

router.post('/test', authenticateToken, (req, res) => {
  res.status(409).json({
    success: false,
    sent: false,
    code: 'DELIVERY_DISABLED',
    error: 'No test message sent. Sending is disabled.'
  });
});

router.get('/campaign/:campaignId', authenticateToken, async (req, res) => {
  try {
    const emails = await Email.find({
      userId: req.userId,
      campaignId: req.params.campaignId
    }).sort({ sentAt: -1 });

    res.json(emails);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const email = await Email.findOne({ _id: req.params.id, userId: req.userId });
    if (!email) {
      return res.status(404).json({ error: 'Email not found' });
    }

    res.json(email);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/track/open/:id', async (req, res) => {
  try {
    const email = await Email.findById(req.params.id);
    if (email && sentRecord(email) && !email.opened) {
      email.opened = true;
      email.openedAt = new Date();
      await email.save();
    }

    res.setHeader('Content-Type', 'image/gif');
    res.send(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
  } catch (error) {
    res.status(500).send('Error');
  }
});

// Manual reply logging only. Provider webhooks require separate verification.
router.post('/:id/reply', authenticateToken, async (req, res) => {
  try {
    const { senderEmail, subject, body } = req.body;

    const email = await Email.findOne({ _id: req.params.id, userId: req.userId });
    if (!email) return res.status(404).json({ error: 'Email not found' });
    if (!sentRecord(email)) return res.status(409).json({ error: 'No recorded send' });
    if (typeof senderEmail !== 'string' || !senderEmail.trim() ||
        typeof body !== 'string' || !body.trim()) {
      return res.status(400).json({ error: 'A sender and reply text are required' });
    }

    email.replied = true;
    email.repliedAt = new Date();
    email.replyFrom = senderEmail;
    email.replySubject = subject;
    email.replyBody = body;
    await email.save();
    res.json({ message: 'Reply logged manually', humanVerified: false });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/analytics/:campaignId', authenticateToken, async (req, res) => {
  try {
    const emails = await Email.find({ userId: req.userId, campaignId: req.params.campaignId });
    res.json(emailMetrics(emails));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
