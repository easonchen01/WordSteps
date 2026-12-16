const fs=require('fs'),path=require('path'),{spawn}=require('child_process'),assert=require('assert/strict');
const root=fs.mkdtempSync(path.resolve('work/db-check-'));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<100;i++){const v=await fn();if(v)return v;await wait(100)}throw Error('timeout')}
async function test(folder,port,key){
 const home=path.join(root,String(port)),addr='http://127.0.0.1:'+port;
 fs.mkdirSync(home);
 const proc=spawn(folder==='outputs'?'python':path.resolve(folder,'python.exe'),['-c','import wordsteps_server as w;w.PORT='+port+';w.ThreadingHTTPServer(("127.0.0.1",w.PORT),w.Handler).serve_forever()'],{cwd:folder,windowsHide:true,env:{...process.env,LOCALAPPDATA:home}});
 proc.stderr.pipe(process.stderr);
 let edge,sock;
 try{
 await until(()=>fetch(addr+'/wordsteps.css').then(r=>r.ok).catch(()=>false));
 edge=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--no-first-run','--disable-gpu','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+home+'/profile',addr+'/wordsteps.css'],{windowsHide:true});
 const file=home+'/profile/DevToolsActivePort';
 await until(()=>fs.existsSync(file));
 const debug=fs.readFileSync(file,'utf8').split('\n')[0].trim();
 const page=await until(async()=> (await (await fetch('http://127.0.0.1:'+debug+'/json')).json()).find(x=>x.url.startsWith(addr)));
 sock=new WebSocket(page.webSocketDebuggerUrl);
 await new Promise(r=>sock.onopen=r);
 let id=0;
 async function run(expression){
 const msg=await new Promise(resolve=>{sock.onmessage=e=>{let v=JSON.parse(e.data);if(v.id===id)resolve(v.result)};sock.send(JSON.stringify({id:++id,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))});
 if(msg.exceptionDetails)throw Error(msg.exceptionDetails.exception.description);
 return msg.result.value;
 }
 await until(()=>run("location.origin===\x27"+addr+"\x27 && document.readyState===\x27complete\x27"));
 await run("localStorage.setItem('"+key+"', JSON.stringify({words:Array.from({length:3771},(_,i)=>({word:'sample'+i,meaning:'test'})),known:[],todayDone:0,streak:0}));location.href='/'");
 await until(()=>run('typeof data==="object" && document.readyState==="complete"'));
 assert.equal(await run('data.words.length'),3771);
 assert(await run("localStorage.getItem('"+key+"').startsWith('sqlite:')"));
 assert.equal(await run("data.words.forEach(w=>w.example='a'.repeat(3000));save();data.words[3770].example.length"),3000);
 await run('location.reload()');await wait(800);
 await until(()=>run('typeof data==="object" && document.readyState==="complete"'));
 assert.equal(await run("data.words[3770].example.length"),3000);
 await run(`data.starred = data.words.slice(0,4).map(w=>w.word);
 data.starredPassage={words:['sample0','SAMPLE1'],articles:[{paragraphs:[{en:'sample0 sample1',zh:'旧译文',hideTranslation:true}]}]};
 data.passagesCollapsed=true;openStarProject();
 window.sent=[];confirmAiEstimate=async()=>true;
 requestAi=async(_,body)=>{sent.push(body.words);return {articles:[{paragraphs:[{en:body.words.join(' '),zh:'新译文'}]}]}};
 document.querySelector('#selectFreshStars').click()`);
 assert.deepEqual(await run('[...translationSelection]'),[2,3]);
 await run("translationSelection.clear();document.querySelector('#appendStarPassage').click()");
 await until(()=>run("!passageJobs.size"));
 assert.deepEqual(await run('sent'),[['sample2','sample3']]);
 assert.equal(await run('data.starredPassage.articles.length'),2);
 await run('location.reload()');await wait(800);
 await until(()=>run('typeof data==="object" && document.readyState==="complete"'));
 assert.equal(await run("data.starredPassage.articles[0].paragraphs[0].hideTranslation"),true);
 assert.equal(await run("data.starredPassage.articles[1].paragraphs[0].zh"),'新译文');
 assert(await run("document.querySelector('#appendStarPassage').disabled"));
 assert.equal(await run("document.querySelector('#togglePassages').click();document.querySelectorAll('.passage-article').length"),2);
 console.log('PASS starred passage append, selection, collapse, translations and reload');
 console.log('PASS '+folder+' migration, 3771 words, >11MB, reload');
 }finally{if(sock){sock.send(JSON.stringify({id:99999,method:'Browser.close'}));sock.close()}else edge?.kill();proc.kill()}
}
(async()=>{await test('outputs',18941,'wordsteps.v1');await test(process.argv[2],18942,'wordsteps.portable.v1')})().catch(e=>{console.error(e);process.exitCode=1})
