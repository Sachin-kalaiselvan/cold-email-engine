const express = require('express');
const router = express.Router();
const Campaign = require('../models/Campaign');
const Email = require('../models/Email');
const { authenticateToken } = require('../middleware/auth');

const { emailMetrics, eventStatus, sentRecord } = require('../lib/emailMetrics');

router.get('/summary', authenticateToken, async (req, res) => {
  try {
    const campaigns = await Campaign.find({ userId: req.userId });
    const emails = await Email.find({ userId: req.userId });

    const metrics = emailMetrics(emails);
    const summary = {
      totalCampaigns: campaigns.length,
      activeCampaigns: campaigns.filter(c => c.status === 'active').length,
      totalEmailsSent: metrics.sent,
      totalDelivered: metrics.delivered,
      totalBounces: metrics.bounced,
      totalFailed: metrics.failed,
      totalPending: metrics.pending,
      totalOpens: metrics.opened,
      totalClicks: metrics.clicked,
      totalReplies: metrics.replied,
      overallOpenRate: metrics.openRate,
      overallClickRate: metrics.clickRate,
      overallReplyRate: metrics.replyRate
    };

    res.json(summary);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/campaigns', authenticateToken, async (req, res) => {
  try {
    const campaigns = await Campaign.find({ userId: req.userId }).sort({ createdAt: -1 });

    const performanceData = await Promise.all(
      campaigns.map(async (campaign) => {
        const emails = await Email.find({ userId: req.userId, campaignId: campaign._id });
        return {
          _id: campaign._id,
          name: campaign.name,
          description: campaign.description,
          brand: campaign.brand,
          status: campaign.status,
          totalEmails: emails.length,
          ...emailMetrics(emails),
          createdAt: campaign.createdAt
        };
      })
    );

    res.json(performanceData);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/timeline/:campaignId', authenticateToken, async (req, res) => {
  try {
    const emails = await Email.find({ userId: req.userId, campaignId: req.params.campaignId }).sort({ sentAt: 1 });

    const timeline = emails.map(email => ({
      _id: email._id,
      recipientEmail: email.recipientEmail,
      sentAt: email.sentAt,
      openedAt: email.openedAt,
      clickedAt: email.clickedAt,
      repliedAt: email.repliedAt,
      status: eventStatus(email)
    }));

    res.json(timeline);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/replies', authenticateToken, async (req, res) => {
  try {
    const replies = await Email.find({ 
      userId: req.userId,
      replied: true 
    }).sort({ repliedAt: -1 });

    const replyData = replies.filter(sentRecord).map(email => ({
      _id: email._id,
      campaignId: email.campaignId,
      recipientEmail: email.recipientEmail,
      recipientName: email.recipientName,
      repliedAt: email.repliedAt,
      replyFrom: email.replyFrom,
      replySubject: email.replySubject,
      replyBody: email.replyBody,
      status: 'new'
    }));

    res.json(replyData);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
