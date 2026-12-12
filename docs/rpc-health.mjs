
import {deployment} from './deployment.mjs'

// Only checked-in endpoints may be used. The latest alias is not a chain identity.
export function createRpcClient(config, {fetcher=globalThis.fetch, now=()=>Date.now(), ttl=15000, timeout=8000, hedgeDelay=750}={}) {
 const endpoints=[...new Set([config.rpc,...(config.rpcFallbacks||[])])]
 const trusted=new Set(endpoints.map(x=>new URL(x).origin))
 const healthy=new Map()
 const checking=new Map()
 let highest=BigInt(config.minimumHeight||0)
 let preferred=config.rpc
 const publicChain=['onyx-1','gnoland-1'].includes(config.chainId)
 const fail=msg=>new Error(msg)
 async function raw(url){
  let response
  try{response=await fetcher(url,{signal:AbortSignal.timeout(timeout),cache:'no-store'})}
  catch{throw fail('RPC connection timed out or is unavailable.')}
  if(!response.ok)throw fail('RPC returned HTTP '+response.status+'.')
  const body=await response.json()
  if(body.error||!body.result)throw fail('RPC result is not available.')
  return body.result
 }
 async function probe(endpoint,force=false){
  if(!publicChain)return endpoint
  const cached=healthy.get(endpoint)
  if(!force&&cached&&now()-cached.time<ttl&&cached.height>=highest)return endpoint
  if(checking.has(endpoint))return checking.get(endpoint)
  const task=(async()=>{
   const s=await raw(endpoint+'/status')
   const sync=s.sync_info
   if(s.node_info?.network!==config.chainId)throw fail('RPC is connected to the wrong chain.')
   if(!sync||!/^[1-9]\d*$/.test(String(sync.latest_block_height)))throw fail('RPC block height is unavailable.')
   const height=BigInt(sync.latest_block_height)
   const age=now()-Date.parse(sync.latest_block_time)
   if(sync.catching_up!==false||!Number.isFinite(age)||age>600000||age< -120000||height<highest)
    throw fail('RPC node is stale or still synchronizing.')
   // The candidate namespace must exist, not merely have a matching chain name.
   if(config.requireLivePackages){
    await Promise.all([config.realm,config.vendor].map(async pkg=>{
     const url=endpoint+'/abci_query?'+new URLSearchParams({path:'"vm/qpkgmeta_json"',data:JSON.stringify(btoa(pkg))})
     const reply=(await raw(url)).response?.ResponseBase
     if(!reply||reply.Error!==null||!reply.Data)throw fail('RPC cannot verify the deployed contracts.')
     const meta=JSON.parse(atob(reply.Data))
     if(meta.status!=='live'||meta.path!==pkg)throw fail('RPC does not recognize the deployed contracts.')
    }))
   }
   if(height<highest)throw fail('RPC height regressed during validation.')
   highest=height>highest?height:highest
   healthy.set(endpoint,{height,time:now()})
   return endpoint
  })()
  checking.set(endpoint,task)
  try{return await task}finally{checking.delete(endpoint)}
 }
 function candidates(){return [...new Set([preferred,...endpoints])]}
 function unavailable(errors){const e=fail('Onyx network unavailable or stale. Your draft and pending transaction are preserved. Do not resubmit a pending transaction until its status is verified.');e.cause=errors.join(' ');return e}
 async function select(force=false){
  const choices=candidates()
  if(!publicChain)return choices[0]
  const errors=[]
  const timers=[]
  let settled=false
  // Give the preferred node a head start. If it stalls, test known backups
  // concurrently rather than waiting through every endpoint's full timeout.
  const check=endpoint=>probe(endpoint,force).then(()=>{
    if(healthy.get(endpoint)?.height<highest)throw fail('RPC height regressed during validation.')
    return endpoint
  }).catch(e=>{healthy.delete(endpoint);errors.push(e.message);throw e})
  const primary=check(choices[0])
  const backups=choices.slice(1).map((endpoint,index)=>new Promise((resolve,reject)=>{
    let started=false
    function start(){if(started||settled)return;started=true;check(endpoint).then(resolve,reject)}
    timers.push(setTimeout(start,hedgeDelay*(index+1)))
    primary.catch(start)
  }))
  try{
    const endpoint=await Promise.any([primary,...backups])
    preferred=endpoint
    return endpoint
  }catch{throw unavailable(errors)}
  finally{settled=true;timers.forEach(clearTimeout)}
 }
 async function query(url){
  const target=new URL(url)
  if(!trusted.has(target.origin)||!['/abci_query','/block','/tx'].includes(target.pathname))throw fail('Untrusted RPC query.')
  const errors=[]
  await select()
  for(const endpoint of candidates()){
   try{
    await probe(endpoint)
    const result=await raw(endpoint+target.pathname+target.search)
    const error=result.response?.ResponseBase?.Error
    if(error?.['@type']==='/vm.InvalidPkgPathError')throw fail('RPC returned a missing contract; the node may be inconsistent.')
    preferred=endpoint
    return result
   }catch(e){healthy.delete(endpoint);errors.push(e.message)}
  }
  throw unavailable(errors)
 }
 return {query,select}
}
export const rpcClient=createRpcClient(deployment)
