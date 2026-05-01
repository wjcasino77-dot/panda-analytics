const { hasPermission, getDefaultPermissions } = require('../services/permissions');

function requirePermission(permissionKey) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, error: '未登录' });
    }
    if (req.user.role === 'super_admin') {
      return next();
    }
    // 兼容旧 JWT（没有 permissions 字段）
    const perms = req.user.permissions;
    if (!perms || !Array.isArray(perms) || perms.length === 0) {
      if (getDefaultPermissions().includes(permissionKey)) {
        return next();
      }
      return res.status(403).json({ success: false, error: '无权限' });
    }
    if (perms.includes(permissionKey)) {
      return next();
    }
    return res.status(403).json({ success: false, error: '无权限' });
  };
}

module.exports = { requirePermission };
