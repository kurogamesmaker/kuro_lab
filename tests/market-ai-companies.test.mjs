import test from "node:test";
import assert from "node:assert/strict";
import {normalizeAiCompanyChanges,applyAiCompanyChanges,applyAiCompanyShareIssue} from "../market-ai-companies-d1.js";
test("AI company profile updates are bounded and ignore unsupported fields",()=>{
 const value=normalizeAiCompanyChanges({name:"KURO AIR",industry:"航空",business:"航空輸送と関連サービス",employees:120,payout:999,authorizedShares:999999,unrelated:"ignored"});
 assert.deepEqual(value,{name:"KURO AIR",industry:"航空",business:"航空輸送と関連サービス",employees:120});
});
test("AI company updates modify only the assigned company and preserve market quotes",()=>{
 const state={cos:[{s:"KRAI",n:"旧社名",sec:"その他",p:120,o:118,sh:1000},{s:"KROB",n:"別会社",sec:"金融",p:80,o:80,sh:500}],
  corp:{KRAI:{info:{legal:"旧社名 株式会社",ceo:"旧代表",hq:"",biz:""},policy:{vision:"",mid:"",ret:""},cash:100,treasury:0,auth:4000,fin:[],ir:[],log:[]},
   KROB:{info:{biz:"保持する"},policy:{},cash:0,treasury:0,auth:1000,fin:[],ir:[],log:[]}},news:[]};
 const changes=applyAiCompanyChanges(state,"KRAI",{name:"KURO AIR",industry:"運輸",ceo:"AI CEO",business:"航空輸送サービス"},"2026-12-12T02:00:00.000Z");
 assert.equal(changes.length,4);assert.equal(state.cos[0].n,"KURO AIR");assert.equal(state.cos[0].sec,"運輸");
 assert.equal(state.cos[0].p,120);assert.equal(state.cos[0].sh,1000);assert.equal(state.corp.KRAI.info.legal,"KURO AIR 株式会社");
 assert.equal(state.cos[1].n,"別会社");assert.equal(state.corp.KROB.info.biz,"保持する");
});
test("AI share issues respect authorization, per-cycle dilution and price bounds",()=>{
 const state={cos:[{s:"KRAI",n:"KURO AIR",sec:"運輸",p:100,o:100,sh:1000}],corp:{KRAI:{info:{},policy:{},cash:0,treasury:0,auth:2000,fin:[],ir:[],log:[]}},news:[]};
 const issue=applyAiCompanyShareIssue(state,"KRAI",{quantity:1000,price:200,reason:"設備投資"},100000,"2026-12-12T02:00:00.000Z");
 assert.ok(issue);assert.equal(issue.quantity,50);assert.equal(issue.price,120);assert.equal(issue.issuedShares,1050);
 assert.equal(state.cos[0].p,100);
 assert.equal(issue.proceeds,0);assert.equal(issue.cashReceived,0);assert.equal(issue.potentialProceeds,6000);
 assert.equal(state.corp.KRAI.cash,0);assert.equal(state.corp.KRAI.primaryAvailableShares,50);
 assert.equal(state.corp.KRAI.secondaryAvailableShares,undefined,
  "legacy market float is initialized by the market trade path after reading account holdings");
 state.cos[0].sh=state.corp.KRAI.auth;
 assert.equal(applyAiCompanyShareIssue(state,"KRAI",{quantity:10,price:100},100000),null);
});
