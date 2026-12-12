import {deployment} from './deployment.mjs'
import {getWalletSnapshot,refreshWallet,connectWallet,watchWallet} from './adena.mjs'
import {gnot} from './onyx-workspace.mjs'
export function mountWallet(header) {
  if(document.getElementById('wallet-strip'))return
  const panel=document.createElement('section');panel.id='wallet-strip';panel.className='wallet-strip';panel.setAttribute('aria-label','Wallet status')
  panel.innerHTML='<div class="wallet-strip-inner"><div class="wallet-identity"><span class="wallet-indicator" aria-hidden="true"></span><div><strong id="wallet-state">Checking wallet...</strong><p id="wallet-detail" role="status"></p><code id="wallet-address" hidden></code></div></div><div class="wallet-actions"><div class="wallet-balance" id="wallet-balance" hidden></div><button type="button" id="wallet-copy" hidden>Copy address</button><button type="button" id="wallet-connect">Connect Adena</button></div></div>'
  header.after(panel)
  const q=id=>document.getElementById(id)
  let working=false
  const network=deployment.chainId==='gnoland-1'?'Mainnet':deployment.chainId==='onyx-1'?'Onyx testnet':'Local network'
  function paint(state){
    panel.dataset.state=state.state
    q('wallet-state').textContent=({connected:'Wallet connected',locked:'Wallet locked',disconnected:'Wallet not connected',missing:'Waiting for Adena','wrong-network':'Wrong network',checking:'Connecting wallet...',connecting:'Connecting...',error:'Wallet unavailable'})[state.state]||'Wallet unavailable'
    q('wallet-detail').textContent=state.state==='connected'?network:state.state==='locked'?'Unlock Adena to continue.':state.state==='missing'?'Open Adena or enable its site access.':state.state==='wrong-network'?'Switch Adena to '+network+'.':state.state==='checking'?'':state.state==='connecting'?'Approve in Adena.':state.state==='disconnected'?(deployment.chainId==='gnoland-1'?'Connect to view your mainnet balance.':'Connect to create or manage records.'):state.message
    q('wallet-address').hidden=!state.address;q('wallet-address').textContent=state.address||'';q('wallet-address').title=state.address||''
    q('wallet-copy').hidden=!state.address
    q('wallet-balance').hidden=state.state!=='connected';q('wallet-balance').textContent=state.native===null||state.native===undefined?(state.balanceChecking?'Checking balance...':'Balance unavailable'):gnot(state.native)+(deployment.chainId==='onyx-1'?' test GNOT':' GNOT')+(state.balanceChecking?' (refreshing)':'')
    q('wallet-connect').textContent=state.state==='connected'?'Refresh wallet':state.state==='locked'||state.state==='wrong-network'||state.state==='checking'||state.state==='missing'?'Check wallet':'Connect Adena'
    q('wallet-connect').disabled=working||state.state==='connecting'
  }
  window.addEventListener('grant-wallet-state',e=>paint(e.detail))
  q('wallet-connect').onclick=async()=>{working=true;paint(getWalletSnapshot());try{const s=getWalletSnapshot();if(s.state==='connected'||s.state==='locked'||s.state==='wrong-network'||s.state==='checking'||s.state==='missing')await refreshWallet({force:true});else await connectWallet()}catch(e){q('wallet-detail').textContent=e.message}finally{working=false;const message=q('wallet-detail').textContent;paint(getWalletSnapshot());if(getWalletSnapshot().state!=='connected'&&message)q('wallet-detail').textContent=message}}
  q('wallet-copy').onclick=async()=>{const a=getWalletSnapshot().address;if(a){try{await navigator.clipboard.writeText(a);q('wallet-copy').textContent='Copied';setTimeout(()=>q('wallet-copy').textContent='Copy address',1600)}catch{q('wallet-detail').textContent='Select the address to copy it.'}}}
  paint(getWalletSnapshot());watchWallet()
}
