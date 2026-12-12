import {assertAcceptanceScope} from './acceptance.mjs'
import {deployment} from './deployment.mjs'
import {freshWalletAccount,buildContractRequest,requestContract} from './adena.mjs'
import {rpcClient} from './rpc-health.mjs'
export const {chainId,rpc,realm,ledgerWeb} = deployment
const maxInt = 9223372036854775807n
const bech32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'
const text = new TextDecoder('utf-8', { fatal: true })
const bytes = value => Uint8Array.from(atob(value), char => char.charCodeAt(0))

export function address(value) {
  if (!/^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/.test(value)) {
    throw new Error('Enter a valid Gno address beginning with g1.')
  }
  let checksum = 1
  const generator = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
  const payload = [...value.slice(2)].map(char => bech32.indexOf(char))
  for (const part of [3, 0, 7, ...payload]) {
    const top = checksum >>> 25
    checksum = ((checksum & 0x1ffffff) << 5) ^ part
    generator.forEach((item, index) => { if ((top >>> index) & 1) checksum ^= item })
  }
  if (checksum !== 1 || payload.slice(0, -6).every(part => part === 0)) {
    throw new Error('Enter a valid Gno address with a matching checksum.')
  }
  return value
}

export function label(input, name) {
  const value = input.trim()
  if (!value || new TextEncoder().encode(value).length > 80 || /[\p{Cc}]/u.test(value)) {
    throw new Error(name + ' must contain 1–80 UTF-8 bytes and no control characters.')
  }
  return value
}

export function micro(input) {
  const match = /^(\d{1,13})(?:\.(\d{1,6}))?$/.exec(input.trim())
  if (!match) throw new Error('Enter a test GNOT amount with up to six decimal places.')
  const amount = BigInt(match[1]) * 1000000n + BigInt((match[2] || '').padEnd(6, '0'))
  if (amount < 1n || amount > maxInt) throw new Error('Enter a positive amount within the supported range.')
  return amount.toString()
}

export function gnot(value) {
  const amount = BigInt(value)
  const fraction = (amount % 1000000n).toString().padStart(6, '0').replace(/0+$/, '')
  return (amount / 1000000n).toLocaleString('en-US') + (fraction ? '.' + fraction : '')
}

export function txHash(input) {
  const value = String(input || '').trim()
  const hex = value.replace(/^0x/i, '')
  if (/^[0-9a-f]{64}$/i.test(hex)) {
    return btoa(String.fromCharCode(...hex.match(/../g).map(pair => Number.parseInt(pair, 16))))
  }
  if (/^[A-Za-z0-9+/]{43}=$/.test(value) && bytes(value).length === 32) return value
  throw new Error('Enter the transaction hash from your wallet or gnokey.')
}

function wire(data) {
  const fields = new Map()
  let position = 0
  function varint() {
    let value = 0
    for (let shift = 0; shift < 49 && position < data.length; shift += 7) {
      const octet = data[position++]
      value += (octet & 127) * 2 ** shift
      if (octet < 128 && Number.isSafeInteger(value)) return value
    }
    throw new Error('The transaction encoding is invalid.')
  }
  while (position < data.length) {
    const tag = varint()
    const field = Math.floor(tag / 8)
    if (tag % 8 === 0) {
      varint()
      continue
    }
    if (tag % 8 !== 2) throw new Error('The transaction uses an unsupported encoding.')
    const size = varint()
    if (size > data.length - position) throw new Error('The transaction encoding is incomplete.')
    if (!fields.has(field)) fields.set(field, [])
    fields.get(field).push(data.subarray(position, position + size))
    position += size
  }
  return fields
}

export function messageCall(transaction) {
  const messages = wire(bytes(transaction)).get(1) || []
  if (messages.length !== 1) throw new Error('Expected a transaction containing just this workspace action.')
  const envelope = wire(messages[0])
  if (text.decode(envelope.get(1)?.[0]) !== '/vm.m_call') throw new Error('Expected a realm call.')
  const call = wire(envelope.get(2)?.[0] || [])
  const read = field => text.decode(call.get(field)?.[0] || new Uint8Array())
  return {
    owner: read(1), send: read(2), pkg: read(4), func: read(5),
    args: (call.get(6) || []).map(value => text.decode(value)),
  }
}

export function matchedReceipt(result, action) {
  const call = messageCall(result.tx)
  if (call.owner !== action.owner || call.send !== action.send || call.pkg !== (action.pkg || realm) ||
      call.func !== action.func || JSON.stringify(call.args) !== JSON.stringify(action.args)) {
    throw new Error('This transaction does not match the reviewed payer, realm, function, or arguments.')
  }
  const receipt = result.tx_result?.ResponseBase
  if (!receipt || !/^[1-9]\d*$/.test(result.height)) throw new Error('Onyx has not confirmed this action yet.')
  if (receipt.Error !== null) return { failed: true }
  if (['PayInvoice','VoidInvoice','FreezeRoom','UnfreezeRoom','ProposeManager','CancelManagerProposal','AcceptManager','ProposeProgramOwner','CancelProgramOwnerProposal','AcceptProgramOwner','SetApprovalThreshold','ApproveInvoice','RevokeInvoiceApproval','RequestRoomClose','ApproveRoomClose','CancelRoomClose','CloseRoom','SweepClosedRoom'].includes(action.func)) return { failed: false }
  const output = text.decode(bytes(receipt.Data || ''))
  const match = /^\((\d+) int64\)/.exec(output)
  if (!match) throw new Error('The confirmed transaction did not return the expected record or balance.')
  const treasury = /\("(g1[0-9a-z]{38})" \.uverse\.address\)/.exec(output)?.[1]
  if (['AddRoom','AddRoomOnce'].includes(action.func)) address(treasury || '')
  return { id: match[1], treasury }
}

export function txURL(hash) {
  return rpc + '/tx?' + new URLSearchParams({ hash: JSON.stringify(hash) })
}

export async function query(url) { return rpcClient.query(url) }

export async function verifyAction(hash, action, attempts=4) {
  let last
  for(let i=0;i<attempts;i++){
    let result
    try { result=await query(txURL(hash)) } catch(error) {
      last=error
      if(i+1<attempts)await new Promise(resolve=>setTimeout(resolve,Math.min(1000*2**i,4000)))
      continue
    }
    if(result.hash!==hash)throw new Error('Onyx returned a different transaction hash.')
    return matchedReceipt(result,action)
  }
  throw new Error('Confirmation not available yet. Keep the hash and retry verification; do not submit again.',{cause:last})
}

export function recordId(input) {
  const id = String(input).trim()
  if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > maxInt) throw new Error('Enter a positive Onyx record ID.')
  return id
}

export async function readStruct(pkg, method, id, type, fields) {
  return readStructArgs(pkg,method,[recordId(id)],type,fields)
}

export async function readStructArgs(pkg,method,args,type,fields) {
  const expression = pkg + '.' + method + '(' + args.join(',') + ')'
  const source = rpc + '/abci_query?' + new URLSearchParams({
    path: '"vm/qeval_json"', data: JSON.stringify(btoa(expression)),
  })
  const response = (await query(source)).response.ResponseBase
  if (response.Error !== null) throw new Error('Onyx could not read this record. Check its ID and try again.')
  const value = JSON.parse(text.decode(bytes(response.Data))).results?.[0]
  if (value?.T?.ID !== pkg + '.' + type || !Array.isArray(value?.V?.Fields) || value.V.Fields.length !== fields.length) {
    throw new Error('Onyx returned an unexpected ' + type + ' record.')
  }
  return Object.fromEntries(fields.map(([name, kind], index) => {
    const field = value.V.Fields[index]
    if (kind === 'text') return [name, field.V?.value || '']
    if (!field.N) return [name, '0']
    return [name, new DataView(bytes(field.N).buffer).getBigInt64(0, true).toString()]
  }))
}

export function roomBalance(id) {
  const fields = ['allocated', 'funded', 'spent', 'native', 'available', 'untracked', 'shortfall']
  return readStruct(realm, 'ReadRoomBalance', id, 'RoomBalance', fields.map(name => [name, 'number']))
}

export async function walletAccount() {
  return address(await freshWalletAccount())
}

export function assertSigningEnabled() {
  if(deployment.signingEnabled===false)throw Error('This V2 preview is read-only. Signing is disabled until the public acceptance gates pass.')
}
export async function prepareSigning() {
  assertSigningEnabled()
  return rpcClient.select(true)
}
// Treat persisted reviewed actions as untrusted input. Never hand arbitrary realm
// calls, attached coins, or modified request keys to the wallet.
export function validateWalletIntent(action,config=deployment){
  if(!action||!Array.isArray(action.args)||!action.args.every(x=>typeof x==='string'))throw Error('Invalid transaction terms.')
  address(action.owner)
  const pkg=action.pkg||config.realm
  const f=action.func
  const base=f?.replace(/Once$/,'')
  const keyed=['CreateProgram','AddRoom','FundRoom','IssueInvoice'].includes(base)
  const batch=['AddRoomsBatch','FundRoomsBatch'].includes(f)
  const counts={CreateProgram:2,AddRoom:5,FundRoom:1,IssueInvoice:3,AddRoomsBatch:2,FundRoomsBatch:1,PayInvoice:2,VoidInvoice:1,FreezeRoom:1,UnfreezeRoom:1,ProposeManager:2,CancelManagerProposal:1,AcceptManager:1,SetApprovalThreshold:2,ApproveInvoice:2,RevokeInvoiceApproval:2,RequestRoomClose:1,ApproveRoomClose:1,CancelRoomClose:1,CloseRoom:1,SweepClosedRoom:1,ProposeProgramOwner:2,CancelProgramOwnerProposal:1,AcceptProgramOwner:1}
  if(!Object.hasOwn(counts,base)||f!==base&&(!keyed||f!==base+'Once'))throw Error('Unsupported transaction.')
  if(pkg!==(['IssueInvoice','VoidInvoice'].includes(base)?config.vendor:config.realm))throw Error('Unexpected transaction destination.')
  const needsKey=batch||keyed&&Boolean(config.requestKeys)
  if(keyed&&(f.endsWith('Once')!==needsKey))throw Error('This transaction uses an incompatible request version.')
  if(!keyed&&!batch&&f!=='PayInvoice'&&!config.lifecycle)throw Error('This operation is unavailable on the connected network.')
  if(batch&&!config.batches)throw Error('Batch transactions are unavailable.')
  const args=action.args
  if(args.length!==counts[base]+Number(needsKey))throw Error('Invalid transaction arguments.')
  if(needsKey&&(!/^[A-Za-z0-9_-]{16,64}$/.test(action.requestKey||'')||args.at(-1)!==action.requestKey||action.kind!==base))throw Error('The saved request key does not match the transaction.')
  const integer=(v,zero=false)=>{if(zero&&v==='0')return 0n;recordId(v);return BigInt(v)}
  const name=v=>{if(label(v,'Name')!==v)throw Error('Invalid transaction label.')}
  const funding=['FundRoom','FundRoomsBatch'].includes(base)
  if(typeof action.send!=='string'||(!funding&&action.send!==''))throw Error('Unexpected attached funds.')
  if(funding){if(!/^[1-9]\d*ugnot$/.test(action.send))throw Error('Invalid funding amount.');integer(action.send.slice(0,-5))}
  if(action.maxDeposit!==undefined&&(!/^[1-9]\d*ugnot$/.test(action.maxDeposit)||BigInt(action.maxDeposit.slice(0,-5))>5000000n))throw Error('Storage deposit exceeds the supported limit.')
  if(base==='CreateProgram'){
    name(args[0]);if(!['ecosystem','foundation','campus','custom'].includes(args[1]))throw Error('Invalid program type.')
  }else if(base==='AddRoom'){
    recordId(args[0]);name(args[1]);name(args[2]);address(args[3]);integer(args[4])
  }else if(base==='IssueInvoice'){
    address(args[0]);integer(args[1]);name(args[2])
  }else if(base==='AddRoomsBatch'){
    recordId(args[0]);const rows=args[1].split('\n');if(rows.length<1||rows.length>3)throw Error('Invalid room batch.')
    for(const row of rows){const a=row.split('|');if(a.length!==4)throw Error('Invalid room batch.');name(a[0]);name(a[1]);address(a[2]);integer(a[3])}
  }else if(base==='FundRoomsBatch'){
    const rows=args[0].split(','),seen=new Set();let total=0n
    if(rows.length<1||rows.length>3)throw Error('Invalid funding batch.')
    for(const row of rows){const a=row.split(':');if(a.length!==2||seen.has(a[0]))throw Error('Invalid funding batch.');recordId(a[0]);seen.add(a[0]);total+=integer(a[1])}
    if(total.toString()+'ugnot'!==action.send)throw Error('Attached funds do not match the batch.')
  }else{
    recordId(args[0])
    if(['PayInvoice','ApproveInvoice','RevokeInvoiceApproval'].includes(base))recordId(args[1])
    if(['ProposeManager','ProposeProgramOwner'].includes(base))address(args[1])
    if(base==='SetApprovalThreshold')integer(args[1],true)
  }
  return action
}

export async function signOnyx(action,{onStatus=()=>{},beforeRequest=()=>{}}={}) {
  assertSigningEnabled()
  validateWalletIntent(action)
  if(deployment.walletQA && ((action.pkg||realm)!==realm || action.func!=='CreateProgramOnce' || action.send || !action.args[0].startsWith('Adena QA')))throw Error('Wallet QA permits only a new program named Adena QA... with no attached funds.')
  onStatus('Checking network and wallet…')
  const scope=deployment.acceptanceOwner?import('./discovery.mjs').then(({readProgram,readRoom,readInvoice})=>assertAcceptanceScope(action,deployment,{readProgram,readRoom,readInvoice})):Promise.resolve()
  const [verifiedRPC]=await Promise.all([rpcClient.select(true),scope])
  const activeAccount=await walletAccount()
  if(activeAccount!==action.owner)throw Error('Connected account changed; reopen the review.')
  if(typeof window.adena?.DoContract!=='function')throw Error('Adena signing API unavailable.')
  const request=buildContractRequest(action,realm,chainId,verifiedRPC)
  beforeRequest()
  return requestContract(request,{onStatus})
}

export function cliCommand(action) {
  if(deployment.signingEnabled===false)return 'Read-only preview: signing is disabled.'
  if(deployment.walletQA)return 'Wallet QA: use the Adena extension only.'
  if(deployment.acceptanceOwner)return 'Sign with Adena.'
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
  const args = action.args.map(value => ' -args ' + quote(value)).join('')
  const send = action.send ? ' -send ' + quote(action.send) : ''
  return 'gnokey maketx call -chainid ' + chainId + ' -remote ' + rpc +
    ' -pkgpath ' + (action.pkg || realm) + ' -func ' + action.func + args + send +
    ' -gas-wanted ' + (action.gasWanted||'16000000') + ' -gas-fee ' + (action.gasFee||'100000ugnot') + ' -max-deposit ' + (action.maxDeposit||'1000000ugnot') + ' -simulate test ' + quote(action.owner)
}
