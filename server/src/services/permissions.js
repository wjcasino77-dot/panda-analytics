const PERMISSION_GROUPS = [
  {
    key: 'activity',
    label: '活动管理',
    permissions: [
      { key: 'activity:view', label: '查看活动' },
      { key: 'activity:create', label: '创建活动' },
      { key: 'activity:edit', label: '编辑活动' },
      { key: 'activity:delete', label: '删除活动' },
      { key: 'activity:reorder', label: '排序活动' },
    ],
  },
  {
    key: 'group',
    label: '文案组管理',
    permissions: [
      { key: 'group:view', label: '查看分组' },
      { key: 'group:create', label: '添加分组' },
      { key: 'group:edit', label: '编辑分组文案' },
      { key: 'group:delete', label: '删除分组' },
      { key: 'group:reorder', label: '排序分组' },
    ],
  },
  {
    key: 'image',
    label: '图片管理',
    permissions: [
      { key: 'image:view', label: '查看图片' },
      { key: 'image:upload', label: '上传图片' },
      { key: 'image:ai-generate', label: 'AI 生成图片' },
    ],
  },
  {
    key: 'poster',
    label: '海报预览',
    permissions: [
      { key: 'poster:preview', label: '预览海报 HTML' },
      { key: 'poster:generate-image', label: '生成海报图片' },
    ],
  },
  {
    key: 'push',
    label: '推送管理',
    permissions: [
      { key: 'push:execute', label: '执行推送' },
      { key: 'push:view-status', label: '查看推送状态' },
    ],
  },
  {
    key: 'schedule',
    label: '定时推送',
    permissions: [
      { key: 'schedule:view', label: '查看定时配置' },
      { key: 'schedule:edit', label: '编辑定时配置' },
    ],
  },
  {
    key: 'ai',
    label: 'AI 文案生成',
    permissions: [
      { key: 'ai:generate-copy', label: 'AI 生成文案' },
      { key: 'ai:configure', label: '配置 AI 参数' },
    ],
  },
  {
    key: 'channel',
    label: '频道管理',
    permissions: [
      { key: 'channel:view', label: '查看频道' },
      { key: 'channel:create', label: '添加频道' },
      { key: 'channel:edit', label: '编辑频道' },
      { key: 'channel:delete', label: '删除频道' },
      { key: 'channel:test', label: '测试频道' },
    ],
  },
  {
    key: 'link',
    label: '链接池',
    permissions: [
      { key: 'link:view', label: '查看链接' },
      { key: 'link:create', label: '添加链接' },
      { key: 'link:delete', label: '删除链接' },
    ],
  },
  {
    key: 'type',
    label: '活动类型',
    permissions: [
      { key: 'type:view', label: '查看类型' },
      { key: 'type:create', label: '添加类型' },
      { key: 'type:edit', label: '编辑类型' },
      { key: 'type:delete', label: '删除类型' },
    ],
  },
  {
    key: 'user',
    label: '用户管理',
    permissions: [
      { key: 'user:view', label: '查看用户' },
      { key: 'user:create', label: '创建用户' },
      { key: 'user:edit', label: '编辑用户' },
      { key: 'user:delete', label: '删除用户' },
    ],
  },
  {
    key: 'site',
    label: '站点管理',
    permissions: [
      { key: 'site:view', label: '查看站点' },
      { key: 'site:create', label: '添加站点' },
      { key: 'site:edit', label: '编辑站点' },
      { key: 'site:delete', label: '删除站点' },
    ],
  },
  {
    key: 'bot-token',
    label: '机器人 Token',
    permissions: [
      { key: 'bot-token:edit', label: '管理 Bot Token' },
    ],
  },
  {
    key: 'platform',
    label: '平台视图',
    permissions: [
      { key: 'platform:view', label: '查看平台列表' },
    ],
  },
];

function getAllPermissionKeys() {
  const keys = [];
  for (const g of PERMISSION_GROUPS) {
    for (const p of g.permissions) {
      keys.push(p.key);
    }
  }
  return keys;
}

function getDefaultPermissions() {
  // 默认权限 = 当前 admin 角色的能力范围
  return [
    'activity:view', 'activity:create', 'activity:edit', 'activity:delete', 'activity:reorder',
    'group:view', 'group:create', 'group:edit', 'group:delete', 'group:reorder',
    'image:view', 'image:upload', 'image:ai-generate',
    'poster:preview', 'poster:generate-image',
    'push:execute', 'push:view-status',
    'schedule:view', 'schedule:edit',
    'ai:generate-copy', 'ai:configure',
    'channel:view', 'channel:create', 'channel:edit', 'channel:delete', 'channel:test',
    'link:view', 'link:create', 'link:delete',
    'type:view',
    'platform:view',
  ];
}

function hasPermission(user, key) {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (!user.permissions || !Array.isArray(user.permissions) || user.permissions.length === 0) {
    return getDefaultPermissions().includes(key);
  }
  return user.permissions.includes(key);
}

function resolvePermissions(user) {
  if (!user) return [];
  if (user.role === 'super_admin') return getAllPermissionKeys();
  if (!user.permissions || !Array.isArray(user.permissions) || user.permissions.length === 0) {
    return getDefaultPermissions();
  }
  return user.permissions;
}

function getPermissionMap() {
  return PERMISSION_GROUPS;
}

module.exports = {
  getPermissionMap,
  hasPermission,
  resolvePermissions,
  getDefaultPermissions,
  getAllPermissionKeys,
};
