const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const src=fs.readFileSync('outputs/wordsteps.js','utf8');
function section(a,b) {
  const start=src.indexOf(a),end=src.indexOf(b,start);
  assert(start>=0&&end>start);
  return src.slice(start,end);
}
const code = section('function validHeadword','function normalizeImportedGloss') + section('async function orderedBatches','function needsStudyContent')+
  section('async function translateWords','function senseList')+
  section('async function translateExistingPassage','const WORD_ROW_HEIGHT')+
  section('function hasJoinedLevels',"document.getElementById('repairListBtn').onclick=repairListOnly");
const words=Array.from({length:45},(_,i)=>({word:'sample'+String.fromCharCode(65+i%26,65+Math.floor(i/26))}));
const data={words,passagesCollapsed:true};
const journal=new Map(), calls=[];
let prior, complete, failedAt;
function fresh(){
  const c={data,STAR_PROJECT:'all-starred',activeProject:()=>data,projectExists:()=>true,translationSelection:new Set(),passageJobs:new Map(),
    PASSAGE_BATCH_SIZE:36,renderPassage(){},passageMatches:(s,w)=>s.split(' ').includes(w)?[1]:[],
    save(){},update(){},toast(){},listWords:()=>null,idx:0,showAiStatus(){},confirmAiEstimate:async()=>true,
    applyGeneratedContent:(entry,item)=>Object.assign(entry,item),
    studyJobs:{
      id:1,begin(kind,input,total){prior={id:1,schedule:2,kind,input,total};return true},
      progress(){},finish(ok){complete=ok}
    },
    async requestAi(path,body) {
      const key=JSON.stringify([path,body]);
      if(journal.has(key)) return journal.get(key);
      const start=body.entries?.[0].index??words.findIndex(w=>w.word===body.words[0]);
      if (start===failedAt) throw Object.assign(new Error('offline'),{stopBatch:true});
      calls.push(start);
      const response=body.entries?{items:body.entries.map(e=>({index:e.index,word:e.text,is_vocabulary:true,meaning:'ok'}))}:
        {articles:[{paragraphs:[{en:body.words.join(' '),zh:'测试'}]}]};
      journal.set(key,response);return response;
    }
  };
  vm.runInNewContext(code,c);return c;
}
async function simulate(fail,expected,run){
  calls.length=0;journal.clear();failedAt=fail;complete=null;
  await run(fresh(),null);assert.equal(complete,false);
  failedAt=-1;await run(fresh(),prior);
  assert.equal(complete,true); assert.deepEqual(calls.sort((a,b)=>a-b),expected);
}
(async()=>{
  await simulate(10,[0,1,4,7,10],(c,job)=>c.translateWords(Array.from({length:12},(_,i)=>i),'',job));
  assert(words.slice(0,12).every(w=>w.meaning==='ok'));
  await simulate(15,[0,15,30],(c,job)=>c.repairListOnly(job));
  await simulate(36,[0,36],(c,job)=>{
    if(!job)words.forEach((_,i)=>c.translationSelection.add(i));
    return c.generatePassage(job);
  });
  assert.equal(data.passage.articles.length,2);
  data.id='all-starred';
  const old={paragraphs:[{en:'Old',zh:'旧文',hideTranslation:true}],words:['Old']};
  data.passage=old;
  await simulate(36,[0,36],(c,job)=>{
    assert.equal(data.passage,old);
    if(job)assert.equal(job.kind,'追加短文');
    return c.generatePassage(job,'uncovered');
  });
  assert.equal(data.passage.articles.length,3);
  assert.equal(data.passage.articles[0].paragraphs[0].hideTranslation,true);
  assert.equal(data.passage.words.length,46);
  const before=data.passage;
  const broken=fresh();
  broken.save=()=>{throw Error('disk full')};
  broken.translationSelection.add(0);
  await broken.generatePassage();
  assert.equal(data.passage,before);
  console.log('PASS: starred append across resume, legacy translation and rollback');
  const c=fresh(), sent=[];
  const item=e=>({index:e.index,word:e.text,is_vocabulary:true,meaning:'ok',example:'a } "quoted" word'});
  c.requestAi=async(path,{entries})=>{
    sent.push(entries.map(e=>e.index));
    const items=entries.map(item);
    if(entries[0].index===1) return {_partialContent:'{"items":['+JSON.stringify(items[0])+',{"index":2,"word":"trunc'};
    if(entries[0].index===4) return {_partialContent:'```json\n'+JSON.stringify({items})+'\n```'};
    if(entries[0].index===7) return {_partialContent:''};
    return {items};
  };
  const all=Array.from({length:45},(_,i)=>i);
  const pending=()=>all.filter(i=>words[i].generationRetry);
  await c.translateWords(all);
  assert.equal(complete,true);
  assert.deepEqual(pending(),[2,3,7,8,9]);
  assert.equal(data.aiOffset.generated,40);
  assert.deepEqual(sent.flat(),all);
  assert.equal(words[44].meaning,'ok');
  sent.length=0;
  c.requestAi=async(path,{entries})=>{sent.push(entries.map(e=>e.index));return {items:entries.map(item)}};
  await c.translateWords(pending());
  assert.deepEqual(sent.flat(),[2,3,7,8,9]);
  assert.deepEqual(pending(),[]);
  c.requestAi=async()=>({_partialContent:'bad'});
  await c.translateWords(all);
  assert.equal(complete,false);
  assert.equal(data.aiOffset.offset,7);
  assert.deepEqual(pending(),all.slice(0,7));
  console.log('PASS: partial and fenced JSON, malformed batch isolation, explicit retry only, consecutive failure pause');
  console.log('PASS: resumed word batches, repair, passages with fresh JS contexts and no duplicate completed requests');
})().catch(e=>{console.error(e);process.exitCode=1});
