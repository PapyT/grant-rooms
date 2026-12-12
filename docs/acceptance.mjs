// The acceptance candidate deliberately protects the existing public case study.
// This client-side boundary is not a substitute for realm authorization.
export async function assertAcceptanceScope(action,config,{readProgram,readRoom,readInvoice}){
  if(!config.acceptanceOwner)return
  const fail=()=>{throw Error('This release candidate accepts transactions only for its designated acceptance programs.')}
  const pkg=action.pkg||config.realm,func=action.func,args=action.args
  if(pkg!==config.realm&&pkg!==config.vendor)fail()
  if(func==='CreateProgramOnce'&&pkg===config.realm){
    if(action.owner!==config.acceptanceOwner||action.send)fail()
    return
  }
  async function program(id){
    const p=await readProgram(id)
    if(p.id==='1'||(p.owner!==config.acceptanceOwner&&!config.acceptancePrograms?.includes(p.id)))fail()
    return p
  }
  async function room(id){
    const r=await readRoom(id);await program(r.programId);return r
  }
  if(pkg===config.vendor){
    if(!['IssueInvoiceOnce','VoidInvoice'].includes(func)||action.send)fail()
    const r=await room(action.roomId)
    const treasury=func==='IssueInvoiceOnce'?args[0]:(await readInvoice(args[0])).room
    if(r.treasury!==treasury)fail()
    return
  }
  if(['AddRoomOnce','AddRoomsBatch','ProposeProgramOwner','CancelProgramOwnerProposal','AcceptProgramOwner'].includes(func)){
    if(action.send)fail()
    await program(args[0]);return
  }
  if(func==='FundRoomsBatch'){
    await Promise.all(args[0].split(',').map(entry=>room(entry.split(':')[0])))
    return
  }
  if(['FundRoomOnce','PayInvoice','FreezeRoom','UnfreezeRoom','ProposeManager','CancelManagerProposal','AcceptManager','SetApprovalThreshold','ApproveInvoice','RevokeInvoiceApproval','RequestRoomClose','ApproveRoomClose','CancelRoomClose','CloseRoom','SweepClosedRoom'].includes(func)){
    if(func!=='FundRoomOnce'&&action.send)fail()
    await room(args[0]);return
  }
  fail()
}

export async function withWalletLock(work,locks=globalThis.navigator?.locks){
  if(!locks?.request)throw Error('Use a browser that supports secure transaction coordination, such as current Chrome or Brave.')
  return locks.request('grant-rooms/onyx-wallet-signing',{ifAvailable:true},async lock=>{
    if(!lock)throw Error('Another Grant Rooms tab is handling a transaction. Check your wallet before continuing.')
    return work()
  })
}
