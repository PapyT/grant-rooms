import {deployment} from './deployment.mjs'
import {rpcClient} from './rpc-health.mjs'

export function walletError(response, fallback='Adena did not return a usable response.') {
  const type=typeof response?.type==='string'?response.type:''
  const code=Number.isInteger(response?.code)?String(response.code):''
  const message=typeof response?.message==='string'&&response.message.trim()?response.message.slice(0,300):fallback
  return message+(type||code?' ('+[type,code].filter(Boolean).join(' / ')+')':'')
}
export function isCanceled(response) {
  return !response?.data?.hash&&(response?.type==='TRANSACTION_REJECTED'||response?.code===4000)
}
export function describeAccount(response,chainId=deployment.chainId) {
  if(response?.code!==0) {
    const state=response?.code===2000||response?.type==='WALLET_LOCKED'?'locked':
      response?.code===1000||response?.type==='NOT_CONNECTED'?'disconnected':'error'
    return {state,message:walletError(response,'Unlock or connect Adena, then refresh.')}
  }
  const a=response.data
  if(typeof a?.address!=='string'||!/^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/.test(a.address)||typeof a.chainId!=='string')return {state:'error',message:'Wallet returned incomplete account information.'}
  const coins=typeof a.coins==='string'?a.coins:null
  const native=coins===''?'0':coins?.split(',').map(x=>x.trim()).find(x=>/^\d+ugnot$/.test(x))?.slice(0,-5)??null
  return {state:a.chainId===chainId?'connected':'wrong-network',address:a.address,chainId:a.chainId,native,
    message:a.chainId===chainId?'Wallet connected':'Switch Adena to '+(chainId==='gnoland-1'?'Mainnet':chainId==='onyx-1'?'Onyx testnet':chainId)+' to continue.'}
}
let snapshot={state:'checking',message:'Waiting for Adena to initialize...'}
let activeRead=null
let lastWalletReadAt=0
let prewarmed=false
let balanceGeneration=0
let connecting=false
let signing=false
export function getWalletSnapshot(){return {...snapshot}}
function emit(next){snapshot=next;if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('grant-wallet-state',{detail:getWalletSnapshot()}));return getWalletSnapshot()}
function api(){return typeof window!=='undefined'?window.adena:null}
function timeout(p,ms=10000){let t;return Promise.race([Promise.resolve(p),new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('Adena did not respond. Open Adena, unlock it if necessary, and try again.')),ms)})]).finally(()=>clearTimeout(t))}
async function updateBalance(account,generation){
  if(account.state!=='connected')return
  try{
    const url=deployment.rpc+'/abci_query?'+new URLSearchParams({path:JSON.stringify('bank/balances/'+account.address)})
    const reply=(await rpcClient.query(url)).response?.ResponseBase
    if(!reply||reply.Error!==null||typeof reply.Data!=='string')throw Error('Balance unavailable')
    const coins=JSON.parse(atob(reply.Data))
    if(typeof coins!=='string')throw Error('Unexpected balance format')
    const amount=coins.split(',').map(x=>x.trim()).find(x=>/^\d+ugnot$/.test(x))
    const native=amount?amount.slice(0,-5):'0'
    if(generation===balanceGeneration&&snapshot.state==='connected'&&snapshot.address===account.address)emit({...snapshot,native,balanceChecking:false})
  }catch{
    if(generation===balanceGeneration&&snapshot.state==='connected'&&snapshot.address===account.address)emit({...snapshot,native:null,balanceChecking:false})
  }
}
export async function refreshWallet({force=false}={}) {
  if(signing&&!force)return getWalletSnapshot()
  if(activeRead)return activeRead
  if(!force&&lastWalletReadAt&&Date.now()-lastWalletReadAt<5000)return getWalletSnapshot()
  if(!api()?.GetAccount)return emit({state:'missing',message:'Adena extension not detected.'})
  const start=performance.now()
  activeRead=(async()=>{try{const account=describeAccount(await timeout(api().GetAccount()));lastWalletReadAt=Date.now();const generation=++balanceGeneration;const previous=snapshot.state==='connected'&&account.state==='connected'&&snapshot.address===account.address&&snapshot.chainId===account.chainId?snapshot.native:null;const next=emit({...account,accountLatencyMs:Math.round(performance.now()-start),native:previous,balanceChecking:account.state==='connected'});void updateBalance(account,generation);return next}catch(e){++balanceGeneration;return emit({state:'error',message:e.message||'Unable to read Adena.'})}})()
  try{return await activeRead}finally{activeRead=null}
}
export async function connectWallet() {
  if(connecting||signing)return getWalletSnapshot()
  if(!api()?.AddEstablish)throw Error('Install or enable Adena in this browser.')
  connecting=true
  try {
    const before=await refreshWallet({force:true})
    if(before.state==='connected'||before.state==='wrong-network')return before
    if(before.state==='locked')throw Error('Adena is locked. Unlock the extension and refresh.')
    emit({state:'connecting',message:'Approve the connection in Adena.'})
    const response=await api().AddEstablish('Grant Rooms')
    if(response?.code!==0&&response?.type!=='ALREADY_CONNECTED'){emit({state:'disconnected',message:walletError(response,'Connection was not approved.')});throw Error(snapshot.message)}
    return await refreshWallet({force:true})
  }finally{connecting=false}
}
export async function freshWalletAccount(){
  const account=await refreshWallet({force:true})
  if(account.state!=='connected')throw Error(account.message)
  return account.address
}
export function buildContractRequest(action,realm,chainId,rpc){
  const value={caller:action.owner,send:action.send||'',pkg_path:action.pkg||realm,func:action.func,args:[...action.args],max_deposit:action.maxDeposit||'1000000ugnot'}
  return {messages:[{type:'/vm.m_call',value}],networkInfo:{chainId,rpcUrl:rpc}}
}
export async function requestContract(request,{onStatus=()=>{}}={}){
  if(signing)throw Error('A wallet request is already in progress. Check Adena.')
  if(typeof api()?.DoContract!=='function')throw Error('Adena signing API unavailable. Unlock or update the extension.')
  signing=true
  onStatus('Approve or cancel the transaction in Adena.')
  let timer=setTimeout(()=>onStatus('Waiting for wallet confirmation. Check Adena before retrying.'),12000)
  try{
    const result=await api().DoContract(request,{withNotification:true,isVisibleResult:true})
    if(result?.data?.hash)return result
    if(isCanceled(result))return result
    if(!result)throw Error('Adena returned no response. Check wallet history and recover the saved request before retrying.')
    throw Error(walletError(result,'Adena returned no transaction hash. Check wallet history before retrying.'))
  }finally{clearTimeout(timer);signing=false;void refreshWallet()}
}
// Detect delayed extension injection quickly, without repeated account RPCs.
export function walletProbeDelay(hasProvider,elapsed){
  return hasProvider?30000:elapsed<10000?250:elapsed<30000?1000:5000
}
export function watchWallet(){
  let registered=null,timer=null
  const started=Date.now()
  function schedule(){
    clearTimeout(timer)
    timer=setTimeout(tick,walletProbeDelay(Boolean(api()?.GetAccount),Date.now()-started))
  }
  function tick(){
    clearTimeout(timer)
    if(document.hidden){return}
    const provider=api()
    if(provider?.GetAccount&&!prewarmed){prewarmed=true;void rpcClient.select().catch(()=>{})}
    if(provider?.GetAccount && provider!==registered){
      registered=provider
      if(typeof provider.On==='function'){
        for(const event of ['changedAccount','changedNetwork']){
          try{provider.On(event,()=>{if(!signing&&!connecting)void refreshWallet({force:true})})}catch{}
        }
      }
    }
    if(!signing&&!connecting){
      if(provider?.GetAccount)void refreshWallet()
      else if(Date.now()-started<10000){
        if(snapshot.state!=='checking')emit({state:'checking',message:'Waiting for Adena to initialize...'})
      }else if(snapshot.state!=='missing')emit({state:'missing',message:'Adena is not responding yet. Enable site access or open the extension. Checking automatically.'})
    }
    schedule()
  }
  window.addEventListener('focus',tick)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else tick()})
  tick()
}
