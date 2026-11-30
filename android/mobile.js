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
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, resolve);
      try { bridge.request(id, path, body || ''); }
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
