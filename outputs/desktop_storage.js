// The desktop server prepends this adapter to the shared application.
// A save must commit before the generation loop advances its checkpoint.
(() => {
  let key, profile, legacy, rev, committed;
  function request(fields) {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/study', false);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.send(JSON.stringify({profile, ...fields}));
    if (xhr.status !== 200) throw Error('词库读写失败，请检查启动器和磁盘空间。');
    const result = JSON.parse(xhr.responseText);
    if (result.conflict) throw Error('其他页面已更新词库，请刷新后继续。');
    return result;
  }
  window.studyStorage = {
    load(storageKey) {
      key = storageKey;
      const raw = localStorage.getItem(key);
      const migrated = /^sqlite:[0-9a-f]{32}$/.test(raw);
      profile = migrated ? raw.slice(7) : crypto.randomUUID().replaceAll('-', '');
      legacy = migrated ? null : raw;
      const result = request({});
      rev = result.rev;
      committed = result.parts;
      if (migrated && (!rev || !committed.length)) throw Error('找不到原词库文件');
      return migrated ? committed.join('') : legacy;
    },
    details(start) { return request({start,rev}).details; },
    save(snapshot, edits = []) {
      const parts = [];
      if (Array.isArray(snapshot.entryPool)) {
        const {entryPool, ...meta} = snapshot;
        parts.push(JSON.stringify(meta).slice(0,-1) + ',"entryPool":[');
        for (let i=0; i<entryPool.length; i+=32) {
          parts.push((i ? ',' : '') + JSON.stringify(entryPool.slice(i,i+32)).slice(1,-1));
        }
        parts.push(']}');
      } else parts.push(JSON.stringify(snapshot));
      const changes = [];
      parts.forEach((part,i) => {
        if (part !== committed[i]) changes.push([i,part]);
      });
      if (!edits.length && !changes.length && committed.length === parts.length) return;
      const result = request({rev, count:parts.length, changes, legacy, edits});
      // Only replace the browser copy after SQLite commits both the original
      // and the active snapshot. Replacing the same key works even at quota.
      if (!rev) localStorage.setItem(key, 'sqlite:' + profile);
      legacy = null;
      committed = parts;
      rev = result.rev;
    }
  };
})();
