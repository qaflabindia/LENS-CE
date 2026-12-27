import test from 'node:test';
import assert from 'node:assert/strict';
import {taskFor,requestSchema} from './strategy.js';
const input={confirm:true,model:'local',stage:0,target:'Director',evidence:'Software engineer with public speaking. Test@example.com',answers:{impact:'',governance:'',writing:'',credentials:'',emphasis:'',constraints:'',idealDay:''},scope:'Energy',market:true,sources:'https://example.org Synthetic source'};
test('diagnostic masks contact data and never includes market material',()=>{
 const out=taskFor(requestSchema.parse(input));
 assert.doesNotMatch(out.data,/example.org|example.com/);
 assert.match(out.data,/Unknown/);
 assert.throws(()=>requestSchema.parse({...input,confirm:false}));
});
test('market evidence requires consent, scope, citations and a deep stage',()=>{
 const task=(stage:number,market:boolean,sources=input.sources)=>taskFor(requestSchema.parse({...input,stage,market,sources}));
 assert.doesNotMatch(task(1,false).data,/example.org/);
 assert.match(task(2,true).data,/example.org/);
 assert.doesNotMatch(task(5,true).data,/example.org/);
 assert.throws(()=>task(2,true,'no links'));
});
