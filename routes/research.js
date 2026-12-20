const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');

// Echoing a request would make user input appear independently verified.
// Keep all existing paths explicit until there is a source-backed provider.
for (const path of ['/company', '/person', '/milestones', '/bulk']) {
  router.post(path, authenticateToken, (req, res) => {
    res.status(501).json({
      success: false,
      verified: false,
      code: 'RESEARCH_UNAVAILABLE',
      error: 'No research provider is connected. Verify each claim against its source before outreach.'
    });
  });
}

module.exports = router;
