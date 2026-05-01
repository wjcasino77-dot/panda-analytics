const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const config = require('../config');

const DATA_FILE = path.join(config.storage.dir, 'push-admin.json');
const JWT_SECRET = process.env.JWT_SECRET || 'panda_default_secret';
const JWT_EXPIRY = '24h';

function load() {
  if (!fs.existsSync(DATA_FILE)) return { users: [], sites: [] };
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
  } catch { return { users: [], sites: [] }; }
}

function save(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function generateToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role || 'admin',
      platform: user.platform || '',
      permissions: user.permissions || [],
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRY }
  );
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

async function ensureAdminUser() {
  const data = load();
  if (!data.users) data.users = [];
  if (data.users.length === 0) {
    const hash = await hashPassword('admin123');
    data.users.push({
      id: 'u1',
      username: 'admin',
      passwordHash: hash,
      role: 'super_admin',
      platform: '',
      platforms: [],
      createdAt: new Date().toISOString(),
    });
    save(data);
    console.log('[Auth] 已创建默认超级管理员: admin / admin123');
  }
}

async function authenticate(username, password) {
  const data = load();
  const user = data.users.find(u => u.username === username);
  if (!user) return null;
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) return null;
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    platform: user.platform || '',
    platforms: user.platforms || [],
    permissions: user.permissions || [],
  };
}

function changePassword(userId, newPassword) {
  const data = load();
  const user = data.users.find(u => u.id === userId);
  if (!user) return false;
  bcrypt.hash(newPassword, 10).then(hash => {
    user.passwordHash = hash;
    save(data);
  });
  return true;
}

// ===== 用户管理 =====

function getUsers() {
  const data = load();
  return (data.users || []).map(u => ({
    id: u.id,
    username: u.username,
    role: u.role,
    platform: u.platform || '',
    platforms: u.platforms || [],
    createdAt: u.createdAt,
    permissions: u.permissions || [],
  }));
}

async function createUser({ username, password, role, platform, platforms, permissions }) {
  const data = load();
  if (!data.users) data.users = [];
  if (data.users.find(u => u.username === username)) {
    throw new Error('用户名已存在');
  }
  const hash = await hashPassword(password);
  const user = {
    id: 'u' + Date.now().toString(36),
    username,
    passwordHash: hash,
    role: role || 'admin',
    platform: platform || '',
    platforms: platforms || [],
    permissions: permissions || [],
    createdAt: new Date().toISOString(),
  };
  data.users.push(user);
  save(data);
  return user;
}

function deleteUser(userId) {
  const data = load();
  const idx = (data.users || []).findIndex(u => u.id === userId);
  if (idx === -1) return false;
  data.users.splice(idx, 1);
  save(data);
  return true;
}

async function updateUser(userId, { username, password, role, platforms, platform, permissions }) {
  const data = load();
  const user = data.users.find(u => u.id === userId);
  if (!user) return false;
  if (username !== undefined) user.username = username;
  if (role !== undefined) user.role = role;
  if (platforms !== undefined) user.platforms = platforms;
  if (platform !== undefined) user.platform = platform;
  if (permissions !== undefined) user.permissions = permissions;
  if (password) {
    user.passwordHash = await hashPassword(password);
  }
  save(data);
  return true;
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateToken,
  verifyToken,
  ensureAdminUser,
  authenticate,
  changePassword,
  getUsers,
  createUser,
  deleteUser,
  updateUser,
};
