const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('outputs/wordsteps.js','utf8');
const portion=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const {pagedStudyStorage,readStudySnapshot,writeStudySnapshot,needsStudyContent}=vm.runInNewContext(
  portion('function pagedStudyStorage','if (window.studyStorage?.details)')+
  portion('function readStudySnapshot','function numberWords')+
  portion('function hasStudyDetails','for (const dialog')+
  '({pagedStudyStorage,readStudySnapshot,writeStudySnapshot,needsStudyContent})');
const rows=new Map();
let raw,reads=0,writes,fail=false;
const store={
 load:()=>raw,
 save(snapshot,edits){
   if(fail) throw Error('disk full');
   raw=JSON.stringify(snapshot);
   writes=edits.length;
   for(const [id,body] of edits) if(body===null) rows.delete(id);else rows.set(id,body);
 },
 details(start){
   reads++;
   const page={};
   for(let i=start;i<start+16;i++)if(rows.has(i))page[i]=JSON.parse(rows.get(i));
   return page;
 }
};
const n=50000;
const words=Array.from({length:n},(_,i)=>({word:'word'+i,meaning:'中文',phonetic:'a',senses:[{}],
 definition:'text'+i,example:'a'.repeat(1200),examples:[1,2].map(j=>({sentence:'s'+j,translation:'译'})),
 collocations:['test'],word_family:[],synonyms:[],antonyms:[],usage_note:'use',memory_tip:'remember'}));
let storage=pagedStudyStorage(store);
const save=state=>writeStudySnapshot(state,storage);
save({wordStorageVersion:2,words,projects:[{words},{words:words.slice(0,12)}],aiOffset:{offset:643}});
assert.equal(writes,n);
storage=pagedStudyStorage(store);
const state=readStudySnapshot(storage.load());
assert.equal(state.words[3],state.projects[1].words[3]);
assert.equal(state.aiOffset.offset,643);
assert.equal(state.words.some(needsStudyContent),false);
assert.equal(reads,0);
state.words[3].viewedEver=true;
save(state);
assert.equal(writes,0);assert.equal(reads,0);
for(let i=0;i<10;i++)assert.equal(state.words[i].definition,'text'+i);
assert.equal(reads,1);
for(let i=1;i<=9;i++)assert.equal(state.words[i*16].definition,'text'+i*16);
assert.equal(state.words[3].definition,'text3');assert.equal(reads,11);
state.projects[1].words[3].example='new';
fail=true;assert.throws(()=>save(state));fail=false;
assert.equal(state.words[3].example,'new');
save(state);assert.equal(writes,1);
assert.equal(JSON.parse(JSON.stringify(state.words[3])).example,'new');
const restored=readStudySnapshot(pagedStudyStorage(store).load());
assert.equal(restored.words[3].example,'new');
assert.equal(restored.words[3].viewedEver,true);
assert.equal(restored.words[n-1].definition,'text'+(n-1));
state.words.pop();state.projects[0].words.pop();save(state);
assert.equal(rows.size,n-1);
console.log('PASS: 50000 cards, 0 detail reads during restore and completeness scan, 0 detail writes on progress, 1 on edit, eviction, rollback, deletion and export');
