const { Router } = require('express');
const storage = require('../services/storage');

const router = Router();

router.get('/retention', (req, res) => {
  const data = storage.loadLatestRetention();
  if (!data) {
    return res.status(404).json({
      message: '暂无留存数据，请先通过 POST /api/scrape 触发抓取',
    });
  }
  res.json(data);
});

router.get('/retention/history', (req, res) => {
  const snapshots = storage.listRetentionHistory();
  res.json({ snapshots });
});

router.get('/retention/history/:id', (req, res) => {
  const data = storage.loadRetentionSnapshot(req.params.id);
  if (!data) {
    return res.status(404).json({ message: 'Snapshot not found' });
  }
  res.json(data);
});

module.exports = router;
