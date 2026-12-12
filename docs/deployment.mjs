// Testnet release candidate. Remove acceptance scope only after full wallet verification.
export const deployment=Object.freeze({
  "version": "onyx-v2-release-candidate",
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
  "acceptanceOwner": "g13c6w4ssnu7ja3jemkxq05ct7qfc96gfuqqfn9a",
  "acceptancePrograms": ["2"]
})
