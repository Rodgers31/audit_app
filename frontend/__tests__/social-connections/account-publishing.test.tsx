import { decodeAccountPublishing } from '@/lib/api/social';

const id='4aadebe9-11ce-4207-afce-836cd86cc9da';
const state={account_id:id,publishing_enabled:false,controls_version:1,state_token:'a'.repeat(64),enable_available:true,enable_blockers:[],global_publishing_enabled:false,delivery_holds:['GLOBAL_PUBLISHING_DISABLED']};
test.each([{enable_available:'false'},{publishing_enabled:1},{controls_version:0},{state_token:'bad'},{account_id:'bad'},{enable_available:false},{enable_blockers:null},{unexpected:true}])('malformed readiness refuses %#',change=>{expect(()=>decodeAccountPublishing({...state,...change})).toThrow();});
test('rejects omitted global-off hold',()=>{expect(()=>decodeAccountPublishing({...state,delivery_holds:[]})).toThrow();});
