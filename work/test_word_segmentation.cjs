const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const js = fs.readFileSync('outputs/wordsteps.js','utf8');
function block(start,end) {
  const a=js.indexOf(start), b=js.indexOf(end,a);
  assert(a>=0 && b>a,start);
  return js.slice(a,b);
}
const data = {}, ctx = {data, activeProject:()=>data.projects[0], save(){}, update(){},
  translationSelection:new Set(), showAiStatus(s){ctx.status=s}, toast(){},
  confirmAiEstimate:async()=>true,openActionDialog:async()=>false};
vm.runInNewContext(block('async function orderedBatches','async function requestGeneratedItems')+block('function readStudySnapshot','function numberWords')+
  block('// Import normalization','// Projects and storage')+
  block('function remapProjectWordNames','function updateSharedEntry')+
  block('const generatedTextFields','function applyGeneratedContent')+
  block('function hasJoinedLevels',"document.getElementById('repairListBtn').onclick=repairListOnly"),ctx);
const item=(index,words,endIndex=index)=>({index,endIndex,is_vocabulary:true,words});
const valid=(s,words)=>ctx.checkedCorrection(s,item(0,words));
assert.equal(valid(['communitydrive federal'],['community','drive','federal']).length,3);
assert.equal(valid(['communitydrive federal'],['community','drive']),null);
assert.equal(valid(['drive','federal'],['drive','drive']),null);
assert.equal(valid(['in spite','of'],['in spite of'])[0],'in spite of');
assert.equal(valid(['commu-','nity'],['community'])[0],'community');
assert.equal(valid(['take care of'],['take care of'])[0],'take care of');
assert.equal(valid(['community B22. drive C13. federal B2'],['community']),null);
assert.equal(ctx.isVocabularyRow('apple drive farm general abstract impact federal innovation'),true);
const overlap=ctx.correctionBatch([{index:0,text:'com'},{index:1,text:'munity'}],[item(0,['community'],1),item(1,['munity'])],true);
assert(overlap.proposals.every(p=>!p.parts));
function setup(){
  const words=Array.from({length:23},()=>({word:'example'}));
  words[0]={word:'drivefederal'};
  words[14]={word:'commu'};
  words[15]={word:'nity',viewedEver:true};
  const p={id:'parent',words,starred:['nity'],todayReviewed:['nity'],known:[]};
  Object.assign(data,p,{projects:[p,{...p,id:'child',words:words.slice()}],wordStorageVersion:2});
}
(async()=>{
  setup();
  const starts=[];
  ctx.requestAi=async(_, {entries})=>{
    starts.push(entries[0].index);
    return {items:entries.flatMap(({index:i,text})=>i===0?[item(i,['drive','federal'])]:
      i===14?[item(i,['community'],15)]:i===15?[]:[item(i,[text])])};
  };
  const before=JSON.stringify(data);
  ctx.previewCorrections=async()=>null;
  await ctx.repairListOnly();
  assert.equal(JSON.stringify(data),before);
  assert.deepEqual(starts,[0,15]);
  ctx.previewCorrections=async rows=>rows;
  ctx.save=()=>{throw Error('full')};
  await ctx.repairListOnly();
  assert.match(ctx.status,/full/);
  assert.equal(JSON.stringify(data),before);
  ctx.save=()=>{};
  await ctx.repairListOnly();
  const state=ctx.readStudySnapshot(ctx.writeStudySnapshot(data));
  assert.equal(state.words.length,23);
  assert.equal(state.words[1].word,'federal');
  assert.equal(state.words[15].word,'community');
  assert.equal(state.words[15].viewedEver,true);
  assert.equal(state.starred[0],'community');
  assert.equal(state.todayReviewed[0],'community');
  for (const p of state.projects) assert(p.words.every((card,i)=>card===state.words[i]));
  setup();
  data.words[15].meaning='keep';
  assert(!ctx.safeGroup(data.words.slice(14,16)));
  delete data.words[15].meaning;
  data.projects[1].words.pop();
  assert(!ctx.safeGroup(data.words.slice(-2)));
  console.log('PASS: segmentation, coverage, boundary context, cancellation, rollback, sharing, progress, metadata');
})().catch(e=>{console.error(e);process.exitCode=1});
