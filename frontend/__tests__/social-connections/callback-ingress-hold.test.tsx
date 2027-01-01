jest.mock('@/lib/auth/admin',()=>({useAdmin:()=>({isAdmin:true})}));
import { fireEvent, render, screen, within } from '@testing-library/react';
import PlatformAccounts from '@/components/admin/social/connections/PlatformAccounts';
import { platformConnectionApi } from '@/lib/api/socialPlatformConnections';

jest.mock('@/lib/api/axios',()=>({__esModule:true,default:{get:jest.fn(),post:jest.fn()}}));
jest.mock('@/lib/auth/AuthProvider',()=>({useAuth:()=>({user:{id:'11111111-1111-4111-8111-111111111111'}})}));
jest.mock('@/lib/hooks/useSocial',()=>({useSocialAccounts:()=>({data:[{id:'11111111-1111-4111-8111-111111111111',platform:'threads',display_name:'Inert Threads',connection_state:'connected',publishing_enabled:false}],refetch:jest.fn()})}));
let mockBlockers=['CALLBACK_INGRESS_UNVERIFIED'];
jest.mock('@tanstack/react-query',()=>({useQuery:({queryKey}:{queryKey:string[]})=>({data:{provider:queryKey[1],available:false,blockers:mockBlockers,scopes:[],provider_api_version:'fixture',publishing_enabled:false},refetch:jest.fn(),isPending:false})}));
const id='11111111-1111-4111-8111-111111111111';
beforeAll(()=>{HTMLDialogElement.prototype.showModal=function open(){this.open=true;};HTMLDialogElement.prototype.close=function shut(){this.open=false;};});
afterEach(()=>jest.restoreAllMocks());

test.each([false,true])('privacy hold preserves grant maintenance without bypassing another blocker: %s',async extra=>{
  mockBlockers=['CALLBACK_INGRESS_UNVERIFIED',...(extra?['PRODUCT_ACCESS_UNVERIFIED']:[])];
  const start=jest.spyOn(platformConnectionApi,'start');
  jest.spyOn(platformConnectionApi,'health').mockResolvedValue({account_id:id,platform:'threads',connection_state:'connected',credential_id:id,credential_version:1,access_expires_at:'2099-01-01T00:00:00Z',refresh_pending:false,reconnect_required:false,publishing_enabled:false});
  render(<PlatformAccounts/>);
  for(const name of ['Threads','X','TikTok'])expect(screen.queryByRole('button',{name:`Connect ${name}`})).toBeNull();
  const panel=within(screen.getByRole('region',{name:'Threads accounts'}));
  fireEvent.click(panel.getByRole('button',{name:/^Details\s?: Inert Threads$/}));
  expect(await panel.findByRole('button',{name:'Disconnect'})).toBeEnabled();
  const renewal=panel.queryByRole('button',{name:'Renew the permission'});
  if(extra)expect(renewal).toBeNull();else expect(renewal).toBeEnabled();
  expect(start).not.toHaveBeenCalled();
});

test.each(['refresh','disconnect'] as const)('platform %s retains its original key and credential version after remount',async action=>{
 sessionStorage.clear();mockBlockers=['CALLBACK_INGRESS_UNVERIFIED'];const h={account_id:id,platform:'threads' as const,connection_state:'connected',credential_id:id,credential_version:1,access_expires_at:'2099-01-01T00:00:00Z',refresh_pending:false,reconnect_required:false,publishing_enabled:false as const};
 jest.spyOn(platformConnectionApi,'health').mockResolvedValue(h);const send=jest.spyOn(platformConnectionApi,'accountCommand').mockRejectedValue(new Error('Unconfirmed grant maintenance'));
 async function submit(){const view=render(<PlatformAccounts/>);const panel=within(screen.getByRole('region',{name:'Threads accounts'}));fireEvent.click(panel.getByRole('button',{name:/^Details\s?: Inert Threads$/}));fireEvent.click(await panel.findByRole('button',{name:action==='refresh'?'Renew the permission':'Disconnect'}));if(action==='disconnect')fireEvent.click(panel.getByRole('button',{name:'Yes, disconnect'}));await panel.findByRole('alert');return view;}
 const first=await submit();const original=send.mock.calls[0];first.unmount();const next=await submit();expect(send.mock.calls[1]).toEqual(original);next.unmount();
});
