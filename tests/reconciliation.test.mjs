
import test from 'node:test'
import assert from 'node:assert/strict'
import {reconcile,endpoints,namespace,manager,payee,anchors} from '../scripts/reconcile-onyx-v2.mjs'
const t=Date.parse('2026-12-11T10:00:00Z')
const room='gno.land/r/'+namespace+'/grantrooms'
const vendor='gno.land/r/'+namespace+'/grantvendor'
function mock(fault){
 let n=0
 return async url=>{
  const u=new URL(url)
  let result
  if(u.pathname==='/status'){
   n++
   result={node_info:{network:fault==='chain'?'other':'onyx-1'},sync_info:{latest_block_height:fault==='stale'||fault==='regression'&&n>1?'1760502':'1766300',latest_block_time:new Date(t).toISOString(),catching_up:false}}
  }else if(u.pathname==='/tx'){
   const hash=JSON.parse(u.searchParams.get('hash'))
   const anchor=anchors.find(x=>x[1]===hash)
   assert.ok(anchor)
   result={hash,height:String(anchor[2]),tx_result:{ResponseBase:{Error:fault==='tx'?'failed':null}}}
  }else if(u.pathname==='/abci_query'){
   const route=JSON.parse(u.searchParams.get('path'))
   const data=Buffer.from(u.searchParams.get('data').slice(2),'hex').toString('utf8')
   let value
   if(route==='vm/qpkgmeta_json'){
    const heights={grantvendor:1765716,grantrooms:1765783,grantviews:1765813}
    value=JSON.stringify({path:data,status:fault==='package'?'absent':'live',creator:namespace,height:heights[data.split('/').at(-1)]})
   }else if(route.startsWith('bank/balances/'))value='10000000ugnot'
   else {
    const vals={
     [room+'.ReadRoom(1).Manager']:'("'+namespace+'" .uverse.address)',
     [room+'.ReadRoomLifecycle(1).Frozen']:'(false bool)',
     [room+'.ReadRoomLifecycle(1).PendingManager']:'("" .uverse.address)',
     [room+'.ReadRoomBalance(1).Native']:'(4000000 int64)',
     [room+'.ReadRoomBalance(2).Native']:'(5000000 int64)',
     [vendor+'.ReadInvoice(1).State']:fault==='invoice'?'("open" string)':'("paid" string)',
     [vendor+'.ReadSettlement(1)']:'(struct{(1 int64),("g1n0zx2ru0gazxpugkjpw58gsp6rwh6fxvm5wqem" .uverse.address),("'+namespace+'" .uverse.address),(1000000 int64),("ugnot" string),('+ (fault==='receipt'?'1765947':'1765951') +' int64)})'
    }
    assert.ok(Object.hasOwn(vals,data),data)
    value=vals[data]
   }
   result={response:{ResponseBase:{Error:null,Data:Buffer.from(value).toString('base64')}}}
  }else throw Error('Unexpected route')
  return {ok:true,json:async()=>({result})}
 }
}
test('reconciliation accepts all historical anchors and reports current manager state',async()=>{
 const report=await reconcile(endpoints[0],{fetcher:mock(),now:()=>t})
 assert.equal(report.ready,true,JSON.stringify(report.errors))
 assert.equal(Object.keys(report.checks.transactions).length,5)
 assert.equal(Object.keys(report.checks.packages).length,3)
 assert.equal(Object.keys(report.checks.balances).length,3)
 assert.match(report.checks.nextStep,/review manager/)
})
test('reconciliation fails closed for conflicting chain, package, transaction and receipt state',async()=>{
 for(const fault of ['chain','stale','regression','package','tx','invoice','receipt']){
  const r=await reconcile(endpoints[0],{fetcher:mock(fault),now:()=>t})
  assert.equal(r.ready,false,fault)
  assert.ok(r.errors.length,fault)
 }
 const r=await reconcile(endpoints[0],{fetcher:async()=>{throw Error('timeout')},now:()=>t})
 assert.equal(r.ready,false)
 await assert.rejects(()=>reconcile('https://untrusted.example'),/Unapproved/)
})
