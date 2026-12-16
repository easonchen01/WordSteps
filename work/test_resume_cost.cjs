const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const app=fs.readFileSync('outputs/wordsteps.js','utf8'),mobile=fs.readFileSync('android/mobile.js','utf8');
function part(start,end) {
 const a=app.indexOf(start),b=app.indexOf(end,a);
 assert(a>=0 && b>a);
 return app.slice(a,b);
}
const code=mobile.slice(mobile.indexOf('// Android task state.'))+
 part('function confirmAiEstimate','let projectGenerationPending')+
 part('function usageCostUSD','function normalizeUsage')+
 part('async function orderedBatches','function recoverGeneratedItems')+
 part('const irregularPast =','function highlightPassage')+
 part('function passageHeadword','const WORD_ROW_HEIGHT');
const response=en=>({articles:[{paragraphs:[{en,zh:'译文'}]}]});
async function run(cache,answers){
 const resume={},dialogs=[],sent=[],data={id:'test',words:['absorb v.','accent n.','alien n.'].map(word=>({word})),passagesCollapsed:true,activeProjectId:'test'};
 let prior={id:1,project:'test',schedule:2,input:data.words.map(e=>e.word),kind:'生成短文',total:3},started=0;
 const bridge={pendingJob:()=>JSON.stringify(prior),cachedPassage:i=>i===0?JSON.stringify(response(cache)):null,
  cachedResult:()=>null,notificationsEnabled:()=>true,uncertainJob:()=>true,jobProgress(){},
  beginJob(){assert(dialogs.length);started++;return ''},forgetJob(){prior=null},endJob(clear){if(clear)prior=null}};
 const c={WordStepsNative:bridge,document:{createElement:()=>({querySelectorAll:()=>[resume,{}],querySelector:()=>({})}),addEventListener(){}},
  data,activeProject:()=>data,projectExists:()=>true,passageJobs:new Map(),renderPassage(){},save(){},toast(){},STAR_PROJECT:'all-starred',PASSAGE_BATCH_SIZE:36,
  async openActionDialog(options){dialogs.push(options);assert.match(options.cost,/US\$0\.\d+ 至 US\$0\./);return answers.shift()},
  async requestAi(path,payload){
    assert(c.studyJobs.beforeSend(path,JSON.stringify(payload)).approved);
    sent.push(payload.words.join(','));return response(payload.words[0]);
  }};
 c.window=c;
 vm.runInNewContext(code,c);
 await resume.onclick();
 return {c,prior,started,dialogs,sent};
}
(async()=>{
 let result=await run('absorbed accents aliens',[]);
 assert.equal(result.started,0);assert.equal(result.dialogs.length,0);assert.equal(result.prior,null);
 result=await run('absorbed',[false]);
 assert(result.prior);assert.equal(result.started,0);assert.deepEqual(result.sent,[]);
 assert.equal(result.dialogs[0].pendingText,'accent、alien');
 assert.match(result.dialogs[0].description,/重复计费/);
 result=await run('absorbed',[true,false]);
 assert(result.prior);assert.deepEqual(result.sent,['accent,alien']);assert.equal(result.dialogs[1].pendingText,'alien');
 result=await run('absorbed',[true,true]);
 assert.equal(result.prior,null);assert.deepEqual(result.sent,['accent,alien','alien']);
 const c=result.c,j=c.studyJobs;
 c.WordStepsNative.cachedResult=(path,body)=>JSON.parse(body).entries[0].index===0?'{"items":[],"_usage":{}}':'';
 const path='/api/repair-and-generate',payloads=['good','missing'].map((text,index)=>({entries:[{index,text}]}));
 const job={id:2,kind:'生成词条',input:[],total:2};
 j.begin(job.kind,job.input,2,job);
 c.openActionDialog=async o=>{assert.equal(o.pendingText,'missing');return true};
 await j.authorize(path,payloads);
 assert.equal(j.beforeSend(path,JSON.stringify(payloads[0])).cached,'{"items":[]}');
 assert.throws(()=>j.beforeSend(path,'{}'));
 assert(j.beforeSend(path,JSON.stringify(payloads[1])).approved);
 assert.throws(()=>j.beforeSend(path,JSON.stringify(payloads[1])));
 console.log('PASS: cache-only resume, cancel, per-round consent, price and list, exact one-use requests');
})().catch(e=>{console.error(e);process.exitCode=1});
