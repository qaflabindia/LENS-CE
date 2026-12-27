import test from 'node:test';
import assert from 'node:assert/strict';
import {directory,directoryQuery,findDirectory,invalidateDirectory,pageOf,rememberDirectory,summary} from './directory.js';
import type {AudienceReport} from './audience.types.js';

const people:AudienceReport['people']=Array.from({length:53},(_,i)=>({
 name:'Member '+i,headline:null,company:i%2?'Firm':'FIRM',industry:null,followers:null,seniority:'Manager',country:null,
 interactions:1,categories:['Connection'],lastActivity:'2026-01-01',connectedMonth:i<30?'2026-01':'2026-02',sources:['LINKEDIN']
}));
test('overview contains counts without a directory and the company cohort agrees',()=>{
 const index=directory(people);
 const result=summary({network:{companies:['firm']},people},index);
 assert.equal(result.peopleCount,53);
 assert.ok(!('people' in result));
 assert.equal(result.network?.companies?.[0].count,53);
 const q=directoryQuery.parse({revision:result.revision,connectionsOnly:true,employer:'firm'});
 assert.equal(pageOf(index,q).rows.length,25);
 assert.equal(pageOf(index,{...q,page:3}).rows.length,3);
 assert.equal(pageOf(index,{...q,cohort:'2026-02'}).total,23);
 assert.equal(pageOf(index,{...q,query:'member 52'}).total,1);
 assert.throws(()=>pageOf(index,{...q,revision:'x'.repeat(64)}),/changed/);
 assert.throws(()=>directoryQuery.parse({...q,profileId:'other'}));
});
test('private directory indexes are isolated and invalidatable',()=>{
 rememberDirectory('a',people);
 assert.equal(findDirectory('b'),undefined);
 invalidateDirectory('a');
 assert.equal(findDirectory('a'),undefined);
});
