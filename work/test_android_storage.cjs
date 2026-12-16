const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const src=fs.readFileSync('outputs/wordsteps.js','utf8');
const mobile=fs.readFileSync('android/mobile.js','utf8').split('// Android transport')[0];
const core=src.slice(src.indexOf('function pagedStudyStorage'), src.indexOf('function esc('))+
  src.slice(src.indexOf('function hasStudyDetails'),src.indexOf('for (const dialog',src.indexOf('function hasStudyDetails')))+
  src.slice(src.indexOf('function readStudySnapshot'),src.indexOf('function numberWords'));
const words=Array.from({length:3771},(_,i)=>({word:'word'+i,meaning:i<1929?'a'.repeat(1100):''}));
const state={words,projects:[{words},{words:words.slice(0,30)}],wordStorageVersion:2,aiOffset:1929};
const legacy=vm.runInNewContext('writeStudySnapshot(state);'+src.slice(src.indexOf('function writeStudySnapshot'),src.indexOf('function numberWords')),{state});
let rows=[],fail=false,changed;
const details=new Map();
const bridge={studyCount:()=>rows.length,studyPart:i=>rows[i],studyDetails(start){
  const page={};
  for(let i=start;i<start+16;i++)if(details.has(i))page[i]=JSON.parse(details.get(i));
  return JSON.stringify(page);
},saveStudy(n,json,edits){
  if(fail)return false;
  for(const [id,body] of JSON.parse(edits))if(body===null)details.delete(id);else details.set(id,body);
  const pairs=JSON.parse(json);
  changed=pairs.length;
  for(const [i,v] of pairs){assert(v.length<=65536);rows[i]=v}
  rows.length=n;
  return true;
}};
function boot(){
  return vm.runInNewContext(mobile+core+';({data,save})',{document:{body:{}},window:{WordStepsNative:bridge},localStorage:{getItem:()=>legacy}});
}
fail=true;
assert.throws(boot);
assert.equal(rows.length,0);
fail=false;
// Simulate upgrading from the previous SQLite snapshot with inline details.
const old=JSON.parse(legacy);
old.entryPool[0].example='旧例句';
rows=JSON.stringify(old).match(/[\s\S]{1,65536}/g);
let app=boot();
assert.equal(app.data.words[0].example,'旧例句');
assert(!rows.join('').includes('旧例句'));
assert.equal(app.data.aiOffset,1929);
assert.equal(app.data.words[0],app.data.projects[1].words[0]);
for(const w of app.data.words)w.example='b'.repeat(2500);
app.data.aiOffset=3771;
fail=true;
assert.throws(app.save);
fail=false;
assert.equal(boot().data.aiOffset,1929);
app.save();
assert([...details.values()].reduce((n,v)=>n+v.length,0)>9000000);
assert(rows.join('').length<3000000);
app.data.todayDone=3;
app.save();
assert.equal(changed,1);
app=boot();
assert.equal(app.data.aiOffset,3771);
assert.equal(app.data.todayDone,3);
assert.equal(app.data.words[3770].example.length,2500);
rows[1]=null;
assert.throws(boot);
console.log('PASS: simulated 3771 entries, migration, shared words, failed commit, reload and incomplete read');
