(function () {
  const STORAGE_KEY = 'youdu-prototype-v1';
  const AI_KEY_STORAGE = 'youdu-web-ai-key';
  const AI_MODEL_STORAGE = 'youdu-web-ai-model';
  const MAIL_CFG_STORAGE = 'youdu-web-mail-cfg';
  const GIST_TOKEN_STORAGE = 'youdu-web-gist-token';
  const GIST_CFG_STORAGE = 'youdu-web-gist-cfg';
  const GIST_FILENAME = 'youdu-backup.json';
  const GIST_API = 'https://api.github.com/gists';
  const DEFAULT_MODEL = 'deepseek-flash';
  const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';

  let aiBusy = false;
  let gistBusy = false;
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

  function getGistToken() {
    try {
      return (localStorage.getItem(GIST_TOKEN_STORAGE) || '').trim();
    } catch (e) {
      return '';
    }
  }

  function loadGistCfg() {
    try {
      const raw = JSON.parse(localStorage.getItem(GIST_CFG_STORAGE) || 'null');
      return {
        gistId: raw && typeof raw.gistId === 'string' ? raw.gistId.trim() : '',
        lastBackupAt: raw && typeof raw.lastBackupAt === 'number' ? raw.lastBackupAt : 0
      };
    } catch (e) {
      return { gistId: '', lastBackupAt: 0 };
    }
  }

  function saveGistCfg(cfg) {
    try {
      localStorage.setItem(GIST_CFG_STORAGE, JSON.stringify(cfg));
      return true;
    } catch (e) {
      return false;
    }
  }

  function gistHeaders(token, withJsonBody) {
    const h = {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (withJsonBody) {
      h['Content-Type'] = 'application/json; charset=utf-8';
    }
    return h;
  }

  async function gistFetch(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  function mapGistError(status) {
    if (status === 401) return 'GitHub Token 无效或已过期，请在设置中重新填写。';
    if (status === 403) return 'Token 权限不足，请确认已开启 Gists 读写权限。';
    if (status === 404) return '未找到对应的云端备份 Gist。';
    if (status === 422) return '备份内容提交失败，请稍后重试。';
    return 'GitHub 接口返回错误（HTTP ' + status + '），请稍后重试。';
  }

  async function findExistingYouduGist(token) {
    const res = await gistFetch(GIST_API + '?per_page=100', {
      method: 'GET',
      headers: gistHeaders(token, false)
    });
    if (!res.ok) {
      throw new Error(mapGistError(res.status));
    }
    const list = await res.json();
    if (!Array.isArray(list)) return '';
    const matches = list
      .filter((g) => g && g.public === false && g.files && g.files[GIST_FILENAME])
      .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
    return matches.length && matches[0].id ? matches[0].id : '';
  }

  function refreshGistStatus() {
    const token = getGistToken();
    const cfg = loadGistCfg();
    let text;
    if (!token) {
      text = '尚未配置 GitHub Token。配置后可一键覆盖备份到私密 Gist，手机不留多余文件。';
    } else {
      text =
        '已连接 GitHub 私密备份' +
        (cfg.lastBackupAt ? ' · 最近备份：' + formatDateTime(cfg.lastBackupAt) : ' · 尚未执行过备份') +
        (cfg.gistId ? '（ID: ' + cfg.gistId.slice(0, 8) + '…）' : '');
    }
    const elMore = document.getElementById('gistBackupStatus');
    const elNotes = document.getElementById('gistNotesStatus');
    if (elMore) elMore.textContent = text;
    if (elNotes) elNotes.textContent = text;
  }

  window.backupToGist = async function () {
    if (gistBusy) {
      notifyToast('正在同步云端备份，请稍候…');
      return;
    }
    const token = getGistToken();
    if (!token) {
      notifyToast('请先填写 GitHub Token');
      window.configureGistBackup();
      return;
    }
    let parsedState = null;
    try {
      parsedState = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (e) {}
    if (!parsedState || typeof parsedState !== 'object') {
      notifyToast('当前没有可备份的记录。');
      return;
    }

    const payload = {
      app: 'youdu',
      version: '0.8.2-web',
      backedUpAt: new Date().toISOString(),
      state: parsedState
    };
    const bodyJson = JSON.stringify({
      description: '有度（Youdu Daybook）个人数据备份',
      files: {
        [GIST_FILENAME]: {
          content: JSON.stringify(payload, null, 2)
        }
      }
    });

    gistBusy = true;
    notifyToast('正在备份到 GitHub 私密 Gist…');
    try {
      const cfg = loadGistCfg();
      if (!cfg.gistId) {
        cfg.gistId = await findExistingYouduGist(token);
      }

      let res = null;
      if (cfg.gistId) {
        res = await gistFetch(GIST_API + '/' + encodeURIComponent(cfg.gistId), {
          method: 'PATCH',
          headers: gistHeaders(token, true),
          body: bodyJson
        });
        if (res.status === 404) {
          cfg.gistId = '';
          res = null;
        }
      }

      if (!res) {
        const createBodyJson = JSON.stringify({
          description: '有度（Youdu Daybook）个人数据备份',
          public: false,
          files: {
            [GIST_FILENAME]: {
              content: JSON.stringify(payload, null, 2)
            }
          }
        });
        res = await gistFetch(GIST_API, {
          method: 'POST',
          headers: gistHeaders(token, true),
          body: createBodyJson
        });
      }

      if (!res.ok) {
        throw new Error(mapGistError(res.status));
      }

      const data = await res.json();
      if (data && data.id) {
        cfg.gistId = data.id;
      }
      cfg.lastBackupAt = Date.now();
      saveGistCfg(cfg);
      refreshGistStatus();
      notifyToast('云端备份成功（已覆盖旧备份）。');
    } catch (e) {
      notifyToast(e && e.message && e.name !== 'AbortError' ? e.message : '连接 GitHub 失败或超时，请检查网络后重试。');
    } finally {
      gistBusy = false;
    }
  };

  window.restoreFromGist = async function () {
    if (gistBusy) {
      notifyToast('正在同步中，请稍候…');
      return;
    }
    const token = getGistToken();
    if (!token) {
      notifyToast('请先填写 GitHub Token');
      window.configureGistBackup();
      return;
    }

    gistBusy = true;
    notifyToast('正在读取 GitHub 云端备份…');
    try {
      const cfg = loadGistCfg();
      if (!cfg.gistId) {
        cfg.gistId = await findExistingYouduGist(token);
      }
      if (!cfg.gistId) {
        notifyToast('未在你的 GitHub 账号下找到有度私密备份（youdu-backup.json）。');
        return;
      }

      const res = await gistFetch(GIST_API + '/' + encodeURIComponent(cfg.gistId), {
        method: 'GET',
        headers: gistHeaders(token, false)
      });
      if (!res.ok) {
        throw new Error(mapGistError(res.status));
      }
      const data = await res.json();
      const fileObj = data && data.files ? data.files[GIST_FILENAME] : null;
      if (!fileObj) {
        notifyToast('该 Gist 中不包含 ' + GIST_FILENAME + ' 备份文件。');
        return;
      }

      let rawText = fileObj.content || '';
      if (fileObj.truncated && fileObj.raw_url) {
        const rawRes = await gistFetch(fileObj.raw_url, { method: 'GET' });
        if (!rawRes.ok) {
          throw new Error('读取完整备份内容失败（HTTP ' + rawRes.status + '）。');
        }
        rawText = await rawRes.text();
      }

      let rawJson;
      try {
        rawJson = JSON.parse(rawText);
      } catch (e) {
        notifyToast('云端备份文件格式无法识别，未改动本地数据。');
        return;
      }

      const nextState = rawJson && rawJson.state ? rawJson.state : rawJson;
      if (
        !nextState ||
        !Array.isArray(nextState.tasks) ||
        !Array.isArray(nextState.expenses) ||
        !nextState.journals ||
        typeof nextState.journals !== 'object'
      ) {
        notifyToast('云端备份结构无效，未改动本地数据。');
        return;
      }

      const noteCount = Array.isArray(nextState.notes) ? nextState.notes.filter((n) => !n.deletedAt).length : 0;
      const taskCount = nextState.tasks.filter((t) => !t.deletedAt).length;
      const expenseCount = nextState.expenses.length;
      const journalCount = Object.keys(nextState.journals).length;
      const timeLabel = rawJson && rawJson.backedUpAt ? formatDateTime(new Date(rawJson.backedUpAt).getTime()) : '未知时间';

      const ok = confirm(
        '发现云端备份（' +
          timeLabel +
          '）：\n随手记 ' +
          noteCount +
          ' 条 · 任务 ' +
          taskCount +
          ' 条 · 花费 ' +
          expenseCount +
          ' 笔 · 总结 ' +
          journalCount +
          ' 篇\n\n恢复将覆盖当前手机浏览器中的记录（不影响 AI 密钥和 GitHub Token），确定恢复？'
      );
      if (!ok) return;

      saveGistCfg({ gistId: cfg.gistId, lastBackupAt: cfg.lastBackupAt || Date.now() });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
      notifyToast('云端恢复成功，正在刷新页面…');
      setTimeout(() => location.reload(), 400);
    } catch (e) {
      notifyToast(e && e.message && e.name !== 'AbortError' ? e.message : '连接 GitHub 失败或超时，请检查网络后重试。');
    } finally {
      gistBusy = false;
    }
  };

  function ensureGistDialog() {
    let dlg = document.getElementById('webGistDialog');
    if (dlg) return dlg;

    dlg = document.createElement('dialog');
    dlg.id = 'webGistDialog';
    dlg.innerHTML =
      '<h3>GitHub 私密 Gist 备份设置</h3>' +
      '<p class="muted">数据保存在你 GitHub 账号下的单个私密 Gist（youdu-backup.json），每次备份自动覆盖同一份文件并保留历史版本。请使用只勾选 Gists 读写权限的 GitHub Token（细粒度 Token：Account permissions → Gists: Read and write；或 Classic Token：仅勾选 gist）。Token 仅保存在本机浏览器。</p>' +
      '<div class="field"><label for="webGistTokenInput">GitHub Personal Access Token</label>' +
      '<input id="webGistTokenInput" type="password" autocomplete="off" spellcheck="false"></div>' +
      '<div class="field"><label for="webGistIdInput">Gist ID（可选）</label>' +
      '<input id="webGistIdInput" type="text" autocomplete="off" spellcheck="false" placeholder="留空自动查找或创建私密 Gist"></div>' +
      '<div class="stack">' +
      '<button id="webGistSaveBtn" type="button" class="primary full">保存设置</button>' +
      '<button id="webGistBackupNowBtn" type="button" class="secondary full">立即一键备份（覆盖云端）</button>' +
      '<button id="webGistRestoreBtn" type="button" class="secondary full">从云端恢复</button>' +
      '<button id="webGistClearBtn" type="button" class="textbutton full danger-lite">清除 Token</button>' +
      '<button id="webGistCancelBtn" type="button" class="textbutton full">取消</button>' +
      '</div>';
    document.body.appendChild(dlg);

    function saveDialogInputs() {
      const tokenVal = dlg.querySelector('#webGistTokenInput').value.trim();
      const idVal = dlg.querySelector('#webGistIdInput').value.trim();
      if (idVal && !/^[a-fA-F0-9]{16,64}$/.test(idVal)) {
        notifyToast('Gist ID 格式无效，通常为字母和数字组成的 16–64 位字符（留空可自动创建）。');
        return false;
      }
      try {
        if (tokenVal) {
          localStorage.setItem(GIST_TOKEN_STORAGE, tokenVal);
        }
        const cfg = loadGistCfg();
        cfg.gistId = idVal;
        saveGistCfg(cfg);
        refreshGistStatus();
        return true;
      } catch (e) {
        notifyToast('无法保存设置');
        return false;
      }
    }

    dlg.querySelector('#webGistSaveBtn').addEventListener('click', () => {
      if (!saveDialogInputs()) return;
      dlg.close();
      notifyToast('GitHub 备份设置已保存');
    });

    dlg.querySelector('#webGistBackupNowBtn').addEventListener('click', () => {
      if (!saveDialogInputs()) return;
      dlg.close();
      window.backupToGist();
    });

    dlg.querySelector('#webGistRestoreBtn').addEventListener('click', () => {
      if (!saveDialogInputs()) return;
      dlg.close();
      window.restoreFromGist();
    });

    dlg.querySelector('#webGistClearBtn').addEventListener('click', () => {
      try {
        localStorage.removeItem(GIST_TOKEN_STORAGE);
        dlg.querySelector('#webGistTokenInput').value = '';
        dlg.querySelector('#webGistTokenInput').placeholder = '输入 GitHub Personal Access Token';
        refreshGistStatus();
        notifyToast('Token 已清除');
      } catch (e) {
        notifyToast('无法清除 Token');
      }
    });

    dlg.querySelector('#webGistCancelBtn').addEventListener('click', () => dlg.close());
    return dlg;
  }

  window.configureGistBackup = function () {
    const dlg = ensureGistDialog();
    const hasToken = !!getGistToken();
    const cfg = loadGistCfg();
    const tokenInput = dlg.querySelector('#webGistTokenInput');
    tokenInput.value = '';
    tokenInput.placeholder = hasToken ? '已保存 Token，留空保留现有 Token' : '输入 GitHub Personal Access Token';
    dlg.querySelector('#webGistIdInput').value = cfg.gistId || '';
    dlg.showModal();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refreshGistStatus);
  } else {
    refreshGistStatus();
  }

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
