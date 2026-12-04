import assert from 'node:assert/strict';
import { applySettings, isSettingsFile, registerSettingsSection, snapshotSettings } from '../src/visual-v2/settings-export.ts';
let first={ speed:25,color:'#453239', pair:[.2,.3], fix:{ opacity:100,status:true } };
registerSettingsSection('first', () => first, value => { first=value; });
let second = { enabled: true };
registerSettingsSection('second', () => second, value => { if (!value.enabled) throw new Error('test failure'); second=value; });
const original = snapshotSettings(new Date('2026-12-04T00:00:00Z'));
assert(isSettingsFile(original));
assert.throws(()=>applySettings({ format:'unrelated',schemaVersion:1,settings:{} }));
assert.throws(()=>applySettings({...original,settings:{ future:{enabled:true} }}));
const value={...original,settings:{
  first:{ speed:100,color:7, pair:[.15,NaN],fix:{opacity:80,extra:'ignored'},future:'ignored' },
  future:{enabled:true},
}};
assert.deepEqual(applySettings(value),{applied:1,skipped:['future']});
assert.deepEqual(first,{speed:100,color:'#453239',pair:[.15,.3],fix:{opacity:80,status:true}});
assert.equal(original.settings.first.speed,25);
assert.throws(()=>applySettings({...original,settings:{first:{speed:350},second:{enabled:false}}}), /test failure/);
assert.equal(first.speed,100,'Failed apply rolls back changed models');
assert.equal(second.enabled,true);
console.log('PASS schema, owned keys, numeric validity, curve tuple, snapshot copy, rollback');
