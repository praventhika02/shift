import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const a = "00000000-0000-4000-8000-000000000001";
const b = "00000000-0000-4000-8000-000000000002";
const c = "00000000-0000-4000-8000-000000000003";

beforeAll(async () => {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[])");
  await db.exec(await readFile(new URL("../../../../supabase/migrations/20261209000100_peer_exchange.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../../../../supabase/migrations/20261209000200_peer_artifacts.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../../../../supabase/migrations/20261209000300_peer_portfolio.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../../../../supabase/migrations/20261209000400_peer_discovery.sql", import.meta.url), "utf8"));
  await db.query("insert into auth.users values ($1),($2),($3)", [a,b,c]);
}, 30000);
afterAll(() => db.close());

async function act(owner: string, action: string, data: object = {}) {
  return (await db.query<{ value: Record<string, unknown> }>(
    "select shift_peer($1,$2,$3) as value", [owner, action, JSON.stringify(data)]
  )).rows[0].value;
}

it("runs a reciprocal invitation and independent learning journey with an isolated third user", async () => {
  const one = await act(a, "project", { project: { title: "Forecast", contribution: "Private A" }, shared: { title: "Forecast" } });
  const two = await act(b, "project", { project: { title: "Campaign", contribution: "Private B" }, shared: { title: "Campaign" } });
  expect(await act(a,"invite",{project_id:two.id,digest:"invalid"})).toEqual({error:"not_found"});
  const revoked = await act(a,"invite",{project_id:one.id,digest:"revoked"});
  await act(a,"revoke",{id:revoked.id});
  expect(await act(b,"join",{project_id:two.id,digest:"revoked"})).toEqual({error:"invalid_invite"});
  await act(a,"invite",{project_id:one.id,digest:"fresh"});
  const joined = await act(b,"join",{project_id:two.id,digest:"fresh"});
  const scope = {exchange_id: joined.id};
  expect(await act(b,"join",{project_id:two.id,digest:"fresh"})).toEqual({error:"invalid_invite"});
  expect(await act(c,"exchange",scope)).toEqual({error:"not_found"});
  expect(await act(a,"exchange",scope)).toMatchObject({peer_project:{title:"Campaign"}});
  expect(JSON.stringify(await act(a,"exchange",scope))).not.toContain("Private B");
  const assetId = "00000000-0000-4000-8000-000000000021";
  const asset = async (owner: string, operation: string, payload: object) =>
    (await db.query<{value:unknown}>("select shift_peer_asset($1,$2,$3) as value",
      [owner,operation,JSON.stringify(payload)])).rows[0].value;
  await asset(b,"save",{subject:two.id,kind:"project",id:assetId,name:"prototype.txt",media:"text/plain",shared:false});
  expect(await asset(a,"access",{id:assetId})).toEqual({error:"not_found"});
  await asset(b,"visibility",{id:assetId,shared:true});
  expect(await asset(a,"access",{id:assetId})).toMatchObject({id:assetId});
  expect(await asset(c,"access",{id:assetId})).toEqual({error:"not_found"});
  expect(await asset(a,"list",{subject:joined.id,kind:"exchange"})).toMatchObject({items:[{id:assetId}]});
  await asset(b,"visibility",{id:assetId,shared:false});
  expect(await asset(a,"access",{id:assetId})).toEqual({error:"not_found"});
  await act(b,"message",{...scope,kind:"feedback",body:"How much stock should the store order?"});
  await act(a,"message",{...scope,kind:"feedback",body:"What evidence supports the target segment?"});
  for (const owner of [a,b]) {
    const opened = await act(owner,"exchange",scope);
    const peer = (opened.messages as {id:string; mine:boolean}[]).find(item => !item.mine)!;
    const claim = await act(owner,"task_claim",{...scope,message_id:peer.id});
    expect(claim).toMatchObject({claimed:true,feedback_id:peer.id});
    expect(await act(owner,"task_claim",{...scope,message_id:peer.id})).toMatchObject({claimed:false});
    const task = {...scope,task_id:claim.id};
    expect(await act(owner === a ? b : a,"task_accept",task)).toEqual({error:"not_found"});
    await act(owner,"task_finish",{...task,lease:claim.lease,brief:{title:"Evaluate the evidence"}});
    await act(owner,"task_accept",task);
    await act(owner,"draft",{...task,content:"Draft work"});
    await act(owner,"submit",{...task,content:"Student-authored version"});
    await act(owner,"submit",{...task,content:"Revised student-authored version"});
    await act(owner,"pitch",{...task,content:"Explain the evidence and trade-offs",coaching:{clarity:"Lead with the decision."}});
  }
  const finished = await act(a,"exchange",scope);
  expect(finished.tasks).toHaveLength(2);
  expect(JSON.stringify(finished.tasks)).toContain("Revised student-authored version");
  await db.exec("set role authenticated");
  await expect(act(a,"overview")).rejects.toThrow(/permission denied/i);
  await expect(db.query("select * from peer_messages")).rejects.toThrow(/permission denied/i);
  await db.exec("reset role");
});

it("matches complementary offers and goals without sharing projects until both accept", async () => {
  const one = await act(a,"project",{project:{title:"Prototype"},shared:{title:"Prototype"}});
  const three = await act(c,"project",{project:{title:"Operations"},shared:{title:"Operations"}});
  await act(a,"profile",{offers:["analysis"],goals:["operations"]});
  await act(c,"profile",{offers:["operations"],goals:["analysis"]});
  expect(await act(a,"queue",{project_id:one.id,pace:"week"})).toEqual({status:"waiting"});
  const proposed = await act(c,"queue",{project_id:three.id,pace:"week"});
  expect(proposed.status).toBe("proposed");
  const scope = {exchange_id:proposed.id};
  expect(await act(a,"exchange",scope)).toEqual({error:"exchange_inactive"});
  await act(a,"accept",scope);
  expect(await act(a,"exchange",scope)).toEqual({error:"exchange_inactive"});
  await act(c,"accept",scope);
  expect(await act(a,"exchange",scope)).toMatchObject({anonymous:true,peer_name:null,peer_project:{title:"Operations"}});
  expect(await act(b,"exchange",scope)).toEqual({error:"not_found"});
  await act(c,"close",scope);
  expect(await act(a,"exchange",scope)).toEqual({error:"exchange_inactive"});
});

it("limits portfolio access to an expiring capability and interview history to its owner", async () => {
  const task = (await db.query<{id:string}>("select id from peer_tasks where user_id=$1 and status='submitted'",[a])).rows[0];
  const pitch = (await db.query<{id:string}>("update peer_pitches set coaching=$2 where task_id=$1 returning id",[task.id,JSON.stringify({practice_question:"What would change your decision?"})])).rows[0];
  const portfolio = async (owner:string, action:string, payload:object) =>
    (await db.query<{value:Record<string,unknown>}>("select shift_peer_portfolio($1,$2,$3) as value",
      [owner,action,JSON.stringify(payload)])).rows[0].value;
  const digest = "0".repeat(64);
  const input = {task_id:task.id,digest,sections:[["Work sample","Student text"]]};
  expect(await portfolio(b,"share",input)).toEqual({error:"not_found"});
  const link=await portfolio(a,"share",input);
  expect(await portfolio(c,"open",{digest})).toEqual({sections:input.sections});
  expect(await portfolio(c,"open",{digest:"f".repeat(64)})).toEqual({error:"not_found"});
  const expired=await portfolio(a,"share",{...input,digest:"e".repeat(64)});
  await db.query("update peer_portfolio_links set expires_at=now()-interval '1 second' where id=$1",[expired.id]);
  expect(await portfolio(c,"open",{digest:"e".repeat(64)})).toEqual({error:"not_found"});
  expect(await portfolio(c,"revoke",{id:link.id})).toEqual({error:"not_found"});
  expect(await portfolio(a,"revoke",{id:link.id})).toEqual({ok:true});
  expect(await portfolio(c,"open",{digest})).toEqual({error:"not_found"});
  const answer = {pitch_id:pitch.id,answer:"Compare an independent measurement before making a decision.".repeat(100)};
  expect(await portfolio(b,"claim",answer)).toEqual({error:"not_found"});
  const attempt=await portfolio(a,"claim",answer);
  expect(attempt).toMatchObject({claimed:true,question:"What would change your decision?"});
  expect(await portfolio(a,"claim",answer)).toMatchObject({claimed:false,id:attempt.id});
  expect(await portfolio(a,"finish",{pitch_id:pitch.id,id:attempt.id,lease:attempt.lease,feedback:{next_attempt:"Explain the trade-offs."}})).toEqual({ok:true});
  expect(await portfolio(a,"history",{pitch_id:pitch.id})).toMatchObject({items:[{status:"ready",answer:answer.answer}]});
  expect(await portfolio(b,"history",{pitch_id:pitch.id})).toEqual({error:"not_found"});
  await db.exec("set role authenticated");
  try {
    await expect(portfolio(a,"history",{pitch_id:pitch.id})).rejects.toThrow(/permission denied/i);
    await expect(db.query("select * from peer_portfolio_links")).rejects.toThrow(/permission denied/i);
  } finally {
    await db.exec("reset role");
  }
});

it("keeps identifiable discovery opt-in, project-specific and separate from exchange consent", async () => {
  async function discovery(owner:string, action:string, payload:object={}) {
    return (await db.query<{value:Record<string,unknown>}>(
      "select shift_peer_discovery($1,$2,$3) as value",[owner,action,JSON.stringify(payload)]
    )).rows[0].value;
  }
  const first=await act(a,"project",{project:{title:"Fabrication plan",description:"Private manufacturing data"},shared:{title:"Fabrication plan"}});
  const second=await act(b,"project",{project:{title:"Demand study"},shared:{title:"Demand study"}});
  await act(a,"profile",{display_name:"Student A",discipline:"Engineering",visibility:"name",offers:["fabrication"],goals:["research"]});
  await act(b,"profile",{display_name:"Student B",discipline:"Business",visibility:"name",offers:["research"],goals:["fabrication"]});
  expect(await discovery(a,"browse")).toEqual({error:"discovery_ineligible"});
  expect(await discovery(c,"preferences",{enabled:true})).toEqual({error:"discovery_ineligible"});
  for(const [owner,project] of [[a,first],[b,second]] as const){
    expect(await discovery(owner,"preferences",{enabled:true})).toEqual({ok:true});
    expect(await discovery(owner,"preview",{enabled:true,project_id:project.id,summary:"Approved preview"})).toEqual({ok:true});
  }
  const listing=await discovery(b,"browse",{query:"fabrication",discipline:"Engineering"});
  expect(listing).toMatchObject({items:[{title:"Fabrication plan",complementary:true,summary:"Approved preview"}]});
  expect(JSON.stringify(listing)).not.toContain("Private manufacturing data");
  const send={sender_project:first.id,recipient_project:second.id,message:"I can help compare assembly options."};
  const request=await discovery(a,"send",send);
  expect(request.id).toBeTruthy();
  expect(await discovery(a,"send",send)).toEqual({error:"conflict"});
  expect(await discovery(a,"accept",{id:request.id})).toEqual({error:"not_found"});
  expect(await discovery(c,"accept",{id:request.id})).toEqual({error:"not_found"});
  expect(await discovery(b,"decline",{id:request.id})).toEqual({ok:true});
  const cancelled=await discovery(a,"send",send);
  expect(await discovery(a,"cancel",{id:cancelled.id})).toEqual({ok:true});
  const invalidated=await discovery(a,"send",send);
  await act(b,"profile",{display_name:"Student B",visibility:"pseudonym"});
  expect(await discovery(b,"accept",{id:invalidated.id})).toEqual({error:"conflict"});
  expect(await discovery(a,"browse")).toEqual({items:[]});
  await act(b,"profile",{display_name:"Student B",visibility:"name",offers:["research"],goals:["fabrication"]});
  await discovery(b,"preferences",{enabled:true});
  const invited=await discovery(a,"send",send);
  const accepted=await discovery(b,"accept",{id:invited.id});
  expect(accepted.exchange_id).toBeTruthy();
  await discovery(b,"preferences",{enabled:false});
  expect(await act(a,"exchange",{exchange_id:accepted.exchange_id})).toMatchObject({anonymous:false});
  expect(await discovery(c,"report",{id:invited.id,reason:"Synthetic report"})).toEqual({error:"not_found"});
  expect(await discovery(b,"report",{id:invited.id,reason:"Synthetic report"})).toEqual({ok:true});
  await discovery(b,"preferences",{enabled:true});
  expect(await discovery(b,"block",{id:invited.id})).toEqual({ok:true});
  expect(await discovery(a,"browse")).toEqual({items:[]});
  expect(await discovery(a,"send",send)).toEqual({error:"discovery_ineligible"});
  await db.exec("set role authenticated");
  try {
    await expect(discovery(a,"browse")).rejects.toThrow(/permission denied/i);
    await expect(db.query("select * from peer_discovery_previews")).rejects.toThrow(/permission denied/i);
  } finally { await db.exec("reset role"); }
});
