// Core state and study cards
const seed=[
{word:'curious',phonetic:'/ˈkjʊriəs/',meaning:'好奇的；求知欲强的',definition:'Wanting to know or learn more about something.',example:'Children are naturally curious about the world around them.',translation:'孩子们天生对周围的世界充满好奇。',category:'形容词'},
{word:'wander',phonetic:'/ˈwɑːndər/',meaning:'漫步；闲逛；走神',definition:'To walk around slowly without a particular direction or purpose.',example:'We spent the afternoon wandering through the old town.',translation:'我们整个下午都在老城区漫步。',category:'动词'},
{word:'ordinary',phonetic:'/ˈɔːrdneri/',meaning:'普通的；平凡的',definition:'Not unusual or different in any way; normal.',example:'It was an ordinary morning until something unexpected happened.',translation:'那原本是一个普通的早晨，直到意外发生。',category:'形容词'},
{word:'gather',phonetic:'/ˈɡæðər/',meaning:'聚集；收集；采集',definition:'To come together in one place, or to collect things from different places.',example:'She gathered a few wild flowers on her walk home.',translation:'她回家路上采了几朵野花。',category:'动词'},
{word:'gentle',phonetic:'/ˈdʒentl/',meaning:'温和的；轻柔的',definition:'Kind, calm, and careful not to hurt or upset anyone.',example:'A gentle breeze came through the open window.',translation:'一阵轻柔的微风从敞开的窗户吹进来。',category:'形容词'},
{word:'discover',phonetic:'/dɪˈskʌvər/',meaning:'发现；找到',definition:'To find something or learn about it for the first time.',example:'We discovered a quiet little café around the corner.',translation:'我们在拐角处发现了一家安静的小咖啡馆。',category:'动词'},
{word:'patient',phonetic:'/ˈpeɪʃnt/',meaning:'有耐心的；病人',definition:'Able to wait calmly without becoming upset or annoyed.',example:'Learning a language takes time, so be patient with yourself.',translation:'学习一门语言需要时间，所以要对自己有耐心。',category:'形容词'},
{word:'bright',phonetic:'/braɪt/',meaning:'明亮的；聪明的；欢快的',definition:'Full of light, or showing intelligence and a positive feeling.',example:'Her bright smile made everyone feel welcome.',translation:'她灿烂的笑容让每个人都感到宾至如归。',category:'形容词'}];
// The directory needs words and senses, but not the much larger study cards.
// Keep one object per shared entry, even when its detail page is evicted.
function pagedStudyStorage(store) {
  const fields = ['definition','example','translation','collocations','examples',
    'usage_note','memory_tip','word_family','synonyms','antonyms'];
  const pages = new Map(), records = new WeakMap();
  let live = new Set(), nextId = 1;
  function details(record) {
    if (record.dirty) return record.dirty;
    if (!record.id) return {};
    const start = record.id - record.id % 16;
    let page = pages.get(start);
    if (!page) {
      page = store.details(start);
      if (!page) throw Error('读取词条详情失败，请重新打开词间。');
      if (pages.size >= 8) pages.delete(pages.keys().next().value);
    }
    pages.delete(start);
    pages.set(start,page);
    if (!page[record.id]) throw Error('词条详情缺失，已停止读取。');
    return page[record.id];
  }
  const card = {
    get detailReady() {
      const record = records.get(this);
      return record.dirty ? hasStudyDetails(record.dirty) : record.ready;
    },
    toJSON() { return {...this,...details(records.get(this))}; }
  };
  for (const key of fields) {
    Object.defineProperty(card,key,{
      get() { return details(records.get(this))[key]; },
      set(value) {
        const record = records.get(this);
        if (!record.dirty) record.dirty = {...details(record)};
        record.dirty[key] = value;
      }
    });
  }
  function attach(entry,id,ready=false) {
    const record = {id,ready,dirty:null};
    for (const key of fields) {
      if (!Object.hasOwn(entry,key)) continue;
      if (!record.dirty) record.dirty = {};
      record.dirty[key] = entry[key];
      delete entry[key];
    }
    records.set(entry,record);
    Object.setPrototypeOf(entry,card);
    return record;
  }
  return {
    load(key) {
      const raw = store.load(key);
      if (raw === null) return null;
      const state = JSON.parse(raw);
      if (state.detailVersion === 1) {
        nextId = state.nextDetailId;
        if (!Number.isSafeInteger(nextId) || nextId < 1) throw Error('Invalid detail counter');
        for (const entry of state.entryPool) {
          const id = entry._detailId ?? 0;
          if (!Number.isInteger(id) || id < 0 || id >= nextId || live.has(id)) throw Error('Invalid detail id');
          if (id) live.add(id);
          delete entry._detailId;
          attach(entry,id,entry._detailReady === true);
          delete entry._detailReady;
        }
        delete state.detailVersion;
        delete state.nextDetailId;
      }
      return state;
    },
    save(snapshot) {
      if (!Array.isArray(snapshot.entryPool)) return store.save(snapshot);
      const edits = [], pending = [], retained = new Set();
      const entryPool = snapshot.entryPool.map(entry => {
        const record = records.get(entry) || attach(entry,0);
        if (record.dirty) {
          if (!record.id) record.id = nextId++;
          edits.push([record.id,JSON.stringify(record.dirty)]);
          pending.push(record);
        }
        if (record.id) retained.add(record.id);
        return record.id ? {...entry,_detailId:record.id,_detailReady:entry.detailReady} : {...entry};
      });
      for (const id of live) if (!retained.has(id)) edits.push([id,null]);
      // A failed commit leaves dirty cards in memory for the next save.
      store.save({...snapshot,entryPool,detailVersion:1,nextDetailId:nextId},edits);
      live = retained;
      for (const [id] of edits) pages.delete(id - id % 16);
      for (const record of pending) {
        record.ready = hasStudyDetails(record.dirty);
        record.dirty = null;
      }
    }
  };
}
if (window.studyStorage?.details) window.studyStorage = pagedStudyStorage(window.studyStorage);
const KEY='wordsteps.v1';let data=load(),idx=0,query='',searchPreview=false;const $=s=>document.querySelector(s);
function load() {
  try {
    const raw = window.studyStorage ? window.studyStorage.load(KEY) : localStorage.getItem(KEY);
    if (raw === null) return {words:[],known:[],streak:0,lastDay:'',todayDone:0,today:''};
    const state = readStudySnapshot(raw);
    if (!Array.isArray(state?.words)) throw Error('Invalid study snapshot');
    if (window.studyStorage) persistStudy(state);
    return state;
  } catch (error) {
    document.body.textContent = '词库读取或迁移失败，已停止写入。请检查设备剩余空间后重启，请勿卸载或清除应用数据。';
    throw error;
  }
}
function persistStudy(state) {
  if (window.studyStorage) return writeStudySnapshot(state, window.studyStorage);
  localStorage.setItem(KEY, writeStudySnapshot(state));
}
function save(){persistStudy(data)}
function esc(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}function toast(s){let t=$('#toast');t.textContent=s;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2200)}function learningDate(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
}

function setDay() {
  const date = new Date();
  $('#todayLabel').textContent = new Intl.DateTimeFormat('zh-CN', {
    month:'long', day:'numeric', weekday:'long'
  }).format(date);
  const today = learningDate(date);
  if (data.today !== today) {
    data.today = today;
    data.todayDone = 0;
    data.todayReviewed = [];
  }
  save();
}

function readStudySnapshot(raw) {
  const state = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (state?.wordStorageVersion !== 2 || !Array.isArray(state.entryPool)) return state;
  const {entryPool, ...study} = state;
  const resolve = refs => (refs || []).map(id => entryPool[id]).filter(entry => entry && typeof entry.word === 'string');
  study.words = resolve(study.wordRefs);
  delete study.wordRefs;
  for (const project of study.projects || []) {
    project.words = resolve(project.wordRefs);
    delete project.wordRefs;
  }
  return study;
}

function writeStudySnapshot(state, storage) {
  if (state.wordStorageVersion !== 2) return storage ? storage.save(state) : JSON.stringify(state);
  const entryPool = [];
  const ids = new Map();
  const pack = record => {
    const {words, ...rest} = record;
    const wordRefs = (words || []).map(entry => {
      if (!ids.has(entry)) {
        ids.set(entry, entryPool.length);
        entryPool.push(entry);
      }
      return ids.get(entry);
    });
    return {...rest, wordRefs};
  };
  const snapshot = pack(state);
  snapshot.projects = (state.projects || []).map(pack);
  snapshot.entryPool = entryPool;
  return storage ? storage.save(snapshot) : JSON.stringify(snapshot);
}

function reviewKey(word) {
  return word.trim().toLowerCase();
}

function numberWords(entries) {
  const numbers = new Map();
  for (const {word} of entries) {
    const key = reviewKey(word);
    if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
  }
  return numbers;
}

function viewedToday() {
  return new Set(data.today === learningDate() ? (data.todayReviewed || []).map(reviewKey) : []);
}

function browseLabel(entry, reviewed) {
  if (!entry.viewedEver) return {kind:'never', text:'从未浏览'};
  if (!reviewed.has(reviewKey(entry.word))) return {kind:'today', text:'今日未浏览'};
  return {kind:'', text:''};
}

function renderLearningProgress() {
  const words = new Set(), learned = new Set();
  for (const entry of data.words) {
    const key = reviewKey(entry.word);
    words.add(key);
    if (entry.viewedEver) learned.add(key);
  }
  const reviewed = viewedToday();
  const viewed = [...words].filter(word => reviewed.has(word)).length;
  const percent = words.size ? Math.round(viewed / words.size * 100) : 0;
  $('#progressCount').textContent = viewed + ' / ' + words.size;
  $('#progressFill').style.width = percent + '%';
  $('#progressPct').textContent = percent + '%';
  const totalPercent = words.size ? Math.round(learned.size / words.size * 100) : 0;
  $('#totalProgressCount').textContent = learned.size + ' / ' + words.size;
  $('#totalProgressFill').style.width = totalPercent + '%';
  $('#totalProgressPct').textContent = totalPercent + '%';
  $('#totalLearningProgress').setAttribute('aria-valuenow', totalPercent);
  const countNote = $('#progressCountNote');
  countNote.hidden = data.words.length === words.size;
  countNote.textContent = countNote.hidden ? '' :
    '共 ' + data.words.length + ' 张词卡，同拼写共用编号，进度按 ' + words.size + ' 个词统计。';
  const streak = $('#content .streak-num');
  if (streak) streak.textContent = data.streak || 0;
  const remaining = words.size - viewed;
  $('#unreadWordCount').textContent = remaining ? '今日还有 ' + remaining + ' 个词未浏览' : '今日词汇已全部浏览';
  $('#unreadWordTools').hidden = !words.size;
  $('#nextUnreadWord').disabled = !remaining;
  for (const button of document.querySelectorAll('#wordList [data-word-index]')) {
    const entry = data.words[Number(button.dataset.wordIndex)];
    const label = button.querySelector('.unread-word-label');
    if (!entry || !label) continue;
    const {kind, text} = browseLabel(entry, reviewed);
    label.hidden = !kind;
    label.dataset.browse = kind;
    label.textContent = text;
  }
  const undo = $('#undoWordReview');
  const card = $('#content .word-card');
  const entry = data.words[Number(card?.dataset.entryIndex)];
  const word = entry?.word;
  if (undo) undo.disabled = !word || !reviewed.has(reviewKey(word));
  const undoTotal = $('#undoTotalReview');
  if (undoTotal) undoTotal.disabled = !entry?.viewedEver;
}

function openNextUnreadWord() {
  const reviewed = viewedToday();
  const start = Number($('#content .word-card')?.dataset.entryIndex ?? -1);
  for (let step = 1; step <= data.words.length; step++) {
    const index = (start + step) % data.words.length;
    if (reviewed.has(reviewKey(data.words[index].word))) continue;
    query = '';
    searchPreview = false;
    idx = index;
    update();
    $('#content .word-title')?.scrollIntoView({block:'nearest'});
    return;
  }
}

function recordWordReview(entry) {
  if (data.today !== learningDate()) setDay();
  const reviewed = new Set((data.todayReviewed || []).map(reviewKey));
  const key = reviewKey(entry.word);
  if (reviewed.has(key)) return;
  reviewed.add(key);
  data.todayReviewed = [...reviewed];
  data.todayDone = reviewed.size;
  if (data.lastDay !== data.today) {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    data.streak = data.lastDay === learningDate(yesterday) ? (data.streak || 0) + 1 : 1;
    data.lastDay = data.today;
  }
  syncEntryReview(entry, true);
  return true;
}

function restoreTotalProgress() {
  if (data.totalProgressVersion === 1) return;
  for (const project of [...(data.projects || []), data]) {
    const reviewed = new Set((project.todayReviewed || []).map(reviewKey));
    for (const entry of project.words || []) {
      if (reviewed.has(reviewKey(entry.word))) entry.viewedEver = true;
    }
  }
  data.totalProgressVersion = 1;
}

function syncEntryReview(entry, viewed) {
  const today = learningDate();
  const key = reviewKey(entry.word);
  for (const project of data.projects) {
    if (project.id === data.activeProjectId || !project.words.includes(entry)) continue;
    if (!viewed && project.today !== today) continue;
    const reviewed = new Set(project.today === today ? (project.todayReviewed || []).map(reviewKey) : []);
    if (viewed) reviewed.add(key);
    else reviewed.delete(key);
    project.today = today;
    project.todayReviewed = [...reviewed];
    project.todayDone = reviewed.size;
  }
}

function restoreSharedReviews() {
  const today = learningDate();
  const seen = new WeakSet();
  for (const project of data.projects) {
    if (project.today !== today) continue;
    const reviewed = new Set((project.todayReviewed || []).map(reviewKey));
    for (const entry of project.words) {
      if (reviewed.has(reviewKey(entry.word))) seen.add(entry);
    }
  }
  let changed = false;
  for (const project of data.projects) {
    const reviewed = new Set(project.today === today ? (project.todayReviewed || []).map(reviewKey) : []);
    const before = reviewed.size;
    for (const entry of project.words) {
      if (seen.has(entry)) reviewed.add(reviewKey(entry.word));
    }
    if (reviewed.size === before) continue;
    const state = {today, todayReviewed:[...reviewed], todayDone:reviewed.size};
    Object.assign(project, state);
    if (project.id === data.activeProjectId) Object.assign(data, state);
    changed = true;
  }
  if (changed) save();
}

let reviewSaveTimer = 0;

function flushViewedWords() {
  if (!reviewSaveTimer) return;
  clearTimeout(reviewSaveTimer);
  reviewSaveTimer = 0;
  save();
}

function saveViewedWords() {
  if (data.activeProjectId === STAR_PROJECT) {
    data.starredReview = {
      today:data.today, todayReviewed:data.todayReviewed, streak:data.streak, lastDay:data.lastDay
    };
  }
  clearTimeout(reviewSaveTimer);
  reviewSaveTimer = setTimeout(flushViewedWords, 450);
  renderLearningProgress();
}

window.addEventListener('pagehide', flushViewedWords);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushViewedWords();
});

let undoneVisit = null;
let undoneTotalVisit = null;

function isUndoneVisit(word) {
  return undoneVisit?.projectId === data.activeProjectId
    && undoneVisit.key === reviewKey(word)
    && undoneVisit.day === learningDate();
}

function undoCurrentWordReview(entry) {
  const word = entry.word;
  const reviewed = viewedToday();
  const key = reviewKey(word);
  if (!reviewed.delete(key)) return;
  undoneVisit = {projectId:data.activeProjectId, key, day:learningDate()};
  data.todayReviewed = [...reviewed];
  data.todayDone = reviewed.size;
  syncEntryReview(entry, false);
  saveViewedWords();
  toast('已撤销「' + word + '」的浏览记录');
}

function undoTotalWordReview(entry) {
  if (!entry.viewedEver) return;
  delete entry.viewedEver;
  undoneTotalVisit = entry;
  save();
  renderLearningProgress();
  toast('已从总进度撤销「' + entry.word + '」');
}

function renderStudyCard(wordNumbers){let words=data.words,known=new Set(data.known);$('#navTotal').textContent=words.length;$('#listTotal').textContent=words.length;$('#navKnown').textContent=known.size;$('#listKnown').textContent=known.size;$('#listLearning').textContent=Math.max(0,words.length-known.size);const search=query.toLowerCase();const filtered=search?words.reduce((indices,entry,i)=>{if((entry.word+' '+(entry.meaning||'')).toLowerCase().includes(search))indices.push(i);return indices;},[]):null;const visibleCount=filtered?filtered.length:words.length;if(idx>=visibleCount)idx=0;const entryIndex=filtered?filtered[idx]:idx;const w=words[entryIndex];const nextEntry=words[filtered?(filtered[idx+1]??filtered[0]):(idx+1<words.length?idx+1:0)];if(!w){$('#content').innerHTML=words.length?`<input class="searchbox" id="searchInput" placeholder="⌕  搜索单词或释义" value="${esc(query)}"><div class="card empty"><div class="empty-icon">⌕</div><h2>没有找到这个单词</h2><p>试试其他关键词，或清空搜索继续学习。</p><button class="btn" id="clearSearch">清空搜索</button></div>`:`<div class="card empty"><h2>从你的第一组单词开始</h2><p>导入 Excel（.xlsx）、Word（.docx）、CSV、TSV 或 TXT 单词表，开始逐词学习。也可以先体验内置的示例词表。</p><button class="btn primary" id="emptyImport">＋　导入单词表</button> <button class="btn" id="emptySample">看看示例</button></div>`;bindSearch();$('#emptyImport')?.addEventListener('click',openModal);$('#emptySample')?.addEventListener('click',()=>{data.words=seed.map(x=>({...x}));data.known=[];idx=0;save();update();toast('已载入 8 个示例单词')});return}
const wordNumber = wordNumbers.get(reviewKey(w.word));
$('#content').innerHTML=`<input class="searchbox" id="searchInput" placeholder="⌕  搜索单词或释义" value="${esc(query)}"><div class="workspace"><article class="card word-card" data-entry-index="${entryIndex}"><div class="card-top"><span class="tag ${known.has(w.word)?'known-tag':''}">${known.has(w.word)?'✓ 已掌握':esc(w.category||'今日单词')}</span><div style="display:flex;align-items:center;gap:13px"><button class="btn" id="editWord" style="padding:6px 9px;font-size:10px">✎ 编辑</button><span class="word-num">${String(wordNumber).padStart(2,'0')} <span style="color:#c3c1b6">/ ${wordNumbers.size}</span></span></div></div><div class="word-main"><h2 class="word-title">${wordNumber}. ${esc(w.word)}</h2><button class="sound-btn" id="speak" title="播放发音">◖))</button></div><div class="phonetic">${esc(w.phonetic||'添加音标')}</div><div class="meaning">${esc(senseSummary(w))}</div><div class="divider"></div><div class="detail"><div class="detail-head">英文释义：</div><p>${esc(w.definition||'等待 AI 生成英文释义。')}</p></div><div class="detail"><div class="detail-head">常见搭配：</div>${Array.isArray(w.collocations)&&w.collocations.length?'<ul class="collocations">'+w.collocations.map(c=>'<li><span>'+esc(typeof c==='string'?c:c.phrase||'')+'</span>'+(typeof c==='object'&&c.meaning?'：'+esc(c.meaning):'')+'</li>').join('')+'</ul>':'<p>等待 AI 生成常见搭配。</p>'}</div><div class="detail"><div class="detail-head">例句：</div><div class="example"><p>${esc(w.example||'等待 AI 生成例句。')}</p><div class="translation">${esc(w.translation||'例句翻译')}</div></div></div><footer class="card-footer"><div class="kbd">快捷键 <kbd>←</kbd><kbd>→</kbd> 切换　<kbd>空格</kbd> 发音</div><div class="controls"><button class="round-btn" id="prev" title="上一个">←</button><button class="round-btn" id="next" title="下一个">→</button><button class="know-btn ${known.has(w.word)?'done':''}" id="know">${known.has(w.word)?'✓ 已掌握':'记住了 ✓'}</button></div></footer></article><aside class="right-col"><section class="card small-card"><div class="small-title">学习连续日</div><div class="streak"><div class="streak-num">${data.streak||0}</div><div class="streak-unit">天<br>保持节奏</div></div><div class="week">${['一','二','三','四','五','六','日'].map((d,i)=>`<div class="day ${i===((new Date().getDay()+6)%7)?'today active':''}"><b>${i===((new Date().getDay()+6)%7)?'✓':d}</b>${d}</div>`).join('')}</div></section><section class="card small-card"><div class="small-title">接下来学习<span>${Math.max(0,visibleCount-idx-1)} 个词</span></div><div class="next-word"><div class="next-initial">${esc(nextEntry.word.slice(0,1))}</div><div class="next-text"><strong>${esc(nextEntry.word)}</strong><div>${esc(shortPOS(nextEntry.part_of_speech||nextEntry.category)||'词性待补全')}</div></div><span class="next-arrow">›</span></div></section><section class="card small-card project-card"><div class="small-title">项目区 <span id="projectCount">0 个词表</span></div><p class="project-hint">按单词表分项目整理，切换项目查看对应词汇。</p><div class="project-list" id="projectList"></div><button class="btn" id="newProject" style="width:100%;justify-content:center;margin-top:12px">＋ 新建项目</button></section></aside></div>`;
bindSearch();$('#prev').onclick=()=>move(-1);$('#next').onclick=()=>move(1);$('#speak').onclick=speak;$('#editWord').onclick=()=>editWord(entryIndex);}
function confirmSearchWord() {
  if (!searchPreview || !$('#content .word-card')) return;
  searchPreview = false;
  const button = $('#confirmSearchWord');
  if (button) button.hidden = true;
  $('#searchInput')?.blur();
  observeStudyWord();
}

function bindSearch() {
  const input = $('#searchInput');
  if (!input) return;
  function updatePreview() {
    if (!input.isConnected || query === input.value) return;
    searchPreview = true;
    query = input.value;
    idx = 0;
    const start = input.selectionStart, end = input.selectionEnd;
    update();
    const next = $('#searchInput');
    next?.focus({preventScroll:true});
    next?.setSelectionRange(start, end);
  }
  input.oninput = event => { if (!event.isComposing) updatePreview(); };
  input.oncompositionend = updatePreview;
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      confirmSearchWord();
    }
  };
  if (searchPreview && $('#content .word-card')) {
    const row = document.createElement('div');
    row.className = 'search-preview-row';
    input.before(row);
    row.append(input);
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'btn';
    confirm.id = 'confirmSearchWord';
    confirm.textContent = '打开词条 ↵';
    confirm.onclick = confirmSearchWord;
    row.append(confirm);
  }
  $('#clearSearch')?.addEventListener('click', () => {
    input.value = '';
    updatePreview();
  });
}
function move(d){let n=data.words.filter(w=>(w.word+' '+w.meaning).toLowerCase().includes(query.toLowerCase())).length;idx=(idx+d+n)%n;update()}function speak(){let w=data.words.filter(w=>(w.word+' '+w.meaning).toLowerCase().includes(query.toLowerCase()))[idx];if(!w)return;if('speechSynthesis'in window){speechSynthesis.cancel();let u=new SpeechSynthesisUtterance(w.word);u.lang='en-US';speechSynthesis.speak(u)}else toast('当前浏览器暂不支持语音播放')}function openModal(){$('#modalBg').showModal()}function closeModal(){$('#modalBg').close()}
function editWord(i){let w=data.words[i],fields=[['phonetic','音标','/ˈwɜːrd/',''],['part_of_speech','英文词性','noun',''],['meaning','中文释义','输入单词释义',''],['definition','英文释义','用简单英文解释这个词','wide'],['collocations','常见搭配','每行一条，如 business consultant：商业顾问','wide'],['example','英文例句','用这个词造句','wide'],['translation','例句翻译','输入例句中文翻译','wide'],['category','中文词性','例如：名词','']];$('#editFields').innerHTML=fields.map(([k,label,ph,wide])=>{let value=k==='collocations'&&Array.isArray(w[k])?w[k].map(c=>typeof c==='string'?c:(c.phrase||'')+(c.meaning?'：'+c.meaning:'')).join('\n'):(w[k]||'');return `<label class="${wide}">${label}${['definition','example','collocations'].includes(k)?`<textarea data-key="${k}" placeholder="${ph}">${esc(value)}</textarea>`:`<input data-key="${k}" value="${esc(value)}" placeholder="${ph}">`}</label>`}).join('');$('#editBg').showModal();$('#saveEdit').onclick=()=>{document.querySelectorAll('#editFields [data-key]').forEach(el=>{let k=el.dataset.key,v=el.value.trim();if(k==='collocations'){w[k]=v.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{let p=line.split(/[：:]/);return {phrase:p.shift().trim(),meaning:p.join('：').trim()}})}else w[k]=v});save();$('#editBg').close();update();toast('单词内容已保存')}}function closeEdit(){$('#editBg').close()}$('#closeEdit').onclick=closeEdit;$('#cancelEdit').onclick=closeEdit;
function parseCSV(text,delimiter){let rows=[],row=[],cell='',q=false;for(let i=0;i<text.length;i++){let c=text[i];if(c==='"'&&q&&text[i+1]==='"'){cell+='"';i++}else if(c==='"')q=!q;else if(c===delimiter&&!q){row.push(cell.trim());cell=''}else if((c==='\n'||c==='\r')&&!q){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell.trim());if(row.some(x=>x))rows.push(row);row=[];cell=''}else cell+=c}row.push(cell.trim());if(row.some(x=>x))rows.push(row);return rows}function importText(text,name){let delim=name.endsWith('.tsv')?'\t':(name.endsWith('.csv')?(text.split('\n')[0].match(/;/g)||[]).length> (text.split('\n')[0].match(/,/g)||[]).length?';':',':null);let rows;if(Array.isArray(text))rows=text;else if(delim)rows=parseCSV(text.replace(/^\uFEFF/,''),delim);else rows=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>[x]);if(!rows.length){toast('文件里没有可导入的单词');return}let keys={word:['word','words','headword','单词','英文','english','词汇','vocabulary','单词/短语','短语'],phonetic:['phonetic','音标','发音','ipa'],meaning:['meaning','释义','中文释义','中文','翻译','意思','中文解释'],definition:['definition','英文解释','英文释义','解释','定义'],example:['example','例句','例句英文','sentence'],translation:['translation','例句翻译','中文例句','译文'],part_of_speech:['part_of_speech','part of speech','英文词性','english pos'],collocations:['collocations','common collocations','常见搭配','搭配'],category:['category','词性','中文词性','pos']};let norm=s=>s.toLowerCase().replace(/[\s_*\-]/g,'');const officeFile=Array.isArray(text); const headerIndex=officeFile?rows.slice(0,12).findIndex((row,index)=>(index===0||row.filter(Boolean).length>1)&&row.some(cell=>keys.word.some(alias=>norm(alias)===norm(cell)))):-1;let header=rows[Math.max(headerIndex,0)].map(norm),col={};for(let [k,aliases]of Object.entries(keys)){let a=aliases.map(norm);col[k]=header.findIndex(v=>a.includes(v))}let hasHeader=col.word>=0;if(!hasHeader){col={word:0,phonetic:1,meaning:2,definition:3,example:4,translation:5,category:6}}let records=rows.slice(hasHeader?Math.max(headerIndex,0)+1:0).map(r=>{let o={}; const row=officeFile&&!hasHeader&&/^\d+$/.test(r[0])?r.slice(1):r;for(let k of Object.keys(keys))o[k]=row[col[k]]||'';return o}).filter(x=>x.word);const existing = new Set(data.words.map(w => reviewKey(w.word)));
records = records.flatMap(entry => {
  const parts = listWords(entry.word);
  return parts ? parts.map((word, i) => i ? {word} : {...entry, word}) : [entry];
});
normalizeImportedGloss(records);
const importedRows = new Set();
const added = records.filter(entry => {
  const word = reviewKey(entry.word);
  if (!isVocabularyRow(entry.word) || existing.has(word)) return false;
  const rowKey = JSON.stringify(Object.entries({...entry, word}).filter(([,value]) => value));
  if (importedRows.has(rowKey)) return false;
  importedRows.add(rowKey);
  return true;
});
data.words.push(...added);save();idx=Math.max(0,data.words.length-added.length);query='';searchPreview=false;closeModal();update();toast(added.length?`已导入 ${added.length} 个单词${records.length>added.length?'（重复单词已跳过）':''}`:'没有新单词（可能都已在词库中）')}
$('#openImport').onclick=openModal;$('#emptyImport')?.addEventListener('click',openModal);$('#closeModal').onclick=closeModal;$('#cancelImport').onclick=closeModal;$('#fileInput').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const name = file.name.toLowerCase();
  const format = name.split('.').pop();
  try {
    if (format === 'xlsx' || format === 'docx') {
      if (location.protocol === 'file:') throw new Error('请用词间启动器打开后导入 Office 文件');
      if (file.size > 12 * 1024 * 1024) throw new Error('请选择 12 MB 以内的词表文件');
      const response = await fetch('/import/' + format, {method:'POST', body:file});
      if (response.status === 404) throw new Error('请重启词间后再导入 Office 文件');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '无法读取词表');
      if (!result.rows?.length) throw new Error('文件中没有找到可导入的词表');
      if (!document.getElementById('modalBg').open) return;
      importText(result.rows, name);
    } else if (['csv','tsv','txt'].includes(format)) {
      importText(await file.text(), name);
    } else {
      throw new Error('请选择 XLSX、DOCX、CSV、TSV 或 TXT 文件');
    }
  } catch (error) { toast(error.message || '无法导入词表'); }
};
$('#sampleBtn').onclick=()=>{data.words=seed.map(x=>({...x}));data.known=[];data.todayDone=0;data.todayReviewed=[];idx=0;query='';searchPreview=false;save();closeModal();update();toast('已载入 8 个示例单词')};$('#exportBtn').onclick = async () => {
  if (!data.words.length) { toast('词库为空，先导入单词'); return; }
  if (location.protocol === 'file:') { toast('请通过 WordSteps 启动器打开后导出'); return; }
  const name = activeProject()?.name || '我的词库';
  const button = $('#exportBtn');
  button.disabled = true;
  try {
    const response = await fetch('/export/vocabulary.docx', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name, words:data.words, starred:data.starred})
    });
    if (!response.ok) {
      if (response.status === 404) throw new Error('请重新启动 WordSteps 后再导出');
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || 'Word 文档生成失败');
    }
    downloadVocabulary(await response.blob(), name, ' 词汇表.docx');
    toast('Word 词汇表已导出');
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
};
document.addEventListener('keydown',e=>{if ($('dialog[open]')) return;if(['INPUT','TEXTAREA'].includes(document.activeElement.tagName))return;if(e.key==='ArrowRight')move(1);if(e.key==='ArrowLeft')move(-1);if(e.code==='Space'){e.preventDefault();speak()}});restoreTotalProgress();setDay();

function downloadVocabulary(blob, name, suffix) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = (name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || '我的词库') + suffix;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

$('#exportWordsBtn').onclick = () => {
  const words = data.words.map(entry => entry.word.trim().replace(/[\r\n]+/g, ' ')).filter(Boolean);
  if (!words.length) return toast('词库为空，先导入单词');
  const name = activeProject()?.name || '我的词库';
  const counts = new Map();
  for (const word of words) {
    const key = reviewKey(word);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const duplicates = [...counts].filter(([, count]) => count > 1);
  const dialog = $('#wordsDialog');
  $('#wordsSummary').textContent = `${name} · ${words.length} 张词卡，${counts.size} 个不同拼写。` +
    (duplicates.length ? `其中 ${duplicates.length} 个词重复出现，共多出 ${words.length - counts.size} 张卡。` : '没有重复词。');
  const preview = $('#duplicatePreview');
  preview.hidden = !duplicates.length;
  preview.textContent = duplicates.map(([key, count]) => `${key}  × ${count}`).join('\n');
  const saveWords = onlyDuplicates => {
    const rows = onlyDuplicates ? words.filter(word => counts.get(reviewKey(word)) > 1) : words;
    const text = rows.join('\r\n') + '\r\n';
    const suffix = onlyDuplicates ? ' 重复单词' : ' 单词';
    if (window.WordStepsNative) window.WordStepsNative.exportText(name + suffix, text);
    else downloadVocabulary(new Blob([text], {type:'text/plain;charset=utf-8'}), name, suffix + '.txt');
  };
  const repeated = dialog.querySelector('[value="duplicates"]');
  repeated.hidden = !duplicates.length;
  repeated.onclick = () => saveWords(true);
  dialog.querySelector('[value="all"]').onclick = () => saveWords(false);
  dialog.onclose = () => {
    repeated.onclick = dialog.querySelector('[value="all"]').onclick = null;
    preview.textContent = '';
  };
  dialog.showModal();
  preview.scrollTop = 0;
};

// Import normalization
// A level can run straight into the next list number, e.g. "community B22. drive C13. federal B2".
function levelWords(raw) {
  const line = raw.trim().replace(/^\d+[.)、]\s*/, '');
  if (/^vitamin\s+B[12]$/i.test(line)) return null;
  if (!/\s[ABC][12]\*?$/.test(line) && !/\s[ABC][12]\*?\s*\d+[.)、]/.test(line)) return null;
  const parts = line.split(/\s+[ABC][12]\*?(?:\s*\d+[.)、]\s*|\s+|$)/);
  if (parts[parts.length - 1] === '') parts.pop();
  if (!parts.length) return null;
  const words = parts.map(part => part.trim().replace(/\s+/g, ' '));
  return words.every(word => /^[A-Za-z][A-Za-z'’.-]*(?: [A-Za-z][A-Za-z'’.-]*){0,5}$/.test(word)) ? words : null;
}

function listWords(raw) {
  // Preserve the original Word cell boundaries before trying to infer missing ones.
  const cells = raw.trim().split(/[\t\r\n]+/);
  if (cells.length > 1) {
    const groups = cells.map(levelWords);
    if (groups.every(Boolean)) return groups.flat();
  }
  const byLevel = levelWords(raw);
  if (byLevel) return byLevel;
  const line = raw.trim().replace(/^\d+[.)、]\s*/, '');
  const chunks = line.split(/(?:[\r\n]+|[;；•▪]+|\s*\d+[.)、]\s*(?=[A-Za-z]))/).map(s => s.trim());
  if (chunks.length < 2) return null;
  const words = chunks.flatMap(chunk => levelWords(chunk) || [chunk]);
  return words.every(validHeadword) ? words : null;
}

function validHeadword(word) {
  return typeof word === 'string' && /^[A-Za-z][A-Za-z'’.-]*(?:\s+[A-Za-z][A-Za-z'’.-]*){0,5}$/.test(word);
}

function normalizeImportedGloss(records){
  const splitPosRe=/^(.+?)\s*[`´’‘']t\s+(?:noun|verb|adjective|adverb|n\.?|v\.?|adj\.?|adv\.?)\b.*$/i;
  const posRe=/^(.*?)\s+((?:v(?:t|i)?|n|adj|adv|prep|pron|conj|aux|interj)\.?(?:\s*\/\s*(?:v(?:t|i)?|n|adj|adv|prep|pron|conj|aux|interj)\.?)?)\s+(.+)$/i;
  const glossRe=/^([A-Za-z][A-Za-z'’.-]*(?:\s+[A-Za-z][A-Za-z'’.-]*){0,5})\s+([\u3400-\u9fff].*)$/;
  const posName={'v':'动词','vt':'及物动词','vi':'不及物动词','n':'名词','adj':'形容词','adv':'副词','prep':'介词','pron':'代词','conj':'连词','aux':'助动词','interj':'感叹词'};
  for(const w of records){
    let raw=String(w.word||'').trim();const split=raw.match(splitPosRe);if(split){w.word=split[1];raw=split[1]}
    let m=raw.match(posRe);
    if(m){const head=m[1].trim(),pos=m[2].replace(/\./g,'').split('/').map(x=>x.trim().toLowerCase()).filter(Boolean);w.word=head.replace(/\\s*[‘’']t\\s+(?:noun|verb|adjective|adverb|n\\.|v\\.|adj\\.|adv\\.).*$/i,'').trim();if(!w.meaning)w.meaning=m[3].trim();if(!w.category)w.category=pos.map(x=>posName[x]||x).join(' / ');continue}
    m=raw.match(glossRe);
    if(m){w.word=m[1].trim();if(!w.meaning)w.meaning=m[2].trim()}
  }
}
// Only validate incoming rows. Saved cards can have the same spelling and different senses.
function isVocabularyRow(value) {
  const word = value.trim();
  if (/^[\d,]+\s+(?:entries|words|items)\b/i.test(word)) return false;
  const headers=/^(?:word|words|word list|vocabulary|vocabulary list|english words|english vocabulary test list|word part of speech|part of speech|单词|单词\/短语|词汇|英语阅读单词表|英文单词表)$/i;
  if(!word||headers.test(word)||/[\u3400-\u9fff]/.test(word)||word.length>320||/[，。！？；：]/.test(word))return false;
  const tokens=word.match(/[A-Za-z]+(?:['’.-][A-Za-z]+)*/g)||[];
  return tokens.length > 0 && (tokens.length <= 6 || !/[.!?]$/.test(word));
}

// Projects and storage
function projectSnapshot(name,id){return {id:id||('p-'+Date.now()+'-'+Math.random().toString(16).slice(2,7)),name:name||'我的词库',words:[],known:[],streak:0,lastDay:'',todayDone:0,today:learningDate()}}
const STAR_PROJECT = 'all-starred';
const starProject = {
  id: STAR_PROJECT, name: '全部星标',
  get words() { return data.words; },
  get passage() { return data.starredPassage; },
  set passage(value) { data.starredPassage = value; }
};
function activeProject(){
  return data.activeProjectId === STAR_PROJECT ? starProject : data.projects.find(p => p.id === data.activeProjectId);
}
function projectExists(project) {
  return project === starProject || data.projects.includes(project);
}
function ensureProjects(){
  if(!Array.isArray(data.projects))data.projects=[];
  if(!data.projects.length){const p=projectSnapshot('我的词库');Object.assign(p,{words:data.words||[],known:data.known||[],streak:data.streak||0,lastDay:data.lastDay||'',todayDone:data.todayDone||0,today:data.today||p.today});data.projects.push(p);data.activeProjectId=p.id;return}
  if(!data.projects.some(p=>p.id===data.activeProjectId))data.activeProjectId=data.projects[0].id;
  const p=activeProject();if(!Array.isArray(p.words))p.words=data.words||[];if(!Array.isArray(p.known))p.known=data.known||[];
}
window.save=function(){
  if (data.activeProjectId === STAR_PROJECT) {
    const source = data.projects.find(p => p.id === data.previousProjectId) || data.projects[0];
    const {previousProjectId, ...saved} = data;
    if (source) {
      for (const key of ['words','known','starred','today','todayDone','todayReviewed','streak','lastDay']) saved[key] = source[key];
      saved.activeProjectId = source.id;
    }
    persistStudy(saved);
    return;
  }
  const p=activeProject();if(p){p.words=data.words;p.known=data.known;p.streak=data.streak;p.lastDay=data.lastDay;p.todayDone=data.todayDone;p.todayReviewed=data.todayReviewed;p.today=data.today}persistStudy(data)};
function loadProject(project) {
  data.activeProjectId = project.id;
  data.lastOpenedProjectId = project.id;
  data.words = project.words || [];
  data.known = [...(project.known || [])];
  data.starred = [...(project.starred || [])];
  data.streak = project.streak || 0;
  data.lastDay = project.lastDay || '';
  data.todayDone = project.todayDone || 0;
  data.todayReviewed = [...(project.todayReviewed || [])];
  data.today = project.today || '';
  idx = 0;
  query = '';
  searchPreview = false;
  setDay();
  update();
}
function switchProject(id) {
  const project = data.projects.find(item => item.id === id);
  if (!project) return;
  save();
  loadProject(project);
}
function addProject(name){if(wordMutationPending){toast("请等待当前词条任务完成");return null}const clean=String(name||'').trim().slice(0,50);if(!clean)return null;const existing=data.projects.find(p=>p.name.toLowerCase()===clean.toLowerCase());if(existing){switchProject(existing.id);return existing}window.save();const p=projectSnapshot(clean);data.projects.push(p);switchProject(p.id);return p}
ensureProjects();window.save();
const importButton=document.getElementById('openImport');if(importButton)importButton.onclick=()=>{const field=document.getElementById('projectNameInput');if(field)field.value='';openModal()};
const sampleButton=document.getElementById('sampleBtn');if(sampleButton)sampleButton.onclick=()=>{let base=(document.getElementById('projectNameInput')?.value||'').trim()||'示例词表',name=base,n=2;while(data.projects.some(p=>p.name.toLowerCase()===name.toLowerCase()))name=`${base} ${n++}`;if(!addProject(name))return;data.words=seed.map(x=>({...x}));data.known=[];data.todayDone=0;data.todayReviewed=[];idx=0;query='';searchPreview=false;window.save();closeModal();update();toast(`示例词表已载入项目“${name}”`)};
const importBeforeProjects=window.importText;if(importBeforeProjects){window.importText=function(...args){if(wordMutationPending){toast("请等待当前词条任务完成");return}const input=document.getElementById('projectNameInput');let name=input?input.value.trim():'';if(name)addProject(name);else if(!activeProject() || data.activeProjectId===STAR_PROJECT)addProject(String(args[1]||'新单词表').replace(/\.(xlsx|docx|csv|tsv|txt)$/i,'').trim()||('新单词表 '+new Date().toLocaleDateString('zh-CN')));if(input)input.value='';const beforeCount=data.words.length;const result=importBeforeProjects.apply(this,args);window.save();const added=data.words.length-beforeCount;if(added>0)toast(`已将 ${added} 个单词导入项目“${activeProject()?.name||''}”`);else toast('当前项目没有新增单词，请检查词表格式或重复词');return result}}
const resetAllButton=document.getElementById('resetBtn');if(resetAllButton)resetAllButton.onclick=async()=>{if(wordMutationPending){toast("请等待当前词条任务完成");return}if (!(await openActionDialog({
  title: '清空词库', button: '清空词库', danger: true,
  description: '将删除所有项目、单词和学习记录。此操作无法撤销。'
})) || wordMutationPending) return;data.projects=[];delete data.starredPassage;delete data.starredReview;delete data.previousProjectId;delete data.lastOpenedProjectId;data.activeProjectId=null;data.starred=[];data.words=[];data.known=[];data.streak=0;data.lastDay='';data.todayDone=0;data.todayReviewed=[];data.today=learningDate();idx=0;query='';searchPreview=false;window.save();update();toast('所有项目与学习记录已清空')};
window.save();

// Generation estimates
function shortPOS(value){const names={noun:'n.',n:'n.',verb:'v.',v:'v.',adjective:'adj.',adj:'adj.',adverb:'adv.',adv:'adv.',preposition:'prep.',prep:'prep.',pronoun:'pron.',pron:'pron.',conjunction:'conj.',conj:'conj.',interjection:'interj.',auxiliary:'aux.',aux:'aux.',名词:'n.',动词:'v.',形容词:'adj.',副词:'adv.',介词:'prep.',代词:'pron.',连词:'conj.','n.':'n.','v.':'v.','adj.':'adj.','adv.':'adv.','prep.':'prep.'};return String(value||'').split(/[\/·,]/).map(x=>names[x.trim().toLowerCase()]||x.trim()).filter(Boolean).join(' / ')}
async function requestAi(endpoint, payload) {
  if (globalThis.studyJobs?.paused) throw Object.assign(new Error('已暂停'), {stopBatch:true});
  const peak = currentIsPeak();
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify(payload)
    });
  } catch (error) {
    error.stopBatch = true;
    throw error;
  }
  let result;
  try {
    result = await response.json();
  } catch {
    const error = new Error('本地服务返回了无法解析的响应（HTTP ' + response.status + '）');
    error.stopBatch = !response.ok;
    throw error;
  }
  collectUsage(result?._usage, peak);
  if (!response.ok) {
    const message = result?.error || 'AI 请求失败（HTTP ' + response.status + '）';
    const error = new Error(message);
    error.stopBatch = !!globalThis.studyJobs || [401, 403, 404, 429, 503].includes(response.status) || /HTTP (?:401|402|403|429)/.test(message);
    throw error;
  }
  return result;
}

// Keep requests busy, but commit in source order so the saved cursor is always a complete prefix.
async function orderedBatches(batches, limit, request, commit) {
  const ready = new Map();
  let issued = 0, next = 0, failure;
  async function worker() {
    while (!failure && issued < batches.length) {
      const index = issued++;
      try {
        const result = await request(batches[index]);
        ready.set(index,result);
        while (ready.has(next)) {
          const value = ready.get(next);
          ready.delete(next);
          commit(value,batches[next]);
          next++;
        }
      } catch (error) {
        failure ??= error;
      }
    }
  }
  // Drain outstanding requests before returning, including on errors and manual pause.
  await Promise.all(Array.from({length:Math.min(limit,batches.length)},worker));
  if (failure) throw failure;
}

function firstWordBatch(count) {
  return count > 6 || count % 3 === 1 ? 1 : count % 3 || 3;
}

// Recover only independently parseable top-level items, never guess a missing field.
function recoverGeneratedItems(raw) {
  if (typeof raw !== 'string') return [];
  const header = /\{\s*"items"\s*:\s*\[|^\s*\[/.exec(raw);
  if (!header) return [];
  const items = [];
  let depth = 0, quoted = false, start = -1;
  for (let i = header.index + header[0].length; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch === '\\') i++;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === '{' || ch === '[') {
      if (depth++ === 0) start = i;
    } else if (ch === '}' || ch === ']') {
      if (!depth) break;
      if (--depth === 0) {
        try { items.push(JSON.parse(raw.slice(start,i+1))); }
        catch { /* A malformed item does not invalidate adjacent complete items. */ }
      }
    }
  }
  return items;
}

async function requestGeneratedItems(entries) {
  try {
    const result = await requestAi('/api/repair-and-generate', {entries});
    const returned = Array.isArray(result?.items) ? result.items : recoverGeneratedItems(result?._partialContent);
    const items = [];
    for (const {index} of entries) {
      const matches = returned.filter(item => (Number.isInteger(item?.index) || /^\d+$/.test(item?.index)) &&
        Number(item.index) === index);
      if (matches.length !== 1) continue;
      const item = matches[0];
      if (item.is_vocabulary === false || (item.is_vocabulary === true &&
          typeof item.word === 'string' && item.word.trim() &&
          typeof item.meaning === 'string' && item.meaning.trim())) items.push(item);
    }
    return {items,errors:[],incomplete:items.length < entries.length};
  } catch (error) {
    // Transport failures and unknown billing status still require a safe pause.
    return {items:[],errors:[error.message],stopBatch:true};
  }
}

function hasStudyDetails(word) {
  const hasText = value => typeof value === 'string' && value.trim().length > 0;
  const examples = Array.isArray(word.examples) ? word.examples : [];
  return Boolean(
    [word.definition, word.usage_note, word.memory_tip].every(hasText) &&
    word.collocations?.length &&
    examples.filter(item => hasText(item?.sentence || item?.example) && hasText(item.translation)).length >= 2 &&
    [word.word_family, word.synonyms, word.antonyms].every(Array.isArray)
  );
}

function needsStudyContent(word) {
  return !([word.phonetic, word.meaning].every(value => typeof value === 'string' && value.trim()) &&
    word.senses?.length && (word.detailReady ?? hasStudyDetails(word)));
}

for (const dialog of [$('#modalBg'), $('#editBg')]) {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const {left, right, top, bottom} = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  });
}

function openActionDialog({title, description = '', button, value, cost = '', note = '', danger = false, validate, cancelLabel = '取消', pendingText = ''}) {
  const dialog = $('#actionDialog');
  if (dialog.open) return Promise.resolve(null);
  const form = dialog.querySelector('form');
  const input = $('#actionInput');
  const message = $('#actionError');
  const cancel = form.querySelector('[value="cancel"]');
  const accept = form.querySelector('[value="accept"]');
  cancel.textContent = cancelLabel;
  const hasField = value !== undefined;
  $('#actionTitle').textContent = title;
  $('#actionDescription').textContent = description;
  $('#actionDescription').hidden = !description;
  const pendingList = $('#actionPending');
  pendingList.hidden = !pendingText;
  pendingList.textContent = pendingText;
  pendingList.scrollTop = 0;
  $('#actionField').hidden = !hasField;
  $('#actionEstimate').hidden = !cost;
  $('#actionCost').textContent = cost;
  $('#actionNote').hidden = !note;
  $('#actionNote').textContent = note;
  input.value = value ?? '';
  input.required = hasField;
  message.hidden = true;
  accept.textContent = button;
  accept.className = 'btn ' + (danger ? 'danger' : 'primary');
  input.oninput = () => { message.hidden = true; };
  return new Promise(resolve => {
    const finish = result => {
      dialog.oncancel = null;
      dialog.close();
      resolve(result);
    };
    dialog.oncancel = event => {
      event.preventDefault();
      finish(null);
    };
    cancel.onclick = () => finish(cancelLabel === '取消' ? null : false);
    form.onsubmit = event => {
      event.preventDefault();
      const name = input.value.trim();
      const error = hasField && (!name ? '请输入项目名称。' : validate?.(name));
      if (error) {
        message.textContent = error;
        message.hidden = false;
        input.focus();
        return;
      }
      finish(hasField ? name : true);
    };
    dialog.showModal();
    if (hasField) { input.focus(); input.select(); }
  });
}

function confirmAiEstimate(operation, entries, context = '', resume = null) {
  const count = entries.length;
  const billed = resume?.entries || entries;
  const textSize = billed.reduce((sum, entry) => sum + (entry?.length || 0), 0);
  let input, lowOutput, highOutput;
  const unit = operation === '补译短文' ? '段' : ' 个词条';
  switch (operation) {
    case '校正词表':
      input = 450 * (resume?.requests ?? Math.ceil(count / 15)) + 25 * billed.length + Math.ceil(textSize * 1.34);
      lowOutput = 12 * billed.length;
      highOutput = 60 * billed.length + Math.ceil(textSize / 2);
      break;
    case '追加短文':
    case '生成短文': {
      const batches = resume?.requests ?? Math.ceil(count / PASSAGE_BATCH_SIZE);
      input = 400 * batches + 6 * count + Math.ceil(textSize / 3);
      lowOutput = 140 * batches + 20 * count;
      highOutput = 460 * batches + 64 * count;
      break;
    }
    case '补译短文':
      input = 160 + Math.ceil(textSize / 3);
      lowOutput = 18 + Math.ceil(textSize / 4);
      highOutput = 70 + Math.ceil(textSize * 0.65);
      break;
    default:
      input = 750 * (resume?.requests ?? (1 + Math.ceil((count - firstWordBatch(count)) / 3))) + 14 * count + Math.ceil(textSize / 3);
      lowOutput = 340 * count;
      highOutput = 760 * count;
  }
  const peak = currentIsPeak();
  const low = usageCostUSD(0, input, lowOutput, peak).toFixed(5);
  const high = usageCostUSD(0, input, highOutput, peak).toFixed(5);
  return openActionDialog({
    title: resume ? '继续' + operation : operation,
    pendingText: resume ? entries.join(operation === '补译短文' ? '\n' : '、') : '',
    description: [context, '本次处理 ' + count + unit + '。'].filter(Boolean).join('\n'),
    cost: 'US$' + low + ' 至 US$' + high,
    note: '按 DeepSeek Flash ' + (peak ? '峰时' : '谷时') + '单价及缓存未命中估算。未计入重试，实际以账单为准。',
    button: resume ? '确认调用 AI' : '开始' + operation,
    cancelLabel: resume ? '保留断点' : '取消'
  });
}

let projectGenerationPending = false;
async function completeProjectContent(context) {
  if (data.activeProjectId === STAR_PROJECT) return;
  if (projectGenerationPending) return;
  const pending = data.words.map((word, index) => needsStudyContent(word) ? index : -1)
    .filter(index => index >= 0);
  if (!pending.length) {
    toast(data.words.length ? '本项目的词条已全部补全' : '请先导入词表');
    return;
  }
  projectGenerationPending = true;
  try {
    await translateWords(pending, typeof context === 'string' ? context : '');
  } finally {
    projectGenerationPending = false;
  }
}
document.getElementById('generateBtn').onclick=completeProjectContent;

// Passages and project tools
// 项目级管理、词条勾选翻译和更完整的逐词学习卡片。
const translationSelection=new Set();
const passageJobs = new Map();
const PASSAGE_BATCH_SIZE = 36;

function renderPassage() {
  const project = activeProject();
  const panel = document.getElementById('passagePanel');
  const passage = project?.passage;
  const job = passageJobs.get(project?.id);
  const stars = project?.id === STAR_PROJECT;
  const fresh = stars ? uncoveredStars(data.words,passage) : [];
  const selectFresh = document.getElementById('selectFreshStars');
  if (selectFresh) {
    selectFresh.hidden = !passage || !fresh.length;
    selectFresh.disabled = !!job?.pending;
    selectFresh.onclick = () => {
      const entries = new Set(fresh);
      translationSelection.clear();
      data.words.forEach((entry,i) => { if (entries.has(entry)) translationSelection.add(i); });
      wordViewport.first = -1;
      renderVirtualWordRows();
      updateWordSelectionControls();
      toast('已勾选 ' + translationSelection.size + ' 个未覆盖的星标词');
    };
  }
  for (const id of ['appendStarPassage','writeNewStars']) {
    const button = document.getElementById(id);
    if (!button) continue;
    button.hidden = !stars || (id === 'appendStarPassage' && !passage);
    if (button.hidden) continue;
    button.disabled = !fresh.length || !!job?.pending;
    button.textContent = !fresh.length ? '星标词已全部覆盖' :
      passage ? '用 ' + fresh.length + ' 个新星标词追加短文' : '用全部星标词写短文';
    button.onclick = () => generatePassage(null,'uncovered');
  }
  const rewrite = document.getElementById('rewriteStarPassage');
  if (rewrite) {
    rewrite.hidden = !stars || !passage;
    rewrite.disabled = !!job?.pending || !translationSelection.size;
  }
  panel.hidden = !passage && !job;
  document.getElementById('passageStatus').textContent = job?.message || '';
  const collapsed = Boolean(data.passagesCollapsed);
  const collapseButton = document.getElementById('togglePassages');
  collapseButton.hidden = !passage;
  collapseButton.textContent = collapsed ? '展开全部短文' : '收起全部短文';
  collapseButton.setAttribute('aria-expanded', String(!collapsed));
  document.getElementById('passageContent').hidden = collapsed;
  panel.classList.toggle('passages-collapsed', collapsed);
  collapseButton.onclick = () => {
    const previous = data.passagesCollapsed;
    data.passagesCollapsed = !collapsed;
    try { save(); }
    catch {
      data.passagesCollapsed = previous;
      toast('无法保存短文的收起设置');
    }
    renderPassage();
  };
  const container = document.getElementById('passageBody');
  container.replaceChildren();
  const toggle = document.getElementById('passageTranslation');
  const bilingual = !!(passage?.articles?.length || passage?.paragraphs?.length);
  toggle.hidden = !passage || (bilingual && !passage.untranslatedOriginal);
  toggle.disabled = !!job?.pending;
  toggle.textContent = '补上中文译文';
  toggle.onclick = !toggle.hidden ? () => translateExistingPassage(project, passage) : null;
  if (passage && !collapsed) {
    const articles = passage.articles || [{paragraphs:passage.paragraphs || [{en:passage.body}]}];
    for (const [index, article] of articles.entries()) {
      const section = document.createElement('section');
      section.className = 'passage-article';
      if (articles.length > 1) {
        const title = document.createElement('h3');
        title.textContent = '短文 ' + (index + 1);
        section.append(title);
      }
      for (const [paragraphIndex, paragraph] of article.paragraphs.entries()) {
        const english = document.createElement('p');
        english.lang = 'en';
        highlightPassage(english, {body:paragraph.en, words:article.words || passage.words}, project.words);
        section.append(english);
        if (paragraph.zh) {
          const control = document.createElement('button');
          control.type = 'button';
          control.className = 'btn passage-translation-toggle';
          const chinese = document.createElement('p');
          chinese.id = 'passage-translation-' + index + '-' + paragraphIndex;
          chinese.lang = 'zh-CN';
          chinese.textContent = paragraph.zh;
          control.setAttribute('aria-controls', chinese.id);
          const updateTranslation = () => {
            chinese.hidden = paragraph.hideTranslation ?? Boolean(data.hidePassageTranslation);
            control.setAttribute('aria-expanded', String(!chinese.hidden));
            control.textContent = chinese.hidden ? '显示本段译文' : '隐藏本段译文';
          };
          control.onclick = () => {
            const previous = paragraph.hideTranslation;
            paragraph.hideTranslation = !chinese.hidden;
            try { save(); }
            catch {
              paragraph.hideTranslation = previous;
              toast('无法保存本段译文的显示设置');
            }
            updateTranslation();
          };
          updateTranslation();
          section.append(control, chinese);
        }
      }
      container.append(section);
    }
  }
  document.getElementById('passageWords').textContent = passage && !collapsed
    ? '已覆盖 ' + passage.words.length + ' 个词汇 · ' + passage.words.join('、') : '';
  const button = document.getElementById('createPassage');
  if (button) {
    button.textContent = stars && passage ? '用选中词追加短文' : '用选中词写短文';
    button.disabled = Boolean(job?.pending) || !translationSelection.size;
  }
}

const irregularPast = new Map((
  'be:was,were,been arise:arose,arisen awake:awoke,awoken bear:bore,borne,born beat:beaten ' +
  'become:became begin:began,begun bend:bent bet:betted bind:bound bite:bit,bitten bleed:bled blow:blew,blown ' +
  'break:broke,broken breed:bred bring:brought build:built burn:burned,burnt burst:burst buy:bought ' +
  'cast:cast catch:caught choose:chose,chosen cling:clung come:came cost:cost,costed creep:crept cut:cut ' +
  'deal:dealt dig:dug do:did,done draw:drew,drawn dream:dreamed,dreamt drink:drank,drunk drive:drove,driven ' +
  'eat:ate,eaten fall:fell,fallen feed:fed feel:felt fight:fought find:found flee:fled fly:flew,flown ' +
  'forbid:forbade,forbidden forget:forgot,forgotten forgive:forgave,forgiven freeze:froze,frozen ' +
  'get:got,gotten give:gave,given go:went,gone grow:grew,grown hang:hung,hanged have:had hear:heard ' +
  'hide:hid,hidden hit:hit hold:held hurt:hurt keep:kept kneel:knelt,kneeled know:knew,known lay:laid ' +
  'lead:led lean:leaned,leant leap:leaped,leapt learn:learned,learnt leave:left lend:lent let:let ' +
  'lie:lay,lain,lied light:lit,lighted lose:lost make:made mean:meant meet:met mistake:mistook,mistaken ' +
  'overcome:overcame pay:paid prove:proved,proven put:put quit:quit read:read redo:redid,redone ' +
  'ride:rode,ridden ring:rang,rung rise:rose,risen run:ran say:said see:saw,seen seek:sought sell:sold ' +
  'send:sent set:set shake:shook,shaken shine:shone,shined shoot:shot show:showed,shown ' +
  'shrink:shrank,shrunk shut:shut sing:sang,sung sink:sank,sunk sit:sat sleep:slept slide:slid ' +
  'smell:smelled,smelt speak:spoke,spoken speed:sped,speeded spell:spelled,spelt spend:spent ' +
  'spill:spilled,spilt spin:spun spit:spat,spit split:split spread:spread spring:sprang,sprung ' +
  'stand:stood steal:stole,stolen stick:stuck sting:stung stink:stank,stunk strike:struck,stricken ' +
  'strive:strove,striven,strived swear:swore,sworn sweep:swept swim:swam,swum swing:swung ' +
  'take:took,taken teach:taught tear:tore,torn tell:told think:thought throw:threw,thrown ' +
  'undergo:underwent,undergone understand:understood undertake:undertook,undertaken undo:undid,undone ' +
  'wake:woke,woken,waked wear:wore,worn weave:wove,woven,weaved weep:wept win:won wind:wound ' +
  'withdraw:withdrew,withdrawn withstand:withstood write:wrote,written rewrite:rewrote,rewritten'
).split(' ').map(entry => entry.split(':')));

function pastSpellings(base) {
  const irregular = irregularPast.get(base);
  if (irregular) return irregular.split(',');
  if (/[^aeiou]y$/.test(base)) return [base.slice(0, -1) + 'ied'];
  if (base.endsWith('e')) return [base + 'd'];
  if (base.endsWith('ic')) return [base + 'ked'];
  const forms = [base + 'ed'];
  // Stress determines doubling in longer words; accept either spelling here.
  if (/[aeiou][b-df-hj-np-tv-z]$/.test(base) && !/[wxy]$/.test(base))
    forms.push(base + base.slice(-1) + 'ed');
  return forms;
}

const irregularPlurals = {
  child:'children', person:'people persons', man:'men', woman:'women', mouse:'mice',
  tooth:'teeth', foot:'feet', goose:'geese', ox:'oxen', leaf:'leaves', life:'lives',
  knife:'knives', wife:'wives', wolf:'wolves', shelf:'shelves', half:'halves',
  analysis:'analyses', crisis:'crises', basis:'bases', phenomenon:'phenomena', criterion:'criteria'
};

function sForm(base) {
  if (/[^aeiou]y$/.test(base)) return base.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/.test(base) || /^(go|do|echo|hero|potato|tomato)$/.test(base)) return base + 'es';
  return base + 's';
}

function suffixForms(base, suffix) {
  if (suffix === 'ing' && base.endsWith('ie')) return [base.slice(0,-2) + 'ying'];
  if (suffix === 'ing' && base.endsWith('ic')) return [base + 'king'];
  if (suffix !== 'ing' && /[^aeiou]y$/.test(base)) return [base.slice(0,-1) + 'i' + suffix];
  const forms = [base + suffix];
  if (base.endsWith('e') && !/(ee|oe|ye)$/.test(base)) forms.push(base.slice(0,-1) + suffix);
  if (/[^aeiou][aeiou][bdgklmnprstz]$/.test(base)) forms.push(base + base.slice(-1) + suffix);
  return forms;
}

function passageMatches(body, word, entry = {}) {
  const normalize = text => text.normalize('NFKC').replace(/[’‘]/g, "'").replace(/[‐‑]/g, '-');
  const parts = normalize(passageHeadword(word)).trim().toLowerCase().split(/\s+/);
  const escapePart = part => part.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&')
    .replace(/'/g, "['’‘]").replace(/-/g, '[-‐‑]');
  const choices = parts.map(part => new Set([part]));
  const pos = [entry.part_of_speech, entry.category, ...(entry.senses || []).map(s => s.part_of_speech)].filter(Boolean).join(' ');
  const base = parts[0], last = parts.length - 1;
  if ((!pos || /\b(?:verbs?|v|vt|vi|phrasal)\b|动词/i.test(pos)) && /^[a-z]+$/.test(base)) {
    const forms = [...pastSpellings(base), ...suffixForms(base,'ing'), sForm(base)];
    if (base === 'be') forms.push('am','is','are','being');
    if (base === 'have') forms.push('has');
    forms.forEach(form => choices[0].add(form));
  }
  if ((!pos || /\b(?:n|nouns?)\b|名词/i.test(pos)) && /^[a-z]+$/.test(parts[last])) {
    const plural = Object.hasOwn(irregularPlurals, parts[last]) ? irregularPlurals[parts[last]] : sForm(parts[last]);
    plural.split(' ').forEach(form => choices[last].add(form));
  }
  if (last === 0 && (!pos || /\b(?:adj|adjective|adv|adverb)\b|形容词|副词/i.test(pos))) {
    const irregular = new Map([['good','better best'],['well','better best'],['bad','worse worst'],
      ['badly','worse worst'],['far','farther further farthest furthest'],['little','less least'],
      ['many','more most'],['much','more most']]);
    const forms = irregular.get(base)?.split(' ') || [...suffixForms(base,'er'), ...suffixForms(base,'est')];
    forms.forEach(form => choices[0].add(form));
  }
  const pattern = choices.map(forms => '(?:' + [...forms].map(escapePart).join('|') + ')').join('\\s+');
  const regex = new RegExp('(?<![\\p{L}\\p{N}_])' + pattern + '(?![\\p{L}\\p{N}_])', 'giu');
  return Array.from(body.matchAll(regex), match => ({start:match.index, end:match.index + match[0].length, word}));
}

function highlightPassage(container, passage, entries) {
  container.replaceChildren();
  if (!passage?.body) return;
  const dictionary = new Map(entries.map(entry => [passageHeadword(entry.word), entry]));
  const matches = passage.words.flatMap(word => passageMatches(passage.body, word, dictionary.get(passageHeadword(word))))
    .sort((a,b) => a.start - b.start || b.end - a.end);
  // Merge overlapping word and phrase matches without duplicating the original text.
  const ranges = [];
  for (const match of matches) {
    const previous = ranges.at(-1);
    if (previous && match.start < previous.end) {
      previous.end = Math.max(previous.end, match.end);
      previous.words.add(match.word);
    } else ranges.push({...match, words:new Set([match.word])});
  }
  let offset = 0;
  for (const range of ranges) {
    container.append(passage.body.slice(offset, range.start));
    const mark = document.createElement('mark');
    mark.textContent = passage.body.slice(range.start, range.end);
    mark.title = [...range.words].join('、');
    container.append(mark);
    offset = range.end;
  }
  container.append(passage.body.slice(offset));
}

async function translateExistingPassage(project, passage, prior) {
  if (passageJobs.get(project.id)?.pending) return;
  const original = passage.body.trim().split(/\n+/).map(line => line.trim()).filter(Boolean);
  if (!prior && !(await confirmAiEstimate('补译短文', original))) return;
  if (!projectExists(project) || project.passage !== passage || passageJobs.get(project.id)?.pending) return;
  const jobs = globalThis.studyJobs;
  if (jobs && !jobs.begin('补译短文',passage.body,original.length,prior)) return;
  const job = {pending:true, message:'正在逐段翻译…'};
  passageJobs.set(project.id, job);
  renderPassage();
  try {
    const payload = {words:passage.words, original};
    if (prior) await jobs?.authorize?.('/api/passage',[payload]);
    const result = await requestAi('/api/passage', payload);
    if (!Array.isArray(result.translations) || result.translations.length !== original.length ||
        !result.translations.every(text => typeof text === 'string' && text.trim())) throw new Error('译文段落不完整');
    if (projectExists(project) && project.passage === passage) {
      const paragraphs = original.map((en,i) => ({en, zh:result.translations[i], hideTranslation:false}));
      project.passage = passage.untranslatedOriginal
        ? {...passage,untranslatedOriginal:false,articles:[{...passage.articles[0],paragraphs},...passage.articles.slice(1)]}
        : {...passage,paragraphs};
      try { save(); } catch (error) { project.passage = passage; throw error; }
    }
    passageJobs.delete(project.id);
  } catch (error) { job.message = error.message; }
  finally { jobs?.finish(!passageJobs.has(project.id)); job.pending = false; if (activeProject() === project) renderPassage(); }
}

// Only strip trailing dictionary annotations. Keep the original label on cards and in job inputs.
function passageHeadword(label) {
  const text = label.trim().replace(/\s+/g,' ');
  const clean = text.replace(/(?:\s+(?:[ABC][12]\*?|(?:n|v|vt|vi|adj|adv|prep|pron|conj|det|aux|interj|exclam|num|abbr|modal v|auxiliary v|phrasal v)\.(?:\s*[,/，;]\s*(?:n|v|vt|vi|adj|adv|prep|pron|conj|det|aux|interj|exclam|num)\.)*))+$/i,'');
  return clean || text;
}

function uncoveredStars(entries,passage) {
  const seen = new Set((passage?.words || []).map(word => passageHeadword(word).toLowerCase()));
  return entries.filter(entry => {
    const key = passageHeadword(entry.word).toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function appendArticles(previous, articles, words) {
  const old = previous.articles || [{paragraphs:previous.paragraphs || [{en:previous.body}]}];
  const combined = [...previous.words];
  const seen = new Set(combined.map(w => passageHeadword(w).toLowerCase()));
  for (const word of words) {
    const key = passageHeadword(word).toLowerCase();
    if (!seen.has(key)) combined.push(word);
    seen.add(key);
  }
  return {...previous,words:combined,
    untranslatedOriginal:previous.untranslatedOriginal || (!previous.articles && !previous.paragraphs && !!previous.body),
    articles:[...old.map(a => a.words ? a : {...a,words:previous.words}),
      ...articles.map(a => ({...a,words}))]};
}

async function generatePassage(resumeJob,mode) {
  const prior = ['生成短文','追加短文'].includes(resumeJob?.kind) ? resumeJob : null;
  const project = activeProject();
  if (!project || passageJobs.get(project.id)?.pending) return;
  const previous = project.passage;
  const append = prior ? prior.kind === '追加短文' : !!previous && project.id === STAR_PROJECT && mode !== 'replace';
  const operation = append ? '追加短文' : '生成短文';
  const candidates = prior ? prior.input.map(word => data.words.find(entry => entry.word.trim() === word))
    : mode === 'uncovered' ? uncoveredStars(data.words,previous) : [...translationSelection].map(i => data.words[i]);
  const selected = new Map(), labels = [], seen = new Set();
  for (const entry of candidates) {
    if (!entry?.word?.trim()) continue;
    const word = passageHeadword(entry.word);
    if (seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    selected.set(word,entry);
    labels.push(entry.word.trim());
  }
  const words = [...selected.keys()];
  if (!words.length) return;
  const note = append ? '保留已有短文和译文，新短文将排在最后。' :
    previous ? '生成成功后会替换原有短文及译文。' : 'AI 会按内容组织成一篇或多篇短文，覆盖全部所选词汇。';
  if (!prior && !(await confirmAiEstimate(operation, words, note + (mode === 'uncovered'
    ? '本次选词包括 ' + words.slice(0,8).join('、') + (words.length > 8 ? ' 等。' : '。') : '')))) return;
  if (!projectExists(project) || project.passage !== previous || passageJobs.get(project.id)?.pending) return;
  const jobs = globalThis.studyJobs;
  if (jobs && !jobs.begin(operation,labels,words.length,prior)) return;
  const job = {pending: true, message: '正在用 ' + words.length + ' 个词汇写短文…'};
  passageJobs.set(project.id, job);
  const refresh = () => { if (activeProject()?.id === project.id) renderPassage(); };
  refresh();
  if (!data.passagesCollapsed) document.getElementById('passagePanel').scrollIntoView({block:'nearest'});
  const articles = [];
  const remaining = new Set(words);
  function acceptArticles(result) {
    if (!result) return;
    const received = result?.articles ?? [{paragraphs:result?.paragraphs}];
    if (!Array.isArray(received)) return;
    for (const article of received) {
      const paragraphs = article?.paragraphs;
      if (!Array.isArray(paragraphs) || !paragraphs.length || !paragraphs.every(p =>
        typeof p?.en === 'string' && p.en.trim() && typeof p.zh === 'string' && p.zh.trim())) continue;
      const covered = [...remaining].filter(word =>
        paragraphs.some(p => passageMatches(p.en, word, selected.get(word)).length));
      if (!covered.length) continue;
      covered.forEach(word => remaining.delete(word));
      articles.push({paragraphs});
    }
  }
  try {
    if (prior && jobs?.cachedPassages) {
      for (const result of jobs.cachedPassages()) {
        acceptArticles(result);
        if (!remaining.size) break;
      }
      jobs.progress(words.length - remaining.size);
    }
    for (const batchSize of [PASSAGE_BATCH_SIZE, 10, 5]) {
      const queue = [...remaining];
      const chunks = [];
      for (let i=0; i<queue.length; i+=batchSize) chunks.push(queue.slice(i,i+batchSize));
      const parallel = batchSize === PASSAGE_BATCH_SIZE && (!prior || prior.schedule);
      const payload = words => ({words,use_exact:batchSize !== PASSAGE_BATCH_SIZE});
      if (prior && chunks.length) await jobs?.authorize?.('/api/passage',chunks.map(payload));
      await orderedBatches(chunks,parallel ? 3 : 1,async chunk => {
        if (!projectExists(project)) throw new Error('项目已删除');
        const batch = parallel ? chunk : chunk.filter(word => remaining.has(word));
        if (!batch.length) return null;
        try {
          if (prior && batch.length !== chunk.length) await jobs?.authorize?.('/api/passage',[payload(batch)]);
          return await requestAi('/api/passage', payload(batch));
        } catch (error) {
          if (error.stopBatch || !error.message.includes('无法解析')) throw error;
          return null;
        }
      }, result => {
        acceptArticles(result);
        jobs?.progress(words.length - remaining.size);
        job.message = '已核对 ' + (words.length - remaining.size) + ' / ' + words.length + ' 个词汇'
          + (batchSize === PASSAGE_BATCH_SIZE ? '，正在生成短文…' : '，正在补写遗漏的词汇…');
        refresh();
      });
    }
    if (remaining.size) {
      const examples = [...remaining].slice(0, 12).join('、');
      throw new Error('还有 ' + remaining.size + ' 个词汇未覆盖 · ' + examples + (remaining.size > 12 ? '…' : ''));
    }
    if (!projectExists(project)) return;
    if (project.passage !== previous) throw new Error('原短文已变化，请重新核对。');
    project.passage = append && previous ? appendArticles(previous,articles,words) : {articles,words};
    if (jobs) project.passage.jobId = jobs.id;
    try { save(); }
    catch {
      project.passage = previous;
      throw new Error('无法保存到本机。');
    }
    passageJobs.delete(project.id);
  } catch (error) {
    job.message = '本次短文未保存。' + error.message;
  } finally {
    jobs?.finish(!passageJobs.has(project.id));
    job.pending = false;
    refresh();
  }
}

const WORD_ROW_HEIGHT = 52;
const wordViewport = {projectId:null, active:-1, first:-1, end:-1, frame:0, indices:[]};

window.addEventListener('resize', renderVirtualWordRows);

function renderVirtualWordRows() {
  const box = $('#wordList');
  const target = $('#wordListRows');
  if (!target) return;
  const {indices, active, known, starred, wordNumbers} = wordViewport;
  const first = Math.max(0, Math.floor(box.scrollTop / WORD_ROW_HEIGHT) - 4);
  const end = Math.min(indices.length, Math.ceil((box.scrollTop + box.clientHeight) / WORD_ROW_HEIGHT) + 4);
  if (first === wordViewport.first && end === wordViewport.end) return;
  Object.assign(wordViewport, {first, end});
  const reviewed = viewedToday();
  target.style.transform = 'translateY(' + first * WORD_ROW_HEIGHT + 'px)';
  target.innerHTML = indices.slice(first, end).map(index => {
    const entry = data.words[index];
    const browsing = browseLabel(entry, reviewed);
    const state = known.has(entry.word) ? 'mastered' : starred.has(entry.word) ? 'starred' : 'normal';
    const badge = state === 'mastered' ? '✓' : state === 'starred' ? '★' : '';
    return `<div class="word-list-entry">
      <input type="checkbox" class="translate-check" data-select-index="${index}" ${translationSelection.has(index)?'checked':''} aria-label="选择 ${esc(entry.word)}">
      <button type="button" class="word-list-item state-${state} ${index===active?'active':''}" data-word-index="${index}" ${index===active?'aria-current="true"':''}>
        <span class="list-index">${String(wordNumbers.get(reviewKey(entry.word))).padStart(2,'0')}</span>
        <span><strong title="${esc(entry.word)}">${esc(entry.word)}</strong><small>${esc(senseSummary(entry))}</small></span>
        <span class="unread-word-label" data-browse="${browsing.kind}" ${browsing.kind?'':'hidden'}>${browsing.text}</span>
        <span class="word-state-badge" aria-hidden="true">${badge}</span>
      </button>
    </div>`;
  }).join('');
}

function renderWordListEntries(wordNumbers) {
  const box = $('#wordList'), toolbar = $('#wordListTools');
  const onlyStars = data.activeProjectId === STAR_PROJECT;
  const active = Number($('#content .word-card')?.dataset.entryIndex ?? -1);
  const sameProject = wordViewport.projectId === data.activeProjectId;
  let scrollTop = sameProject ? box.scrollTop : 0;
  const shouldReveal = !sameProject || active !== wordViewport.active;
  const known = new Set(data.known), starred = new Set(data.starred);
  const indices = [];
  data.words.forEach((entry, index) => {
    const state = known.has(entry.word) ? 'mastered' : starred.has(entry.word) ? 'starred' : 'normal';
    if (onlyStars || wordDisplayFilters[state] || index === active) indices.push(index);
  });
  Object.assign(wordViewport, {projectId:data.activeProjectId, active, known, starred, indices, wordNumbers, first:-1, end:-1});
  $('#wordListCount').textContent = indices.length + '/' + data.words.length +
    (data.words.length > wordNumbers.size ? ' 张卡' : '');
  toolbar.hidden = !data.words.length;
  toolbar.replaceChildren();
  if (!data.words.length) {
    box.innerHTML = onlyStars ? '' : '<div class="word-list-empty">导入后将在这里显示所有单词</div>';
    return;
  }
  toolbar.innerHTML = `<label><input type="checkbox" id="selectAllWords"> 全选</label><button type="button" id="translateSelected" ${onlyStars?'hidden':''}>生成已选内容 <span>${translationSelection.size}</span></button><button type="button" id="createPassage">用选中词写短文</button><button type="button" id="translateProject" ${onlyStars?'hidden':''}>补全全部缺失词条</button>`;
  box.innerHTML = '<div class="word-list-canvas" style="height:' + indices.length * WORD_ROW_HEIGHT + 'px"><div id="wordListRows"></div></div>';
  if (shouldReveal) {
    const row = indices.indexOf(active);
    if (row >= 0) {
      const top = row * WORD_ROW_HEIGHT;
      if (top < scrollTop) scrollTop = top;
      else if (top + WORD_ROW_HEIGHT > scrollTop + box.clientHeight)
        scrollTop = top + WORD_ROW_HEIGHT - box.clientHeight;
    }
  }
  box.scrollTop = scrollTop;
  renderVirtualWordRows();
  box.onscroll = () => {
    if (wordViewport.frame) return;
    wordViewport.frame = requestAnimationFrame(() => {
      wordViewport.frame = 0;
      renderVirtualWordRows();
    });
  };
  box.onclick = event => {
    const button = event.target.closest('[data-word-index]');
    if (!button) return;
    query = '';
    searchPreview = false;
    idx = Number(button.dataset.wordIndex);
    update();
    box.querySelector('[aria-current="true"]')?.focus({preventScroll:true});
  };
  box.onchange = event => {
    if (!event.target.matches('[data-select-index]')) return;
    const index = Number(event.target.dataset.selectIndex);
    if (event.target.checked) translationSelection.add(index);
    else translationSelection.delete(index);
    updateWordSelectionControls();
  };
  $('#createPassage').onclick = () => generatePassage();
  if (onlyStars) {
    toolbar.insertAdjacentHTML('beforeend','<button type="button" id="writeNewStars" hidden></button><button type="button" id="selectFreshStars" hidden>只勾选未覆盖词</button><button type="button" id="rewriteStarPassage" hidden>用选中词重写全部</button>');
    $('#rewriteStarPassage').onclick = () => generatePassage(null,'replace');
  }
  $('#selectAllWords').onchange = event => {
    translationSelection.clear();
    if (event.target.checked) data.words.forEach((_, index) => translationSelection.add(index));
    wordViewport.first = -1;
    renderVirtualWordRows();
    updateWordSelectionControls();
  };
  $('#translateSelected').onclick = () => {
    if (!translationSelection.size) { toast('请先勾选要翻译的词汇'); return; }
    translateWords([...translationSelection]);
  };
  $('#translateProject').onclick = () => completeProjectContent();
  updateWordSelectionControls();
}

function updateWordSelectionControls() {
  const count = translationSelection.size;
  const selected = $('#translateSelected span');
  const all = $('#selectAllWords');
  if (selected) selected.textContent = count;
  if (all) {
    all.checked = data.words.length > 0 && count === data.words.length;
    all.indeterminate = count > 0 && count < data.words.length;
  }
  const passageButton = $('#createPassage');
  if (passageButton) passageButton.disabled = !count || Boolean(passageJobs.get(activeProject()?.id)?.pending);
  const rewrite = $('#rewriteStarPassage');
  if (rewrite) rewrite.disabled = !count || Boolean(passageJobs.get(activeProject()?.id)?.pending);
}

function projectFamilyId(project, byId) {
  const visited = new Set();
  while (byId.has(project.parentId) && !visited.has(project.id)) {
    visited.add(project.id);
    project = byId.get(project.parentId);
  }
  return project.id;
}

function markerWordKey(entry) {
  return entry.splitWordKey || reviewKey(entry.word).replace(
    /\s+(?:n|v|vt|vi|adj|adv|prep|pron|conj|det|aux|interj)\.(?:\s*\/\s*(?:n|v|vt|vi|adj|adv|prep|pron|conj|det|aux|interj)\.)*$/, ''
  );
}

function applyWordMarker(sourceEntry, state) {
  for (const target of data.projects) {
    if (!target.words.includes(sourceEntry)) continue;
    const word = sourceEntry.word;
    target.starred = (target.starred || []).filter(value => value !== word);
    target.known = (target.known || []).filter(value => value !== word);
    if (state === 'starred') target.starred.push(word);
    if (state === 'mastered') target.known.push(word);
    if (target.id === data.activeProjectId) {
      data.starred = [...target.starred];
      data.known = [...target.known];
    }
  }
}

function restoreSharedProjectEntries() {
  if (data.wordStorageVersion === 2) return;
  const byId = new Map(data.projects.map(project => [project.id, project]));
  const parentIds = new Set(data.projects.map(project => project.parentId));
  const entriesByFamily = new Map();
  const fields = ['phonetic','part_of_speech','category','meaning','senses','definition',
    'collocations','examples','example','translation','usage_note','word_family','synonyms','antonyms','memory_tip'];
  const hasValue = value => Array.isArray(value) ? value.length > 0 : Boolean(value);
  const score = entry => fields.reduce((sum, field) => sum + Number(hasValue(entry[field])), 0);
  for (const project of data.projects) {
    const family = projectFamilyId(project, byId);
    if (!parentIds.has(family)) continue;
    if (!entriesByFamily.has(family)) entriesByFamily.set(family, new Map());
    const entries = entriesByFamily.get(family);
    for (const entry of project.words) {
      const key = markerWordKey(entry);
      if (!entries.has(key)) entries.set(key, []);
      entries.get(key).push(entry);
    }
  }
  for (const project of data.projects) {
    const entries = entriesByFamily.get(projectFamilyId(project, byId));
    if (!entries) continue;
    for (const [key, copies] of entries) {
      if (!Array.isArray(copies)) continue;
      const ranked = copies.map((entry, index) => ({entry, index, score:score(entry)}));
      ranked.sort((a,b) => b.score - a.score || a.index - b.index);
      const shared = ranked[0].entry;
      shared.splitWordKey = key;
      if (copies.some(entry => entry.viewedEver)) shared.viewedEver = true;
      for (const field of fields) {
        if (hasValue(shared[field])) continue;
        const source = ranked.find(copy => hasValue(copy.entry[field]));
        if (source) shared[field] = source.entry[field];
      }
      entries.set(key, shared);
    }
    const renamed = new Map();
    project.words = project.words.map(entry => {
      const shared = entries.get(markerWordKey(entry));
      if (entry.word !== shared.word) renamed.set(entry.word, shared.word);
      return shared;
    });
    remapProjectWordNames(project, renamed);
  }
  const current = activeProject();
  if (current && entriesByFamily.size) {
    data.words = current.words;
    data.starred = [...(current.starred || [])];
    data.known = [...(current.known || [])];
    data.todayReviewed = [...(current.todayReviewed || [])];
    save();
  }
}

function remapProjectWordNames(project, renamed) {
  if (!renamed.size) return;
  const reviewed = new Map([...renamed].map(([oldWord, word]) => [reviewKey(oldWord), reviewKey(word)]));
  for (const field of ['starred','known']) {
    project[field] = [...new Set((project[field] || []).map(word => renamed.get(word) ?? word))];
  }
  project.todayReviewed = [...new Set((project.todayReviewed || []).map(word => reviewed.get(reviewKey(word)) ?? word))];
}

function updateSharedEntry(entry, fields) {
  const previous = entry.word;
  Object.assign(entry, fields);
  if (previous === entry.word) return entry;
  const renamed = new Map([[previous, entry.word]]);
  const currentId = data.activeProjectId;
  for (const project of data.projects) {
    if (project.id !== currentId && project.words.includes(entry)) remapProjectWordNames(project, renamed);
  }
  remapProjectWordNames(data, renamed);
  return entry;
}

function removeSharedEntries(entries) {
  const removed = new Set(entries);
  if (!removed.size) return;
  for (const project of data.projects) {
    const current = project.id === data.activeProjectId;
    const words = current ? data.words : project.words;
    if (!words.some(entry => removed.has(entry))) continue;
    const remaining = words.filter(entry => !removed.has(entry));
    const names = new Set(remaining.map(entry => entry.word));
    const keys = new Set([...names].map(reviewKey));
    const state = current ? data : project;
    const starred = (state.starred || []).filter(word => names.has(word));
    const known = (state.known || []).filter(word => names.has(word));
    const todayReviewed = (state.todayReviewed || []).filter(word => keys.has(reviewKey(word)));
    const changes = {words:remaining, starred, known, todayReviewed, todayDone:todayReviewed.length};
    Object.assign(project, changes);
    if (current) Object.assign(data, changes);
  }
}

function removeOxfordListLabels() {
  const byId = new Map(data.projects.map(project => [project.id, project]));
  const isHeading = word => /^the oxford (?:3000|5000)(?:™|®)?(?:\s+by cefr levels?)?$/i.test(word.trim());
  const families = new Set(data.projects.filter(project => project.words.some(entry => isHeading(entry.word)))
    .map(project => projectFamilyId(project, byId)));
  if (!families.size) return;
  const labels = data.projects.filter(project => families.has(projectFamilyId(project, byId)))
    .flatMap(project => project.words.filter(entry => isHeading(entry.word) || /^[abc][12]$/i.test(entry.word.trim())));
  removeSharedEntries(labels);
  save();
}

function syncExistingProjectMarkers() {
  if (data.projectMarkerSyncVersion === 1) return;
  const byId = new Map(data.projects.map(project => [project.id, project]));
  const parentIds = new Set(data.projects.map(project => project.parentId));
  const statesByFamily = new Map();
  for (const project of data.projects) {
    const family = projectFamilyId(project, byId);
    if (!parentIds.has(family)) continue;
    if (!statesByFamily.has(family)) statesByFamily.set(family, new Map());
    const states = statesByFamily.get(family);
    const starred = new Set(project.starred);
    const known = new Set(project.known);
    for (const entry of project.words) {
      entry.splitWordKey = markerWordKey(entry);
      if (starred.has(entry.word)) states.set(entry.splitWordKey, 'starred');
      else if (known.has(entry.word) && !states.has(entry.splitWordKey)) states.set(entry.splitWordKey, 'mastered');
    }
  }
  for (const project of data.projects) {
    const states = statesByFamily.get(projectFamilyId(project, byId));
    if (!states) continue;
    project.starred = project.words.filter(entry => states.get(markerWordKey(entry)) === 'starred').map(entry => entry.word);
    project.known = project.words.filter(entry => states.get(markerWordKey(entry)) === 'mastered').map(entry => entry.word);
  }
  const current = activeProject();
  if (current && statesByFamily.has(projectFamilyId(current, byId))) {
    data.starred = [...current.starred];
    data.known = [...current.known];
  }
  data.projectMarkerSyncVersion = 1;
  save();
}

function starredEntries() {
  const rows = [];
  const seen = new WeakSet();
  for (const project of data.projects) {
    const starred = new Set(project.starred);
    project.words.forEach((entry,index) => {
      if (!starred.has(entry.word)) return;
      if (seen.has(entry)) return;
      seen.add(entry);
      rows.push({project, entry, index});
    });
  }
  return rows;
}

function refreshStarProject() {
  data.words = starredEntries().map(row => row.entry);
  data.starred = data.words.map(entry => entry.word);
  data.known = [];
}

function openStarProject() {
  if (data.activeProjectId === STAR_PROJECT) return;
  if (wordMutationPending) { toast('请等待当前词条任务完成'); return; }
  save();
  data.previousProjectId = data.activeProjectId;
  data.activeProjectId = STAR_PROJECT;
  data.lastOpenedProjectId = STAR_PROJECT;
  const review = data.starredReview || {};
  data.today = review.today || '';
  data.todayReviewed = review.todayReviewed || [];
  data.todayDone = data.todayReviewed.length;
  data.streak = review.streak || 0;
  data.lastDay = review.lastDay || '';
  translationSelection.clear();
  query = '';
  searchPreview = false;
  idx = 0;
  refreshStarProject();
  save();
  update();
}

async function renameProject(id) {
  const project = data.projects.find(item => item.id === id);
  if (!project) return;
  const name = await openActionDialog({
    title: '重命名项目', button: '保存名称', value: project.name,
    validate: name => name.length > 50 ? '项目名称最多 50 个字符。' :
      data.projects.some(item => item.id !== id && item.name.toLowerCase() === name.toLowerCase())
        ? '已有同名项目，请换个名称。' : ''
  });
  if (!name || name === project.name || !projectExists(project)) return;
  project.name = name;
  save();
  update();
  toast('项目已重命名');
}

function projectTreeMarkup() {
  const ids = new Set(data.projects.map(project => project.id));
  const children = new Map();
  for (const project of data.projects) {
    const parentId = ids.has(project.parentId) ? project.parentId : null;
    if (!children.has(parentId)) children.set(parentId, []);
    children.get(parentId).push(project);
  }
  const render = parentId => (children.get(parentId) || []).map(project => {
    const groups = children.get(project.id) || [];
    const id = esc(project.id);
    const name = esc(project.name);
    const current = project.id === data.activeProjectId;
    const expanded = !project.childrenCollapsed;
    return `<div class="project-branch">
      <div class="project-row">
        ${groups.length ? `<button type="button" class="project-expand" data-toggle-project="${id}" aria-expanded="${expanded}" aria-label="${expanded?'收起':'展开'} ${name} 的子项目">${expanded?'▾':'▸'}</button>` : ''}
        <button type="button" class="project-item ${current?'active':''}" data-project-id="${id}" ${current?'aria-current="true"':''}>
          <span class="project-icon" aria-hidden="true">▤</span>
          <span><strong title="${name}">${name}</strong><small>${project.words.length} 个单词${groups.length?' · '+groups.length+' 个子项目':''}</small></span>
          <span class="project-arrow" aria-hidden="true">›</span>
        </button>
        <div class="project-row-actions">
          <button type="button" class="rename-project" data-rename-project="${id}" title="重命名项目" aria-label="重命名项目 ${name}">✎</button>
          <button type="button" class="delete-project" data-delete-project="${id}" title="删除项目" aria-label="删除项目 ${name}">×</button>
        </div>
      </div>
      ${groups.length && expanded ? `<div class="project-children">${render(project.id)}</div>` : ''}
    </div>`;
  }).join('');
  return render(null);
}

window.renderProjects=function(){
  if(!document.getElementById('projectList')){const empty=document.querySelector('#content .card.empty');if(empty&&!document.getElementById('emptyProjectList')){const wrapper=document.createElement('div');wrapper.className='empty-workspace';empty.parentNode.insertBefore(wrapper,empty);wrapper.appendChild(empty);const panel=document.createElement('section');panel.className='card small-card project-card empty-project-card';panel.innerHTML='<div class="small-title">项目区 <span id="emptyProjectCount"></span></div><p class="project-hint">新建或切换单词表项目。</p><div class="project-list" id="emptyProjectList"></div><button class="btn" id="emptyNewProject" style="width:100%;justify-content:center;margin-top:12px">＋ 新建项目</button>';wrapper.appendChild(panel)}}
  const list=document.getElementById('projectList')||document.getElementById('emptyProjectList'),count=document.getElementById('projectCount')||document.getElementById('emptyProjectCount'),button=document.getElementById('newProject')||document.getElementById('emptyNewProject');if(!list||!count)return;count.textContent=`${data.projects.length} 个词表`;
  list.closest('.project-card').id = 'projectSection';
  list.innerHTML = projectTreeMarkup() || '<div class="project-empty">还没有单词表项目</div>';
  const stars = starredEntries();
  const library = document.createElement('button');
  const isStarProject = data.activeProjectId === STAR_PROJECT;
  library.type = 'button';
  library.className = 'project-item star-library-link' + (isStarProject ? ' active' : '');
  if (isStarProject) library.setAttribute('aria-current', 'true');
  library.innerHTML = `
    <span class="project-icon" aria-hidden="true">★</span>
    <span><strong>全部星标</strong><small>${stars.length} 个单词</small></span>
    <span class="project-arrow" aria-hidden="true">›</span>
  `;
  const keepPagePosition = action => {
    const top = window.scrollY;
    action();
    if (window.scrollY !== top) window.scrollTo({top, behavior:'instant'});
  };
  library.onclick = () => keepPagePosition(openStarProject);
  list.prepend(library);
  list.querySelectorAll('[data-rename-project]').forEach(button => {
    button.onclick = () => renameProject(button.dataset.renameProject);
  });
  list.querySelectorAll('[data-toggle-project]').forEach(toggle => {
    toggle.onclick = () => {
      const project = data.projects.find(item => item.id === toggle.dataset.toggleProject);
      project.childrenCollapsed = !project.childrenCollapsed;
      save();
      update();
    };
  });
  const current = activeProject();
  if (button && current && data.projects.some(project => project.parentId === current.id)) {
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.id = 'renameChildrenBtn';
    rename.className = 'btn rename-children-btn';
    rename.textContent = '批量改名子项目';
    rename.onclick = () => openRenameChildrenDialog(current);
    button.after(rename);
  }
  if (button && current && current.id !== STAR_PROJECT && current.words.length >= 2) {
    const split = document.createElement('button');
    split.type = 'button';
    split.className = 'btn split-project-btn';
    split.textContent = '拆分当前项目';
    split.onclick = openSplitProjectDialog;
    button.after(split);
  }
  list.querySelectorAll('[data-project-id]').forEach(el=>el.onclick=()=>keepPagePosition(()=>switchProject(el.dataset.projectId)));list.querySelectorAll('[data-delete-project]').forEach(el=>el.onclick=e=>{e.stopPropagation();deleteProject(el.dataset.deleteProject)});if (button) button.onclick = async () => {
    const name = await openActionDialog({title:'新建项目', button:'新建项目', value:''});
    if (name) addProject(name);
  };
};
function openSplitProjectDialog() {
  const project = activeProject();
  if (!project || project.id === STAR_PROJECT || project.words.length < 2) return;
  if (wordMutationPending || passageJobs.get(project.id)?.pending) {
    toast('请等待当前项目的 AI 任务完成');
    return;
  }
  const dialog = document.getElementById('splitProjectDialog');
  const form = dialog.querySelector('form');
  const size = document.getElementById('splitProjectSize');
  const preview = document.getElementById('splitProjectPreview');
  const total = project.words.length;
  size.max = String(total - 1);
  size.value = String(Math.min(30, Math.ceil(total / 2)));
  function updatePreview() {
    if (!size.validity.valid) {
      preview.textContent = '请输入 1 到 ' + (total - 1) + ' 之间的整数。';
      return;
    }
    const batchSize = size.valueAsNumber;
    const groups = Math.ceil(total / batchSize);
    const lastSize = total - batchSize * (groups - 1);
    preview.textContent = '共 ' + total + ' 个词，拆为 ' + groups + ' 个项目，最后一个项目有 ' + lastSize + ' 个词。';
  }
  size.oninput = updatePreview;
  updatePreview();
  const note = document.getElementById('splitProjectPassageNote');
  note.hidden = !project.passage;
  form.onsubmit = event => {
    event.preventDefault();
    if (activeProject() !== project || wordMutationPending || passageJobs.get(project.id)?.pending) {
      dialog.close();
      toast('项目状态已变化，请重新打开拆分窗口');
      return;
    }
    splitProject(project, size.valueAsNumber);
    dialog.close();
  };
  dialog.showModal();
}

function numberedProjectName(parentName, number, names, attempt = 1) {
  const prefix = number + ' · ';
  for (;;) {
    const suffix = attempt === 1 ? '' : ' (' + attempt + ')';
    const name = prefix + parentName.slice(0, 50 - prefix.length - suffix.length) + suffix;
    if (!names.has(name.toLowerCase())) return name;
    attempt++;
  }
}

function openRenameChildrenDialog(parent) {
  const children = data.projects.filter(project => project.parentId === parent.id);
  if (!children.length) return;
  const childIds = new Set(children.map(project => project.id));
  const dialog = $('#renameChildrenDialog');
  const form = dialog.querySelector('form');
  const input = $('#renameChildrenBase');
  const preview = $('#renameChildrenPreview');
  const status = $('#renameChildrenStatus');
  const submit = form.querySelector('[type="submit"]');
  const digits = Math.max(2, String(children.length).length);
  let changes = [];

  function updatePreview() {
    const base = input.value.trim();
    const used = new Set(data.projects.filter(project => !childIds.has(project.id))
      .map(project => project.name.toLowerCase()));
    changes = base ? children.map((project, index) => {
      const name = numberedProjectName(base, String(index + 1).padStart(digits, '0'), used);
      used.add(name.toLowerCase());
      return {project, name, previous: project.name};
    }) : [];
    preview.innerHTML = changes.map(({previous, name}) => (
      '<li><strong>' + esc(name) + '</strong>' +
      (previous === name ? '' : '<span>原名 ' + esc(previous) + '</span>') + '</li>'
    )).join('');
    submit.disabled = !changes.some(({previous, name}) => previous !== name);
    status.hidden = true;
  }

  input.value = parent.name.slice(0, 50);
  input.oninput = updatePreview;
  updatePreview();
  form.onsubmit = event => {
    event.preventDefault();
    const current = data.projects.filter(project => project.parentId === parent.id);
    if (activeProject() !== parent || current.length !== children.length ||
        current.some((project, index) => project !== children[index])) {
      status.textContent = '子项目列表已变化，请重新打开批量改名。';
      status.hidden = false;
      submit.disabled = true;
      return;
    }
    const confirmed = changes;
    updatePreview();
    if (changes.some(({name, previous}, index) =>
      name !== confirmed[index]?.name || previous !== confirmed[index]?.previous)) {
      status.textContent = '预览已更新，请确认后再保存。';
      status.hidden = false;
      return;
    }
    const renamed = changes.filter(({previous, name}) => previous !== name);
    if (!renamed.length) return;
    for (const {project, name} of renamed) project.name = name;
    try {
      save();
    } catch {
      for (const {project, previous} of renamed) project.name = previous;
      status.textContent = '保存失败，原名称已保留。请释放本机存储空间后重试。';
      status.hidden = false;
      return;
    }
    dialog.close();
    update();
    $('#renameChildrenBtn')?.focus({preventScroll:true});
    toast('已改名 ' + renamed.length + ' 个子项目');
  };
  dialog.showModal();
  preview.scrollTop = 0;
}

function renameLegacySplitProjects() {
  const byId = new Map(data.projects.map(project => [project.id, project]));
  const names = new Set(data.projects.map(project => project.name.toLowerCase()));
  for (const child of data.projects) {
    const parent = byId.get(child.parentId);
    const match = child.name.match(/ · (\d{2,})(?: \((\d+)\))?$/);
    if (!parent || !match) continue;
    const suffix = match[0];
    if (child.name !== parent.name.slice(0, 50 - suffix.length) + suffix) continue;
    names.delete(child.name.toLowerCase());
    child.name = numberedProjectName(parent.name, match[1], names, Number(match[2] || 1));
    names.add(child.name.toLowerCase());
  }
}

function splitProject(project, size) {
  if (!Number.isInteger(size) || size < 1 || size >= project.words.length) return;
  save();
  const names = new Set(data.projects.map(item => item.name.toLowerCase()));
  const starred = new Set(project.starred || []);
  const known = new Set(project.known || []);
  const reviewed = new Set((project.todayReviewed || []).map(reviewKey));
  const groups = [];
  const digits = Math.max(2, String(Math.ceil(project.words.length / size)).length);
  for (let start = 0; start < project.words.length; start += size) {
    const number = String(groups.length + 1).padStart(digits, '0');
    const name = numberedProjectName(project.name, number, names);
    names.add(name.toLowerCase());
    const words = project.words.slice(start, start + size);
    const group = projectSnapshot(name);
    group.parentId = project.id;
    group.words = words;
    group.starred = words.filter(entry => starred.has(entry.word)).map(entry => entry.word);
    group.known = words.filter(entry => known.has(entry.word)).map(entry => entry.word);
    group.streak = project.streak;
    group.lastDay = project.lastDay;
    group.today = project.today;
    group.todayReviewed = words.map(entry => reviewKey(entry.word)).filter(key => reviewed.has(key));
    group.todayDone = group.todayReviewed.length;
    groups.push(group);
  }
  const previous = data.projects;
  const collapsed = project.childrenCollapsed;
  data.projects = [...previous, ...groups];
  project.childrenCollapsed = false;
  try {
    save();
  } catch (error) {
    project.childrenCollapsed = collapsed;
    data.projects = previous;
    toast('浏览器空间不足，未创建子项目');
    return;
  }
  update();
  toast('已在「' + project.name + '」下创建 ' + groups.length + ' 个子项目');
}

async function deleteProject(id) {
  const project = data.projects.find(item => item.id === id);
  if (!project) return;
  if (wordMutationPending) { toast('请等待当前词条任务完成'); return; }
  const childrenByParent = new Map();
  for (const item of data.projects) {
    if (!childrenByParent.has(item.parentId)) childrenByParent.set(item.parentId, []);
    childrenByParent.get(item.parentId).push(item.id);
  }
  const toDelete = new Set([id]);
  for (const parentId of toDelete) {
    for (const childId of childrenByParent.get(parentId) || []) toDelete.add(childId);
  }
  const count = toDelete.size - 1;
  const note = count ? '\n同时删除其下的 ' + count + ' 个子项目及学习记录。' : '';
  if (!(await openActionDialog({
    title: '删除项目', button: '删除项目', danger: true,
    description: `将删除「${project.name}」及其 ${project.words.length} 个单词和学习记录。${note}\n此操作无法撤销。`
  }))) return;
  if (!projectExists(project) || wordMutationPending) return;
  save();
  data.projects = data.projects.filter(item => !toDelete.has(item.id));
  if (toDelete.has(data.previousProjectId)) delete data.previousProjectId;
  if (toDelete.has(data.lastOpenedProjectId)) delete data.lastOpenedProjectId;
  translationSelection.clear();
  if (!data.projects.length) {
    const fresh = projectSnapshot('我的词库');
    data.projects.push(fresh);
    loadProject(fresh);
  } else if (toDelete.has(data.activeProjectId)) {
    loadProject(data.projects.find(item => item.id === project.parentId) || data.projects[0]);
  } else {
    if (data.activeProjectId === STAR_PROJECT) {
      refreshStarProject();
      idx = 0;
      query = '';
    }
    save();
    update();
  }
  toast(`已删除项目“${project.name}”${count ? '及其 ' + count + ' 个子项目' : ''}`);
}
const generatedTextFields = ['phonetic','part_of_speech','category','meaning','definition',
  'example','translation','usage_note','memory_tip'];
const generatedListFields = ['senses','collocations','examples','word_family','synonyms','antonyms'];

function applyGeneratedContent(entry, result) {
  const fields = {word:String(result.word).trim()};
  for (const field of generatedTextFields) {
    if (typeof result[field] === 'string' && result[field].trim()) fields[field] = result[field];
  }
  for (const field of generatedListFields) {
    if (Array.isArray(result[field]) && (result[field].length || !entry[field]?.length)) fields[field] = result[field];
  }
  updateSharedEntry(entry, fields);
}

function showAiStatus(message) {
  const status = $('#aiStatus');
  status.style.display = 'block';
  status.textContent = message;
}

async function translateWords(indices, context, prior) {
  const jobs = globalThis.studyJobs;
  const selected = [...new Set(indices)].filter(index => Number.isInteger(index) && data.words[index]);
  if (!selected.length) { toast('请先选择要生成内容的词汇'); return; }
  if (selected.some(i => hasJoinedLevels(data.words[i].word))) {
    showAiStatus('发现多个词连在一张卡上，请先用「AI 校正词表」整理，或手动拆开后再补全。');
    return;
  }
  const queue = [...new Map(selected.map(index => {
    const entry = data.words[index];
    return [entry, {index, text:entry.word, entry}];
  })).values()];
  if (!prior && !(await confirmAiEstimate('生成词条', queue.map(item => item.text), context))) return;
  if (jobs && !jobs.begin('生成词条',queue.map(item => [item.index,item.text]),queue.length,prior)) return;
  const offsetStart = prior && data.aiOffset?.id === prior.id ? data.aiOffset.offset : 0;
  let finished = false;
  const savedCount = offsetStart ? (data.aiOffset.generated ?? offsetStart) : 0;
  const savedRejected = offsetStart ? (data.aiOffset.rejected ?? 0) : 0;
  const rejected = new Set(), completed = new Set();
  let notification;
  showAiStatus('AI 正在生成 ' + queue.length + ' 个词条…');

  try {
    jobs?.progress(offsetStart);
    const batches = [];
    // Previous Android versions journaled batches of three. Preserve their exact request keys.
    const first = prior && !prior.schedule ? 3 : firstWordBatch(queue.length);
    for (let i = offsetStart; i < queue.length;) {
      const batch = queue.slice(i,i+(i ? 3 : first));
      i += batch.length;
      batches.push({batch,end:i});
    }
    let lastFlush = offsetStart;
    const staged = [];
    let emptyBatches = 0;
    if (prior) await jobs?.authorize?.('/api/repair-and-generate',batches.map(({batch}) =>
      ({entries:batch.map(({index,text}) => ({index,text}))})));
    await orderedBatches(batches,6,async ({batch}) => {
      const result = await requestGeneratedItems(batch.map(({index,text}) => ({index,text})));
      if (result.stopBatch || (jobs && result.errors.length)) throw new Error(result.errors[0] || '生成已暂停');
      return result;
    }, ({items,incomplete},{batch,end:processed}) => {
      emptyBatches = incomplete && !items.length ? emptyBatches + 1 : 0;
      staged.push(...items.filter(item => batch.some(row => row.index === Number(item?.index))));
      if (emptyBatches < 3 && lastFlush !== offsetStart && processed - lastFlush < 6 && processed < queue.length) return;
      const pendingRows = queue.slice(lastFlush,processed);
      const records = new Map(pendingRows.map(item => [item.index,item.entry]));
      for (const item of staged.splice(0)) {
        const entry = records.get(Number(item?.index));
        if (!entry || rejected.has(entry) || completed.has(entry)) continue;
        if (item.is_vocabulary === false) rejected.add(entry);
        else if (item.is_vocabulary === true && typeof item.word === 'string' && item.word.trim()) {
          applyGeneratedContent(entry, item);
          completed.add(entry);
        }
      }
      for (const {entry} of pendingRows) {
        if (completed.has(entry) || rejected.has(entry)) delete entry.generationRetry;
        else entry.generationRetry = true;
      }
      lastFlush = processed;
      const previous = data.aiOffset;
      if (jobs) data.aiOffset = {id:jobs.id,offset:processed,generated:savedCount+completed.size,rejected:savedRejected+rejected.size};
      try { save(); }
      catch (error) { data.aiOffset = previous; throw error; }
      update();
      jobs?.progress(processed);
      if (emptyBatches >= 3 && processed < queue.length) {
        throw new Error('连续三批没有可用结果，为避免继续计费已暂停。未生成的词已单独标记。');
      }
      showAiStatus('已生成 ' + (savedCount + completed.size) + ' 个词条，已处理 ' +
        processed + ' / ' + queue.length + ' 条请求内容。');
    });

    translationSelection.clear();
    idx = Math.min(idx, Math.max(0, data.words.length - 1));
    save();
    update();
    const refused = savedRejected + rejected.size;
    const pending = queue.length - savedCount - completed.size - refused;
    const summary = '已生成 ' + (savedCount + completed.size) + ' 个词条' +
      (refused ? '，AI 未识别的 ' + refused + ' 条已保留' : '') +
      (pending > 0 ? '，' + pending + ' 个未生成的词条已保留' : '') + '。';
    showAiStatus(summary);
    if (pending) notification = '处理结束，' + pending + ' 个词待重试';
    finished = true;
    toast(pending > 0 ? '生成已结束，请查看处理结果' : '词条生成完成');
  } catch (error) {
    showAiStatus('生成中断，已生成 ' + (savedCount + completed.size) + ' 个词条。' + error.message);
  } finally { jobs?.finish(finished,notification); }
}

function senseList(w){return Array.isArray(w.senses)&&w.senses.length?w.senses:(w.meaning?[{part_of_speech:w.part_of_speech||w.category,meaning:w.meaning}]:[])}
function groupedSenses(w){const groups=new Map();for(const entry of senseList(w)){const pos=shortPOS(entry.part_of_speech||w.part_of_speech||w.category)||'词性待补全',key=pos.toLowerCase(),meaning=String(entry.meaning||'').trim();if(!groups.has(key))groups.set(key,{part_of_speech:pos,meanings:[]});if(meaning&&!groups.get(key).meanings.includes(meaning))groups.get(key).meanings.push(meaning)}return [...groups.values()]}
function senseSummary(w){return groupedSenses(w).map(x=>`${x.part_of_speech} ${x.meanings.join('；')}`.trim()).filter(Boolean).join('；')||'词性和释义待补全'}
function renderWordSenses(){const card=document.querySelector('#content .word-card');if(!card)return;const w=data.words[Number(card.dataset.entryIndex)]||{};const box=card.querySelector('.meaning');if(!box)return;const senses=groupedSenses(w);if(senses.length>1||Array.isArray(w.senses)){box.classList.add('dictionary-senses');box.innerHTML=senses.map(group=>`<div class="dictionary-pos-group"><div class="dictionary-pos">${esc(group.part_of_speech)}</div><ol>${group.meanings.map(meaning=>`<li>${esc(meaning)}</li>`).join('')}</ol></div>`).join('')}}function renderMultipleExamples(){const card=document.querySelector('#content .word-card');if(!card)return;const w=data.words[Number(card.dataset.entryIndex)]||{};const examples=Array.isArray(w.examples)&&w.examples.length?w.examples:(w.example?[{sentence:w.example,translation:w.translation||''}]:[]);if(!examples.length)return;const detail=[...card.querySelectorAll('.detail')].find(el=>(el.querySelector('.detail-head')?.textContent||'').includes('例句'));const box=detail?.querySelector('.example');if(!box)return;box.innerHTML=examples.slice(0,2).map(item=>{const sentence=typeof item==='string'?item:(item.sentence||item.example||'');const translation=typeof item==='object'?(item.translation||''):'';return `<div class="example-item"><p>${esc(sentence)}</p><div class="translation">${esc(translation)}</div></div>`}).join('')}function extensionList(items){return '<ul class="extended-word-list">'+items.map(entry=>{const item=typeof entry==='string'?{word:entry}:entry||{};const word=String(item.word||item.headword||'').trim();if(!word)return '';const pos=shortPOS(item.part_of_speech||item.pos||'');const meaning=String(item.meaning||item.translation||'').trim();return `<li><strong>${esc(word)}</strong>${pos?` <span class="extension-pos">${esc(pos)}</span>`:''}${meaning?` <span class="extension-meaning">${esc(meaning)}</span>`:' <span class="extension-pending">（待补词性和释义）</span>'}</li>`}).join('')+'</ul>'}
function appendStudyDetails(){const card=document.querySelector('#content .word-card');if(!card)return;const footer=card.querySelector('.card-footer');if(!footer)return;const w=data.words[Number(card.dataset.entryIndex)]||{};const extra=[];if(w.usage_note)extra.push(['使用说明',`<p>${esc(w.usage_note)}</p>`]);if(Array.isArray(w.word_family)&&w.word_family.length)extra.push(['同根词 / 派生词',extensionList(w.word_family)]);if(Array.isArray(w.synonyms)&&w.synonyms.length)extra.push(['近义词',extensionList(w.synonyms)]);if(Array.isArray(w.antonyms)&&w.antonyms.length)extra.push(['反义词',extensionList(w.antonyms)]);if(w.memory_tip)extra.push(['记忆提示',`<p>${esc(w.memory_tip)}</p>`]);if(!extra.length)return;const section=document.createElement('section');section.className='extra-study';section.innerHTML='<h3>拓展学习</h3>'+extra.map(([label,content])=>`<div class="detail"><div class="detail-head">${esc(label)}：</div>${content}</div>`).join('');footer.before(section)}
const switchProjectBeforeSelection=window.switchProject;window.switchProject=function(id){if(wordMutationPending){toast("请等待当前词条任务完成");return}translationSelection.clear();return switchProjectBeforeSelection(id)};

// Word list correction
function hasJoinedLevels(text) {
  return /\s[ABC][12]\*?(?:\s*\d+[.)、]|\s+\S+.*\s[ABC][12])/i.test(text);
}

function checkedCorrection(originals, item) {
  if (item.is_vocabulary !== true) return null;
  const parts = (Array.isArray(item.words) ? item.words : [item.word])
    .map(word => typeof word === 'string' ? word.trim() : '');
  if (!parts.length || !parts.every(validHeadword)) return null;
  const text = originals.join(' ').replace(/\b[ABC][12]\*?(?=\d+[.)、]|\b)/g, ' ')
    .replace(/\b(?:n|v|vt|vi|adj|adv|prep|pron|conj)\./gi, ' ');
  const letters = value => value.toLowerCase().replace(/[^a-z]/g, '');
  // Compare the full letter stream, not whitespace-delimited tokens.
  if (originals.length > 1 || parts.length > 1 || /[a-z][^a-z]+[a-z]/i.test(text)) {
    if (letters(text) !== letters(parts.join(''))) return null;
  } else if (letters(text).length > letters(parts[0]).length + 2) return null;
  return parts;
}

function correctionBatch(entries, items, last, cursor = entries[0].index) {
  const start = entries[0].index, limit = start + entries.length;
  const owners = new Map();
  for (const item of items) {
    const first = item?.index, end = item?.endIndex ?? first;
    if (!Number.isInteger(first) || first < start || first >= limit) continue;
    if (!Number.isInteger(end) || end < first || end >= limit || end - first >= 6) {
      owners.set(first, null);
      continue;
    }
    for (let i = first; i <= end; i++) owners.set(i, owners.has(i) ? null : item);
  }
  const proposals = [];
  let i = cursor;
  // The next five rows give the last row enough context for a six-row phrase.
  while (i < (last ? limit : start + 15)) {
    const item = owners.get(i);
    const end = item?.endIndex ?? i;
    const span = entries.slice(i-start, end-start+1);
    const valid = item?.index === i && span.every(row => owners.get(row.index) === item);
    const originals = (valid ? span : [entries[i-start]]).map(row => row.text);
    const parts = valid ? checkedCorrection(originals, item) : null;
    if (!parts || parts.length !== originals.length || parts.some((word,j) => word !== originals[j])) {
      proposals.push({index:i, originals, parts});
    }
    i += originals.length;
  }
  return {proposals, next:i};
}

function safeGroup(cards) {
  if (cards.length === 1) return true;
  // Never overwrite a second definition or pull words across unrelated subprojects.
  if (cards.slice(1).some(card => [...generatedTextFields,...generatedListFields].some(k => card[k]?.length))) return false;
  return data.projects.every(project => {
    const n = cards.filter(card => project.words.includes(card)).length;
    return n === 0 || n === cards.length;
  });
}

function previewCorrections(proposals) {
  const dialog = $('#repairDialog'), list = $('#repairRows');
  list.replaceChildren();
  const boxes = proposals.map(({index, originals, parts}) => {
    const label = document.createElement('label'), check = document.createElement('input');
    check.type = 'checkbox';
    check.disabled = !parts;
    check.checked = Boolean(parts) && originals.length === 1;
    const text = document.createElement('span');
    text.textContent = (index+1) + ' · ' + originals.join(' ｜ ') + '\n' +
      (parts ? '→ ' + parts.join(' ｜ ') : '保留原文，请手动核对');
    label.append(check,text);
    list.append(label);
    return check;
  });
  const selected = () => proposals.filter((_,i) => boxes[i].checked);
  const refresh = () => {
    const chosen = selected();
    const delta = chosen.reduce((sum,p) => sum + p.parts.length - p.originals.length,0);
    $('#repairSummary').textContent = '已选 ' + chosen.length + ' 项，词卡 ' + data.words.length + ' → ' +
      (data.words.length + delta) + ' 张。跨行合并需手动勾选。';
  };
  list.onchange = refresh;
  refresh();
  return new Promise(resolve => {
    dialog.returnValue = '';
    dialog.onclose = () => {
      const result = dialog.returnValue === 'apply' ? selected() : null;
      list.replaceChildren();
      list.onchange = dialog.onclose = null;
      resolve(result);
    };
    dialog.showModal();
    list.scrollTop = 0;
  });
}

function applyCorrections(chosen) {
  const replacements = new Map();
  for (const {index, originals, parts} of chosen) {
    const cards = data.words.slice(index,index+originals.length);
    if (!safeGroup(cards) || cards.some(card => replacements.has(card))) throw new Error('关联词卡有冲突，请重新核对。');
    const first = {...(cards[0].toJSON?.() ?? cards[0]), word:parts[0], viewedEver:cards.some(card => card.viewedEver)};
    delete first.splitWordKey;
    const result = [first, ...parts.slice(1).map(word => ({word}))];
    for (const card of cards) replacements.set(card, {first, rows:card === cards[0] ? result : []});
  }
  const previous = [];
  for (const project of data.projects) {
    const state = project === activeProject() ? data : project;
    if (!state.words.some(card => replacements.has(card))) continue;
    const names = new Map(), words = [];
    for (const card of state.words) {
      const change = replacements.get(card);
      if (!change) { words.push(card); continue; }
      names.set(card.word,change.first.word);
      words.push(...change.rows);
    }
    const next = {words, known:state.known, starred:state.starred, todayReviewed:state.todayReviewed};
    remapProjectWordNames(next,names);
    next.known = next.known.filter(word => !next.starred.includes(word));
    next.todayDone = next.todayReviewed.length;
    for (const target of state === data ? [project,data] : [project]) {
      previous.push([target,Object.fromEntries(Object.keys(next).map(k => [k,target[k]]))]);
      Object.assign(target,next);
    }
  }
  try { save(); }
  catch (error) {
    for (const [target,old] of previous) Object.assign(target,old);
    throw error;
  }
}

async function repairListOnly(prior){
  const jobs = globalThis.studyJobs;
  let running = false, finished = false;
  const source = data.words.map(entry => entry.word);
  if (!source.length) return toast('当前项目没有待校正词汇');
  const project = activeProject();
  const local = [];
  source.forEach((word,index) => {
    const parts = listWords(word);
    if (parts) local.push({index, originals:[word], parts});
  });
  const current = () => project === activeProject() && source.length === data.words.length &&
    source.every((word,i) => word === data.words[i].word);
  try {
    const useLocal = !prior && local.length ? await openActionDialog({title:'可先免费整理',description:'发现 ' + local.length +
      ' 条有明确分隔符的记录。可先预览本地拆分，或跳过并交给 AI 联合检查。',button:'预览本地拆分',cancelLabel:'跳过，使用 AI'}) : false;
    if (useLocal === null) return;
    if (useLocal) {
      const selected = await previewCorrections(local);
      if (!selected?.length) return;
      if (!current()) throw new Error('词表已变化，请重新核对。');
      applyCorrections(selected);
      translationSelection.clear();
      idx=0;query='';update();
      showAiStatus('已在本地整理 ' + selected.length + ' 条记录，未调用 AI。');
      return;
    }
    if (!prior && !(await confirmAiEstimate('校正词表',source,'结合相邻词条检查错误拆分、连写和拼写。预览后再保存。'))) return;
    if (jobs && !jobs.begin('校正词表',source,source.length,prior)) return;
    running = true;
    const proposals = [];
    let cursor = 0;
    const payload = start => ({entries:source.slice(start,start+20).map((text,j) => ({index:start+j,text}))});
    const check = async start => {
      const {entries} = payload(start);
      if (prior && !prior.schedule) await jobs?.authorize?.('/api/repair-list',[{entries}]);
      const result = await requestAi('/api/repair-list',{entries});
      if (!Array.isArray(result.items)) throw new Error('AI 未返回可识别的校正结果');
      return {entries,items:result.items,last:start+entries.length === source.length};
    };
    const accept = ({entries,items,last}) => {
      const batch = correctionBatch(entries,items,last,cursor);
      proposals.push(...batch.proposals);
      cursor = batch.next;
      jobs?.progress(cursor);
      showAiStatus('AI 正在检查词条切分… ' + cursor + ' / ' + source.length);
    };
    showAiStatus('AI 正在检查词条切分… 0 / ' + source.length);
    if (prior && !prior.schedule) {
      while (cursor < source.length) accept(await check(cursor));
    } else {
      const starts = [0];
      while (starts[starts.length-1]+20 < source.length) starts.push(starts[starts.length-1]+15);
      if (prior) await jobs?.authorize?.('/api/repair-list',starts.map(payload));
      await orderedBatches(starts,6,check,accept);
    }
    if (!current()) throw new Error('词表已变化，请重新核对。');
    if (!proposals.length) { finished = true; showAiStatus('校正完成，未发现需要修改的词条。'); return true; }
    for (const proposal of proposals) {
      if (!safeGroup(data.words.slice(proposal.index,proposal.index+proposal.originals.length))) proposal.parts = null;
    }
    jobs?.ready();
    const selected = await previewCorrections(proposals);
    if (!selected?.length) { finished = true; showAiStatus('未应用校正建议，原词表保持不变。'); return; }
    if (!current()) throw new Error('词表已变化，请重新核对。');
    applyCorrections(selected);
    idx=0;query='';translationSelection.clear();update();
    showAiStatus('校正完成，已应用 ' + selected.length + ' 项，词卡 ' + source.length + ' → ' + data.words.length + ' 张。');
    finished = true;
    return selected.length === proposals.length;
  } catch(error) { showAiStatus('校正未完成：'+error.message);toast('请查看页面提示'); }
  finally { if (running) jobs?.finish(finished); }
}
document.getElementById('repairListBtn').onclick=repairListOnly;

// Study controls and startup
const wordDisplayFilters=Object.assign({normal:true,mastered:true,starred:true},data.wordDisplayFilters||{});
data.starred=Array.isArray(data.starred)?data.starred:[];
function ensureWordStates(){for(const p of data.projects||[]){if(!Array.isArray(p.starred))p.starred=[]}const p=(data.projects||[]).find(x=>x.id===data.activeProjectId);if(p){if(!Array.isArray(p.starred))p.starred=[];if(!data.starred.length&&p.starred.length)data.starred=[...p.starred]}}
ensureWordStates();
const saveBeforeWordStates = window.save;
window.save = function() {
  data.wordDisplayFilters = wordDisplayFilters;
  const project = data.projects.find(item => item.id === data.activeProjectId);
  if (project) {
    const words = new Set(data.words.map(entry => entry.word));
    data.starred = data.starred.filter(word => words.has(word));
    project.starred = [...data.starred];
  }
  return saveBeforeWordStates();
};
const snapshotBeforeWordStates=projectSnapshot;projectSnapshot=function(...args){const p=snapshotBeforeWordStates.apply(this,args);p.starred=[];return p};
function renderWordListWithFilters(wordNumbers) {
  renderWordListEntries(wordNumbers);
  const tools = $('#wordListTools');
  if (tools.hidden || data.activeProjectId === STAR_PROJECT) return;
  const filters = document.createElement('div');
  filters.className = 'word-status-filters';
  filters.innerHTML = `<label><input type="checkbox" data-state-filter="normal" ${wordDisplayFilters.normal?'checked':''}> 普通</label><label><input type="checkbox" data-state-filter="mastered" ${wordDisplayFilters.mastered?'checked':''}> 不再学习</label><label><input type="checkbox" data-state-filter="starred" ${wordDisplayFilters.starred?'checked':''}> ★重点</label>`;
  filters.onchange = event => {
    wordDisplayFilters[event.target.dataset.stateFilter] = event.target.checked;
    translationSelection.clear();
    save();
    renderWordListWithFilters(wordNumbers);
  };
  tools.append(filters);
}

function bindWordStatusControls(){const card=document.querySelector('#content .word-card'),know=card?.querySelector('#know'),controls=card?.querySelector('.controls');if(!card||!know||!controls)return;const entryIndex=Number(card.dataset.entryIndex),word=data.words[entryIndex]?.word;if(!word)return;if(data.activeProjectId===STAR_PROJECT){bindStarProjectControls(card,know,entryIndex);return}const mastered=data.known.includes(word),starred=data.starred.includes(word);know.textContent=mastered?'恢复学习':'不再学习';know.title=mastered?'恢复到普通学习':'标记为不再学习';know.classList.toggle('done',mastered);know.onclick=()=>{applyWordMarker(data.words[entryIndex],mastered?'normal':'mastered');save();update()};let star=controls.querySelector('#starWord');if(!star){star=document.createElement('button');star.type='button';star.id='starWord';star.className='know-btn star-btn';controls.insertBefore(star,know)}star.textContent=starred?'★ 已重点':'☆ 加星重点';star.classList.toggle('done',starred);star.onclick=()=>{applyWordMarker(data.words[entryIndex],starred?'normal':'starred');save();update()}}
function updateNextLearningCard(){const current=Number(document.querySelector('#content .word-card')?.dataset.entryIndex ?? -1);if(current<0)return;const candidates=data.words.map((w,i)=>({w,i})).filter(x=>x.i!==current&&!data.known.includes(x.w.word));const card=[...document.querySelectorAll('.right-col .small-card')].find(x=>x.querySelector('.small-title')?.textContent.includes('接下来学习'));if(!card)return;const text=card.querySelector('.next-text strong'),pos=card.querySelector('.next-text div'),count=card.querySelector('.small-title span');if(count)count.textContent=`${Math.max(0,data.words.length-data.known.length-1)} 个词`;if(candidates.length&&text){const next=candidates.find(x=>x.i>current)||candidates[0];text.textContent=next.w.word;if(pos)pos.textContent=senseSummary(next.w)}else if(text){text.textContent='本项目词汇已完成';if(pos)pos.textContent='可以在左侧筛选已掌握词汇'}}
let wordMutationPending = 0;
const retryPanel = document.createElement('section');
retryPanel.hidden = true;
retryPanel.className = 'generation-retry';
retryPanel.innerHTML = '<details><summary></summary><p></p></details><button class="btn" type="button">仅重试这些词</button>';
$('#aiStatus').after(retryPanel);
function refreshGenerationRetries() {
  retryPanel.hidden = true;
  if (wordMutationPending || data.activeProjectId === STAR_PROJECT || globalThis.studyJobs?.hasPending) return;
  const failed = [];
  data.words.forEach((entry,i) => { if (entry.generationRetry) failed.push(i); });
  if (!failed.length) return;
  retryPanel.hidden = false;
  retryPanel.querySelector('summary').textContent = failed.length + ' 个词未收到有效结果，查看列表';
  retryPanel.querySelector('p').textContent = failed.map(i => data.words[i].word).join('、');
  retryPanel.querySelector('button').onclick = () =>
    translateWords(failed,'上次请求可能已计费。本次只重新提交列表中的词，可能再次计费。');
}
function refreshWordTaskControls() {
  refreshGenerationRetries();
  for (const id of ['generateBtn', 'repairListBtn', 'translateSelected', 'translateProject']) {
    const button = document.getElementById(id);
    if (button) button.disabled = Boolean(wordMutationPending);
  }
}

function trackWordMutation(task) {
  return async (...args) => {
    if (data.activeProjectId === STAR_PROJECT) {
      toast('请在词条的原项目中补全或校正');
      return;
    }
    if (wordMutationPending) return;
    wordMutationPending++;
    refreshWordTaskControls();
    try { return await task(...args); }
    finally { wordMutationPending--; refreshWordTaskControls(); }
  };
}
translateWords = trackWordMutation(translateWords);
repairListOnly = trackWordMutation(repairListOnly);
$('#repairListBtn').onclick = async () => {
  if (await repairListOnly()) await completeProjectContent('词表已校正并保存。可继续生成完整学习内容。');
};

function bindStarProjectControls(card, button, entryIndex) {
  const row = starredEntries()[entryIndex];
  if (!row) return;
  const tag = card.querySelector('.tag');
  tag.textContent = '来源 · ' + row.project.name;
  const source = document.createElement('button');
  source.type = 'button';
  source.className = 'btn';
  source.textContent = '打开原项目';
  source.onclick = () => { switchProject(row.project.id); idx = row.index; update(); };
  button.before(source);
  button.textContent = '取消星标';
  button.onclick = () => {
    applyWordMarker(row.entry, 'normal');
    translationSelection.clear();
    refreshStarProject();
    idx = Math.max(0, Math.min(idx, data.words.length - 1));
    save();
    update();
  };
}

function renderStarProjectState() {
  const isStarProject = data.activeProjectId === STAR_PROJECT;
  document.querySelector('.heading h1').textContent = isStarProject ? '全部星标' : '今日学习';
  const currentLabel = document.getElementById('currentProjectLabel');
  currentLabel.textContent = isStarProject ? '' : activeProject()?.name || '';
  currentLabel.hidden = !currentLabel.textContent;
  for (const id of ['generateBtn','repairListBtn']) {
    const button = document.getElementById(id);
    if (button) button.hidden = isStarProject;
  }
  if (isStarProject && !data.words.length) {
    const blank = document.querySelector('#content .empty');
    blank.innerHTML = '<h2>还没有星标词汇</h2><p>在任一项目的单词卡上点击“加星重点”，就能在这里复习。</p>';
  }
}

function addWordQuickActions() {
  const card = document.querySelector('#content .word-card');
  if (!card) return;
  const actions = document.createElement('div');
  actions.className = 'word-quick-actions';
  actions.setAttribute('role', 'group');
  actions.setAttribute('aria-label', '词条快捷操作');
  for (const [index, original] of [...card.querySelectorAll('.card-footer .controls button')].entries()) {
    const button = original.cloneNode(true);
    button.removeAttribute('id');
    button.type = 'button';
    if (original.id === 'prev' || original.id === 'next') {
      button.className = 'btn';
      button.textContent = original.id === 'prev' ? '← 上一词' : '下一词 →';
    }
    button.onclick = () => {
      original.click();
      document.querySelectorAll('#content .word-quick-actions button')[index]?.focus({preventScroll: true});
    };
    actions.append(button);
  }
  const entry = data.words[Number(card.dataset.entryIndex)];
  if (entry) {
    const undo = document.createElement('button');
    undo.id = 'undoWordReview';
    undo.type = 'button';
    undo.className = 'btn';
    undo.textContent = '撤销今日浏览';
    undo.disabled = !viewedToday().has(reviewKey(entry.word));
    undo.onclick = () => undoCurrentWordReview(entry);
    actions.append(undo);
    const undoTotal = document.createElement('button');
    undoTotal.type = 'button';
    undoTotal.id = 'undoTotalReview';
    undoTotal.className = 'btn';
    undoTotal.textContent = '撤销总进度';
    undoTotal.disabled = !entry.viewedEver;
    undoTotal.onclick = () => undoTotalWordReview(entry);
    actions.append(undoTotal);
  }
  card.querySelector('.card-top').after(actions);
}

const wordViewObserver = new IntersectionObserver(changes => {
  if (document.hidden || searchPreview) return;
  const card = document.querySelector('#content .word-card');
  const title = card?.querySelector('.word-title');
  if (!changes.some(change => change.target === title && change.isIntersecting && change.intersectionRatio >= 0.5)) return;
  const entry = data.words[Number(card.dataset.entryIndex)];
  if (!entry) return;
  const updatedToday = !isUndoneVisit(entry.word) && recordWordReview(entry);
  const updatedTotal = !entry.viewedEver && undoneTotalVisit !== entry;
  if (updatedTotal) entry.viewedEver = true;
  if (updatedToday || updatedTotal) saveViewedWords();
}, {threshold:0.5});

function observeStudyWord() {
  wordViewObserver.disconnect();
  const card = $('#content .word-card');
  const entry = data.words[Number(card?.dataset.entryIndex)];
  const word = entry?.word;
  if (!word || !isUndoneVisit(word)) undoneVisit = null;
  if (!searchPreview && undoneTotalVisit !== entry) undoneTotalVisit = null;
  const title = card?.querySelector('.word-title');
  if (title && !searchPreview) wordViewObserver.observe(title);
}
document.addEventListener('visibilitychange', observeStudyWord);

function update() {
  const oldProjectList = $('#projectList, #emptyProjectList');
  const projectScroll = oldProjectList?.scrollTop ?? 0;
  const focusedProjectAction = oldProjectList?.contains(document.activeElement)
    ? ['projectId', 'toggleProject', 'renameProject', 'deleteProject']
        .map(key => [key, document.activeElement.dataset[key]]).find(([, value]) => value)
    : null;
  const wordNumbers = numberWords(data.words);
  renderStudyCard(wordNumbers);
  renderWordListWithFilters(wordNumbers);
  renderLearningProgress();
  renderStarProjectState();
  refreshWordTaskControls();
  window.renderProjects();
  renderWordSenses();
  renderMultipleExamples();
  appendStudyDetails();
  bindWordStatusControls();
  addWordQuickActions();
  updateNextLearningCard();
  observeStudyWord();
  renderPassage();
  const newProjectList = $('#projectList, #emptyProjectList');
  if (newProjectList) {
    newProjectList.scrollTop = projectScroll;
    if (focusedProjectAction) {
      const [key, id] = focusedProjectAction;
      [...newProjectList.querySelectorAll('button')].find(button => button.dataset[key] === id)
        ?.focus({preventScroll:true});
    }
  }
}
window.move = function(direction) {
  const search = query.toLowerCase();
  const matches = search
    ? data.words.reduce((indices, entry, index) => {
        if ((entry.word + ' ' + (entry.meaning || '')).toLowerCase().includes(search)) indices.push(index);
        return indices;
      }, [])
    : null;
  const count = matches ? matches.length : data.words.length;
  if (!count) return;
  const known = new Set(data.known);
  for (let step = 1; step <= count; step++) {
    const next = (idx + direction * step + count) % count;
    const entry = data.words[matches ? matches[next] : next];
    if (known.has(entry.word)) continue;
    idx = next;
    searchPreview = false;
    update();
    return;
  }
  toast('所有词汇都已标记为不再学习');
};
$('#nextUnreadWord').onclick = openNextUnreadWord;
if (!data.numberedChildNamesMigrated) {
  renameLegacySplitProjects();
  data.numberedChildNamesMigrated = true;
}
restoreSharedProjectEntries();
removeOxfordListLabels();
syncExistingProjectMarkers();
restoreSharedReviews();
if (data.wordStorageVersion !== 2) {
  data.wordStorageVersion = 2;
  save();
}
const lastOpenedProject = data.projects.find(project => project.id === data.lastOpenedProjectId);
if (data.lastOpenedProjectId === STAR_PROJECT) {
  openStarProject();
} else if (lastOpenedProject && lastOpenedProject.id !== data.activeProjectId) {
  loadProject(lastOpenedProject);
} else {
  data.lastOpenedProjectId = data.activeProjectId;
  save();
  update();
}

// AI usage
const usageSessionKey = 'wordsteps.usage.session.v1';
const usageFields = ['input','output','hit','miss','total','cost'];

function readUsageSession() {
  const summary = {last:null,input:0,output:0,hit:0,miss:0,total:0,cost:0};
  try { return {...summary, ...JSON.parse(sessionStorage.getItem(usageSessionKey))}; }
  catch { return summary; }
}

const usageSession = readUsageSession();
function usageCostUSD(hit, miss, output, peak) {
  const [hitRate, missRate, outputRate] = peak ? [0.006, 0.30, 1.20] : [0.003, 0.15, 0.60];
  return (hit * hitRate + miss * missRate + output * outputRate) / 1_000_000;
}

function currentIsPeak() {
  const beijing = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const day = beijing.getUTCDay(), hour = beijing.getUTCHours();
  return day >= 1 && day <= 5 && (hour >= 9 && hour < 12 || hour >= 14 && hour < 18);
}

function normalizeUsage(raw, peak) {
  const input = Number(raw.prompt_tokens ?? raw.input_tokens ?? 0);
  const output = Number(raw.completion_tokens ?? raw.output_tokens ?? 0);
  const hit = Number(raw.prompt_cache_hit_tokens ?? raw.prompt_tokens_details?.cached_tokens ??
    raw.input_tokens_details?.cached_tokens ?? 0);
  const miss = Number(raw.prompt_cache_miss_tokens ?? Math.max(0, input - hit));
  return {input, output, hit, miss, total:Number(raw.total_tokens ?? input + output),
    cost:usageCostUSD(hit, miss, output, peak)};
}

function paintUsageRow(prefix, value) {
  for (const field of usageFields) {
    const cell = document.getElementById('usage' + prefix + field[0].toUpperCase() + field.slice(1));
    if (cell) cell.textContent = field === 'cost' ? value[field].toFixed(6) : value[field].toLocaleString('en-US');
  }
}

function renderUsageTable() {
  if (usageSession.last) paintUsageRow('Last', usageSession.last);
  paintUsageRow('Sum', usageSession);
}

function collectUsage(raw, peak) {
  if (!raw || typeof raw !== 'object' || !Object.keys(raw).length) return;
  const value = normalizeUsage(raw, peak);
  if (!usageFields.every(field => Number.isFinite(value[field]))) return;
  usageSession.last = value;
  for (const field of usageFields) usageSession[field] += value[field];
  try { sessionStorage.setItem(usageSessionKey, JSON.stringify(usageSession)); } catch {}
  renderUsageTable();
}
renderUsageTable();
