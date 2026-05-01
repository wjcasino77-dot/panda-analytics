const { Router } = require('express');
const scrapeRoutes = require('./scrape.routes');
const dataRoutes = require('./data.routes');
const pushRoutes = require('./push.routes');

const router = Router();

router.use('/scrape', scrapeRoutes);
router.use('/data', dataRoutes);
router.use('/push', pushRoutes);

router.get('/status', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
  });
});

module.exports = router;
