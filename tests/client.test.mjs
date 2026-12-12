import test from 'node:test'
import {deployment} from '../docs/deployment.mjs'
import assert from 'node:assert/strict'
import {address, micro, gnot, recordId, label, txHash, cliCommand} from '../docs/onyx-workspace.mjs'
import {totals, csvCell, scanRange, amountInput} from '../docs/discovery.mjs'
const good='g1cjsgyp3wek577hftrt7fnn82srq0rehqhahvjc'
test('exact integer conversion and limits',()=>{
 assert.equal(micro('0.000001'),'1')
 assert.equal(micro('9223372036854.775807'),'9223372036854775807')
 for(const value of ['0','-1','1e3','1.0000001','9223372036854.775808'])assert.throws(()=>micro(value))
 assert.equal(gnot('9007199254740993'),'9,007,199,254.740993')
 assert.equal(amountInput('5000000000'),'5000')
})
test('address checksum and record validation',()=>{
 assert.equal(address(good),good)
 assert.throws(()=>address(good.slice(0,-1)+'p'))
 for(const value of ['0','1e3','-1','9223372036854775808'])assert.throws(()=>recordId(value))
 assert.equal(recordId('9223372036854775807'),'9223372036854775807')
 assert.throws(()=>label('x\ny','test'))
})
test('safe CSV export and financial totals',()=>{
 assert.equal(csvCell('=SUM(A1:A2)'),'"\'=SUM(A1:A2)"')
 assert.equal(csvCell('a"b'),'"a""b"')
 assert.equal(totals([{allocated:'9007199254740993',available:'3'},{allocated:'1',available:'2'}]).allocated,'9007199254740994')
 assert.equal(totals([{available:null}]).available,'0')
})
test('bounded lookup reports failures without inventing missing records',async()=>{
 const r=await scanRange(async id=>{if(id==='2')throw Error('unavailable');return {id}},'1',3)
 assert.deepEqual(r.records,[{id:'1'},{id:'3'}]);assert.deepEqual(r.unavailable,['2'])
 await assert.rejects(()=>scanRange(async()=>{},'1',51))
})
test('transaction hashes and shell quoting',()=>{
 const h=txHash('ab'.repeat(32));assert.equal(h.length,44)
 assert.equal(txHash(h),h);assert.throws(()=>txHash('bad'))
 if(deployment.signingEnabled===false)assert.match(cliCommand({}),/Read-only/)
 else if(deployment.walletQA)assert.match(cliCommand({}),/Sign with Adena/)
 else if(deployment.acceptanceOwner||deployment.walletOnly)assert.match(cliCommand({}),/Sign with Adena/)
 else assert.ok(cliCommand({func:'CreateProgram',owner:good,send:'',args:["a'b","campus"]}).includes("'a'\\''b'"))
})

test('request keys bind original reviewed arguments and batch operations',async()=>{
 const {keyedAction,operationKind}=await import('../docs/requests.mjs')
 const action={func:'CreateProgram',args:['A','custom'],owner:good,send:''}
 const fixed=()=> 'request-test-key-0001'
 const keyed=keyedAction(action,true,fixed)
 assert.equal(keyed.func,'CreateProgramOnce')
 assert.equal(operationKind(keyed),'CreateProgram')
 assert.deepEqual(keyed.args,['A','custom','request-test-key-0001'])
 assert.deepEqual(action.args,['A','custom'])
 assert.equal(keyedAction(action,false,fixed),action)
 const batch=keyedAction({...action,func:'FundRoomsBatch',args:['1:10,2:20']},true,fixed)
 assert.equal(batch.func,'FundRoomsBatch')
 assert.equal(batch.args.at(-1),fixed())
 assert.throws(()=>keyedAction(action,true,()=> 'bad'))
})


test('RPC health rejects stale, foreign and missing-package nodes and fails over read-only',async()=>{
 const {createRpcClient}=await import('../docs/rpc-health.mjs')
 const primary='https://primary.example',backup='https://backup.example'
 const t=Date.parse('2026-12-11T10:00:00Z')
 const cfg={rpc:primary,rpcFallbacks:[backup],chainId:'onyx-1',minimumHeight:'1766192',requireLivePackages:true,realm:'gno.land/r/test/rooms',vendor:'gno.land/r/test/vendor'}
 let mode='stale',calls=[]
 const ok=result=>({ok:true,json:async()=>({result})})
 const fetcher=async url=>{
  const u=new URL(url);calls.push(url)
  if(u.pathname==='/status'){
   const bad=u.origin===primary
   return ok({node_info:{network:bad&&mode==='foreign'?'other':'onyx-1'},sync_info:{latest_block_height:bad&&mode==='stale'?'1760502':'1766200',latest_block_time:new Date(bad&&mode==='old'?t-700000:t).toISOString(),catching_up:bad&&mode==='syncing'}})
  }
  if(u.pathname==='/abci_query'&&u.searchParams.get('path')==='"vm/qpkgmeta_json"'){
   const pkg=atob(JSON.parse(u.searchParams.get('data')))
   return ok({response:{ResponseBase:{Error:null,Data:btoa(JSON.stringify({path:pkg,status:u.origin===primary&&mode==='missing'?'absent':'live'}))}}})
  }
  return ok({selected:u.origin})
 }
 for(const bad of ['stale','foreign','old','syncing','missing']){
  mode=bad;calls=[]
  const client=createRpcClient(cfg,{fetcher,now:()=>t})
  assert.equal(await client.select(true),backup)
  assert.equal((await client.query(primary+'/tx?hash=abc')).selected,backup)
  assert.ok(calls.some(x=>x.startsWith(primary+'/status')))
  await assert.rejects(()=>client.query('https://evil.example/tx'),/Untrusted/)
 }
})
test('RPC unavailable fails closed and preserves pending intent',async()=>{
 const {createRpcClient}=await import('../docs/rpc-health.mjs')
 const t=Date.parse('2026-12-11T10:00:00Z')
 const cfg={rpc:'https://primary.example',rpcFallbacks:['https://backup.example'],chainId:'onyx-1',minimumHeight:'1766192'}
 const client=createRpcClient(cfg,{now:()=>t,fetcher:async()=>{throw Error('timeout')}})
 await assert.rejects(()=>client.select(true),/pending transaction are preserved/)
 await assert.rejects(()=>client.query(cfg.rpc+'/tx'),/Do not resubmit/)
})
test('RPC health will not accept a block-height regression within a session',async()=>{
 const {createRpcClient}=await import('../docs/rpc-health.mjs')
 const t=Date.parse('2026-12-11T10:00:00Z')
 let height='1766300'
 const client=createRpcClient({rpc:'https://primary.example',chainId:'onyx-1',minimumHeight:'1766192'},{now:()=>t,fetcher:async()=>({ok:true,json:async()=>({result:{node_info:{network:'onyx-1'},sync_info:{latest_block_height:height,latest_block_time:new Date(t).toISOString(),catching_up:false}}})})})
 await client.select(true);height='1766299'
 await assert.rejects(()=>client.select(true),/stale/)
})


test('missing package after a healthy preflight triggers read failover',async()=>{
 const {createRpcClient}=await import('../docs/rpc-health.mjs')
 const t=Date.parse('2026-12-11T10:00:00Z')
 const primary='https://primary.example',backup='https://backup.example'
 const client=createRpcClient({rpc:primary,rpcFallbacks:[backup],chainId:'onyx-1'},{now:()=>t,fetcher:async url=>{
  const u=new URL(url)
  const result=u.pathname==='/status'?{node_info:{network:'onyx-1'},sync_info:{latest_block_height:'1766200',latest_block_time:new Date(t).toISOString(),catching_up:false}}:
  u.origin===primary?{response:{ResponseBase:{Error:{'@type':'/vm.InvalidPkgPathError'}}}}:{response:{ResponseBase:{Error:null,Data:'ok'}}}
  return {ok:true,json:async()=>({result})}
 }})
 assert.equal(await client.select(true),primary)
 assert.equal((await client.query(primary+'/abci_query')).response.ResponseBase.Data,'ok')
})

test('Slow primary does not block a verified healthy fallback',async()=>{
 const {createRpcClient}=await import('../docs/rpc-health.mjs')
 const t=Date.parse('2026-12-11T10:00:00Z')
 const primary='https://primary.example',backup='https://backup.example'
 let finishPrimary
 const blocked=new Promise(resolve=>{finishPrimary=resolve})
 const result={node_info:{network:'onyx-1'},sync_info:{latest_block_height:'1766300',latest_block_time:new Date(t).toISOString(),catching_up:false}}
 const ok={ok:true,json:async()=>({result})}
 const client=createRpcClient({rpc:primary,rpcFallbacks:[backup],chainId:'onyx-1'},{now:()=>t,hedgeDelay:10,fetcher:async url=>new URL(url).origin===primary?blocked:ok})
 try{
  assert.equal(await client.select(true),backup)
  assert.equal(await client.select(),backup)
 }finally{finishPrimary(ok)}
})
test('Both contract checks start together and are required before selection',async()=>{
 const {createRpcClient}=await import('../docs/rpc-health.mjs')
 const t=Date.parse('2026-12-11T10:00:00Z')
 const rpc='https://primary.example',realm='gno.land/r/test/rooms',vendor='gno.land/r/test/vendor'
 const callbacks=[]
 const ok=result=>({ok:true,json:async()=>({result})})
 const client=createRpcClient({rpc,chainId:'onyx-1',requireLivePackages:true,realm,vendor},{now:()=>t,fetcher:async url=>{
  const u=new URL(url)
  if(u.pathname==='/status')return ok({node_info:{network:'onyx-1'},sync_info:{latest_block_height:'1766300',latest_block_time:new Date(t).toISOString(),catching_up:false}})
  const pkg=atob(JSON.parse(u.searchParams.get('data')))
  return new Promise(resolve=>callbacks.push(()=>resolve(ok({response:{ResponseBase:{Error:null,Data:btoa(JSON.stringify({path:pkg,status:'live'}))}}}))))
 }})
 let complete=false
 const pending=client.select(true).then(r=>{complete=true;return r})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(callbacks.length,2)
 callbacks[0]()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(complete,false)
 callbacks[1]()
 assert.equal(await pending,rpc)
})

test('acceptance scope protects the public case study and permits normal program names',async()=>{
 const {assertAcceptanceScope}=await import('../docs/acceptance.mjs')
 const config={realm:'rooms',vendor:'invoices',acceptanceOwner:good,acceptancePrograms:['2']}
 const other='g13c6w4ssnu7ja3jemkxq05ct7qfc96gfuqqfn9a'
 const deps={readProgram:async id=>({id,owner:id==='3'?good:other}),readRoom:async id=>({id,programId:id,treasury:'treasury-'+id}),readInvoice:async id=>({id,room:'treasury-2'})}
 const check=action=>assertAcceptanceScope(action,config,deps)
 await check({func:'CreateProgramOnce',owner:good,send:'',args:['Community Innovation Grants','campus','request-key-000001']})
 await assert.rejects(check({func:'CreateProgramOnce',owner:other,send:'',args:[]}),/designated/)
 await assert.rejects(check({func:'AddRoomOnce',owner:good,send:'',args:['1']}),/designated/)
 await check({func:'AddRoomOnce',owner:good,send:'',args:['2']})
 await check({func:'FundRoomOnce',owner:good,send:'100000ugnot',args:['3']})
 await assert.rejects(check({func:'FundRoomsBatch',owner:good,send:'200000ugnot',args:['2:100000,1:100000']}),/designated/)
 await check({func:'IssueInvoiceOnce',pkg:'invoices',roomId:'2',args:['treasury-2'],send:''})
 await assert.rejects(check({func:'IssueInvoiceOnce',pkg:'invoices',roomId:'2',args:['treasury-1'],send:''}),/designated/)
 await check({func:'VoidInvoice',pkg:'invoices',roomId:'2',args:['9'],send:''})
 await assert.rejects(check({func:'PayInvoice',owner:good,send:'100000ugnot',args:['2','9']}),/designated/)
 await assert.rejects(check({func:'Unknown',owner:good,send:'',args:['2']}),/designated/)
})
test('signing coordination refuses a concurrent or unsupported lock',async()=>{
 const {withWalletLock}=await import('../docs/acceptance.mjs')
 let calls=0
 const work=()=>++calls
 const locks={request:async (key,options,callback)=>{assert.equal(key,'grant-rooms/onyx-wallet-signing');assert.equal(options.ifAvailable,true);return callback(null)}}
 await assert.rejects(withWalletLock(work,locks),/Another/)
 await assert.rejects(withWalletLock(work,{}),/supports secure/)
 assert.equal(calls,0)
 assert.equal(await withWalletLock(work,{request:async(k,o,fn)=>fn({})}),1)
})

test('wallet intent validation rejects altered destinations, request keys and attached funds',async()=>{
 const {validateWalletIntent}=await import('../docs/onyx-workspace.mjs')
 const config={realm:'rooms',vendor:'invoices',requestKeys:true,batches:true,lifecycle:true}
 const key='request-key-000001'
 const create={func:'CreateProgramOnce',kind:'CreateProgram',owner:good,send:'',args:['Community Innovation Grants','campus',key],requestKey:key}
 assert.equal(validateWalletIntent(create,config),create)
 for(const bad of [{...create,pkg:'untrusted'},{...create,send:'1ugnot'},{...create,requestKey:'different-key-0001'},{...create,kind:'FundRoom'},{...create,args:['x','custom',key,'extra']},{...create,maxDeposit:'5000001ugnot'}])assert.throws(()=>validateWalletIntent(bad,config))
 const fund={func:'FundRoomsBatch',kind:'FundRoomsBatch',owner:good,send:'300000ugnot',args:['2:100000,3:200000',key],requestKey:key}
 assert.equal(validateWalletIntent(fund,config),fund)
 assert.throws(()=>validateWalletIntent({...fund,send:'299999ugnot'},config))
 assert.throws(()=>validateWalletIntent({...fund,args:['2:100000,2:200000',key]},config))
 assert.throws(()=>validateWalletIntent({func:'PayInvoice',owner:good,send:'1ugnot',args:['1','2']},config))
 assert.doesNotThrow(()=>validateWalletIntent({func:'SetApprovalThreshold',owner:good,send:'',args:['2','0']},config))
})

test('public wallet request envelope preserves reviewed arguments for funding, invoices and governance',async()=>{
 const {buildContractRequest}=await import('../docs/adena.mjs')
 const {validateWalletIntent}=await import('../docs/onyx-workspace.mjs')
 const config={realm:'rooms',vendor:'invoices',requestKeys:true,batches:true,lifecycle:true}
 const key='request-key-000001'
 const actions=[
  {func:'CreateProgramOnce',kind:'CreateProgram',args:['Community Grants','campus',key],requestKey:key,send:''},
  {func:'AddRoomOnce',kind:'AddRoom',args:['2','Research','Research team',good,'2000000',key],requestKey:key,send:''},
  {func:'FundRoomOnce',kind:'FundRoom',args:['4',key],requestKey:key,send:'1000000ugnot'},
  {func:'IssueInvoiceOnce',kind:'IssueInvoice',pkg:'invoices',args:[good,'500000','INV-100',key],requestKey:key,send:''},
  {func:'PayInvoice',args:['4','3'],send:''},
  {func:'VoidInvoice',pkg:'invoices',args:['3'],send:''},
  {func:'SetApprovalThreshold',args:['4','100000'],send:''},
  {func:'ApproveInvoice',args:['4','3'],send:''},
  {func:'ProposeManager',args:['4',good],send:''},
  {func:'AcceptManager',args:['4'],send:''},
  {func:'RequestRoomClose',args:['4'],send:''},
  {func:'ApproveRoomClose',args:['4'],send:''},
  {func:'CloseRoom',args:['4'],send:''}
 ]
 for(const raw of actions){
  const action={...raw,owner:good}
  validateWalletIntent(action,config)
  const request=buildContractRequest(action,config.realm,'onyx-1','https://rpc.example')
  assert.deepEqual(request.networkInfo,{chainId:'onyx-1',rpcUrl:'https://rpc.example'})
  assert.deepEqual(request.messages,[{type:'/vm.m_call',value:{caller:good,send:raw.send,pkg_path:raw.pkg||config.realm,func:raw.func,args:raw.args,max_deposit:'1000000ugnot'}}])
 }
})

test('mainnet configuration is isolated and does not permit transactions',async()=>{
 const {mainnetDeployment:m,onyxDeployment:o}=await import('../docs/deployment.mjs')
 const {describeAccount}=await import('../docs/adena.mjs')
 const {createRpcClient}=await import('../docs/rpc-health.mjs')
 assert.equal(m.chainId,'gnoland-1');assert.equal(m.rpc,'https://rpc.gno.land:443')
 assert.equal(m.signingEnabled,false);assert.equal(m.realm,'');assert.equal(m.vendor,'');assert.equal(m.ledgerWeb,'')
 assert.notEqual(m.version,o.version);assert.notEqual(m.rpc,o.rpc);assert.equal(o.chainId,'onyx-1')
 const wallet={code:0,data:{address:good,chainId:'onyx-1',coins:'123ugnot'}}
 assert.equal(describeAccount(wallet,m.chainId).state,'wrong-network')
 assert.equal(describeAccount({...wallet,data:{...wallet.data,chainId:'gnoland-1'}},m.chainId).state,'connected')
 const time=Date.now()
 const response=network=>({ok:true,json:async()=>({result:{node_info:{network},sync_info:{latest_block_height:'2226582',latest_block_time:new Date(time).toISOString(),catching_up:false}}})})
 const wrong=createRpcClient(m,{now:()=>time,fetcher:async()=>response('onyx-1')})
 await assert.rejects(wrong.select(),/network unavailable/)
 const valid=createRpcClient(m,{now:()=>time,fetcher:async()=>response('gnoland-1')})
 assert.equal(await valid.select(),m.rpc)
})
