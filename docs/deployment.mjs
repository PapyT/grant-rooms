// Public Onyx testnet configuration. Contract authorization remains authoritative.
export const onyxDeployment=Object.freeze({
  "version": "onyx-v2",
  "chainId": "onyx-1",
  "rpc": "https://gno.rpc.testnet.cumulo.me",
  "rpcFallbacks": [
    "https://rpc.onyx.testnets.gno.land:443",
    "https://rpc.latest.testnets.gno.land:443"
  ],
  "minimumHeight": "1780438",
  "requireLivePackages": true,
  "realm": "gno.land/r/g1zdu6egnzcx2dcqazmhu24ktycj73yh23fsgjx7/grantrooms",
  "vendor": "gno.land/r/g1zdu6egnzcx2dcqazmhu24ktycj73yh23fsgjx7/grantvendor",
  "ledgerWeb": "https://onyx.testnets.gno.land/r/g1zdu6egnzcx2dcqazmhu24ktycj73yh23fsgjx7/grantviews",
  "sourceCommit": "ad7d2876b966b6f2396f43addc839ac5abd70971",
  "ledgerSourceCommit": "ad7d2876b966b6f2396f43addc839ac5abd70971",
  "lifecycle": true,
  "indexedDiscovery": true,
  "requestKeys": true,
  "batches": true,
  "signingEnabled": true,
  "walletQA": false,
  "walletOnly": true
})

// Mainnet is deliberately separate: no contract addresses and no signing.
export const mainnetDeployment=Object.freeze({version:'gnoland-mainnet',chainId:'gnoland-1',rpc:'https://rpc.gno.land:443',rpcFallbacks:[],minimumHeight:'1',requireLivePackages:false,realm:'',vendor:'',ledgerWeb:'',lifecycle:false,indexedDiscovery:false,requestKeys:false,batches:false,signingEnabled:false,walletOnly:true})
export const deployment=typeof location!=='undefined'&&location.pathname.split('/').at(-1)==='mainnet.html'?mainnetDeployment:onyxDeployment
