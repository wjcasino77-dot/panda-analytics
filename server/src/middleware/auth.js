const { verifyToken } = require('../services/auth');

const WHITELIST = [
  { method: 'POST', path: '/login' },
  { method: 'GET', path: '/' },
];
const WHITELIST_PREFIX = ['/images'];

function authMiddleware(req, res, next) {
  const matched = WHITELIST.some(
    rule => rule.method === req.method && rule.path === req.path
  );
  if (matched) return next();
  // 白名单前缀：不强制要求登录，但如果带 token 也解析
  if (WHITELIST_PREFIX.some(p => req.path.startsWith(p))) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try { req.user = verifyToken(authHeader.slice(7)); } catch {}
    }
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: '未登录，请先登录' });
  }
  try {
    const token = authHeader.slice(7);
    const decoded = verifyToken(token);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, error: '登录已过期，请重新登录' });
  }
}

module.exports = authMiddleware;
