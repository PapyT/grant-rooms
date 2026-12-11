
import {pathToFileURL} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'

export const namespace='g1zdu6egnzcx2dcqazmhu24ktycj73yh23fsgjx7'
export const manager='g1vpcwuc0gfd0de9jmqf2k6uzm2pf097vpwaxsgr'
export const payee='g19l90k9y4tpyn88z6vve6m9ew3asfhd2yuwgy5s'
// Cumulo is a community-operated RPC, not an official Gno endpoint.
export const endpoints=['https://rpc.onyx.testnets.gno.land:443','https://rpc.latest.testnets.gno.land:443','https://gno.rpc.testnet.cumulo.me']
const root='gno.land/r/'+namespace+'/'
const min=1766192n
const uploads={grantvendor:1765716,grantrooms:1765783,grantviews:1765813}
export const anchors=[
 ['vendor-upload','vbBOHD/1N/unoFLHVJw9+7jEEOJJsrfuXvzBYGfAi2M=',1765716],
 ['invoice-issue','2sKOL/vFUimjuWAEKJcr+2KYrwq2zbXXHNLUJpa5Y88=',1765947],
 ['invoice-payment','YjCRII15a9VCKl9Hu9TtDYIrrPEj3V+XDU5+4jEtdSU=',1765951],
 ['manager-funding','v3NPJWkdga/Fu9Br4nR7Xdm1m+s9DEiQ4KYqNQIxfHk=',1766190],
 ['vendor-funding','d26ZLNwtBDZznhIkcuolVMGd8cw4jUwi8EDNW47AWi4=',1766192],
]
function check(condition,message){if(!condition)throw Error(message)}
export async function reconcile(endpoint,{fetcher=fetch,now=()=>Date.now(),timeout=10000}={}){
 check(endpoints.includes(endpoint),'Unapproved endpoint')
 const report={endpoint,checkedAt:new Date(now()).toISOString(),ready:false,checks:{},errors:[]}
 async function rpc(route,params){
  const url=endpoint+route+(params?'?'+new URLSearchParams(params):'')
  const res=await fetcher(url,{signal:AbortSignal.timeout(timeout),cache:'no-store'})
  check(res.ok,'HTTP '+res.status+' '+route)
  const body=await res.json()
  check(!body.error&&body.result,'RPC result unavailable: '+route)
  return body.result
 }
 async function abci(route,data){
  const r=(await rpc('/abci_query',{path:JSON.stringify(route),data:'0x'+Buffer.from(data).toString('hex')})).response?.ResponseBase
  check(r&&r.Error===null&&typeof r.Data==='string','Query failed: '+route+' '+data)
  return Buffer.from(r.Data,'base64').toString('utf8')
 }
 const evaluate=expr=>abci('vm/qeval',root+expr)
 try{
  const s=await rpc('/status')
  const sync=s.sync_info
  const height=BigInt(sync.latest_block_height)
  const age=now()-Date.parse(sync.latest_block_time)
  report.checks.status={chain:s.node_info?.network,height:String(height),time:sync.latest_block_time,catchingUp:sync.catching_up}
  check(s.node_info?.network==='onyx-1','Wrong chain')
  check(height>=min,'Node below last confirmed funding block')
  check(sync.catching_up===false&&Number.isFinite(age)&&age>=-120000&&age<=600000,'Node stale or synchronizing')
  report.checks.packages={}
  for(const [name,at] of Object.entries(uploads)){
   const meta=JSON.parse(await abci('vm/qpkgmeta_json',root+name))
   check(meta.path===root+name&&meta.status==='live'&&meta.creator===namespace&&Number(meta.height)===at,'Package anchor mismatch: '+name)
   report.checks.packages[name]={status:meta.status,height:meta.height}
  }
  report.checks.transactions={}
  for(const [label,hash,height] of anchors){
   const tx=await rpc('/tx',{hash:JSON.stringify(hash)})
   check(tx.hash===hash&&Number(tx.height)===height&&tx.tx_result?.ResponseBase?.Error===null,'Transaction anchor mismatch: '+label)
   report.checks.transactions[label]={hash,height}
  }
  const values={}
  for(const e of ['grantrooms.ReadRoom(1).Manager','grantrooms.ReadRoomLifecycle(1).Frozen','grantrooms.ReadRoomLifecycle(1).PendingManager','grantrooms.ReadRoomBalance(1).Native','grantrooms.ReadRoomBalance(2).Native','grantvendor.ReadInvoice(1).State','grantvendor.ReadSettlement(1)'])values[e]=await evaluate(e)
  report.checks.records=values
  check(values['grantvendor.ReadInvoice(1).State']==='("paid" string)','Previously paid invoice not recognized')
  const receipt=values['grantvendor.ReadSettlement(1)']
  for(const value of ['g1n0zx2ru0gazxpugkjpw58gsp6rwh6fxvm5wqem',namespace,'(1000000 int64)','(1765951 int64)'])check(receipt.includes(value),'Settlement anchor mismatch')
  report.checks.balances={}
  for(const a of [namespace,manager,payee])report.checks.balances[a]=await abci('bank/balances/'+a,'')
  // Do not assume current room balances or manager state have remained unchanged.
  const current=values['grantrooms.ReadRoom(1).Manager']
  const pending=values['grantrooms.ReadRoomLifecycle(1).PendingManager']
  const frozen=values['grantrooms.ReadRoomLifecycle(1).Frozen']
  report.checks.nextStep=current.includes(manager)?(frozen==='(true bool)'?'manager accepted; verify before unfreeze':'manager already active; inspect governance state'):
   pending.includes(manager)?'proposal present; nominated manager can accept':'review manager state; propose only if no nomination exists'
  const final=await rpc('/status')
  check(final.node_info?.network==='onyx-1'&&BigInt(final.sync_info.latest_block_height)>=height&&final.sync_info.catching_up===false,'RPC state regressed during reconciliation')
  report.ready=true
 }catch(e){report.errors.push(e.message||String(e))}
 return report
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const reports=await Promise.all(endpoints.map(endpoint=>reconcile(endpoint)))
 const result={readOnly:true,ready:reports.some(r=>r.ready),reports}
 const dir=path.resolve('.tools','onyx-v2-evidence')
 await mkdir(dir,{recursive:true})
 const file=path.join(dir,'reconciliation-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json')
 await writeFile(file,JSON.stringify(result,null,2)+'\n')
 console.log(JSON.stringify(result,null,2))
 console.log('Evidence: '+file)
 if(!result.ready)process.exitCode=1
}
