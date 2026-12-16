const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('outputs/wordsteps.js','utf8');
function section(a,b){const i=src.indexOf(a);assert(i>=0);return src.slice(i,src.indexOf(b,i));}
const code=section('const irregularPast =','function highlightPassage')+
  section('async function orderedBatches','function firstWordBatch')+
  section('function passageHeadword','const WORD_ROW_HEIGHT');
const labels=['absorb v.','abstract adj.','accent n.','accidentally adv.','accommodate v.','agriculture n.','affordable adj.','adjust v.','alien n.','accurately adv.','accuracy n.','accountant n.'];
const en='Accountants absorbed abstract ideas about agriculture, accurately adjusted for accuracy and accidentally accommodated aliens with affordable accents.';
const cached={articles:[{paragraphs:[{en,zh:'译文'}]}]};
const prior={kind:'生成短文',id:42,input:labels,schedule:2};
const data={words:labels.map(word=>({word})),passagesCollapsed:true};
const sent=[];
const c={data,activeProject:()=>data,projectExists:()=>true,passageJobs:new Map(),renderPassage(){},save(){},
 STAR_PROJECT:'all-starred',PASSAGE_BATCH_SIZE:36,translationSelection:new Set(labels.map((_,i)=>i)),confirmAiEstimate:async()=>true,
 studyJobs:{begin:()=>true,id:42,progress(){},finish(){},cachedPassages:()=>[cached]},
 requestAi:async(_,body)=>{sent.push(...body.words);return cached}};
vm.runInNewContext(code,c);
(async()=>{
 assert.equal(c.passageHeadword('drive n., v. B2'),'drive');
 assert.equal(c.passageHeadword('take off v.'),'take off');
 assert.equal(c.passageHeadword('U.S.'),'U.S.');
 assert.equal(c.passageMatches('inaccuracy','accuracy n.').length,0);
 await c.generatePassage(prior);
 assert.deepEqual(sent,[]);
 assert.equal(data.passage.words.length,12);
 assert.deepEqual(data.words.map(w=>w.word),labels);
 assert.equal(c.uncoveredStars(data.words,data.passage).length,0);
 await c.generatePassage();
 assert.deepEqual(sent,labels.map(w=>w.split(' ')[0]));
 cached.articles[0].paragraphs[0].en=en.replace('accuracy','');
 sent.length=0;
 await c.generatePassage(prior);
 assert(sent.length>0 && sent.every(w=>w==='accuracy'));
 console.log('PASS: 12 annotated labels, cached resume with zero requests, missing-only repair, no card edits');
})().catch(e=>{console.error(e);process.exitCode=1});
