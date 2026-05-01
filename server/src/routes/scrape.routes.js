const { Router } = require('express');
const scraper = require('../services/scraper');
const storage = require('../services/storage');

const router = Router();

router.post('/', async (req, res, next) => {
  try {
    const { headless } = req.body;
    const data = await scraper.scrape(headless);
    storage.saveRetentionData(data);

    res.json({
      message: 'Scrape completed successfully',
      timestamp: data.metadata?.fetchedAt,
      cohortCount: data.cohorts?.length || 0,
      source: data.source,
    });
  } catch (err) {
    if (err.statusCode === 409) {
      return res.status(409).json({ error: 'Conflict', message: err.message });
    }
    next(err);
  }
});

router.get('/status', (req, res) => {
  const scrapeStatus = scraper.getStatus();
  const persisted = storage.loadScrapeStatus();
  res.json({
    ...scrapeStatus,
    ...(persisted || {}),
  });
});

module.exports = router;
