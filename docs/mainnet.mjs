import {rpcClient} from './rpc-health.mjs'
import {returnToTestnet} from './network.mjs'
const status=document.getElementById('mainnet-status')
const button=document.getElementById('mainnet-check')
document.getElementById('return-testnet').href=returnToTestnet()
async function check(){button.disabled=true;status.textContent='Checking…';try{await rpcClient.select(true);status.textContent='Network available'}catch{status.textContent='Network unavailable. Try again.'}finally{button.disabled=false}}
button.addEventListener('click',check)
void check()
