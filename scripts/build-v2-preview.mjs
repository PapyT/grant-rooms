
import {cp,mkdir,writeFile,readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
const root=fileURLToPath(new URL('../',import.meta.url))
const out=path.join(root,'.tools','v2-preview','docs')
await mkdir(out,{recursive:true})
await cp(path.join(root,'docs'),out,{recursive:true,force:true})
const namespace='g1zdu6egnzcx2dcqazmhu24ktycj73yh23fsgjx7'
const config={
 version:'onyx-v2-preview',chainId:'onyx-1',
 rpc:'https://gno.rpc.testnet.cumulo.me',
 rpcFallbacks:['https://rpc.onyx.testnets.gno.land:443','https://rpc.latest.testnets.gno.land:443'],
 minimumHeight:'1780438',requireLivePackages:true,
 realm:'gno.land/r/'+namespace+'/grantrooms',
 vendor:'gno.land/r/'+namespace+'/grantvendor',
 ledgerWeb:'https://onyx.testnets.gno.land/r/'+namespace+'/grantviews',
 sourceCommit:'ad7d2876b966b6f2396f43addc839ac5abd70971',
 ledgerSourceCommit:'ad7d2876b966b6f2396f43addc839ac5abd70971',
 lifecycle:true,indexedDiscovery:true,requestKeys:true,batches:true,signingEnabled:false,
}
await writeFile(path.join(out,'deployment.mjs'),'// Generated read-only preview; not a production manifest.\nexport const deployment=Object.freeze('+JSON.stringify(config,null,2)+')\n')
const htmlPath=path.join(out,'index.html')
const html=(await readFile(htmlPath,'utf8'))
 .replaceAll('g1cjsgyp3wek577hftrt7fnn82srq0rehqhahvjc',namespace)
 .replaceAll('OAU Campus Grants','Campus Innovation Grants')
 .replaceAll('Blue Grant','Blue Team')
 .replaceAll('Red Grant','Red Team')
 .replaceAll('Explore a live payment','Explore a recorded payment')
 .replaceAll('AV-104','AV-104-V2')
 .replaceAll('1,706,862','1,765,951')
 .replace('Balances after invoice AV-104-V2, in test GNOT','Historical verified balances after AV-104-V2, in test GNOT')
await writeFile(htmlPath,html)
console.log('Read-only V2 preview built at '+out)
