(function () {
  const STORAGE_KEY = 'youdu-prototype-v1';
  const AI_KEY_STORAGE = 'youdu-web-ai-key';
  const AI_MODEL_STORAGE = 'youdu-web-ai-model';
  const MAIL_CFG_STORAGE = 'youdu-web-mail-cfg';
  const DEFAULT_MODEL = 'deepseek-flash';
  const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';

  let aiBusy = false;
  let cachedPrompts = null;
  let latestNotes = [];

  function notifyToast(msg) {
    if (typeof window.toast === 'function') {
      window.toast(msg);
    } else {
      alert(msg);
    }
  }

  function formatDateTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return (
      d.getFullYear() +
      '-' +
      pad(d.getMonth() + 1) +
      '-' +
      pad(d.getDate()) +
      ' ' +
      pad(d.getHours()) +
      ':' +
      pad(d.getMinutes())
    );
  }

  function padDate(d) {
    return (
      d.getFullYear() +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    );
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  function getAiKey() {
    try {
      return (localStorage.getItem(AI_KEY_STORAGE) || '').trim();
    } catch (e) {
      return '';
    }
  }

  function getAiModel() {
    try {
      return (localStorage.getItem(AI_MODEL_STORAGE) || '').trim() || DEFAULT_MODEL;
    } catch (e) {
      return DEFAULT_MODEL;
    }
  }

  function ensureAiDialog() {
    let dlg = document.getElementById('webAiDialog');
    if (dlg) return dlg;

    dlg = document.createElement('dialog');
    dlg.id = 'webAiDialog';
    dlg.innerHTML =
      '<h3>DeepSeek 设置</h3>' +
      '<p class="muted">只直接连接 api.deepseek.com 官方接口。密钥仅保存在当前手机浏览器本地，不会上传到 GitHub 或任何第三方服务器。模型默认 deepseek-flash，可按账号实际可用模型修改（如 deepseek-chat）。</p>' +
      '<div class="field"><label for="webAiKeyInput">DeepSeek API Key</label>' +
      '<input id="webAiKeyInput" type="password" autocomplete="off" spellcheck="false"></div>' +
      '<div class="field"><label for="webAiModelInput">模型名称</label>' +
      '<input id="webAiModelInput" type="text" autocomplete="off" spellcheck="false"></div>' +
      '<div class="stack">' +
      '<button id="webAiSaveBtn" type="button" class="primary full">保存设置</button>' +
      '<button id="webAiClearBtn" type="button" class="secondary full">清除密钥</button>' +
      '<button id="webAiCancelBtn" type="button" class="textbutton full">取消</button>' +
      '</div>';
    document.body.appendChild(dlg);

    dlg.querySelector('#webAiSaveBtn').addEventListener('click', () => {
      const keyVal = dlg.querySelector('#webAiKeyInput').value.trim();
      const modelVal = dlg.querySelector('#webAiModelInput').value.trim() || DEFAULT_MODEL;
      if (!/^[a-zA-Z0-9._-]{1,100}$/.test(modelVal)) {
        notifyToast('保存失败，请检查密钥和模型名称');
        return;
      }
      try {
        if (keyVal) {
          localStorage.setItem(AI_KEY_STORAGE, keyVal);
        }
        localStorage.setItem(AI_MODEL_STORAGE, modelVal);
        dlg.close();
        notifyToast('设置已保存');
      } catch (e) {
        notifyToast('无法保存设置');
      }
    });

    dlg.querySelector('#webAiClearBtn').addEventListener('click', () => {
      try {
        localStorage.removeItem(AI_KEY_STORAGE);
        dlg.querySelector('#webAiKeyInput').value = '';
        dlg.querySelector('#webAiKeyInput').placeholder = '输入 DeepSeek API Key';
        notifyToast('密钥已清除');
      } catch (e) {
        notifyToast('无法清除密钥');
      }
    });

    dlg.querySelector('#webAiCancelBtn').addEventListener('click', () => dlg.close());
    return dlg;
  }

  async function loadPrompts() {
    if (cachedPrompts) return cachedPrompts;
    const res = await fetch('./ai-prompts.json');
    if (!res.ok) throw new Error('无法读取 AI 提示词配置');
    cachedPrompts = await res.json();
    return cachedPrompts;
  }

  function deliverAi(requestId, data, error) {
    if (typeof window.onAiResult === 'function') {
      window.onAiResult(requestId, data, error);
    }
  }

  window.YouduAI = {
    configure() {
      const dlg = ensureAiDialog();
      const hasKey = !!getAiKey();
      const keyInput = dlg.querySelector('#webAiKeyInput');
      keyInput.value = '';
      keyInput.placeholder = hasKey ? '已保存密钥，留空保留现有密钥' : '输入 DeepSeek API Key';
      dlg.querySelector('#webAiModelInput').value = getAiModel();
      dlg.showModal();
    },

    async request(requestId, operation, payloadJson) {
      if (aiBusy) {
        deliverAi(requestId, null, '还有一个请求进行中，请稍候。');
        return;
      }
      if (!payloadJson || payloadJson.length > 60000) {
        deliverAi(requestId, null, '本次内容过长，请减少任务或总结文字。');
        return;
      }
      const apiKey = getAiKey();
      if (!apiKey) {
        deliverAi(requestId, null, '请先在“设置 → DeepSeek AI”填写密钥。');
        return;
      }

      aiBusy = true;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 120000);

      try {
        const prompts = await loadPrompts();
        if (!prompts || !Object.prototype.hasOwnProperty.call(prompts, operation)) {
          deliverAi(requestId, null, '不支持的 AI 功能。');
          return;
        }

        const model = getAiModel();
        const body = {
          model,
          stream: false,
          max_tokens: operation === 'plan' ? 10000 : 3500,
          response_format: { type: 'json_object' },
          thinking: { type: 'disabled' },
          messages: [
            { role: 'system', content: prompts[operation] },
            { role: 'user', content: payloadJson }
          ]
        };

        const res = await fetch(DEEPSEEK_URL, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + apiKey,
            'Content-Type': 'application/json; charset=utf-8'
          },
          body: JSON.stringify(body),
          signal: controller.signal
        });

        if (res.status !== 200) {
          let errMsg;
          if (res.status === 401) errMsg = '密钥无效，请检查或更换。';
          else if (res.status === 402) errMsg = '账号余额不足，请到 DeepSeek 平台检查。';
          else if (res.status === 429) errMsg = '请求过于频繁，请稍后再试。';
          else if (res.status === 400 || res.status === 404) errMsg = '模型或请求不被支持，请检查模型名称。';
          else errMsg = '服务暂时不可用（HTTP ' + res.status + '），请稍后手动重试。';
          deliverAi(requestId, null, errMsg);
          return;
        }

        const json = await res.json();
        const choice = json && Array.isArray(json.choices) ? json.choices[0] : null;
        if (!choice || choice.finish_reason !== 'stop') {
          deliverAi(requestId, null, '回答未完整生成，请缩短内容后重试。');
          return;
        }
        const content = (choice.message && choice.message.content ? choice.message.content : '').trim();
        if (!content) {
          deliverAi(requestId, null, 'AI 返回了空内容，请手动重试。');
          return;
        }

        let parsed;
        try {
          parsed = JSON.parse(content);
        } catch (e) {
          deliverAi(requestId, null, 'AI 返回格式无法识别，未修改任何记录。');
          return;
        }
        deliverAi(requestId, parsed, null);
      } catch (e) {
        deliverAi(requestId, null, '网络连接失败或超时，请检查网络后手动重试。');
      } finally {
        clearTimeout(timer);
        aiBusy = false;
      }
    }
  };

  function loadMailCfg() {
    try {
      const raw = JSON.parse(localStorage.getItem(MAIL_CFG_STORAGE) || 'null');
      return {
        to: raw && typeof raw.to === 'string' ? raw.to : '',
        lastSuccessAt: raw && typeof raw.lastSuccessAt === 'number' ? raw.lastSuccessAt : 0
      };
    } catch (e) {
      return { to: '', lastSuccessAt: 0 };
    }
  }

  function saveMailCfg(cfg) {
    try {
      localStorage.setItem(MAIL_CFG_STORAGE, JSON.stringify(cfg));
      return true;
    } catch (e) {
      return false;
    }
  }

  function getPendingNotes(cfg) {
    return latestNotes
      .filter((n) => n && !n.deletedAt && (n.updatedAt || n.createdAt || 0) > (cfg.lastSuccessAt || 0))
      .sort((a, b) => (a.updatedAt || a.createdAt || 0) - (b.updatedAt || b.createdAt || 0));
  }

  function buildMailBody(notes) {
    const header = '有度 · 新增或修改的随手记（共 ' + notes.length + ' 条）\n\n';
    const blocks = notes.map((n) => {
      const ts = formatDateTime(n.updatedAt || n.createdAt);
      return (ts ? '[' + ts + ']\n' : '') + (n.text || '');
    });
    return header + blocks.join('\n\n────────\n\n');
  }

  function refreshMailStatus() {
    const cfg = loadMailCfg();
    const pending = getPendingNotes(cfg);
    let text;
    if (!cfg.to) {
      text = '尚未设置备份邮箱。网页版支持一键拉起手机邮箱发送随手记，无需填 SMTP 授权码。';
    } else {
      text =
        '收件邮箱：' +
        cfg.to +
        ' · 待备份 ' +
        pending.length +
        ' 条随手记' +
        (cfg.lastSuccessAt ? '（最近备份：' + formatDateTime(cfg.lastSuccessAt) + '）' : '');
    }
    if (typeof window.onEmailStatus === 'function') {
      window.onEmailStatus(text);
    }
  }

  async function launchMailto(to, subject, body) {
    const href =
      'mailto:' +
      encodeURIComponent(to) +
      '?subject=' +
      encodeURIComponent(subject) +
      '&body=' +
      encodeURIComponent(body);
    if (href.length > 6000) {
      const copied = await copyText(body);
      const shortHref =
        'mailto:' +
        encodeURIComponent(to) +
        '?subject=' +
        encodeURIComponent(subject) +
        '&body=' +
        encodeURIComponent(copied ? '（随手记内容较长，已自动复制到剪贴板，请直接粘贴到邮件正文）' : body.slice(0, 1500));
      window.location.href = shortHref;
      notifyToast(copied ? '内容较长，已复制到剪贴板并拉起邮箱，请直接粘贴发送。' : '内容较长，建议先点击“复制新增随手记正文”。');
      return;
    }
    window.location.href = href;
  }

  function ensureMailDialog() {
    let dlg = document.getElementById('webMailDialog');
    if (dlg) return dlg;

    dlg = document.createElement('dialog');
    dlg.id = 'webMailDialog';
    dlg.innerHTML =
      '<h3>邮件备份（拉起手机邮箱）</h3>' +
      '<p id="webMailSummary" class="muted"></p>' +
      '<div class="field"><label for="webMailToInput">备份收件邮箱</label>' +
      '<input id="webMailToInput" type="email" placeholder="例如：name@qq.com"></div>' +
      '<div class="stack">' +
      '<button id="webMailSaveBtn" type="button" class="secondary full">保存邮箱</button>' +
      '<button id="webMailSendBtn" type="button" class="primary full">用手机邮箱发送新增随手记</button>' +
      '<button id="webMailCopyBtn" type="button" class="secondary full">复制新增随手记正文</button>' +
      '<button id="webMailMarkBtn" type="button" class="textbutton full">标记当前随手记为已备份</button>' +
      '<button id="webMailCancelBtn" type="button" class="textbutton full">取消</button>' +
      '</div>';
    document.body.appendChild(dlg);

    function readValidatedEmail() {
      const val = dlg.querySelector('#webMailToInput').value.trim();
      if (!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(val)) {
        notifyToast('请填写有效的收件邮箱');
        return null;
      }
      return val;
    }

    dlg.querySelector('#webMailSaveBtn').addEventListener('click', () => {
      const email = readValidatedEmail();
      if (!email) return;
      const cfg = loadMailCfg();
      cfg.to = email;
      saveMailCfg(cfg);
      refreshMailStatus();
      notifyToast('备份邮箱已保存');
    });

    dlg.querySelector('#webMailSendBtn').addEventListener('click', async () => {
      const email = readValidatedEmail();
      if (!email) return;
      const cfg = loadMailCfg();
      cfg.to = email;
      saveMailCfg(cfg);
      const pending = getPendingNotes(cfg);
      if (!pending.length) {
        notifyToast('没有新增或修改的随手记需要发送。');
        refreshMailStatus();
        return;
      }
      const subject = '有度：' + pending.length + ' 条随手记备份（' + padDate(new Date()) + '）';
      await launchMailto(email, subject, buildMailBody(pending));
      refreshMailStatus();
    });

    dlg.querySelector('#webMailCopyBtn').addEventListener('click', async () => {
      const cfg = loadMailCfg();
      const pending = getPendingNotes(cfg);
      if (!pending.length) {
        notifyToast('没有新增或修改的随手记。');
        return;
      }
      const ok = await copyText(buildMailBody(pending));
      notifyToast(ok ? '已复制 ' + pending.length + ' 条随手记正文到剪贴板。' : '复制失败，请手动导出备份。');
    });

    dlg.querySelector('#webMailMarkBtn').addEventListener('click', () => {
      const cfg = loadMailCfg();
      cfg.lastSuccessAt = Date.now();
      saveMailCfg(cfg);
      refreshMailStatus();
      dlg.close();
      notifyToast('已标记当前随手记为已备份。');
    });

    dlg.querySelector('#webMailCancelBtn').addEventListener('click', () => dlg.close());
    return dlg;
  }

  window.YouduMail = {
    sync(notesJson) {
      try {
        const parsed = JSON.parse(notesJson || '[]');
        if (Array.isArray(parsed)) latestNotes = parsed;
      } catch (e) {}
      refreshMailStatus();
    },

    status() {
      refreshMailStatus();
    },

    configure() {
      const dlg = ensureMailDialog();
      const cfg = loadMailCfg();
      const pending = getPendingNotes(cfg);
      dlg.querySelector('#webMailToInput').value = cfg.to || '';
      dlg.querySelector('#webMailSummary').textContent =
        '待备份新增/修改随手记：' +
        pending.length +
        ' 条（全部随手记共 ' +
        latestNotes.length +
        ' 条）。网页版免填 SMTP 授权码，直接拉起手机邮箱发送；发送后可手动点“标记为已备份”。';
      dlg.showModal();
    },

    async test() {
      const cfg = loadMailCfg();
      if (!cfg.to) {
        this.configure();
        return;
      }
      const pending = getPendingNotes(cfg);
      if (pending.length) {
        const subject = '有度：' + pending.length + ' 条随手记备份（' + padDate(new Date()) + '）';
        await launchMailto(cfg.to, subject, buildMailBody(pending));
      } else {
        await launchMailto(
          cfg.to,
          '有度：邮件备份测试',
          '这是一封有度网页版邮件备份连接测试。\n目前没有新增或修改的随手记。'
        );
      }
    }
  };

  window.YouduNotifications = {
    sync() {},
    status() {
      const elPerm = document.getElementById('notificationPermission');
      if (elPerm) {
        elPerm.textContent =
          '网页版不常驻后台，无法发送安卓系统定时通知；如需每日提醒，可用三星自带「提醒 / 日历」。';
      }
    },
    enable() {
      notifyToast('网页版无后台常驻通知，建议在三星自带「提醒」中设早晚固定提醒。');
    },
    test() {
      notifyToast('网页版无后台常驻通知，建议在三星自带「提醒」中设早晚固定提醒。');
    },
    settings() {
      notifyToast('网页版无后台常驻通知，建议在三星自带「提醒」中设早晚固定提醒。');
    }
  };

  window.exportYouduJson = function () {
    let parsedState = null;
    try {
      parsedState = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (e) {}
    if (!parsedState) {
      notifyToast('当前没有可导出的记录。');
      return;
    }
    const payload = {
      app: 'youdu',
      version: '0.8.2-web',
      exportedAt: new Date().toISOString(),
      state: parsedState
    };
    const text = JSON.stringify(payload, null, 2);
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '有度-完整备份-' + padDate(new Date()) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notifyToast('已导出完整 JSON 备份。');
  };

  window.importYouduJson = function (file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const raw = JSON.parse(String(reader.result || ''));
        const nextState = raw && raw.state ? raw.state : raw;
        if (
          !nextState ||
          !Array.isArray(nextState.tasks) ||
          !Array.isArray(nextState.expenses) ||
          !nextState.journals ||
          typeof nextState.journals !== 'object'
        ) {
          notifyToast('备份文件格式无效，未改动现有数据。');
          return;
        }
        if (!confirm('导入会覆盖当前浏览器中的有度记录（不会影响 AI 密钥），确定继续？')) {
          return;
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
        notifyToast('恢复成功，正在刷新页面…');
        setTimeout(() => location.reload(), 400);
      } catch (e) {
        notifyToast('读取备份文件失败，请确认是有效的 JSON 备份。');
      }
    };
    reader.onerror = function () {
      notifyToast('读取文件失败。');
    };
    reader.readAsText(file, 'utf-8');
  };

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (typeof dayKey === 'function' && typeof today === 'string' && today !== dayKey()) {
      try {
        const journalEl = document.getElementById('journalText');
        const speechEl = document.getElementById('speech');
        if (journalEl) localStorage.setItem('youdu-journal-draft-' + today, journalEl.value);
        if (speechEl) localStorage.setItem('youdu-plan-draft', speechEl.value);
      } catch (e) {}
      location.reload();
    }
  });
})();
