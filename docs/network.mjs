import {deployment} from './deployment.mjs'
export const isMainnet=deployment.chainId==='gnoland-1'
const allowed=['index.html','dashboard.html','setup.html','payments.html','governance.html']
const returnKey='grant-rooms/network-return'
export function returnToTestnet(){
 try{const saved=sessionStorage.getItem(returnKey);if(saved&&allowed.includes(saved.split('?')[0]))return './'+saved}catch{}
 return './dashboard.html'
}
export function mountNetworkSelector(header){
 const label=document.createElement('label');label.className='network-indicator'
 const select=document.createElement('select');select.id='network-select';select.setAttribute('aria-label','Select blockchain network')
 const local=!['gnoland-1','onyx-1'].includes(deployment.chainId)
 if(local){select.add(new Option('Local network','local'));select.disabled=true}
 else{select.add(new Option('Onyx testnet','onyx'));select.add(new Option('Mainnet','mainnet'))}
 select.value=local?'local':isMainnet?'mainnet':'onyx'
 select.addEventListener('change',()=>{
   const next=select.value
   if(next==='mainnet'&&!isMainnet){
     const current=location.pathname.split('/').at(-1)||'index.html'
     if(allowed.includes(current)){try{sessionStorage.setItem(returnKey,current+location.search)}catch{}}
     location.assign('./mainnet.html')
   }else if(next==='onyx'&&isMainnet)location.assign(returnToTestnet())
 })
 label.append(select);header.append(label)
}
