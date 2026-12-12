import {withWalletLock} from './acceptance.mjs'
import {keyedAction,operationKind,recoverAction} from './requests.mjs'
import {deployment} from './deployment.mjs'
import {connectWallet,getWalletSnapshot,isCanceled} from './adena.mjs'
import {prepareSigning,assertSigningEnabled} from './onyx-workspace.mjs'
import {readProgram, readProgramRoomID, readRoom, amountInput} from './discovery.mjs'
import { address, chainId, cliCommand, gnot, label, micro, roomBalance, signOnyx, txHash, txURL, verifyAction, walletAccount, ledgerWeb } from './onyx-workspace.mjs'

const storageKey = deployment.version==='onyx-v1'?'grant-rooms/onyx-1/funder-v1':'grant-rooms/'+deployment.version+'/funder'
const $ = id => document.getElementById(id)
const form = $('workspace-form')
const templates = ['ecosystem', 'foundation', 'campus', 'custom']
const blank = () => ({ programName: '', template: 'ecosystem', owner: '', programId: '', programHash: '', rooms: [], used: [], pending: null })
let draft = blank()
let ready = true
let busy = false
let reviewed

function load() {
  const saved = localStorage.getItem(storageKey)
  return saved ? JSON.parse(saved) : blank()
}

function save() {
  localStorage.setItem(storageKey, JSON.stringify(draft))
  const status=$('save-state');if(status){status.hidden=Boolean(draft.programId&&!draft.rooms.some(r=>!r.id))||!draft.programName&&!draft.owner&&!draft.rooms.length;status.textContent='Saved on this device';status.dataset.state='saved'}
}

function say(message, pending = false) {
  $(pending ? 'pending-notice' : 'notice').textContent = message
}

function fail(error) {
  say(error.message || 'The action could not be completed.', Boolean(draft.pending))
}

function change(fn) {
  const previous = structuredClone(draft)
  try {
    fn()
    save()
  } catch (error) {
    draft = previous
    const status=$('save-state');if(status){status.hidden=false;status.textContent='Changes not saved';status.dataset.state='error'}
    throw new Error('This browser could not save the workspace. Check site storage before continuing.', { cause: error })
  }
}

function edit(fn) {
  try { change(fn) } catch (error) { fail(error) }
}

function link(node, url) {
  node.hidden = !url
  if (url) node.href = url
  else node.removeAttribute('href')
}

function planned(input) {
  try { return gnot(micro(input)) } catch { return '—' }
}

function renderRoom(room, index, locked) {
  const card = $('room-template').content.firstElementChild.cloneNode(true)
  card.querySelector('h3').textContent = room.name || 'Room ' + (index + 1)
  const funded = BigInt(room.funded || '0') > 0n
  const status = card.querySelector('.room-status')
  status.dataset.tone = !room.id ? 'neutral' : funded ? 'positive' : 'pending'
  status.textContent = !room.id ? 'Draft' :
    funded ? (BigInt(room.funded) < BigInt(micro(room.allocation)) ? 'Partially funded' : 'Funded') : 'Awaiting funds'
  card.querySelector('.planned').textContent = planned(room.allocation)
  card.querySelector('.funded').textContent = gnot(room.funded || '0')
  card.querySelector('.available').textContent = room.id && room.available != null ? gnot(room.available) : '—'
  card.querySelector('.deposit').hidden = !room.id||Boolean(deployment.walletQA)||deployment.signingEnabled===false
  link(card.querySelector('.public-room'), room.id && ledgerWeb + ':room/' + room.id)
  for (const field of card.querySelectorAll('input')) {
    field.value = room[field.name] || ''
    field.disabled = locked || Boolean(room.id && field.name !== 'deposit')
    field.addEventListener('input', () => {
      edit(() => { draft.rooms[index][field.name] = field.value })
      if (field.name === 'allocation') card.querySelector('.planned').textContent = planned(field.value)
      if (field.name === 'name') card.querySelector('h3').textContent = field.value || 'Room ' + (index + 1)
      if(field.name==='deposit')$('next-deposit').disabled=!draft.rooms.some(r=>r.id&&r.deposit&&BigInt(r.funded||0)<BigInt(micro(r.allocation)))
    })
  }
  const action = card.querySelector('.room-action')
  action.textContent = room.id ? 'Review deposit' : 'Review room'
  action.hidden=Boolean(deployment.walletQA||deployment.signingEnabled===false)
  action.disabled = locked || !draft.programId || Boolean(room.id && BigInt(room.funded || '0') >= BigInt(micro(room.allocation)))
  action.addEventListener('click', () => review(room.id ? 'FundRoom' : 'AddRoom', index))
  const remove = card.querySelector('.remove-room')
  remove.hidden = Boolean(room.id)
  remove.disabled = locked
  remove.addEventListener('click', () => { edit(() => draft.rooms.splice(index, 1)); render() })
  return card
}

function updateOwnerAction(wallet){const node=$('connect');node.hidden=Boolean(draft.programId)||wallet.state!=='connected'||draft.owner===wallet.address;node.textContent='Use connected wallet'}
function render() {
  const locked = !ready || busy || Boolean(draft.pending)
  for (const name of ['programName', 'template', 'owner']) {
    form.elements[name].value = draft[name]
    form.elements[name].disabled = locked || Boolean(draft.programId)
  }
  $('connect').disabled = locked
  $('retry-pending').textContent='Review saved request'
  const wallet=getWalletSnapshot(); updateOwnerAction(wallet)
  $('workspace-title').textContent=draft.programId?draft.programName:'Create a program'
  $('workspace-context').textContent=draft.programId?'Program #'+draft.programId:'New program'
  const qa=Boolean(deployment.walletQA),roomReadOnly=qa||deployment.signingEnabled===false,cliDisabled=qa||Boolean(deployment.acceptanceOwner)||deployment.signingEnabled===false
  $('room-release-note').hidden=!roomReadOnly
  $('qa-name-help').hidden=!qa||Boolean(draft.programId)
  $('room-release-note').textContent=qa?'Room creation and funding are not enabled in this wallet preview.':'Room creation and funding are unavailable in this read-only preview.'
  $('room-advanced').hidden=roomReadOnly
  $('add-one').hidden=roomReadOnly
  $('add-one').disabled=locked||roomReadOnly
  for(const node of document.querySelectorAll('.cli-only'))node.hidden=cliDisabled
  $('rooms-empty-copy').textContent=roomReadOnly?'':draft.programId?'Add a room to plan its first budget.':'Plan your first room, then create the program.'
  $('sign-cli').hidden=cliDisabled
  $('sign-cli').disabled=cliDisabled
  $('program-action').textContent='Review & create'
  $('rooms-empty-copy').hidden=roomReadOnly
  $('empty-rooms').querySelector('.empty-symbol').hidden=roomReadOnly
  $('new-program').hidden = !draft.programId&&!draft.programName&&!draft.rooms.length
  $('new-program').disabled = locked
  $('next-room').disabled=locked||!draft.programId||!draft.rooms.some(room=>!room.id)
  $('plan-deposits').disabled=locked||!draft.rooms.some(room=>room.id&&BigInt(room.funded||0)<BigInt(micro(room.allocation)))
  $('next-deposit').disabled=locked||!draft.rooms.some(room=>room.id&&room.deposit&&BigInt(room.funded||0)<BigInt(micro(room.allocation)))
  $('batch-rooms').hidden=!deployment.batches
  $('batch-fund').hidden=!deployment.batches
  $('batch-rooms').disabled=locked||!draft.programId||!draft.rooms.some(r=>!r.id)
  $('batch-fund').disabled=locked||!draft.rooms.some(r=>r.id&&r.deposit)
  renderArchives()
  for (const node of $('restore-program').elements) node.disabled = locked
  $('program-action').hidden = Boolean(draft.programId)
  $('program-action').disabled = locked || deployment.signingEnabled===false
  $('program-state').dataset.tone = draft.programId ? 'positive' : 'neutral'
  $('program-state').textContent = draft.programId ? 'Confirmed · #' + draft.programId : 'Draft'
  link($('program-link'), draft.programId && ledgerWeb + ':program/' + draft.programId)
  for (const id of ['room-count', 'add-count', 'add-one']) $(id).disabled = locked||roomReadOnly
  $('refresh').hidden=!draft.rooms.some(room=>room.id)
  $('refresh').disabled = locked || !draft.rooms.some(room => room.id)
  $('empty-rooms').hidden = draft.rooms.length > 0
  $('rooms').replaceChildren(...draft.rooms.map((room, index) => renderRoom(room, index, locked)))
  $('pending').hidden = !draft.pending
  if (draft.pending) {
    const pending = draft.pending
    $('pending-label').textContent = pending.title
    $('pending-command').textContent = cliCommand(pending)
    $('pending-hash').value = pending.hash || ''
    $('pending-hash').disabled = busy||Boolean(pending.hash)
    $('verify').disabled = busy
    $('clear-pending').disabled = busy || Boolean((pending.requestKey||pending.hash)&&!pending.rejected)
    $('recover-pending').hidden = !pending.requestKey
    $('recover-pending').disabled=busy
    $('retry-pending').hidden=!pending.requestKey
    $('retry-pending').disabled=busy||Boolean(pending.hash&&!pending.rejected)
    $('verify').disabled=busy||!pending.hash
    $('clear-pending').hidden=Boolean((pending.requestKey||pending.hash)&&!pending.rejected)
    link($('pending-link'), pending.hash && txURL(pending.hash))
  }
}

function makeAction(func, index) {
  const action = { func, index, owner: address(draft.owner.trim()), send: '', args: [], details: [] }
  if (func === 'CreateProgram') {
    if (!templates.includes(draft.template)) throw new Error('Select a program type.')
    action.args = [label(draft.programName, 'Program name'), draft.template]
    action.title = 'Create program'
    action.details = [['Program', action.args[0]], ['Type', form.elements.template.selectedOptions[0].textContent]]
    return action
  }
  const room = draft.rooms[index]
  if (!room.id) {
    const allocation = micro(room.allocation)
    action.args = [draft.programId, label(room.name, 'Room name'), label(room.team, 'Team'), address(room.manager.trim()), allocation]
    action.title = 'Add grant room'
    action.details = [['Room', action.args[1]], ['Team', action.args[2]], ['Manager', action.args[3]],
      ['Planned allocation', gnot(allocation) + ' test GNOT']]
    return action
  }
  const amount = micro(room.deposit)
  if (BigInt(amount) + BigInt(room.funded) > BigInt(micro(room.allocation))) {
    throw new Error('This deposit exceeds the remaining planned allocation.')
  }
  action.args = [room.id]
  action.send = amount + 'ugnot'
  action.title = 'Fund grant room'
  action.details = [['Room', room.name + ' · #' + room.id], ['Treasury', room.treasury],
    ['Deposit', gnot(amount) + ' test GNOT, plus transaction costs']]
  return action
}

function review(func, index) {
  try {
    if (draft.pending || busy || !ready) return
    showReview(keyedAction(makeAction(func, index)))
  } catch(error){fail(error)}
}
function showReview(action){
    reviewed=action
    $('review-label').textContent = draft.pending ? 'Retry '+reviewed.title.toLowerCase() : reviewed.title
    $('sign-wallet').textContent=draft.pending?'Retry with Adena':'Sign with Adena'
    $('review-details').replaceChildren()
    for (const [term, value] of [...reviewed.details, ['Funder', reviewed.owner], ['Network', chainId], ...(reviewed.requestKey?[['Request key',reviewed.requestKey]]:[])]) {
      const name = document.createElement('dt')
      const data = document.createElement('dd')
      name.textContent = term
      data.textContent = value
      $('review-details').append(name, data)
    }
    $('review').showModal()
}

function makeBatch(kind){
  if(!deployment.batches||draft.pending||busy||!ready)throw Error('Batch actions are not enabled.')
  const creating=kind==='AddRoomsBatch'
  const indices=draft.rooms.flatMap((r,i)=>(creating?!r.id:r.id&&r.deposit)?[i]:[]).slice(0,3)
  if(!indices.length)throw Error('No eligible rooms.')
  const individual=indices.map(i=>makeAction(creating?'AddRoom':'FundRoom',i))
  const entries=individual.map(a=>{
    if(creating){if(a.args.slice(1,3).some(v=>v.includes('|')))throw Error('Batch labels cannot contain |. Use individual creation instead.');return a.args.slice(1).join('|')}
    return a.args[0]+':'+a.send.replace('ugnot','')
  }).join(creating?'\n':',')
  const total=creating?0n:individual.reduce((sum,a)=>sum+BigInt(a.send.replace('ugnot','')),0n)
  if(total>9223372036854775807n)throw Error('Batch amount exceeds integer limit.')
  return keyedAction({func:kind,indices,owner:individual[0].owner,send:creating?'':total+'ugnot',args:creating?[draft.programId,entries]:[entries],
   title:creating?'Create '+indices.length+' rooms atomically':'Fund '+indices.length+' rooms atomically',
   gasWanted:'50000000',gasFee:'500000ugnot',maxDeposit:'5000000ugnot',
   details:[...individual.flatMap((a,i)=>[['Entry '+(i+1),a.details.map(([k,v])=>k+': '+v).join(' · ')] ]),['Fees','Review network fees and storage costs in your wallet'],['Atomicity','All entries commit or all roll back']]})
}
$('batch-rooms').onclick=()=>{try{showReview(makeBatch('AddRoomsBatch'))}catch(e){fail(e)}}
$('batch-fund').onclick=()=>{try{showReview(makeBatch('FundRoomsBatch'))}catch(e){fail(e)}}
function stage(action) {
  const current = load()
  if (JSON.stringify(current) !== JSON.stringify(draft)) {
    throw new Error('The saved workspace changed in another tab. Reload before sending.')
  }
  change(() => { draft.pending = { ...action, hash: '' } })
  $('review').close()
  say('')
  say('', true)
  render()
  $('pending').scrollIntoView({ block: 'nearest' })
}

async function verify(hash) {
  const pending = draft.pending
  if (draft.used.includes(hash)) throw new Error('This transaction was already recorded in this workspace.')
  const result = await verifyAction(hash, pending)
  if(result.failed && pending.requestKey){const recovered=await recoverAction(pending);if(recovered)return applyConfirmed(recovered,'');change(()=>{draft.pending.rejected=true});say('Onyx rejected this attempt. Retry the same request, or abandon after checking chain and wallet activity.',true);return}
  if (result.failed) {
    change(() => { draft.pending = null })
    say('Onyx included the transaction but rejected the action. Draft inputs are saved; fees may have been charged.')
    return
  }
  if(pending.requestKey && ['AddRoomsBatch','FundRoomsBatch'].includes(operationKind(pending))){const recovered=await recoverAction(pending);if(!recovered)throw Error('Batch committed but request record is unavailable. Keep pending.');return applyConfirmed(recovered,hash)}
  return applyConfirmed(result,hash)
}
async function applyConfirmed(result,hash){
  const pending=draft.pending,kind=operationKind(pending)
  if (kind === 'AddRoom' && draft.rooms.some(room => room.id === result.id)) {
    throw new Error('This room is already recorded in the workspace.')
  }
  change(() => {
    if(kind==='AddRoomsBatch'){
      if(result.rooms.length!==pending.indices.length)throw Error('Batch result count mismatch.')
      result.rooms.forEach((r,i)=>Object.assign(draft.rooms[pending.indices[i]],{id:r.id,treasury:r.treasury,manager:r.manager,funded:r.funded,available:null}))
    }else if(kind==='FundRoomsBatch'){
      result.rooms.forEach(r=>{const room=draft.rooms.find(x=>x.id===r.id);if(room)Object.assign(room,{funded:r.funded,available:r.available,deposit:''})})
    }else if (kind === 'CreateProgram') {
      draft.programId = result.id
      draft.programName = pending.args[0]
      draft.owner = pending.owner
      draft.programHash = hash
    } else if (kind === 'AddRoom') {
      Object.assign(draft.rooms[pending.index], { id: result.id, treasury: result.treasury, funded: '0', available: '0' })
    } else {
      Object.assign(draft.rooms[pending.index], { funded: result.id, available: null, deposit: '' })
    }
    if(hash)draft.used.push(hash)
    draft.pending = null
  })
  say(kind==='CreateProgram'?'Program created successfully.':kind==='AddRoom'?'Room created successfully.':'Transaction confirmed.')
  if (kind === 'FundRoom') await refresh([draft.rooms[pending.index]])
  if(kind==='AddRoomsBatch')await refresh()
}

async function refresh(rooms = draft.rooms.filter(room => room.id)) {
  const results = await Promise.allSettled(rooms.map(room => roomBalance(room.id)))
  change(() => results.forEach((result, index) => {
    if (result.status === 'fulfilled') Object.assign(rooms[index], {
      funded: result.value.funded, available: result.value.available,
    })
  }))
  if (results.some(result => result.status === 'rejected')) {
    say('Some balances could not be refreshed. Use the public room link or try again.')
  }
}

function renderArchives(){
 const select=$('archive-select')
 if(!select)return
 const prior=select.value
 const options=[new Option('Select a draft','')]
 try{
  const keys=Object.keys(localStorage).filter(k=>k.startsWith(storageKey+'/archive/')).sort().reverse().slice(0,50)
  for(const k of keys){try{const item=JSON.parse(localStorage.getItem(k));if(!item.pending)options.push(new Option((item.programName||'Untitled draft')+(item.programId?' · #'+item.programId:''),k))}catch{}}
 }catch{}
 select.replaceChildren(...options)
 if(options.some(o=>o.value===prior))select.value=prior
}
$('restore-archive').onclick=()=>process(async()=>{
 const k=$('archive-select').value
 if(!k||!k.startsWith(storageKey+'/archive/'))throw new Error('Select an archived draft.')
 const archived=JSON.parse(localStorage.getItem(k)||'null')
 if(!archived||archived.pending)throw new Error('Archived draft is unavailable or has an unresolved action.')
 if(!archiveDraft())return
 change(()=>{draft=archived})
 if(draft.programId)await refresh()
 history.replaceState(null,'',location.pathname)
 say('Archived draft restored. Refresh and verify committed state before funding.')
})
$('next-room').onclick=()=>{const i=draft.rooms.findIndex(r=>!r.id);if(i>=0)review('AddRoom',i)}
$('plan-deposits').onclick=()=>{if(!confirm('Fill the remaining planned allocation for each existing room. This does not transfer funds; every deposit requires review and signature.'))return;edit(()=>{for(const room of draft.rooms)if(room.id){const remain=BigInt(micro(room.allocation))-BigInt(room.funded||0);room.deposit=remain>0n?amountInput(remain.toString()):''}});render();say('Deposits planned. Review and sign each one individually.')}
$('next-deposit').onclick=()=>{const i=draft.rooms.findIndex(r=>r.id&&r.deposit&&BigInt(r.funded||0)<BigInt(micro(r.allocation)));if(i>=0)review('FundRoom',i)}
function archiveDraft() {
  if (draft.pending) throw new Error('Resolve the pending transaction before switching programs.')
  if (draft.programId || draft.programName || draft.rooms.length) {
    if (!confirm('Switch workspace? Confirmed records remain on-chain. Current draft inputs will be archived locally.')) return false
    localStorage.setItem(storageKey+'/archive/'+Date.now()+'-'+crypto.randomUUID(), JSON.stringify(draft))
  }
  return true
}
async function restoreProgram(id) {
  if (!archiveDraft()) return
  const program=await readProgram(id)
  const count=BigInt(program.roomCount)
  if (count>50n) throw new Error('This program has more than 50 rooms. Use the public ledger to inspect it; the setup editor supports restoring up to 50.')
  const rooms=[]
  for(let i=1;i<=Number(count);i+=5) {
    const batch=await Promise.all(Array.from({length:Math.min(5,Number(count)-i+1)},(_,j)=>readProgramRoomID(program.id,String(i+j)).then(readRoom).then(async room=>({...room,...await roomBalance(room.id)}))))
    for(const room of batch) rooms.push({id:room.id,name:room.name,team:room.team,manager:room.manager,treasury:room.treasury,allocation:amountInput(room.allocated),funded:room.funded,available:room.available,deposit:''})
  }
  change(()=>{draft={...blank(),programId:program.id,programName:program.name,owner:program.owner,template:program.template,rooms}})
  history.replaceState(null,'',location.pathname)
  say('Program restored from Onyx. Only its owner can sign new funding or room actions.')
}
$('restore-program').onsubmit=e=>{e.preventDefault();const id=e.currentTarget.elements.program.value;process(()=>restoreProgram(id))}
$('new-program').onclick=()=>process(async()=>{if(archiveDraft()){change(()=>{draft=blank()});history.replaceState(null,'',location.pathname);say('New program draft ready.')}})
async function process(fn) {
  if (busy || !ready) return
  busy = true
  render()
  try { await fn() } catch (error) { fail(error) } finally { busy = false; render() }
}

form.addEventListener('submit', event => event.preventDefault())
for (const name of ['programName', 'template', 'owner']) {
  form.elements[name].addEventListener('input', event => {edit(() => { draft[name] = event.target.value });$('new-program').hidden=!draft.programId&&!draft.programName&&!draft.rooms.length;if(name==='owner')updateOwnerAction(getWalletSnapshot())})
}
function addRooms(count) {
  if (!Number.isInteger(count) || count < 1 || draft.rooms.length + count > 50) {
    say('Choose a positive room count. This workspace can track up to 50 rooms.')
    return
  }
  edit(() => {
    for (let index = 0; index < count; index++) draft.rooms.push({ name: '', team: '', manager: '', allocation: '', deposit: '' })
  })
  say('')
  render()
}
$('add-count').onclick = () => addRooms($('room-count').valueAsNumber)
$('add-one').onclick = () => addRooms(1)
$('refresh').onclick = () => process(() => refresh())
$('program-action').onclick = () => review('CreateProgram')
$('cancel').onclick = () => $('review').close()
$('sign-cli').onclick = () => { try { assertSigningEnabled(); if(deployment.walletQA||deployment.acceptanceOwner)throw Error('Sign with Adena.'); stage(reviewed) } catch (error) { $('review').close(); fail(error) } }
$('connect').onclick = () => process(async () => {
  const account=await connectWallet()
  if(account.state!=='connected')throw Error(account.message)
  const owner=address(account.address)
  if(!draft.programId&&draft.owner!==owner){if(draft.owner&&!confirm('Replace the draft funder with the connected wallet?'))return;change(()=>{draft.owner=owner})}
  if(draft.owner!==owner)throw Error('The connected wallet differs from this program owner.')
  say('')
})
async function signReviewed(action) {
  if(deployment.walletQA&&(action.func!=='CreateProgramOnce'||!action.args[0].startsWith('Adena QA')||action.send))throw Error('Use a fresh program named Adena QA... for this test.')
  const current=load()
  if(JSON.stringify(current)!==JSON.stringify(draft))throw Error('Workspace changed in another tab. Reload this tab before signing.')
  const retry=Boolean(draft.pending)
  if(retry && (action.requestKey!==draft.pending.requestKey||JSON.stringify(action.args)!==JSON.stringify(draft.pending.args)||action.owner!==draft.pending.owner||action.func!==draft.pending.func||action.send!==draft.pending.send))throw Error('Saved request changed. Recover and review it again.')
  if(retry){
    say('Checking transaction status...',true)
    const existing=await recoverAction(action)
    if(existing)return applyConfirmed(existing,'')
    if(action.hash)throw Error('This request already has a transaction hash. Verify it instead of signing again.')
  }
  say('Preparing transaction...',retry)
  const response=await signOnyx(action,{beforeRequest:()=>{
    if(JSON.stringify(load())!==JSON.stringify(draft))throw Error('Workspace changed in another tab. Reload before signing.')
    if(retry)change(()=>{draft.pending.rejected=false;draft.pending.hash=''})
    else stage(action)
  },onStatus:message=>say(message,Boolean(draft.pending))})
  if(response?.data?.hash){
    const hash=txHash(response.data.hash)
    change(()=>{Object.assign(draft.pending,{hash,walletHash:true})})
    say('Verifying transaction on Onyx…',true)
    await verify(hash)
  }else if(isCanceled(response)){
    if(retry){
      say('Approval canceled. Your saved request is available to review again.',true)
    }else{
      change(()=>{draft.pending=null})
      say('Approval canceled.');say('',true)
    }
  }else say('Adena returned no transaction hash. Keep the saved request and check wallet activity before retrying.',true)
}
$('sign-wallet').onclick=()=>{
  const action=reviewed
  $('review').close()
  process(async()=>{
    if(!action)throw Error('Review the request before signing.')
    await withWalletLock(()=>signReviewed(action))
  })
}
$('pending-hash').addEventListener('change', () => {
  try {
    const value = $('pending-hash').value.trim()
    if(draft.pending.hash&&(!value||txHash(value)!==draft.pending.hash))throw Error('Verify the recorded transaction before changing its hash.')
    change(() => { draft.pending.hash = value ? txHash(value) : '' })
    $('clear-pending').disabled = busy || Boolean((draft.pending.requestKey||draft.pending.hash)&&!draft.pending.rejected)
    $('verify').disabled=busy||!draft.pending.hash
    $('retry-pending').disabled=busy||Boolean(draft.pending.hash&&!draft.pending.rejected)
    link($('pending-link'), draft.pending.hash && txURL(draft.pending.hash))
  } catch { /* Verification reports invalid hashes explicitly. */ }
})
$('verify').onclick = () => {
  const value = $('pending-hash').value
  process(async () => {
    const hash = txHash(value)
    if(draft.pending.hash&&draft.pending.hash!==hash)throw Error('Verify the recorded transaction first.')
    change(() => { draft.pending.hash = hash })
    await verify(hash)
  })
}
$('recover-pending').onclick=()=>process(async()=>{const result=await recoverAction(draft.pending);if(result)await applyConfirmed(result,'');else say('No confirmed transaction found. Check wallet activity before reviewing the saved request.',true)})
$('retry-pending').onclick=()=>process(async()=>{
  const action=draft.pending
  if(!action?.requestKey)throw Error('No saved request key.')
  assertSigningEnabled()
  if(action.hash&&!action.rejected)throw Error('Verify the existing transaction hash instead of retrying.')
  say('Checking saved request on Onyx...',true)
  const existing=await recoverAction(action)
  if(existing)return applyConfirmed(existing,'')
  say('Review the saved transaction before retrying.',true)
  showReview(structuredClone(action))
})
$('clear-pending').onclick = () => {
  if (busy || !draft.pending || ((draft.pending.requestKey||draft.pending.hash)&&!draft.pending.rejected)) return
  if (!confirm('Only clear after checking wallet activity and the public ledger. A transaction may have already been included. Do not blindly resubmit. Clear the local pending record?')) return
  edit(() => { draft.pending = null })
  say('Action cleared. Draft inputs are saved.')
  render()
}
$('copy-command').onclick = async () => {
  try {
    await navigator.clipboard.writeText(cliCommand(draft.pending))
    say('Command copied.', true)
  } catch { say('Select and copy the displayed command.', true) }
}
window.addEventListener('storage', event => {
  if (event.key === storageKey && !busy) { draft = load(); render() }
})
try {
  draft = load()
  save()
} catch {
  ready = false
  say('Browser storage is unavailable or unreadable. Enable site storage before using this workspace.')
}
window.addEventListener('grant-wallet-state',e=>{const a=e.detail;if(busy||draft.pending||!ready)return;if(a.state==='connected'&&!draft.programId&&!draft.owner){change(()=>{draft.owner=address(a.address)});render()}else updateOwnerAction(a);if(a.state==='connected'&&draft.owner&&draft.owner!==a.address)say(draft.programId?'Connected wallet is not the program owner.':'Switch wallets or select Use connected wallet.')})
render()
const params=new URLSearchParams(location.search)
if (ready && draft.pending?.hash) process(() => verify(draft.pending.hash))
else if (ready && draft.pending?.requestKey) $('recover-pending').click()
else if (ready && params.has('program') && params.get('program')!==draft.programId) process(()=>restoreProgram(params.get('program')))
else if (ready && params.has('new') && (draft.programId || draft.programName || draft.rooms.length)) $('new-program').click()
else if (ready && draft.rooms.some(room => room.id)) process(() => refresh())
