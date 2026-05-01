const { chromium } = require('playwright');
const path = require('path');
const config = require('../config');
const storage = require('./storage');
const tg = require('./telegramBot');
const { doLogin, checkLoggedIn } = require('./scraper');

const STATUS = {
  isPushing: false,
  lastPushAt: null,
  lastPushSuccess: null,
  lastPushError: null,
  lastActivityCount: 0,
};

function formatCondition(cond) {
  if (!cond) return '';
  const trimmed = String(cond).trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    const cleaned = trimmed.replace(/<[^>]+>/g, '').trim();
    return cleaned.length > 150 ? cleaned.slice(0, 150) + '...' : cleaned;
  }
  try {
    const p = typeof cond === 'string' ? JSON.parse(cond) : cond;
    const parts = [];
    if (p.joinType === 'NEW_REGISTER') parts.push('Novos jogadores');
    if (p.signInType === 'CUMULATIVE') parts.push('Acumulativo');
    if (p.signInCycleDay) parts.push(`${p.signInCycleDay} dias`);
    if (p.rewardConfig?.rewardType === 'TIERED_REWARDS' && p.rewardConfig?.configList?.config) {
      const n = p.rewardConfig.configList.config.length;
      parts.push(`${n} níveis de recompensa`);
    }
    if (p.validUsers) {
      const v = p.validUsers;
      if (v.recharge?.status === 'ON') parts.push(`Depósito min: R$${v.recharge.amount}`);
      if (v.bet?.status === 'ON') parts.push(`Aposta min: R$${v.bet.amount}`);
      if (v.firstRechargeAmount?.status === 'ON') parts.push(`1º depósito: R$${v.firstRechargeAmount.amount}`);
    }
    if (p.playerRange === 'CUSTOM') parts.push('Canal específico');
    if (p.receiveTime === 'NEXT_DAY') parts.push('Recebe no dia seguinte');
    if (p.rechargeSuccessPopup === 'ON') parts.push('Popup de recarga');
    if (p.rewardAudit === 'ON' && p.rewardAuditMultiple) parts.push(`Rollover ${p.rewardAuditMultiple}x`);
    if (p.ipLimit) parts.push(`Limite IP: ${p.ipLimit}`);
    if (p.cycleType === 'ONCE') parts.push('Único');
    if (p.cycleType === 'DAILY') parts.push('Diário');
    if (p.cycleType === 'WEEKLY') parts.push('Semanal');
    if (parts.length > 0) return parts.join(' • ');
    const chineseFields = [];
    for (const key of ['name', 'description', 'remark', 'title', 'content', 'msgContent', 'previewText']) {
      if (p[key] && /[一-龥]/.test(p[key])) chineseFields.push(p[key].replace(/<[^>]+>/g, '').trim());
    }
    if (chineseFields.length > 0) {
      // 从中文文本提取可能的数值信息（如金额），不要中文本身
      const nums = chineseFields.join(' ').match(/\d+[kK万wW]?/g);
      if (nums) return 'Recompensas de ate ' + nums.slice(0, 2).join(' + ');
      return '';
    }
    return '';
  } catch {
    const cleaned = String(cond).replace(/<[^>]+>/g, '').replace(/[一-龥]/g, '').trim();
    return cleaned.length > 150 ? cleaned.slice(0, 150) + '...' : cleaned;
  }
}

function formatDateBR(dateStr) {
  if (!dateStr) return '';
  try { return new Date(dateStr).toLocaleDateString('pt-BR'); } catch { return dateStr; }
}

function generateCopy(activity) {
  const type = activity.type || '';
  const name = activity.name || '';

  const themes = {
    SignIn: {
      headline: '📅 CHECK-IN DIÁRIO',
      benefits: ['Bônus liberado diariamente', 'Quanto mais você joga, mais você recebe'],
      features: ['💰 Recompensas crescentes', '🎁 Surpresas escondidas'],
      cta: '✅ Não perca o check-in de hoje',
    },
    SignInVolume: {
      headline: '📅 BÔNUS DE CHECK-IN',
      benefits: ['Ganhe bônus a cada check-in', 'Quanto mais dias, maior o prêmio'],
      features: ['💰 Recompensas diárias', '🎁 Bônus acumulativo'],
      cta: '✅ Faça seu check-in agora',
    },
    RedPacket: {
      headline: '🧧 CHUVA DE SORTE 🧧',
      benefits: ['Abra seu envelope vermelho', 'Prêmios esperando por você'],
      features: ['🧧 Envelopes com bônus', '💰 Recompensas instantâneas'],
      cta: '🧧 Abra seu envelope agora',
    },
    Agency: {
      headline: '👥 CONVIDE AMIGOS',
      benefits: ['Convide amigos e ganhe bônus', 'Quanto mais amigos, mais prêmios'],
      features: ['💰 Bônus por indicação', '👑 Comissão vitalícia'],
      cta: '🤝 Convide agora',
    },
    ReferralRewardsNew: {
      headline: '💰 COMPARTILHE E GANHE',
      benefits: ['Compartilhe com amigos', 'Ganhe recompensas por indicação'],
      features: ['💰 Bônus exclusivo', '👥 Indicação ilimitada'],
      cta: '💰 Compartilhe agora',
    },
    Assistance: {
      headline: '🛡️ BÔNUS DE RESGATE',
      benefits: ['Receba ajuda quando precisar', 'Resgate garantido todos os dias'],
      features: ['🎯 Resgate automático', '💰 Sem limite mínimo'],
      cta: '🛡️ Resgate agora',
    },
    AssistanceCash: {
      headline: '💰 RESGATE GRÁTIS',
      benefits: ['Ganhe dinheiro grátis', 'Sem depósito necessário'],
      features: ['💰 Bônus imediato', '✅ Aproveite agora'],
      cta: '💰 Pegue seu bônus',
    },
    Rebate: {
      headline: '💰 CASHBACK',
      benefits: ['Ganhe parte de volta', 'Quanto mais joga, mais recebe'],
      features: ['💵 Cashback automático', '🔥 Sem limite máximo'],
      cta: '💰 Ative seu cashback',
    },
    ValidBet: {
      headline: '🎯 APOSTA VÁLIDA',
      benefits: ['Apostas válidas contam bônus', 'Acumule prêmios a cada aposta'],
      features: ['🔥 Bônus por aposta', '⚡ Acumulável'],
      cta: '🎯 Aposte agora',
    },
    MemberReward: {
      headline: '👑 RECOMPENSA VIP',
      benefits: ['Benefícios exclusivos para membros', 'Prêmios especiais esperam por você'],
      features: ['🎖️ Bônus VIP', '💎 Presentes exclusivos'],
      cta: '👑 Ative seu bônus VIP',
    },
    FirstRechargeRebate: {
      headline: '💎 PRIMEIRO DEPÓSITO',
      benefits: ['Bônus especial no primeiro depósito', 'Aproveite esta oferta única'],
      features: ['🔥 Bônus de depósito', '💰 Valor extra garantido'],
      cta: '💎 Deposite agora',
    },
    LuckyWheel: {
      headline: '🎡 RODA DA SORTE',
      benefits: ['Gire a roda e ganhe', 'Sorteios todos os dias'],
      features: ['🍀 Prêmios incríveis', '🎰 Tente a sorte'],
      cta: '🎡 Girar agora',
    },
    Custom: {
      headline: '🎯 PROMOÇÃO ESPECIAL',
      benefits: ['Oferta especial ativada', 'Não fique de fora'],
      features: ['🎁 Benefícios exclusivos', '💰 Recompensas especiais'],
      cta: '📢 Participe agora',
    },
  };

  const t = themes[type] || {
    headline: '🎯 PROMOÇÃO',
    benefits: ['Oferta especial ativada', 'Não fique de fora'],
    features: ['🎁 Benefícios exclusivos', '💰 Recompensas especiais'],
    cta: '📢 Participe agora',
  };

  const hasChinese = /[一-龥]/.test(name);
  const titleLine = `🎯 <b>${escapeHtml(name)}</b>`;
  let copy = `${titleLine}\n\n`;

  // 从 condition 提取有实际意义的规则信息
  const condText = formatCondition(activity.condition || activity.previewText || activity.description || '');
  if (condText) {
    copy += `📋 ${condText}\n\n`;
  }

  const reward = extractMaxReward(activity);
  if (reward.amount > 0) {
    copy += `💰 <b>${reward.display}</b> ${reward.label}\n\n`;
  }

  if (activity.startTime) {
    copy += `📅 ${formatDateBR(activity.startTime)}${activity.endTime ? ` ~ ${formatDateBR(activity.endTime)}` : ''}\n\n`;
  }
  copy += `🔗 <a href="https://luxa8.net?ch=93800">Acesse aqui</a>`;
  return copy;
}

// ===== 主题配置 =====
function getTheme(activity) {
  const type = activity.type || '';
  const themes = {
    SignIn: {
      badge: 'CHECK-IN DIARIO',
      colors: ['#0f172a', '#1e3a5f', '#2563eb', '#1d4ed8'],
      character: '🧍',
      deco: ['📅', '⭐', '✅', '📆', '🎯', '✨'],
    },
    SignInVolume: {
      badge: 'BONUS DE CHECK-IN',
      colors: ['#0f172a', '#1e3a5f', '#2563eb', '#1d4ed8'],
      character: '🧍',
      deco: ['📅', '⭐', '✅', '📆', '🎯', '✨'],
    },
    RedPacket: {
      badge: 'CHUVA DE SORTE',
      colors: ['#1a0000', '#5c0e0e', '#dc2626', '#991b1b'],
      character: '🧧',
      deco: ['🧧', '🎉', '💰', '✨', '🎊', '🧧'],
    },
    Agency: {
      badge: 'CONVIDE AMIGOS',
      colors: ['#1a002e', '#3b0f5c', '#7c3aed', '#5b21b6'],
      character: '🤝',
      deco: ['👥', '💰', '🤝', '👋', '⭐', '💎'],
    },
    ReferralRewardsNew: {
      badge: 'COMPARTILHE E GANHE',
      colors: ['#1a002e', '#3b0f5c', '#7c3aed', '#5b21b6'],
      character: '👥',
      deco: ['👥', '💰', '🤝', '👋', '⭐', '💎'],
    },
    Assistance: {
      badge: 'BONUS DE RESGATE',
      colors: ['#001a12', '#064e3b', '#059669', '#047857'],
      character: '🦸',
      deco: ['🛡️', '💪', '🎯', '💰', '✅', '⭐'],
    },
    AssistanceCash: {
      badge: 'RESGATE GRATIS',
      colors: ['#001a12', '#064e3b', '#059669', '#047857'],
      character: '🦸',
      deco: ['💰', '🎯', '🛡️', '💪', '✅', '⭐'],
    },
    Rebate: {
      badge: 'CASHBACK',
      colors: ['#1a0f00', '#451a03', '#d97706', '#92400e'],
      character: '💵',
      deco: ['💰', '🪙', '💵', '💎', '⚡', '🔥'],
    },
    ValidBet: {
      badge: 'APOSTA VALIDA',
      colors: ['#1a0600', '#431407', '#ea580c', '#9a3412'],
      character: '🎯',
      deco: ['🎯', '🔥', '⚡', '💪', '⭐', '🏆'],
    },
    MemberReward: {
      badge: 'RECOMPENSA VIP',
      colors: ['#0f001a', '#2e1065', '#7c3aed', '#6d28d9'],
      character: '👑',
      deco: ['👑', '🎖️', '⭐', '💎', '✨', '🏆'],
    },
    FirstRechargeRebate: {
      badge: 'PRIMEIRO DEPOSITO',
      colors: ['#1a0000', '#5c0e0e', '#dc2626', '#991b1b'],
      character: '💎',
      deco: ['💎', '🔥', '💳', '💰', '⭐', '✨'],
    },
    LuckyWheel: {
      badge: 'RODA DA SORTE',
      colors: ['#0f001a', '#2e1065', '#9333ea', '#7e22ce'],
      character: '🎡',
      deco: ['🎡', '🍀', '🎰', '⭐', '🎁', '✨'],
    },
    Custom: {
      badge: 'PROMOCAO',
      colors: ['#1a0000', '#1a0000', '#dc2626', '#991b1b'],
      character: '🎁',
      deco: ['🎯', '⭐', '🎁', '💰', '✨', '🔥'],
    },
  };

  return themes[type] || {
    badge: 'PROMOCAO',
    colors: ['#0f001a', '#1a0000', '#dc2626', '#991b1b'],
    character: '🐯',
    deco: ['🐯', '💰', '🪙', '💎', '🎯', '⭐'],
  };
}

function extractMaxReward(activity) {
  try {
    const c = typeof activity.condition === 'string' ? JSON.parse(activity.condition) : (activity.condition || {});
    const type = activity.type || '';
    let maxVal = 0;
    let label = '';

    if (type === 'SignIn' && c.rewardConfig?.configList?.config) {
      const amounts = c.rewardConfig.configList.config.map(r => r.amountMax || 0);
      maxVal = Math.max(...amounts);
      label = 'MAXIMO';
    } else if (type === 'RedPacket' && c.setting?.rewardConfig) {
      const maxes = c.setting.rewardConfig.map(r => r.max || 0);
      maxVal = Math.max(...maxes);
      label = 'POR RODADA';
    } else if (type === 'ValidBet' && c.rewardLevels) {
      const maxes = c.rewardLevels.map(r => r.rewardAmount || 0);
      maxVal = Math.max(...maxes);
      label = 'PREMIO';
    } else if ((type === 'Assistance' || type === 'AssistanceCash') && c.rewardLevels) {
      const maxes = c.rewardLevels.map(r => r.rewardAmount || 0);
      maxVal = Math.max(...maxes);
      label = 'RESGATE';
    } else if (type === 'MemberReward' && c.setting?.rewardConfig) {
      const maxes = c.setting.rewardConfig.map(r => r.max || 0);
      maxVal = Math.max(...maxes);
      label = 'VIP';
    } else if (type === 'FirstRechargeRebate' && c.popUpRemark) {
      const match = c.popUpRemark.match(/(\d+)/);
      if (match) maxVal = parseInt(match[1]);
      label = 'BONUS';
    } else if (type === 'Rebate' && c.validBetRebate) {
      const ratios = c.validBetRebate.flatMap(r =>
        r.platformByGameTypeGroupList?.flatMap(g =>
          g.platformRebateList?.map(p => p.rebateRatio || 0) || []
        ) || []
      );
      maxVal = Math.max(...ratios);
      label = 'CASHBACK';
    } else if (type === 'ReferralRewardsNew' && c.poolConfig) {
      maxVal = c.poolConfig.inviteRegisterAmount || c.poolConfig.directRechargeRate || 0;
      label = 'INDICACAO';
    } else if (type === 'LuckyWheel' && c.awardList) {
      const amounts = c.awardList.map(a => a.amount || 0);
      maxVal = Math.max(...amounts);
      label = 'PREMIO';
    } else if (type === 'AssistanceCash' && c.awardList) {
      const amounts = c.awardList.map(a => a.amount || 0);
      maxVal = Math.max(...amounts);
      label = 'GRATIS';
    }

    if (maxVal === 0) {
      for (const key of ['maxAmount', 'displayMaxAmount', 'amount', 'max', 'rewardAmount']) {
        if (c[key]) { maxVal = typeof c[key] === 'number' ? c[key] : parseInt(c[key]); if (maxVal) break; }
        if (c.setting?.[key]) { maxVal = c.setting[key]; if (maxVal) break; }
      }
      label = label || 'BONUS';
    }

    let display = '';
    if (maxVal >= 1000000) display = `R$ ${(maxVal / 1000000).toFixed(1)}M`;
    else if (maxVal >= 1000) display = `R$ ${(maxVal / 1000).toFixed(0)}K`;
    else display = `R$ ${maxVal}`;

    return { amount: maxVal, display, label };
  } catch {
    return { amount: 0, display: '', label: '' };
  }
}

// ===== 海报生成（华丽版） =====
function buildPosterHtml(activity) {
  // 使用 formatCondition 处理条件文本，避免 JSON 乱码
  const condText = formatCondition(activity.condition || activity.previewText || activity.description || '');
  const finalTagline = condText.length > 100 ? condText.slice(0, 100) + '...' : condText;
  const promoUrl = 'https://luxa8.net?ch=93800';
  const timeStr = activity.startTime
    ? `${activity.startTime}${activity.endTime ? ` ~ ${activity.endTime}` : ''}`
    : '';
  const theme = getTheme(activity);
  const reward = extractMaxReward(activity);

  const rawName = activity.name || '';
  const hasChinese = /[一-龥]/.test(rawName);
  const { character, deco, badge } = theme;
  // 标题直接用活动真实名称
  const posterTitle = rawName;
  const [bg0, bg1, c1, c2] = theme.colors;

  const particles = deco.map((em, i) => {
    const x = 5 + (i * 16 + 7) % 90;
    const y = 3 + (i * 23 + 11) % 80;
    const size = 16 + (i % 3) * 8;
    const opacity = 0.08 + (i % 4) * 0.04;
    return { em, x, y, size, opacity, rot: i * 45 };
  });

  return '<!DOCTYPE html>\n<html lang="pt-BR">\n<head>\n<meta charset="UTF-8">\n<style>\n' +
    '*{margin:0;padding:0;box-sizing:border-box}\n' +
    'body{width:800px;height:450px;font-family:Arial,Helvetica,sans-serif;overflow:hidden;position:relative;' +
    `background:linear-gradient(160deg,${bg0} 0%,${bg1} 35%,#000 100%)}\n` +
    '.bg-grid{position:absolute;inset:0;z-index:0;' +
    'background-image:linear-gradient(rgba(255,255,255,0.02) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.02) 1px,transparent 1px);background-size:40px 40px}\n' +
    '.bg-g{position:absolute;z-index:0;border-radius:50%;filter:blur(100px);pointer-events:none}\n' +
    `.bg-g1{width:500px;height:500px;top:-100px;right:-100px;background:radial-gradient(circle,${c1}15,transparent)}\n` +
    `.bg-g2{width:400px;height:400px;bottom:-80px;left:-80px;background:radial-gradient(circle,${c2}20,transparent)}\n` +
    `.bg-g3{width:300px;height:300px;top:50%;left:30%;transform:translate(-50%,-50%);background:radial-gradient(circle,${c1}10,transparent)}\n` +
    particles.map((p, i) => `.p${i}{position:absolute;z-index:1;left:${p.x}%;top:${p.y}%;font-size:${p.size}px;opacity:${p.opacity};transform:rotate(${p.rot}deg);pointer-events:none}`).join('\n') + '\n' +
    '.tg{position:absolute;top:0;left:0;right:0;height:4px;z-index:5;' +
    `background:linear-gradient(90deg,transparent,${c1}80,${c2}cc,${c1}80,transparent)}\n` +
    '.ca{position:absolute;left:0;top:0;bottom:0;width:300px;z-index:2;display:flex;align-items:center;justify-content:center;overflow:hidden}\n' +
    `.cg{position:absolute;width:260px;height:260px;border-radius:50%;background:radial-gradient(circle,${c1}30,transparent 70%);filter:blur(50px)}\n` +
    `.cm{font-size:130px;line-height:1;position:relative;z-index:1;filter:drop-shadow(0 0 40px ${c1}50) drop-shadow(0 0 80px ${c1}30);animation:f 4s ease-in-out infinite}\n` +
    '.cs{position:absolute;font-size:36px;z-index:2;animation:f2 3s ease-in-out infinite}\n' +
    '.cs1{top:18%;right:22%;animation-delay:.5s;opacity:.7}\n' +
    '.cs2{bottom:22%;left:18%;animation-delay:1s;opacity:.6}\n' +
    '.cs3{top:42%;left:12%;animation-delay:1.5s;font-size:26px;opacity:.5}\n' +
    '@keyframes f{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-10px) rotate(2deg)}}\n' +
    '@keyframes f2{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-8px) rotate(8deg)}}\n' +
    '.ct{position:absolute;right:0;top:0;bottom:0;width:500px;z-index:3;display:flex;flex-direction:column;justify-content:center;padding:35px 40px 35px 20px}\n' +
    `.bd{display:inline-block;width:fit-content;background:linear-gradient(135deg,${c1}30,${c2}20);color:${c1};font-size:11px;letter-spacing:3px;padding:5px 16px;font-weight:700;margin-bottom:10px;border:1px solid ${c1}30;border-radius:4px}\n` +
    '.tl{font-size:26px;font-weight:800;color:#fff;line-height:1.2;margin-bottom:4px;text-shadow:0 2px 20px rgba(0,0,0,.5);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}\n' +
    '.ts{font-size:13px;color:rgba(255,255,255,.3);font-weight:400;margin-bottom:10px}\n' +
    '.rs{margin:6px 0 10px}\n' +
    '.ra{font-size:64px;font-weight:900;line-height:1;background:linear-gradient(180deg,#ffd700,#fbbf24 30%,#f59e0b 70%,#d97706);-webkit-background-clip:text;-webkit-text-fill-color:transparent;filter:drop-shadow(0 4px 30px rgba(251,191,36,.3))}\n' +
    `.rl{font-size:13px;font-weight:700;color:${c1};letter-spacing:3px;margin-top:2px}\n` +
    '.dc{font-size:12px;color:rgba(255,255,255,.4);line-height:1.5;margin-bottom:12px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}\n' +
    `.cb{display:inline-flex;align-items:center;gap:8px;width:fit-content;background:linear-gradient(135deg,${c1},${c2});color:#fff;font-weight:800;text-decoration:none;padding:12px 36px;font-size:15px;letter-spacing:2px;border-radius:6px;text-transform:uppercase;box-shadow:0 8px 32px ${c1}40,inset 0 1px 0 rgba(255,255,255,.15)}\n` +
    '.ca2{font-size:18px}\n' +
    '.ft{position:absolute;bottom:14px;left:0;right:0;z-index:4;display:flex;justify-content:center;gap:24px;font-size:9px;color:rgba(255,255,255,.12)}\n' +
    '.cr{position:absolute;z-index:1;pointer-events:none;font-size:48px;opacity:.06}\n' +
    '.cr-tl{top:-8px;left:-8px;transform:rotate(-30deg)}\n' +
    '.cr-br{bottom:-8px;right:-8px;transform:rotate(150deg)}\n' +
    '</style>\n</head>\n<body>\n' +
    '  <div class="bg-grid"></div>\n  <div class="bg-g bg-g1"></div>\n  <div class="bg-g bg-g2"></div>\n  <div class="bg-g bg-g3"></div>\n  <div class="tg"></div>\n' +
    '  <div class="cr cr-tl">' + character + '</div>\n  <div class="cr cr-br">' + character + '</div>\n' +
    particles.map((p, i) => '  <div class="p' + i + '">' + p.em + '</div>').join('\n') + '\n' +
    '  <div class="ca">\n    <div class="cg"></div>\n    <div class="cm">' + character + '</div>\n' +
    '    <div class="cs cs1">' + deco[0] + '</div>\n    <div class="cs cs2">' + deco[2] + '</div>\n    <div class="cs cs3">' + deco[3] + '</div>\n  </div>\n' +
    '  <div class="ct">\n    <div class="bd">' + theme.badge + '</div>\n    <div class="tl">' + escapeHtml(posterTitle) + '</div>\n' +
    (reward.amount > 0
      ? '    <div class="rs">\n      <div class="ra">' + escapeHtml(reward.display) + '</div>\n      <div class="rl">' + reward.label + '</div>\n    </div>\n'
      : '') +
    (finalTagline ? '    <div class="dc">' + escapeHtml(finalTagline) + '</div>\n' : '') +
    '    <a class="cb" href="' + promoUrl + '">PARTICIPAR <span class="ca2">→</span></a>\n  </div>\n' +
    '  <div class="ft">' +
    (timeStr ? '<span>🕐 ' + escapeHtml(timeStr) + '</span>' : '') +
    '<span>' + promoUrl + '</span></div>\n' +
    '</body>\n</html>';
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function deepFindActivities(obj, depth = 0) {
  if (depth > 15 || typeof obj !== 'object' || obj === null) return null;
  if (Array.isArray(obj) && obj.length > 0 && obj[0].name) return obj;
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'meta' || key === 'error') continue;
    const found = deepFindActivities(value, depth + 1);
    if (found) return found;
  }
  return null;
}

async function fetchActivities() {
  console.log('[活动推送] 启动浏览器获取活动列表...');
  let browser;
  try {
    browser = await chromium.launch({
      headless: config.browser.headless,
      args: ['--no-sandbox'],
    });
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const cookies = storage.loadCookies();
    if (cookies) await context.addCookies(cookies);
    const page = await context.newPage();

    await page.goto(config.targetUrl, { waitUntil: 'domcontentloaded', timeout: config.browser.timeout });
    try { await page.waitForLoadState('load', { timeout: 15000 }); } catch {}
    await page.waitForTimeout(3000);

    if (!await checkLoggedIn(page)) {
      console.log('[活动推送] 需要登录...');
      await doLogin(page);
    }
    storage.saveCookies(await context.cookies());

    console.log('[活动推送] 展开菜单...');
    for (let r = 0; r < 5; r++) {
      const n = await page.evaluate(() => {
        let c = 0;
        document.querySelectorAll('.ant-menu-submenu-title, [class*="submenu-title"]').forEach(el => {
          const p = el.closest('[class*="submenu"]');
          if (!p || p.getAttribute('aria-expanded') !== 'true') { el.click(); c++; }
        });
        return c;
      });
      if (n === 0) break;
      await page.waitForTimeout(2000);
    }

    console.log('[活动推送] 点击活动管理...');
    const menuFound = await page.evaluate(() => {
      const items = document.querySelectorAll('.ant-menu-item, [class*="menu-item"]');
      const target = Array.from(items).find(el =>
        /活动|activity/.test(el.textContent || '')
      );
      if (target) { target.click(); return true; }
      return false;
    });
    console.log(`[活动推送] 菜单${menuFound ? '已点击' : '未找到'}`);

    let allActivities = [];
    try {
      const response = await page.waitForResponse(
        resp => resp.url().includes('trpc/activity.list') || resp.url().includes('trpc/activity.allList'),
        { timeout: 20000 }
      );
      console.log(`[活动推送] API 已响应: ${response.url()}`);

      const j = await response.json();
      const list = deepFindActivities(j);
      if (list && list.length > 0) {
        allActivities = list;
        console.log(`[活动推送] 找到 ${list.length} 个活动`);
      } else {
        console.log('[活动推送] 未在响应中找到活动数组，等待更多回应...');
      }
    } catch (err) {
      console.log(`[活动推送] 等待 API 超时: ${err.message}`);
    }

    if (allActivities.length === 0) {
      await page.waitForTimeout(4000);
    }

    await browser.close();
    browser = null;
    console.log(`[活动推送] 共获取 ${allActivities.length} 个活动`);
    return allActivities;
  } catch (err) {
    console.error(`[活动推送] 获取活动失败: ${err.message}`);
    if (browser) { try { await browser.close(); } catch {} }
    throw err;
  }
}

async function generatePosterImage(activity) {
  const html = buildPosterHtml(activity);
  const extractor = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const p = await extractor.newPage({ viewport: { width: 800, height: 450 } });
    await p.setContent(html, { waitUntil: 'networkidle' });
    const buf = await p.screenshot({ type: 'png' });
    await extractor.close();
    return buf;
  } catch (err) {
    console.error(`[活动推送] 生成海报失败: ${err.message}`);
    await extractor.close();
    return null;
  }
}

async function pushActivities() {
  if (STATUS.isPushing) throw Object.assign(new Error('活动推送正在进行中'), { statusCode: 409 });
  STATUS.isPushing = true;

  try {
    const botInfo = await tg.testConnection();
    if (!botInfo) throw new Error('Telegram 机器人连接失败');
    if (!tg.getChatId()) throw new Error('未设置 TELEGRAM_CHAT_ID');

    const activities = await fetchActivities();

    if (activities.length === 0) {
      console.log('[活动推送] 没有进行中的活动');
      await tg.sendMessage('📭 Nenhuma atividade no momento. Envio cancelado.');
      STATUS.lastPushAt = new Date().toISOString();
      STATUS.lastPushSuccess = true;
      STATUS.lastPushError = null;
      STATUS.lastActivityCount = 0;
      return [];
    }

    const valid = activities.filter(a => a.name && a.name.trim());
    const pushed = [];
    for (let i = 0; i < Math.min(valid.length, 5); i++) {
      const activity = valid[i];
      try {
        console.log(`[活动推送] ${i + 1}/${Math.min(valid.length, 5)}: ${activity.name}`);
        const copy = generateCopy(activity);
        const poster = await generatePosterImage(activity);
        if (poster) {
          await tg.sendPhoto(poster, copy);
        } else {
          await tg.sendMessage(copy);
        }
        pushed.push({ name: activity.name, status: 'ok' });
        if (i < Math.min(valid.length, 5) - 1) await new Promise(r => setTimeout(r, 2000));
      } catch (err) {
        pushed.push({ name: activity.name, status: 'fail', error: err.message });
      }
    }

    STATUS.lastPushAt = new Date().toISOString();
    STATUS.lastPushSuccess = true;
    STATUS.lastPushError = null;
    STATUS.lastActivityCount = pushed.length;
    return pushed;
  } catch (err) {
    STATUS.lastPushAt = new Date().toISOString();
    STATUS.lastPushSuccess = false;
    STATUS.lastPushError = err.message;
    STATUS.lastActivityCount = 0;
    throw err;
  } finally {
    STATUS.isPushing = false;
  }
}

// ===== 顺序推送（每次只推送 1 个活动） =====
async function pushSavedActivities(options = {}) {
  if (STATUS.isPushing) throw Object.assign(new Error('活动推送正在进行中'), { statusCode: 409 });
  STATUS.isPushing = true;

  try {
    const botInfo = await tg.testConnection();
    if (!botInfo) throw new Error('Telegram 机器人连接失败');
    const allChats = tg.getAllChatIds();
    if (allChats.length === 0) throw new Error('未配置任何 Telegram 频道');

    const pushAdmin = require('./pushAdmin');
    const allActivities = pushAdmin.getAllPushableActivities();

    if (allActivities.length === 0) {
      console.log('[活动推送] 没有待推送的活动');
      if (!options.silent) {
        await tg.sendMessage('📭 Nenhuma atividade para enviar.');
      }
      STATUS.lastPushAt = new Date().toISOString();
      STATUS.lastPushSuccess = true;
      STATUS.lastPushError = null;
      STATUS.lastActivityCount = 0;
      return [];
    }

    // 按平台分组（顺序推送只处理当前平台）
    const platform = allActivities[0].platform || 'bx19';
    let platformActs = allActivities.filter(a => a.platform === platform);
    // 按类型过滤（如果指定了 type）
    if (options.type && options.type !== '__all__') {
      platformActs = platformActs.filter(a => a.type === options.type);
    }
    if (platformActs.length === 0) {
      console.log(`[活动推送] 没有可推送的活动${options.type ? ' (类型: ' + options.type + ')' : ''}`);
      if (!options.silent) {
        await tg.sendMessage('📭 Nenhuma atividade para enviar.');
      }
      STATUS.lastPushAt = new Date().toISOString();
      STATUS.lastPushSuccess = true;
      STATUS.lastPushError = null;
      STATUS.lastActivityCount = 0;
      return [];
    }
    const nextIdx = pushAdmin.getNextActivityIndex(platform, options.type);
    const a = platformActs[nextIdx % platformActs.length];
    if (!a) throw new Error('没有可推送的活动');

    console.log(`[活动推送] 顺序推送 (${nextIdx % platformActs.length + 1}/${platformActs.length}): ${a.name}`);

    // 每次推送都用 AI 重新生成文案变体（不持久化，只用于本次推送）
    let aiGeneratedCopy = null;
    const aiCfg = pushAdmin.getAiConfig();
    if (aiCfg.apiKey) {
      try {
        const baseCopy = a.customCopy || a.name;
        const aiCopy = require('./aiCopy');
        const genPrompt = `Generate a completely fresh variation of the following promotional copy. Keep similar meaning but rephrase it entirely. Make it sound urgent and exciting in Brazilian Portuguese. Output ONLY the new copy text, no explanation:\n\n"${baseCopy}"`;
        const newCopy = await aiCopy.generateCopy(
          { name: a.name, type: a.type || 'Custom' },
          genPrompt,
          aiCfg.apiKey,
          aiCfg.provider || 'deepseek',
          aiCfg.baseUrl || ''
        );
        if (newCopy) {
          aiGeneratedCopy = newCopy;
          console.log(`[活动推送] ${a.name}: AI 已生成新文案`);
        }
      } catch (aiErr) {
        console.log(`[活动推送] AI 生成失败（不影响推送）: ${aiErr.message}`);
      }
    }

    const copy = aiGeneratedCopy || a.customCopy || `🎯 <b>${escapeHtml(a.name)}</b>\n\n🔗 <a href="https://luxa8.net?ch=93800">Acesse aqui</a>`;

    // 从链接池取一条链接追加到文案末尾
    const poolLink = pushAdmin.getNextLink();
    let fullCopy = copy;
    if (poolLink) {
      fullCopy += `\n\n🔗 <a href="${escapeHtml(poolLink.url)}">Entre aqui</a>`;
      pushAdmin.advanceLinkIndex();
    }

    // 替换文案中的自动变量
    fullCopy = pushAdmin.replaceVariables(fullCopy);

    let sent = false;
    let sendResult;
    if (a.image) {
      const imagePath = pushAdmin.getGroupImagePath(a.id, a.groupId);
      if (imagePath) {
        const fs = require('fs');
        const stat = fs.statSync(imagePath);
        if (stat.size > 100) {
          const imgBuf = fs.readFileSync(imagePath);
          sendResult = await tg.sendPhoto(imgBuf, fullCopy, 'HTML', null, a.platform);
          sent = true;
        } else {
          console.log(`[活动推送] ${a.name}: 跳过损坏的图片 ${a.image} (${stat.size} bytes)`);
        }
      }
    }
    if (!sent) {
      const poster = await generatePosterImage({ name: a.name, type: a.type || 'Custom' });
      if (poster) {
        sendResult = await tg.sendPhoto(poster, fullCopy, 'HTML', null, a.platform);
      } else {
        sendResult = await tg.sendMessage(fullCopy, 'HTML', null, a.platform);
      }
    }

    // 检查发送结果
    if (sendResult && Array.isArray(sendResult)) {
      const failures = sendResult.filter(r => !r.ok);
      if (failures.length > 0) {
        const errMsg = failures.map(f => `${f.name}: ${f.error || '未知错误'}`).join('; ');
        throw new Error(`Telegram 发送失败: ${errMsg}`);
      }
    }

    // 轮训到下一组文案
    pushAdmin.incrementPushIndex(a.id);
    // 推进到下一个活动
    pushAdmin.advanceActivityIndex(platform, platformActs.length, options.type);

    const pushed = [{ name: a.name, status: 'ok' }];

    STATUS.lastPushAt = new Date().toISOString();
    STATUS.lastPushSuccess = true;
    STATUS.lastPushError = null;
    STATUS.lastActivityCount = pushed.length;
    return pushed;
  } catch (err) {
    STATUS.lastPushAt = new Date().toISOString();
    STATUS.lastPushSuccess = false;
    STATUS.lastPushError = err.message;
    STATUS.lastActivityCount = 0;
    throw err;
  } finally {
    STATUS.isPushing = false;
  }
}

function getStatus() {
  const s = { ...STATUS };
  try {
    const pushAdmin = require('./pushAdmin');
    const allActivities = pushAdmin.getAllPushableActivities();
    if (allActivities.length > 0) {
      const platform = allActivities[0].platform || 'bx19';
      const platformActs = allActivities.filter(a => a.platform === platform);
      const nextIdx = pushAdmin.getNextActivityIndex(platform);
      const next = platformActs[nextIdx % platformActs.length];
      s.nextActivity = next ? `${next.name} (${nextIdx % platformActs.length + 1}/${platformActs.length})` : '-';
    }
  } catch {}
  return s;
}

module.exports = {
  pushActivities,
  pushSavedActivities,
  getStatus,
  fetchActivities,
  generateCopy,
  generatePosterImage,
  buildPosterHtml,
};
