import {deployment} from './deployment.mjs'
import {withWalletLock} from './acceptance.mjs'
import {getWalletSnapshot,isCanceled} from './adena.mjs'
import {assertSigningEnabled,address,recordId,micro,gnot,walletAccount,signOnyx,cliCommand,txHash,verifyAction,ledgerWeb,txURL} from './onyx-workspace.mjs'
import {readRoom,readProgram,readRoomLifecycle,readPendingProgramOwner,readInvoice} from './discovery.mjs'

const $=id=>document.getElementById(id)
const form=$('action-form')
const operations={
 FreezeRoom:['room','','Freeze spending','Pause funding and payments immediately.'],
 UnfreezeRoom:['room','','Resume spending','Resume funding and payments after outstanding requests are resolved.'],
 ProposeManager:['room','address','Nominate a manager','Freeze spending and nominate a successor.'],
 CancelManagerProposal:['room','','Cancel manager nomination','Cancel the nomination. Spending remains paused.'],
 AcceptManager:['room','','Accept manager role','Accept the nomination. The owner must resume spending.'],
 SetApprovalThreshold:['room','amount','Set approval threshold','Require owner approval for invoices at or above this amount. Zero disables the threshold.'],
 ApproveInvoice:['room','invoice','Approve invoice','Approve the exact invoice for the current manager.'],
 RevokeInvoiceApproval:['room','invoice','Revoke invoice approval','Remove the approval for this invoice.'],
 RequestRoomClose:['room','','Request room closure','Freeze the room and start the 100-block closure notice.'],
 ApproveRoomClose:['room','','Consent to closure','Consent as the assigned manager.'],
 CancelRoomClose:['room','','Cancel closure','Cancel closure. Spending remains paused.'],
 CloseRoom:['room','','Close room and return funds','Return native GNOT to the program owner after manager consent or 100 blocks of notice.'],
 SweepClosedRoom:['room','','Return later deposits','Return native GNOT deposited after closure to the program owner.'],
 ProposeProgramOwner:['program','address','Nominate program owner','Nominate a successor program owner.'],
 CancelProgramOwnerProposal:['program','','Cancel owner nomination','Cancel the pending ownership nomination.'],
 AcceptProgramOwner:['program','','Accept program ownership','Accept the ownership nomination.'],
}
const key='grant-rooms/governance/'+deployment.version
let pending=null,reviewed=null,busy=false,ready=true
const notice=s=>{$('notice').textContent=s}
const readOnly=deployment.signingEnabled===false||deployment.walletQA
const cliDisabled=readOnly||Boolean(deployment.acceptanceOwner)||deployment.walletOnly
function stored(){return JSON.parse(localStorage.getItem(key)||'null')}
function assertCurrent(){if(JSON.stringify(stored())!==JSON.stringify(pending))throw Error('A transaction changed in another tab. Reload before continuing.')}
function save(value){localStorage.setItem(key,JSON.stringify(value));pending=value;render()}
function render(){
 $('control-panel').hidden=!deployment.lifecycle||!!pending||readOnly
 $('pending-panel').hidden=!pending||!deployment.lifecycle
 const wallet=getWalletSnapshot()
 $('connect').hidden=!deployment.lifecycle||readOnly||wallet.state!=='connected'||wallet.address===form.elements.signer.value
 for(const input of form.elements)input.disabled=busy||!ready
 $('connect').disabled=busy||!ready
 $('cli').hidden=cliDisabled;$('cli').disabled=cliDisabled||busy
 $('sign').disabled=busy||!ready||readOnly
 $('command-details').hidden=cliDisabled
 $('clear').disabled=busy||!ready||Boolean(pending?.hash)
 $('verify').disabled=busy||!ready||!pending?.hash
 $('hash').disabled=busy||!ready||Boolean(pending?.hash)
 if(pending){
  $('pending-title').textContent=operations[pending.func]?.[2]||'Governance transaction'
  $('command').textContent=cliCommand(pending)
  $('hash').value=pending.hash||''
  $('transaction-link').hidden=!pending.hash
  if(pending.hash)$('transaction-link').href=txURL(pending.hash)
 }
}
async function run(fn){if(busy||!ready||!deployment.lifecycle)return;busy=true;render();try{await fn()}catch(e){notice(e.message||'Unable to complete the action.')}finally{busy=false;render()}}
function fields(){
 const [kind,extra,,help]=operations[form.elements.operation.value]
 $('id-label').firstChild.textContent=kind==='room'?'Room ID':'Program ID'
 $('extra-label').hidden=!extra
 $('extra-label').firstChild.textContent=extra==='address'?'New wallet address':extra==='amount'?'Threshold (test GNOT)':'Invoice ID'
 form.elements.extra.value='';form.elements.extra.required=Boolean(extra);$('operation-help').textContent=help
}
for(const [value,op] of Object.entries(operations))form.elements.operation.add(new Option(op[2],value))
form.elements.operation.onchange=fields;fields()
const roomID=new URLSearchParams(location.search).get('room');if(roomID)form.elements.id.value=roomID
$('release-status').textContent=deployment.lifecycle?(readOnly?'Review only. Governance signing is disabled.':'Changes require approval from the authorized wallet.'):'Governance is unavailable on this network.'
try{pending=stored()}catch{ready=false;notice('Browser storage is unavailable. Enable site storage before continuing.')}
$('connect').onclick=()=>run(async()=>{form.elements.signer.value=await walletAccount();notice('')})
window.addEventListener('grant-wallet-state',e=>{if(busy||!ready||pending)return;const a=e.detail;if(a.state==='connected'&&!form.elements.signer.value)form.elements.signer.value=a.address;render()})
form.elements.signer.addEventListener('input',render)
window.addEventListener('storage',e=>{if(e.key===key&&!busy){try{pending=stored();render();if(pending?.hash)run(()=>verify(pending.hash))}catch{notice('Unable to restore the saved transaction.')}}})
function terms(rows){
 $('review-terms').replaceChildren(...rows.map(([label,value])=>{
  const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value
  const div=document.createElement('div');div.append(dt,dd);return div
 }))
}
form.onsubmit=e=>{e.preventDefault();run(async()=>{
 assertSigningEnabled();if(pending||readOnly)throw Error('Resolve your saved transaction before continuing.')
 const func=form.elements.operation.value,[kind,extra,title,description]=operations[func],id=recordId(form.elements.id.value),signer=address(form.elements.signer.value.trim())
 const record=kind==='room'?await readRoom(id):await readProgram(id)
 const program=kind==='room'?await readProgram(record.programId):record
 const lifecycle=kind==='room'?await readRoomLifecycle(id):null
 const authorized=func==='AcceptManager'?lifecycle.pendingManager:func==='AcceptProgramOwner'?await readPendingProgramOwner(id):func==='ApproveRoomClose'?record.manager:program.owner
 if(!authorized||signer!==authorized)throw Error('This wallet is not authorized for the selected change.')
 const args=[id]
 if(extra==='address')args.push(address(form.elements.extra.value.trim()))
 if(extra==='invoice'){
  const invoice=await readInvoice(recordId(form.elements.extra.value))
  if(invoice.room!==record.treasury)throw Error('The invoice belongs to another grant room.')
  if(func==='ApproveInvoice'&&invoice.state!=='open')throw Error('Only an open invoice can be approved.')
  args.push(invoice.id)
 }
 if(extra==='amount')args.push(form.elements.extra.value.trim()==='0'?'0':micro(form.elements.extra.value))
 if(lifecycle?.closed==='1'&&func!=='SweepClosedRoom')throw Error('This room is already closed.')
 reviewed={func,args,owner:signer,send:'',pkg:deployment.realm,hash:''}
 terms([['Action',title],[kind==='room'?'Room':'Program',record.name+' #'+id],['Program',program.name],...(lifecycle?[['Room status',lifecycle.closed==='1'?'Closed':lifecycle.frozen==='1'?'Paused':'Active']]:[]),...(extra?[ [extra==='address'?'New wallet':extra==='invoice'?'Invoice ID':'Threshold',extra==='amount'?gnot(args[1])+' test GNOT':args[1]] ]:[]),['Authorized signer',signer],['Effect',description],['Network','Onyx testnet']])
 $('review').showModal()
})}
$('cancel').onclick=()=>$('review').close()
$('cli').onclick=()=>run(async()=>{$('review').close();assertSigningEnabled();if(cliDisabled)throw Error('Sign with Adena.');assertCurrent();if(pending)throw Error('Resolve your saved transaction first.');save(reviewed);notice('Review the command and verify its hash after signing.')})
async function verify(hash){
 if(!pending)throw Error('No saved transaction.')
 const result=await verifyAction(hash,pending)
 save(null)
 notice(result.failed?'Transaction rejected by Onyx. Network fees may apply.':'Transaction confirmed. Your change is recorded on Onyx.')
}
$('sign').onclick=()=>{
 const action=reviewed;$('review').close()
 run(()=>withWalletLock(async()=>{
  if(!action||pending||readOnly)throw Error('Review a new governance change first.')
  assertCurrent()
  const result=await signOnyx(action,{beforeRequest:()=>{assertCurrent();if(pending)throw Error('Resolve your saved transaction first.');save(action)},onStatus:notice})
  if(result?.data?.hash){const hash=txHash(result.data.hash);save({...pending,hash});notice('Verifying transaction on Onyx…');await verify(hash)}
  else if(isCanceled(result)){save(null);notice('Approval canceled.')}
  else notice('Confirmation unavailable. Check your wallet history before continuing.')
 }))
}
$('hash').onchange=()=>{if(!pending)return;try{const input=$('hash').value.trim();if(pending.hash&&(!input||txHash(input)!==pending.hash))throw Error('Verify the recorded transaction first.');save({...pending,hash:input?txHash(input):''})}catch(e){notice(e.message);render()}}
$('verify').onclick=()=>run(async()=>{assertCurrent();if(!pending)throw Error('No saved transaction.');const hash=txHash($('hash').value);if(pending.hash&&pending.hash!==hash)throw Error('Verify the recorded transaction first.');save({...pending,hash});await verify(hash)})
$('clear').onclick=()=>run(async()=>{assertCurrent();if(pending?.hash)throw Error('Verify the recorded transaction first.');if(confirm('Only clear after checking your wallet history and the public ledger. A submitted transaction may still confirm. Clear the local record?')){save(null);notice('Local record cleared.')}})
render()
if(ready&&pending?.hash)run(()=>verify(pending.hash))
