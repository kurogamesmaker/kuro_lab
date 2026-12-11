import test from "node:test";
import assert from "node:assert/strict";
import { chooseSide, buyQuantity } from "../market-bots-d1.js";

const company={s:"KRTC",p:1129.72,o:1000,sh:30};
const state={newsArticles:[]};

test("balanced BOT buys when a listed share has risen 12.97% from opening",()=>{
 assert.equal(chooseSide({strategy:"balanced"},company,state,{cash:10000,hold:{}}),"buy");
});
test("momentum BOT does not miss a moderate upward move",()=>{
 assert.equal(chooseSide({strategy:"momentum"},company,state,{cash:10000,hold:{}}),"buy");
});
test("value BOT can participate while the quote remains within its wider entry band",()=>{
 assert.equal(chooseSide({strategy:"value"},company,state,{cash:10000,hold:{}}),"buy");
});
test("balanced BOT takes a modest gain and exits",()=>{
 assert.equal(chooseSide({strategy:"balanced"},company,state,{cash:10000,hold:{KRTC:{q:1,a:1100}}}),"sell");
});
test("BOT will not buy a share it cannot afford",()=>{
 assert.equal(buyQuantity({...company,p:12000},12000,10000,0),0);
});
test("BOT purchase quantity remains capped to small lots",()=>{
 assert.equal(buyQuantity(company,company.p,10000,0),1);
});
