import {address, readStruct, recordId, realm, query, rpc, gnot} from './onyx-workspace.mjs'
import {readRoom, readInvoice, vendor} from './onyx-payments.mjs'
const num = name => [name, 'number']
const str = name => [name, 'text']
export async function readRoomLifecycle(id) {
  const args=[recordId(id)], method='ReadRoomLifecycle'
  const fields=[['frozen','Frozen'],['closed','Closed'],['closeHeight','CloseHeight'],['closeApproved','CloseApproved'],['returned','Returned'],['approvalThreshold','ApprovalThreshold']]
  const entries=await Promise.all(fields.map(async ([key,field])=>[key,await readInt(realm,method,args,'.'+field)]))
  const pendingManager=await readText(realm,method,args,'.PendingManager')
  const result={...Object.fromEntries(entries),pendingManager}
  for(const key of ['frozen','closed','closeApproved'])if(!['0','1'].includes(result[key]))throw Error('Invalid room lifecycle response.')
  return result
}
export function readPendingProgramOwner(id){return readText(realm,'ReadPendingProgramOwner',[recordId(id)])}
export function readProgram(id) {
  return readStruct(realm, 'ReadProgram', id, 'Program', [num('id'),str('owner'),str('name'),str('template'),num('roomCount')])
}
export async function readScalar(pkg,method,args,suffix='') {
  const expression = pkg + '.' + method + '(' + args.join(',') + ')' + suffix
  const url = rpc + '/abci_query?' + new URLSearchParams({path:'"vm/qeval_json"',data:JSON.stringify(btoa(expression))})
  const response = (await query(url)).response.ResponseBase
  if (response.Error !== null) throw new Error('This record could not be retrieved. Check the ID or try again.')
  const decoded = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(response.Data), x=>x.charCodeAt(0))))
  const value = decoded.results?.[0]
  if (!value) throw new Error('The network returned an incomplete record. Try again.')
  return value
}
export async function readInt(pkg,method,args,suffix='') {
  const value=await readScalar(pkg,method,args,suffix)
  if(!value.N)return '0'
  const data = Uint8Array.from(atob(value.N), x=>x.charCodeAt(0))
  if (data.length !== 8) throw new Error('The network returned an invalid record. Try again.')
  return new DataView(data.buffer).getBigInt64(0,true).toString()
}

export async function readText(pkg,method,args,suffix='') {
 const value=await readScalar(pkg,method,args,suffix)
 const decoded=value.V?.value ?? (typeof value.V==='string'?value.V:undefined)
 if(typeof decoded==='string')return decoded
 if(value.V==null||Object.keys(value.V).length===0)return ''
 throw Error('The network returned an invalid record. Try again.')
}
export async function readProgramRoomID(programID, position) {
 return recordId(await readInt(realm,'ProgramRoomID',[recordId(programID),recordId(position)]))
}
export async function indexedRange(role, owner, start, count) {
 if(!Number.isInteger(count)||count<1||count>50)throw Error('Lookup range must be 1–50 records.')
 const who=JSON.stringify(address(owner))
 const config=role==='funder'?[realm,'OwnerProgramCount','OwnerProgramID',readProgram]:
 role==='manager'?[realm,'ManagerRoomCount','ManagerRoomID',readRoom]:
 role==='vendor'?[vendor,'IssuerInvoiceCount','IssuerInvoiceID',readInvoice]:
 role==='room'?[vendor,'RoomInvoiceCount','RoomInvoiceID',readInvoice]:null
 if(!config)throw new Error('This role does not use an address index.')
 const [pkg,countMethod,idMethod,reader]=config
 const total=BigInt(await readInt(pkg,countMethod,[who]))
 const first=BigInt(recordId(start))
 const records=[],unavailable=[]
 const limit=first+BigInt(count)-1n>total?total:first+BigInt(count)-1n
 for(let i=first;i<=limit;i+=5n){
  const ids=[]
  for(let j=i;j<=limit&&j<i+5n;j++)ids.push(j.toString())
  const results=await Promise.allSettled(ids.map(position=>readInt(pkg,idMethod,[who,position]).then(reader)))
  results.forEach((item,index)=>{if(item.status==='fulfilled')records.push(item.value);else unavailable.push(ids[index])})
 }
 return {records:[...new Map(records.map(r=>[r.id,r])).values()],unavailable,first:first.toString(),last:(limit<first?first-1n:limit).toString(),total:total.toString(),indexed:true}
}

// Bounded lookup against deployed V1, which has no role-specific index. Never
// interpret a failed read as proof that there are no other records.
export async function scanRange(read, start, count=20) {
  const first=BigInt(recordId(start))
  if (!Number.isInteger(count)||count<1||count>50) throw new Error('Lookup range must be 1–50 records.')
  const results=[], unavailable=[]
  for(let offset=0;offset<count;offset+=5) {
    const ids=Array.from({length:Math.min(5,count-offset)},(_,i)=>(first+BigInt(offset+i)).toString()).filter(id=>BigInt(id)<=9223372036854775807n)
    const batch=await Promise.allSettled(ids.map(id=>read(id)))
    batch.forEach((item,i)=>{ if(item.status==='fulfilled') results.push(item.value); else unavailable.push(ids[i]) })
  }
  return {records:results, unavailable, first:first.toString(), last:(first+BigInt(count-1)>9223372036854775807n?9223372036854775807n:first+BigInt(count-1)).toString()}
}
export {readRoom, readInvoice}
export function totals(rooms) {
  const fields=['allocated','funded','spent','available']
  return Object.fromEntries(fields.map(field=>[field, rooms.reduce((sum,r)=>sum+BigInt(r[field]??0),0n).toString()]))
}
export function amountInput(micro) { return gnot(micro).replaceAll(',','') }
export function csvCell(value) {
  const s=String(value??'')
  return '"' + (/^[\s]*[=+\-@\t\r]/u.test(s) ? "'"+s : s).replaceAll('"','""') + '"'
}
