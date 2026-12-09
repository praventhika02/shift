import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

process.loadEnvFile(new URL("../../api/.env",import.meta.url));
const project=process.env.SHIFT_SUPABASE_URL;
const key=process.env.SHIFT_SUPABASE_SECRET_KEY;
const base=process.env.SHIFT_PEER_WEB_URL||"http://localhost:3000";
const api=process.env.SHIFT_PEER_API_URL||"http://localhost:8000";
assert(project&&key,"Configure the approved SHIFT development project.");
const discovery=process.env.SHIFT_PEER_DISCOVERY==="yes";
const headers={apikey:key,"Content-Type":"application/json"};
if(key.startsWith("eyJ"))headers.Authorization="Bearer "+key;
const admin=(path,options={})=>fetch(new URL(path,project),{...options,headers});
for(const table of ["job_analyses","coursework","challenges","attempts","review_decisions","assessments","peer_profiles","peer_projects","peer_exchanges","peer_messages","peer_tasks","peer_revisions","peer_pitches","peer_artifacts","peer_portfolio_links","peer_interview_attempts"]) {
  const status=await admin("/rest/v1/"+table+"?select=*&limit=0");
  assert(status.ok,"Managed schema check failed for "+table+" with HTTP "+status.status);
}
if(discovery){
  for(const table of ["peer_discovery_preferences","peer_discovery_previews","peer_discovery_requests","peer_discovery_blocks","peer_discovery_reports"]){
    const result=await admin("/rest/v1/"+table+"?select=*&limit=0");
    assert(result.ok,"Managed discovery preflight failed: "+table+" "+result.status);
  }
}
const protectedTables={peer_messages:"id",peer_artifacts:"id",peer_portfolio_links:"id",peer_interview_attempts:"id",
  ...(discovery?{peer_discovery_requests:"id",peer_discovery_previews:"project_id"}:{})};
for(const [table,column] of Object.entries(protectedTables)){
  const response=await admin("/rest/v1/"+table+"?select="+column+"&limit=0");
  assert(response.ok,"Invalid isolation preflight column "+table+"."+column+" HTTP "+response.status);
}
const portfolioReady=(await admin("/rest/v1/peer_portfolio_links?select=id&limit=0")).ok;
if(process.env.SHIFT_PEER_REQUIRE_PORTFOLIO==="yes")assert(portfolioReady,"Apply the portfolio migration before provisioning accounts.");
const health=await fetch(api+"/api/v1/readiness");
assert(health.ok,"Start the configured live API.");
const web=await fetch(base+"/account");
assert(web.ok,"Start the management-test frontend.");
if(!["yes","preflight"].includes(process.env.SHIFT_PEER_LIVE)){
  console.log("Read-only managed schema and service preflight passed.");
  process.exit(0);
}

const spokenPath=process.env.SHIFT_PEER_SPOKEN_WAV;
if(process.env.SHIFT_PEER_LIVE==="yes") {
  assert(spokenPath,"Provide a synthetic spoken WAV before provisioning.");
  assert.equal((await readFile(spokenPath)).subarray(0,4).toString(),"RIFF");
}
const browser=await chromium.launch({args:["--force-device-scale-factor=1","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const users=[];
const captures=process.env.SHIFT_PEER_CAPTURES;
if(captures)await mkdir(captures,{recursive:true});

async function account(){
  const email="shift-peer-test-"+randomUUID()+"@example.com";
  const password=randomBytes(24).toString("base64url");
  const response=await admin("/auth/v1/admin/users",{method:"POST",body:JSON.stringify({email,password,email_confirm:true})});
  assert(response.ok,"Synthetic account creation failed.");
  const user=await response.json();
  const record={id:user.id,email,password};
  users.push(record);
  return record;
}
async function signIn(page,user){
  await page.goto(base+"/account");
  await page.getByLabel("Email",{exact:true}).fill(user.email);
  await page.getByLabel("Password",{exact:true}).fill(user.password);
  await page.locator("form").getByRole("button",{name:"Sign in",exact:true}).click();
  await page.waitForURL("**/dashboard");
}
async function session(user){
  const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true});
  const page=await context.newPage();
  await signIn(page,user);
  return page;
}
async function call(page,route,body){
  return page.evaluate(async ({route,body})=>{
    const response=await fetch("/api/workflow/peer/"+route,body===undefined?{}:{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
    });
    return {status:response.status,data:await response.json()};
  },{route,body});
}
const completed=[];
async function checkpoint(name, action) {
  for (;;) {
    const started=Date.now();
    try {
      const value=await action();
      completed.push({stage:name,elapsed_ms:Date.now()-started});
      if(captures)await writeFile(join(captures,"checkpoints.json"),JSON.stringify(completed,null,2));
      return value;
    } catch(error) {
      if(!captures||process.env.SHIFT_PEER_RESUME!=="yes")throw error;
      const message=(error.message??error.name).split(/\r?\n/).slice(0,4).join(" ");
      console.error("Checkpoint paused:",name,message);
      const control=join(captures,"resume.txt");
      await writeFile(control,"paused");
      for(let i=0;i<450;i++){
        await new Promise(resolve=>setTimeout(resolve,2000));
        const command=(await readFile(control,"utf8")).trim();
        if(command==="stop")throw error;
        if(command==="retry")break;
        if(i===449)throw error;
      }
    }
  }
}
async function expectOk(page,route,body){
  return checkpoint(route,async ()=>{
    let result=await call(page,route,body);
    const aiRoute=["task","pitch","transcribe","interview"].includes(route);
    if(aiRoute&&[502,503,504].includes(result.status)){
      console.log(route+" temporarily unavailable. Retrying once with the same account and input.");
      await new Promise(resolve=>setTimeout(resolve,3500));
      result=await call(page,route,body);
    }
    assert.equal(result.status,200,route+" failed: "+(result.data.error?.code??"")+
      " "+(result.data.error?.request_id??""));
    return result.data;
  });
}
async function screen(page,view,exchange,name,mobile=true){
  return checkpoint(name,async ()=>{
    await page.goto(base+"/dashboard?view="+view+(exchange?"&exchange="+exchange:""));
    await page.locator(".peer-pages").waitFor();
    if(exchange)await page.locator(".peer-flow").waitFor();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth)<=1440,"Desktop overflow on "+view);
    if(captures)await page.screenshot({path:join(captures,name+".png"),fullPage:true});
    if(mobile){
      await page.setViewportSize({width:390,height:844});
      try {
        assert(await page.evaluate(()=>document.documentElement.scrollWidth)<=390,"Mobile overflow on "+view);
        if(captures)await page.screenshot({path:join(captures,name+"-mobile.png"),fullPage:true});
      } finally {
        await page.setViewportSize({width:1440,height:900});
      }
    }
  });
}
async function cleanup(user){
  const objectList=await admin("/storage/v1/object/list/peer-artifacts",{
    method:"POST",body:JSON.stringify({prefix:user.id+"/peer",limit:100,offset:0})
  });
  assert(objectList.ok,"Could not verify synthetic storage.");
  const objects=await objectList.json();
  if(objects.length){
    const removed=await admin("/storage/v1/object/peer-artifacts",{method:"DELETE",
      body:JSON.stringify({prefixes:objects.map(item=>user.id+"/peer/"+item.name)})});
    assert(removed.ok,"Synthetic file removal failed.");
  }
  const found=await admin("/auth/v1/admin/users/"+user.id);
  assert(found.ok,"Could not confirm the intended synthetic account.");
  assert.equal((await found.json()).email,user.email);
  assert(user.email.startsWith("shift-peer-test-"));
  assert((await admin("/auth/v1/admin/users/"+user.id,{method:"DELETE"})).ok,"Synthetic auth cleanup failed.");
  assert.equal((await admin("/auth/v1/admin/users/"+user.id)).status,404);
  const rows=await admin("/rest/v1/peer_projects?select=id&user_id=eq."+user.id);
  assert(rows.ok);
  assert.deepEqual(await rows.json(),[]);
  const remaining=await admin("/storage/v1/object/list/peer-artifacts",{
    method:"POST",body:JSON.stringify({prefix:user.id+"/peer",limit:1,offset:0})
  });
  assert(remaining.ok);
  assert.deepEqual(await remaining.json(),[]);
  for(const table of ["peer_tasks","peer_profiles",...(portfolioReady?["peer_portfolio_links","peer_interview_attempts"]:[])]){
    const rows=await admin("/rest/v1/"+table+"?select=user_id&user_id=eq."+user.id);
    assert(rows.ok,"Could not verify scoped cleanup of "+table);
    assert.deepEqual(await rows.json(),[]);
  }
}

let point="browser preflight";
try{
  const pre=await browser.newPage();
  await pre.goto(base+"/account");
  assert.equal(await pre.getByLabel("Email",{exact:true}).count(),1);
  assert.equal(await pre.locator("form").getByRole("button",{name:"Sign in",exact:true}).count(),1);
  await pre.close();
  if(process.env.SHIFT_PEER_LIVE==="preflight"){
    if(captures&&process.env.SHIFT_PEER_RESUME==="yes"){
      let attempts=0;
      const timer=setTimeout(()=>void writeFile(join(captures,"resume.txt"),"retry"),500);
      try {
        await checkpoint("synthetic checkpoint recovery",async ()=>{
          if(++attempts===1)throw new Error("Synthetic recoverable failure");
        });
        assert.equal(attempts,2);
      } finally {clearTimeout(timer);}
    }
    console.log("Read-only browser selectors, managed schema and readiness passed.");
    await browser.close();
    process.exit(0);
  }
  point="synthetic account provisioning";
  const aUser=await account(), bUser=await account(), cUser=await account();
  const [a,b,c]=await Promise.all([session(aUser),session(bUser),session(cUser)]);
  console.log("Three independent Supabase browser sessions signed in.");
  for(const view of ["overview","profile","projects","connect","exchanges","tasks","pitch","reports"]){
    await screen(a,view,null,"authenticated-"+view);
  }
  process.loadEnvFile(new URL("../.env.local",import.meta.url));
  const publishable=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  assert(publishable,"The public Supabase key is required for direct RLS checks.");
  const login=await fetch(new URL("/auth/v1/token?grant_type=password",project),{
    method:"POST",headers:{apikey:publishable,"Content-Type":"application/json"},
    body:JSON.stringify({email:cUser.email,password:cUser.password})
  });
  assert(login.ok,"Outsider direct token check failed.");
  const bearer=(await login.json()).access_token;
  const callerHeaders={apikey:publishable,Authorization:"Bearer "+bearer};
  for(const [table,column] of Object.entries(protectedTables)){
    const response=await fetch(new URL("/rest/v1/"+table+"?select="+column+"&limit=0",project),{headers:callerHeaders});
    assert([401,403].includes(response.status),"Direct "+table+" access should be unavailable. HTTP "+response.status);
  }
  point="profile, projects and complementary matching";
  if(discovery){
    await checkpoint("guided profile browser",async ()=>{
      await screen(a,"profile",null,"onboarding-about");
      await a.getByLabel("Display name").fill("Aisha");
      await a.getByLabel("Discipline",{exact:true}).fill("Data analytics");
      await a.getByRole("button",{name:"Continue",exact:true}).click();
      await a.getByLabel("Career interests").fill("Forecasting and retail decisions");
      await a.getByLabel("Skills you can share").fill("forecasting");
      await a.getByLabel("Skills you can share").press("Enter");
      await a.getByRole("button",{name:"Continue",exact:true}).click();
      await a.getByLabel("Skills you want to practise").fill("commercial reasoning");
      await a.getByLabel("Skills you want to practise").press("Enter");
      await a.getByRole("button",{name:"Continue",exact:true}).click();
      await a.getByRole("button",{name:"Save profile",exact:true}).click();
      await a.getByRole("heading",{name:"Your profile is saved"}).waitFor();
    });
  }
  await expectOk(a,"profile",{display_name:"Aisha",discipline:"Data analytics",skills:["forecasting"],offers:["forecasting"],goals:["commercial reasoning"]});
  await expectOk(b,"profile",{display_name:"Marcus",discipline:"Business",skills:["commercial reasoning"],offers:["commercial reasoning"],goals:["forecasting"]});
  const pa=await expectOk(a,"project",{title:"Retail demand forecast",description:"Forecast 120 units. Stock 40. Compare 80 or 100 reordered.",goals:"Commercial reasoning",consent:true,share_fields:["description","goals"]});
  const pb=await expectOk(b,"project",{title:"Retail campaign",description:"Compare customer segments by spending, acquisition cost, and segment size.",goals:"Forecasting and evidence",consent:true,share_fields:["description","goals"]});
  assert.equal((await expectOk(a,"queue",{project_id:pa.id,pace:"week"})).status,"waiting");
  const proposal=await expectOk(b,"queue",{project_id:pb.id,pace:"week"});
  assert.equal(proposal.status,"proposed");
  const proposed={exchange_id:proposal.id};
  assert.equal((await call(a,"exchange",proposed)).status,409);
  await expectOk(a,"connection",{...proposed,action:"accept"});
  assert.equal((await call(a,"exchange",proposed)).status,409);
  await expectOk(b,"connection",{...proposed,action:"accept"});
  assert.equal((await expectOk(a,"exchange",proposed)).peer_name,null);
  assert.equal((await call(c,"exchange",proposed)).status,404);
  await expectOk(a,"connection",{...proposed,action:"close"});
  console.log("Anonymous matching required both students to consent; outsider was rejected.");

  if(discovery){
    point="identifiable discovery permissions";
    assert.equal((await call(c,"discovery/browse",{})).status,409);
    assert.equal((await call(a,"discovery/browse",{})).status,409);
    for(const [page,name,discipline,project,offer,goal] of [
      [a,"Aisha","Data analytics",pa,"forecasting","commercial reasoning"],
      [b,"Marcus","Business",pb,"commercial reasoning","forecasting"],
    ]){
      await expectOk(page,"profile",{display_name:name,discipline,skills:[offer],offers:[offer],goals:[goal],visibility:"name"});
      await expectOk(page,"discovery/preferences",{enabled:true});
      await expectOk(page,"discovery/preview",{enabled:true,project_id:project.id,summary:"A synthetic project seeking a complementary perspective."});
    }
    await checkpoint("directory browser search",async ()=>{
      await screen(a,"connect",null,"discovery");
      await a.getByRole("heading",{name:"Retail campaign",exact:true}).waitFor();
      await a.getByLabel("Search projects").fill("campaign");
      await a.getByLabel("Discipline",{exact:true}).fill("Business");
      await a.getByRole("button",{name:"Search",exact:true}).click();
      await a.getByRole("heading",{name:"Retail campaign",exact:true}).waitFor();
      await a.getByRole("button",{name:"Write a request"}).click();
      await a.getByLabel("Your request").fill("I can share how I forecast demand and would like to learn how you select customer segments.");
      await a.getByRole("button",{name:"Send connection request"}).click();
      await a.getByText("Sent · pending",{exact:false}).waitFor();
    });
    const outgoing=async()=> (await expectOk(a,"discovery/status")).requests.find(item=>item.status==="pending");
    let item=await outgoing();
    assert(item);
    assert.equal((await call(c,"discovery/decision",{id:item.id,action:"accept"})).status,404);
    await expectOk(b,"discovery/decision",{id:item.id,action:"decline"});
    const request={sender_project:pa.id,recipient_project:pb.id,message:"Compare the two approaches."};
    item=await expectOk(a,"discovery/send",request);
    await expectOk(a,"discovery/decision",{id:item.id,action:"cancel"});
    item=await expectOk(a,"discovery/send",request);
    await expectOk(b,"discovery/preferences",{enabled:false});
    assert.equal((await call(b,"discovery/decision",{id:item.id,action:"accept"})).status,409);
    assert(!(await expectOk(a,"discovery/browse",{})).items.some(result=>result.project_id===pb.id));
    await expectOk(b,"discovery/preferences",{enabled:true});
    item=await expectOk(a,"discovery/send",request);
    await checkpoint("directory browser accept",async ()=>{
      await screen(b,"connect",null,"discovery-incoming");
      await b.getByRole("button",{name:"Accept and share",exact:true}).click();
      await b.getByRole("link",{name:"Open exchange",exact:true}).waitFor();
    });
    const accepted=(await expectOk(b,"discovery/status")).requests.find(result=>result.id===item.id);
    assert.equal(accepted.status,"accepted");
    await expectOk(b,"discovery/preferences",{enabled:false});
    assert.equal((await expectOk(a,"exchange",{exchange_id:accepted.exchange_id})).anonymous,false);
    assert.equal((await call(c,"exchange",{exchange_id:accepted.exchange_id})).status,404);
    console.log("Managed discovery verified search, opt-in, decline, cancel, privacy invalidation and mutual exchange consent.");
  }
  point="friend invitation and reciprocal feedback";
  const invite=await expectOk(a,"invite",{project_id:pa.id});
  const friend=await expectOk(b,"join",{project_id:pb.id,token:invite.token});
  const scope={exchange_id:friend.id};
  assert.equal((await call(c,"exchange",scope)).status,404);
  await expectOk(b,"message",{...scope,kind:"feedback",body:"How would you choose an order size that balances shortages and holding costs when actual demand differs from forecast?"});
  await expectOk(a,"message",{...scope,kind:"feedback",body:"Which customer data would justify choosing a target segment once acquisition costs and segment size are considered?"});
  const upload=await a.evaluate(async id=>{
    const response=await fetch("/api/workflow/peer/upload/project/"+id+"?name=forecast.txt&shared=true&consent=true",
      {method:"POST",headers:{"Content-Type":"text/plain"},body:"Synthetic forecast: 120 units, current stock: 40."});
    return response.status;
  },pa.id);
  assert.equal(upload,201,"Private project-file upload failed.");
  const files=await expectOk(b,"asset-list",{kind:"exchange",subject:friend.id});
  assert.equal(files.items.length,1);
  assert.equal((await call(c,"asset-link",{id:files.items[0].id})).status,404);
  const signed=await expectOk(b,"asset-link",{id:files.items[0].id});
  const artefact=await fetch(signed.url);
  assert(artefact.ok&&/120 units/.test(await artefact.text()));
  await screen(a,"exchanges",friend.id,"aisha-exchange");

  const portfolioChecks=[];
  point="Gemini feedback-grounded task generation";
  for(const [page,label,work] of [
    [a,"aisha","Order 80 units if demand stays near 120 and carrying cost outweighs the value of a buffer. Consider 100 units when the cost of a shortage is greater. Check forecast error and holding cost before deciding."],
    [b,"marcus","Do not pick the segment on spending alone. Compare reachable audience, acquisition cost and conversion assumptions, then pilot the segment with the strongest estimated contribution."],
  ]){
    const before=await expectOk(page,"exchange",scope);
    const feedback=before.messages.find(item=>!item.mine);
    const generated=await expectOk(page,"task",{...scope,message_id:feedback.id});
    const opened=await expectOk(page,"exchange",scope);
    const task=opened.tasks.find(item=>item.id===generated.id);
    assert.equal(task.brief.feedback_id,feedback.id);
    console.log(JSON.stringify({student:label,title:task.brief.title,objective:task.brief.learning_objective,
      deliverable:task.brief.deliverable,criteria:task.brief.criteria}));
    const taskRef={...scope,task_id:task.id};
    await expectOk(page,"confirm",taskRef);
    await expectOk(page,"submission",{...taskRef,action:"draft",content:work});
    await screen(page,"tasks",friend.id,label+"-task");
    await expectOk(page,"submission",{...taskRef,action:"submit",content:work});
    point=label+" pitch and written coaching";
    await screen(page,"pitch",friend.id,label+"-pitch");
    await checkpoint(label+" record and play", async ()=>{
    await page.getByText("Rehearse aloud",{exact:true}).click();
    await page.getByRole("button",{name:"Record rehearsal"}).click();
    await page.getByRole("status").filter({hasText:"Recording"}).waitFor();
    await page.waitForTimeout(1100);
    await page.getByRole("button",{name:"Stop recording"}).click();
    await page.locator("audio").first().evaluate(async recording=>{await recording.play();});
    await page.waitForFunction(()=>document.querySelector("audio")?.currentTime>0);
    await page.getByText("Share this recording with my partner").click();
    await page.getByRole("button",{name:"Submit recording"}).click();
    await page.getByText("Recording shared with your partner.",{exact:true}).waitFor();
    });
    if(spokenPath){
      const audio=(await readFile(process.env.SHIFT_PEER_SPOKEN_WAV)).toString("base64");
      const clip=await checkpoint(label+" spoken upload",()=>page.evaluate(async ({id,audio})=>{
        const wav=Uint8Array.from(atob(audio),byte=>byte.charCodeAt(0));
        const response=await fetch("/api/workflow/peer/upload/task/"+id+"?name=synthetic-speech.wav&shared=false",
          {method:"POST",headers:{"Content-Type":"audio/wav"},body:wav});
        return {status:response.status,data:await response.json()};
      },{id:task.id,audio}));
      assert.equal(clip.status,201,"Spoken fixture upload failed.");
      const uploaded=await expectOk(page,"asset-list",{kind:"task",subject:task.id});
      const spoken=uploaded.items.find(item=>item.name==="synthetic-speech.wav");
      assert(spoken,"Uploaded synthetic speech was not found.");
      const transcript=await expectOk(page,"transcribe",{id:spoken.id,consent:true});
      assert.match(JSON.stringify(transcript),/forecast|evidence|recommend/i);
      assert.equal((await call(c,"asset-link",{id:spoken.id})).status,404);
      await page.reload();
      const reopened=await expectOk(page,"asset-list",{kind:"task",subject:task.id});
      assert(reopened.items.some(item=>item.id===spoken.id&&item.speech));
      console.log(label+" transcribed and reopened synthetic speech through live Gemini.");
    }
    await expectOk(page,"pitch",{...taskRef,content:work,request_coaching:true});
    if(portfolioReady){
      const saved=await expectOk(page,"exchange",scope);
      const pitch=saved.tasks.find(item=>item.id===task.id).pitches.at(-1);
      assert(pitch.coaching.practice_question);
      const answer={pitch_id:pitch.id,answer:work+" I would reconsider if independent data contradicted the original estimate."};
      const coached=await expectOk(page,"interview",answer);
      assert.equal(coached.status,"ready");
      assert.equal((await expectOk(page,"interview",answer)).id,coached.id);
      assert.equal((await call(c,"interview-history",{pitch_id:pitch.id})).status,404);
      await page.reload();
      assert((await expectOk(page,"interview-history",{pitch_id:pitch.id})).items.some(item=>item.id===coached.id&&item.feedback));
    }
    const partner=page===a?b:a;
    await expectOk(partner,"message",{...scope,kind:"pitch",body:"What new evidence would change your recommendation?"});
    await expectOk(page,"submission",{...taskRef,action:"submit",content:work+" My next check is to validate the assumptions with a second data source."});
    await page.reload();
    assert((await expectOk(page,"exchange",scope)).tasks.some(item=>item.mine&&item.revisions.length===2));
    await screen(page,"reports",friend.id,label+"-report");
    await checkpoint(label+" PDF download",async ()=>{
    const promised=page.waitForEvent("download");
    await page.getByRole("button",{name:"Download PDF"}).click();
    const download=await promised;
    assert.equal(download.suggestedFilename(),"shift-growth-report.pdf");
    assert.equal((await readFile(await download.path())).subarray(0,5).toString(),"%PDF-");
    if(captures)await download.saveAs(join(captures,label+"-growth-report.pdf"));
    });
    portfolioChecks.push({page,label,taskRef});
    await checkpoint(label+" reauthenticate",async ()=>{
    if (!page.url().includes("/account")) {
      await page.locator(".profile-menu summary").click();
    await page.getByRole("button",{name:"Sign out"}).click();
      await page.waitForURL("**/account");
    }
    await signIn(page,page===a?aUser:bUser);
    });
    await screen(page,"reports",friend.id,label+"-restored-report");
    await page.getByRole("button",{name:"Download PDF"}).waitFor();
    console.log(label+" submitted a revision, rehearsed audio, received written coaching and reopened the PDF report after sign-in.");
  }
  const sharingFailures=[];
  for(const {page,label,taskRef} of portfolioChecks){
    try {
    if(portfolioReady){
      const share=await expectOk(page,"share-report",taskRef);
      const publicBrowser=await browser.newContext({viewport:{width:1440,height:900}});
      const viewer=await publicBrowser.newPage();
      const url=base+"/portfolio#"+share.token;
      await checkpoint(label+" open report link",async ()=>{
        await viewer.goto("about:blank");
        await viewer.goto(url);
        await viewer.getByRole("heading",{name:"Student-authored work"}).waitFor();
      });
      assert.equal(await viewer.getByText("Human peer feedback",{exact:true}).count(),0);
      assert.equal((await call(c,"revoke-report",{id:share.id})).status,404);
      await expectOk(page,"revoke-report",{id:share.id});
      await checkpoint(label+" confirm report revocation",async ()=>{
        await viewer.goto("about:blank");
        await viewer.goto(url);
        await viewer.getByText("This link is unavailable.",{exact:false}).waitFor();
      });
      await publicBrowser.close();
    }
    } catch(error) {
      sharingFailures.push(label);
      console.error(label+" share verification failed:",String(error.message).split(/\r?\n/)[0]);
    }
  }
  assert.deepEqual(sharingFailures,[]);
}catch(error){
  console.error(point,error instanceof assert.AssertionError?error.message:(error.message??error.name).split(/\r?\n/).slice(0,6).join(" "));
  process.exitCode=1;
}finally{
  await browser.close();
  for(const user of users){
    try{await cleanup(user);console.log("Synthetic account, rows and storage cleanup verified.");}
    catch(error){console.error("Scoped cleanup failed:",error instanceof assert.AssertionError?error.message:error.name);process.exitCode=1;}
  }
}
