// Keep the legacy WebView snapshot intact. Only a previously unused DB imports it.
(() => {
  const bridge = window.WordStepsNative;
  if (!bridge) return;
  let committed = [];
  window.studyStorage = {
    load(key) {
      const size = bridge.studyCount();
      if (!Number.isInteger(size) || size < 0) throw Error('无法打开词库');
      if (!size) return localStorage.getItem(key);
      committed = Array.from({length:size}, (_, i) => {
        const part = bridge.studyPart(i);
        if (!part) throw Error('词库读取不完整');
        return part;
      });
      return committed.join('');
    },
    details(start) { return JSON.parse(bridge.studyDetails(start)); },
    save(snapshot, edits = []) {
      const parts = [];
      function append(text) {
        while (text.length > 65536) {
          const end = /[\uD800-\uDBFF]/.test(text[65535]) ? 65535 : 65536;
          parts.push(text.slice(0, end));
          text = text.slice(end);
        }
        if (text) parts.push(text);
      }
      // Keep metadata and groups of entries separate so a progress change
      // doesn't shift every following row.
      const {entryPool, ...meta} = snapshot;
      if (Array.isArray(entryPool)) {
        append(JSON.stringify(meta).slice(0,-1) + ',"entryPool":[');
        for (let i=0; i<entryPool.length; i+=16) {
          append((i ? ',' : '') + JSON.stringify(entryPool.slice(i,i+16)).slice(1,-1));
        }
        append(']}');
      } else append(JSON.stringify(snapshot));
      const changes = [];
      parts.forEach((part,i) => {
        if (part !== committed[i]) changes.push([i,part]);
      });
      if (!edits.length && !changes.length && parts.length === committed.length) return;
      if (!bridge.saveStudy(parts.length, JSON.stringify(changes), JSON.stringify(edits))) {
        throw Error('词库保存失败，请检查手机剩余空间。请勿卸载或清除应用数据。');
      }
      committed = parts;
    }
  };
})();

// Android transport, while the learning UI remains shared with the desktop edition.
(() => {
  const bridge = window.WordStepsNative;
  if (!bridge) return;
  const pending = new Map();
  let sequence = 0;
  const browserFetch = window.fetch.bind(window);
  window.wordStepsAndroidReply = (id, status, body) => {
    const complete = pending.get(id);
    if (!complete) return;
    pending.delete(id);
    complete(new Response(body, {status, headers:{'Content-Type':'application/json'}}));
  };

  function request(path, body) {
    let approved = false;
    if (['/api/passage','/api/repair-list','/api/repair-and-generate'].includes(path)) {
      const decision = window.studyJobs.beforeSend(path,body);
      if (decision.cached) return Promise.resolve(new Response(decision.cached,{status:200}));
      approved = decision.approved;
    }
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, resolve);
      try { bridge.request(id, path, body || '', approved); }
      catch (error) { pending.delete(id); reject(error); }
    });
  }

  window.fetch = async (path, options) => {
    if (typeof path !== 'string' || !/^\/(api|import)\//.test(path))
      return browserFetch(path, options);
    if (options?.body instanceof Blob) {
      const bytes = new Uint8Array(await options.body.arrayBuffer());
      const chunks = [];
      for (let i = 0; i < bytes.length; i += 12000)
        chunks.push(String.fromCharCode(...bytes.subarray(i, i + 12000)));
      return request(path, btoa(chunks.join('')));
    }
    return request(path, options?.body);
  };

  function addSettingsDialog() {
    const dialog = document.createElement('dialog');
    dialog.className = 'app-dialog ai-settings-dialog';
    dialog.setAttribute('aria-labelledby', 'aiSettingsTitle');
    dialog.setAttribute('aria-describedby', 'aiSettingsDescription');
    dialog.innerHTML = `
      <form autocomplete="off">
        <h2 id="aiSettingsTitle">AI 设置</h2>
        <p id="aiSettingsDescription">AI 用量由 DeepSeek 密钥所属账户计费。</p>
        <label for="aiSettingsKey">DeepSeek API 密钥</label>
        <div class="settings-key-field">
          <input id="aiSettingsKey" type="password" placeholder="输入密钥" autocomplete="off"
            autocapitalize="off" spellcheck="false" enterkeyhint="done">
          <button type="button" class="btn" data-show aria-pressed="false">显示</button>
        </div>
        <div class="settings-key-status">
          <span data-key-status role="status"></span>
          <button type="button" class="settings-remove" data-remove hidden>移除密钥</button>
        </div>
        <p class="dialog-error" role="alert" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn" data-cancel autofocus>取消</button>
          <button type="submit" class="btn primary">保存设置</button>
        </div>
      </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    const input = form.querySelector('input');
    const show = form.querySelector('[data-show]');
    const cancel = form.querySelector('[data-cancel]');
    const remove = form.querySelector('[data-remove]');
    const status = form.querySelector('[data-key-status]');
    const saveButton = form.querySelector('[type="submit"]');
    const error = form.querySelector('.dialog-error');
    let configured = false;
    let removing = false;
    let saving = false;

    const setVisibility = visible => {
      input.type = visible ? 'text' : 'password';
      show.textContent = visible ? '隐藏' : '显示';
      show.setAttribute('aria-pressed', String(visible));
    };
    const update = () => {
      const hasInput = Boolean(input.value.trim());
      status.textContent = removing ? '保存后将移除密钥' : configured ? '已保存密钥' : '尚未配置密钥';
      input.placeholder = configured && !removing ? '输入新密钥以替换' : '输入密钥';
      remove.hidden = !configured || hasInput;
      remove.textContent = removing ? '撤销移除' : '移除密钥';
      input.disabled = cancel.disabled = remove.disabled = saving;
      show.disabled = saving || !hasInput;
      saveButton.disabled = saving || (!hasInput && !removing);
      saveButton.textContent = saving ? '正在保存…' : '保存设置';
    };
    show.onclick = () => setVisibility(input.type === 'password');
    input.oninput = () => {
      if (input.value.trim()) removing = false;
      else setVisibility(false);
      error.hidden = true;
      update();
    };
    remove.onclick = () => {
      removing = !removing;
      error.hidden = true;
      update();
    };
    const dismiss = () => {
      input.value = '';
      setVisibility(false);
      dialog.close();
    };
    cancel.onclick = dismiss;
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (!saving) dismiss();
    });
    form.onsubmit = async event => {
      event.preventDefault();
      const key = input.value.trim();
      if (saving || (!key && !removing)) return;
      saving = true;
      error.hidden = true;
      update();
      try {
        const response = await request('/api/settings', JSON.stringify({key}));
        if (!response.ok) throw new Error();
        dismiss();
        toast(key ? '密钥已保存' : '已移除密钥');
      } catch {
        error.textContent = '密钥保存失败，请重试。';
        error.hidden = false;
      } finally {
        saving = false;
        update();
      }
    };
    return () => {
      if (dialog.open) return;
      configured = bridge.hasApiKey();
      removing = false;
      error.hidden = true;
      update();
      dialog.showModal();
    };
  }

  window.wordStepsCloseDialog = () => {
    const dialog = document.querySelector('dialog[open]');
    if (!dialog) return false;
    if (dialog.dispatchEvent(new Event('cancel', {cancelable:true}))) dialog.close();
    return true;
  };

  document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.classList.add('android-app');
    const settings = document.createElement('button');
    settings.className = 'btn';
    settings.type = 'button';
    settings.textContent = 'AI 设置';
    settings.onclick = addSettingsDialog();
    document.querySelector('.top-right').append(settings);
    const navigation = document.querySelector('.small-screen-nav');
    const reading = document.createElement('a');
    reading.href = '#content';
    reading.textContent = '学习';
    navigation.prepend(reading);
    for (const link of navigation.querySelectorAll('a')) link.textContent = link.textContent.replace(' ↓', '');
    speak = () => {
      const card = document.querySelector('#content .word-card');
      const entry = data.words[Number(card?.dataset.entryIndex)];
      if (entry) bridge.speak(entry.word);
    };
    document.getElementById('exportBtn').onclick = () => {
      if (!data.words.length) return toast('词库为空，先导入单词');
      const name = activeProject()?.name || '我的词库';
      bridge.exportWord(JSON.stringify({name, words:data.words, starred:data.starred}));
    };
  });
})();

// Android task state. The native journal persists accepted inputs and exact responses.
(() => {
  const bridge = window.WordStepsNative;
  if (!bridge) return;
  let active, online = true, done = 0, stopping = false, notified = false;
  let resuming = false, started = false;
  const allowed = new Set();
  const panel = document.createElement('section');
  panel.className = 'generation-panel';
  panel.innerHTML = '<p role="status"></p><button class="btn" type="button">继续任务</button> <button class="btn" type="button">放弃断点</button>';
  const [resume, discard] = panel.querySelectorAll('button');
  const pending = () => JSON.parse(bridge.pendingJob() || 'null');
  function render() {
    const job = active || pending();
    panel.hidden = !job;
    if (!job) return;
    const state = active ? stopping ? '正在暂停' : !started ? '正在本地核对' : online ? '后台运行中' : '网络不可用，联网后自动继续'
      : bridge.uncertainJob() ? '部分请求可能已计费，继续时先在本地核对' : '断点已保存，继续时先在本地核对';
    panel.querySelector('p').textContent = job.kind + ' · ' + state + (active ? ' · ' + done + ' / ' + job.total : '') +
      (active && !bridge.notificationsEnabled() ? '。允许词间发送通知后可在通知栏查看进度。' : '');
    resume.textContent = active ? '暂停任务' : '继续任务';
    resume.disabled = stopping;
    discard.hidden = !!active;
  }
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('aiStatus').before(panel);
    render();
    refreshGenerationRetries();
  });
  window.wordStepsNetwork = value => { online = value; render(); };
  discard.onclick = async () => {
    if (!active && await openActionDialog({title:'放弃断点？',description:'仅清除这次任务的临时结果。已保存的词卡不受影响。重新生成可能再次计费。',button:'放弃断点',danger:true})) {
      bridge.forgetJob();
      render();
      refreshGenerationRetries();
    }
  };
  resume.onclick = async () => {
    if (active) {
      stopping = true;
      bridge.pauseJob();
      render();
      return;
    }
    const job = pending();
    if (!job) return;
    if (job.project === STAR_PROJECT) openStarProject();
    else if (data.activeProjectId !== job.project) switchProject(job.project);
    const project = activeProject();
    if (!project || project.id !== job.project) return toast('原项目不存在，无法恢复');
    if (job.kind === '生成词条') {
      const offset = data.aiOffset?.id === job.id ? data.aiOffset.offset : 0;
      if (job.input.some(([i,w],n) => n >= offset && data.words[i]?.word !== w)) return toast('词表已改变，无法安全续传');
      await translateWords(job.input.map(pair => pair[0]),'',job);
    } else if (job.kind === '校正词表') {
      if (JSON.stringify(job.input) !== JSON.stringify(data.words.map(entry => entry.word))) return toast('词表已改变，无法安全续传');
      await repairListOnly(job);
    } else if (job.kind === '生成短文' || job.kind === '追加短文') {
      if (project.passage?.jobId === job.id) {
        bridge.forgetJob();
        render();
        return toast('本次短文已保存');
      }
      if (!job.input.every(word => data.words.some(entry => entry.word.trim() === word))) return toast('原词条已变化，无法继续');
      await generatePassage(job);
    } else if (project.passage?.body === job.input) await translateExistingPassage(project,project.passage,job);
    else toast('原短文已变化，无法继续');
  };
  window.studyJobs = {
    async authorize(path,payloads) {
      if (!resuming) return;
      const requests = new Map(), missing = new Map();
      let uncertain = 0;
      for (const payload of payloads) {
        const body = JSON.stringify(payload);
        const cached = bridge.cachedResult(path,body);
        if (cached || requests.has(body)) continue;
        requests.set(body,payload);
        if (cached === '') uncertain++;
        if (payload.entries) {
          for (const row of payload.entries) missing.set(row.index,row.text);
        } else if (payload.original) {
          payload.original.forEach((line,i) => missing.set(i,line));
        } else for (const word of payload.words) missing.set(word,word);
      }
      if (!requests.size) return;
      const entries = [...missing.values()];
      const context = '本地核对完成。本轮预计发送 ' + requests.size + ' 次请求。' +
        (uncertain ? '其中 ' + uncertain + ' 次未收到完整回执，重试可能重复计费。' :
          bridge.uncertainJob() ? '原任务有未确认的请求，重新提交相关词汇可能重复计费。' : '');
      const agreed = await confirmAiEstimate(active.kind,entries,context,{
        requests:requests.size, entries:[...requests.values()].flatMap(p => p.entries?.map(e => e.text) || p.original || p.words)
      });
      if (!agreed || stopping) throw new Error('本轮未发送新请求，已保留断点。');
      if (!started) {
        const error = bridge.beginJob(JSON.stringify(active));
        if (error) throw new Error(error);
        started = true;
        render();
      }
      for (const body of requests.keys()) allowed.add(path + ':' + body);
    },
    beforeSend(path,body) {
      if (!active || stopping) throw new Error('任务已暂停。');
      if (!resuming) return {approved:false};
      const cached = bridge.cachedResult(path,body);
      if (cached) {
        const result = JSON.parse(cached);
        delete result._usage;
        return {cached:JSON.stringify(result)};
      }
      if (stopping || !allowed.delete(path + ':' + body)) throw new Error('请求未经确认，已暂停。');
      return {approved:true};
    },
    *cachedPassages() {
      for (let i = 0; ; i++) {
        const raw = bridge.cachedPassage(i);
        if (!raw) return;
        yield JSON.parse(raw);
      }
    },
    begin(kind,input,total,prior) {
      if (active || (!prior && pending())) {
        toast('请先继续或放弃上次任务');
        return false;
      }
      const job = prior || {schedule:2,kind,input,total,id:Date.now(),project:data.activeProjectId};
      const error = prior ? '' : bridge.beginJob(JSON.stringify(job));
      if (error) { showAiStatus(error); render(); return false; }
      resuming = !!prior;
      started = !prior;
      allowed.clear();
      active = job;
      notified = false;
      done = 0;
      stopping = false;
      render();
      if (started && !bridge.notificationsEnabled()) bridge.enableNotifications();
      return true;
    },
    progress(value) {
      if (!active) return;
      done = value;
      bridge.jobProgress(value);
      render();
    },
    ready() {
      notified = true;
      bridge.endJob(false,'校正建议已准备好，点击核对');
    },
    get id() { return active?.id; },
    get hasPending() { return !!active || !panel.hidden; },
    finish(success, message) {
      if (!active) return;
      if (resuming && !started && success) toast('本地核对完成，未调用 AI');
      if (notified || !started) {
        if (success) bridge.forgetJob();
      } else bridge.endJob(success,message || (success ? '处理完成，点击查看' : '任务暂停，打开词间继续'));
      active = null;
      resuming = started = false;
      allowed.clear();
      stopping = false;
      render();
    },
    get paused() { return stopping; }
  };
})();
