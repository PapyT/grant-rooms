import {deployment} from './deployment.mjs'
import {rpcClient} from './rpc-health.mjs'
import {mountWallet} from './wallet-ui.mjs'
const key = 'grant-rooms/theme'
const media = matchMedia('(prefers-color-scheme: dark)')
let preference = 'system'
try { const value = localStorage.getItem(key); if (['system', 'light', 'dark'].includes(value)) preference = value } catch {}
function apply() {
  const active = preference === 'system' ? (media.matches ? 'dark' : 'light') : preference
  document.documentElement.dataset.theme = active
  document.documentElement.style.colorScheme = active
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', active === 'dark' ? '#111121' : '#f7f7fc')
  const field = document.getElementById('theme-select')
  if (field) field.value = preference
}
apply()
media.addEventListener('change', apply)
window.addEventListener('storage', event => {
  if (event.key === key) { preference = ['system','light','dark'].includes(event.newValue) ? event.newValue : 'system'; apply() }
})
function mount() {
  const header = document.querySelector('.masthead-inner, .nav-inner')
  if (!header) return
  const environment=document.createElement('span');environment.className='network-indicator';environment.textContent=deployment.chainId==='onyx-1'?'Onyx testnet':'Local network';environment.title=deployment.chainId==='onyx-1'?'Transactions use test GNOT, which has no monetary value.':'Local blockchain network';header.append(environment)
  if(deployment.signingEnabled===false||deployment.walletQA||deployment.acceptanceOwner){const limitation=document.createElement('p');limitation.className='network-access-note';limitation.textContent=deployment.signingEnabled===false?'Read-only access on this network.':deployment.walletQA?'Only program creation is available on this deployment.':'Transaction access is limited to authorized acceptance programs.';(header.closest('header')||header).after(limitation)}
  if(header.closest('.masthead'))mountWallet(header.closest('header')||header)
  const label = document.createElement('label')
  label.className = 'theme-control'
  const span = document.createElement('span')
  span.textContent = 'Theme'
  const select = document.createElement('select')
  select.id = 'theme-select'
  select.setAttribute('aria-label', 'Color theme')
  for (const [value, text] of [['system','System'],['light','Light'],['dark','Dark']]) {
    const option = document.createElement('option'); option.value = value; option.textContent = text; select.append(option)
  }
  select.addEventListener('change', () => {
    preference = select.value
    try { localStorage.setItem(key, preference) } catch {}
    apply()
  })
  label.append(span, select); apply()
  const network=document.createElement('button')
  network.type='button'; network.className='rpc-health-control'
  network.textContent='Check network'
  network.title='Check whether the network is ready for transactions'
  const status=document.createElement('span')
  status.className='rpc-health-status';status.setAttribute('role','status')
  network.onclick=async()=>{
    network.disabled=true; status.textContent='Checking...'
    try{await rpcClient.select(true);status.textContent='Network available';status.dataset.state='ready'}
    catch{status.textContent='Network unavailable. Try again.';status.dataset.state='error'}
    finally{network.disabled=false}
  }
  const health=document.createElement('details')
  health.className='settings-menu';const summary=document.createElement('summary');summary.textContent='Settings';const panel=document.createElement('div');panel.className='settings-panel';const heading=document.createElement('strong');heading.textContent='Preferences';const diagnostics=document.createElement('p');diagnostics.id='wallet-diagnostics';diagnostics.textContent='Wallet response: not measured';diagnostics.className='context-help';panel.append(heading,label,network,status,diagnostics);health.append(summary,panel);header.append(health);apply();window.addEventListener('grant-wallet-state',e=>{const ms=e.detail.accountLatencyMs;diagnostics.textContent=Number.isFinite(ms)?'Wallet response: '+(ms/1000).toFixed(2)+' s':'Wallet response: not measured'})
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount)
else mount()
