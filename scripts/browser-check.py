"""Read-only Chrome workflow checks. Requires requests and websocket-client."""
import base64, json, os, pathlib, socket, subprocess, sys, tempfile, time
import requests, websocket
root=pathlib.Path(__file__).resolve().parents[1]
def port():
    with socket.socket() as s:
        s.bind(('127.0.0.1',0));return s.getsockname()[1]
http,debug=port(),port()
server=subprocess.Popen([sys.executable,'-m','http.server',str(http),'--bind','127.0.0.1','--directory',os.getenv('GRANT_DOCS_ROOT',str(root/'docs'))],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
for _ in range(50):
    try:
        if requests.get(f'http://127.0.0.1:{http}/index.html',timeout=1).ok:break
    except requests.RequestException:pass
    time.sleep(.1)
else:raise RuntimeError('HTTP server did not start')
browser=None
with tempfile.TemporaryDirectory(prefix='grant-browser-') as profile:
    try:
        browser=subprocess.Popen([os.getenv('CHROME','google-chrome'),'--headless=new','--disable-gpu','--disable-extensions','--no-first-run','--no-default-browser-check','--remote-debugging-port='+str(debug),'--remote-allow-origins=*','--user-data-dir='+profile,'about:blank'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        for _ in range(80):
            try:
                pages=[page for page in requests.get(f'http://127.0.0.1:{debug}/json/list',timeout=1).json() if page.get('type')=='page']
                if pages:break
            except requests.RequestException:pass
            time.sleep(.15)
        else:raise RuntimeError('Chrome did not start')
        ws=websocket.create_connection(pages[0]['webSocketDebuggerUrl'],timeout=20)
        sequence=0; errors=[]
        def call(method,params=None):
            global sequence
            sequence+=1;mid=sequence
            ws.send(json.dumps({'id':mid,'method':method,'params':params or {}}))
            while True:
                item=json.loads(ws.recv())
                if item.get('method')=='Runtime.exceptionThrown':
                    errors.append(item['params']['exceptionDetails'].get('text','exception'))
                if item.get('id')==mid:
                    if 'error' in item:raise RuntimeError(item['error'])
                    return item.get('result',{})
        def evaljs(expr):
            response=call('Runtime.evaluate',{'expression':expr,'returnByValue':True,'awaitPromise':True})
            if 'exceptionDetails' in response:raise RuntimeError(response['exceptionDetails'])
            return response.get('result',{}).get('value')
        def until(expr,timeout=15):
            end=time.monotonic()+timeout
            while time.monotonic()<end:
                if evaljs(expr):return
                time.sleep(.15)
            raise AssertionError(f'Timed out: {expr}; page={evaljs("[location.href,document.title,document.body?.innerText.slice(0,1400)]")}; errors={errors}')
        def load(path):
            call('Page.navigate',{'url':f'http://127.0.0.1:{http}/{path}'})
            until("document.readyState==='complete' && !!document.querySelector('#theme-select')")
        call('Runtime.enable');call('Page.enable')
        screenshot_dir=os.getenv('GRANT_SCREENSHOTS')
        for width in ([] if '--skip-layout' in sys.argv else [320,375,768,1440]):
            call('Emulation.setDeviceMetricsOverride',{'width':width,'height':900,'deviceScaleFactor':1,'mobile':width<600})
            for path in ['index.html','dashboard.html','setup.html','payments.html','governance.html']:
                load(path)
                for theme in ['dark','light']:
                    evaljs("document.querySelector('#theme-select').value='"+theme+"';document.querySelector('#theme-select').dispatchEvent(new Event('change'))")
                    until("document.documentElement.dataset.theme==='"+theme+"'")
                    size=evaljs("({page:document.documentElement.scrollWidth,viewport:innerWidth,theme:document.documentElement.dataset.theme})")
                    assert size['page']<=size['viewport']+2,(path,width,theme,size)
                    if screenshot_dir and width in [375,1440]:
                        out=pathlib.Path(screenshot_dir);out.mkdir(parents=True,exist_ok=True)
                        (out/f'{path}-{width}-{theme}.png').write_bytes(base64.b64decode(call('Page.captureScreenshot',{'format':'png'})['data']))
                print(f'PASS {path} at {width}px in light and dark',flush=True)
        load('dashboard.html')
        if '--skip-layout' not in sys.argv: assert evaljs("document.documentElement.dataset.theme==='light'")
        evaljs("document.querySelector('#theme-select').value='system';document.querySelector('#theme-select').dispatchEvent(new Event('change'))")
        load('setup.html')
        assert evaljs("document.querySelector('#theme-select').value==='system'")
        if '--live' in sys.argv:
            load('dashboard.html?program=1')
            until("!document.querySelector('#program-view').hidden && document.querySelector('#program-rooms').children.length>=2",35)
            assert 'OAU Campus Grants' in evaljs("document.querySelector('#program-title').textContent")
            assert evaljs("document.querySelector('#metrics').children.length===4")
            evaljs("document.querySelector('#invoice-filter input').value='1';document.querySelector('#invoice-filter').requestSubmit()")
            until("document.querySelector('#invoices').children.length>0",70)
            assert 'AV-104' in evaljs("document.querySelector('#invoices').textContent")
            load('setup.html?program=1')
            until("document.querySelector('#program-state').textContent.includes('Confirmed')",40)
            assert evaljs("document.querySelectorAll('.room-card').length")>=2
            load('payments.html?invoice=1&room=1&role=manager')
            until("!document.querySelector('#invoice-card').hidden && !document.querySelector('#receipt-card').hidden",45)
            assert 'Paid' in evaljs("document.querySelector('#invoice-state').textContent")
            print('PASS live Onyx program, room discovery, invoice inbox, restoration and paid receipt',flush=True)
        if '--v2' in sys.argv:
            fixture=json.loads((pathlib.Path(os.environ['GRANT_DOCS_ROOT'])/'v2-test-fixture.json').read_text())
            load('setup.html')
            # A real local transaction already committed, but the browser never received its hash.
            evaljs("localStorage.setItem('grant-rooms/local-v2/funder',"+json.dumps(json.dumps(fixture['workspace']))+");true")
            load('setup.html')
            until("document.querySelector('#program-state').textContent.includes('Confirmed')",35)
            assert '#'+fixture['program'] in evaljs("document.querySelector('#program-state').textContent")
            assert evaljs("JSON.parse(localStorage.getItem('grant-rooms/local-v2/funder')).pending===null")
            assert evaljs("!document.querySelector('#batch-rooms').hidden")
            load('payments.html')
            evaljs("localStorage.setItem('grant-rooms/local-v2/payments',"+json.dumps(json.dumps(fixture['payment']))+");true")
            load('payments.html')
            until("document.querySelector('#action-state').textContent.includes('Confirmed')",35)
            assert evaljs("JSON.parse(localStorage.getItem('grant-rooms/local-v2/payments')).action===null")
            load('dashboard.html?program='+fixture['program'])
            until("!document.querySelector('#program-view').hidden && document.querySelector('#program-rooms').children.length>=3",35)
            assert evaljs("!document.querySelector('#inbox-room-label').hidden")
            load('governance.html')
            assert evaljs("!document.querySelector('#control-panel').hidden")
            # This is a simulated Adena account response, not the real wallet extension.
            evaljs("window.adena={GetAccount:async()=>({code:0,data:{chainId:'wrong-chain',address:"+json.dumps(fixture['owner'])+"}})}")
            blocked=evaljs("(async()=>{try{await (await import('./onyx-workspace.mjs')).walletAccount();return false}catch(e){return e.message.includes('Switch Adena')}})()")
            assert blocked
            print('PASS V2 browser recovery after reload, indexed dashboard, feature gates and wrong-network wallet rejection (simulated wallet response)',flush=True)
        if '--public-v2' in sys.argv:
            load('dashboard.html?program=1')
            until("!document.querySelector('#program-view').hidden && document.querySelector('#program-rooms').children.length>=3",60)
            assert 'Campus Innovation Grants' in evaljs("document.querySelector('#program-title').textContent")
            assert '3.5 GNOT' in evaljs("document.querySelector('#program-rooms').textContent")
            proof=evaljs("(async()=>{const p=await import('./onyx-payments.mjs');const invoice=await p.readInvoice('2');const receipt=await p.readSettlement('2');const hash=await p.settlementTransaction(receipt);return {invoice,receipt,hash}})()")
            assert proof['invoice']['state']=='paid',proof
            assert proof['receipt']['amount']=='500000',proof
            assert proof['hash']=='QOuy5okLecoJe0eGzDmHfPipCJQoZ4wJwK7Jj2UXSeY=',proof
            print('PASS actual public V2 browser RPC, 3-room dashboard and exact invoice 2 settlement hash',flush=True)
        if '--premium-qa' in sys.argv:
            # Read-only acceptance: no extension interaction, no signing, no broadcast.
            load('setup.html?program=2')
            until("document.querySelector('#program-state').textContent.includes('#2')",45)
            assert evaljs("document.querySelector('#workspace-title').textContent")=='Adena QA Test'
            assert evaljs("document.querySelector('#connect').hidden")
            assert evaljs("document.querySelector('#save-state').hidden")
            assert evaljs("document.querySelector('#add-one').hidden && document.querySelector('#room-advanced').hidden")
            assert evaljs("!document.querySelector('#room-release-note').hidden")
            assert evaljs("!document.querySelector('#program-link').hidden")
            assert evaljs("document.querySelector('#pending').hidden")
            assert evaljs("!document.body.innerText.includes('The wallet bar shows your current account')")
            assert evaljs("!document.querySelector('.settings-menu').open")
            load('setup.html?program=2')
            until("document.querySelector('#program-state').textContent.includes('#2')",30)
            assert evaljs("document.querySelector('#workspace-title').textContent")=='Adena QA Test'
            print('PASS confirmed program restoration, concise copy, conditional controls and preview restrictions',flush=True)
            load('payments.html?invoice=2&room=1&role=manager')
            until("!document.querySelector('#receipt-card').hidden",60)
            assert evaljs("document.querySelector('#review-payment').hidden")
            assert evaljs("document.querySelector('#payment-wallet').disabled")
            assert evaljs("document.querySelector('#payment-cli').hidden")
            assert evaljs("document.querySelector('#invoice-state').textContent")=='Paid on Onyx'
            load('governance.html')
            assert evaljs("document.querySelector('#control-panel').hidden")
            assert evaljs("document.querySelector('#release-status').textContent.includes('not available for signing')")
            print('PASS real paid invoice display and honest restricted governance controls',flush=True)
            for width in [320,375,768,1440]:
                call('Emulation.setDeviceMetricsOverride',{'width':width,'height':900,'deviceScaleFactor':1,'mobile':width<600})
                load('setup.html')
                evaljs("document.querySelector('.settings-menu').open=true")
                bounds=evaljs("(()=>{const r=document.querySelector('.settings-panel').getBoundingClientRect();return {left:r.left,right:r.right,view:innerWidth}})()")
                assert bounds['left']>=-2 and bounds['right']<=bounds['view']+2,bounds
                evaljs("document.querySelector('.settings-menu').open=false")
                evaljs("document.querySelector('.program-switch details').open=true")
                assert evaljs("document.documentElement.scrollWidth<=innerWidth+2")
            print('PASS settings and program-switch disclosure on all four viewport widths',flush=True)
        if '--release-candidate' in sys.argv:
            # Review-only tests in a disposable profile; no wallet signing or broadcasting.
            load('setup.html')
            assert evaljs("!document.querySelector('#qa-name-help') || document.querySelector('#qa-name-help').hidden")
            assert evaljs("!!document.querySelector('.network-indicator') && !document.querySelector('.network-access-note')")
            assert evaljs("!document.querySelector('#add-one').hidden")
            assert evaljs("document.querySelector('#sign-cli').hidden")
            evaljs("(()=>{const f=document.querySelector('#workspace-form');for(const [k,v] of Object.entries({programName:'Community Innovation Grants',template:'campus',owner:'g13c6w4ssnu7ja3jemkxq05ct7qfc96gfuqqfn9a'})){f.elements[k].value=v;f.elements[k].dispatchEvent(new Event('input'))}document.querySelector('#program-action').click()})()")
            assert evaljs("document.querySelector('#review').open")
            assert evaljs("document.querySelector('#review-details').textContent.includes('Community Innovation Grants')")
            assert evaljs("!document.querySelector('#pending').hidden===false")
            evaljs("document.querySelector('#cancel').click()")
            assert evaljs("!document.querySelector('#review').open")
            evaljs("document.querySelector('#add-one').click()")
            assert evaljs("document.querySelectorAll('.room-card').length===1")
            print('PASS normal program names, room draft, transaction review and cancel without signing',flush=True)
            load('payments.html?role=vendor')
            evaljs("document.querySelector('[data-role=vendor]').click()")
            assert evaljs("!document.querySelector('#vendor-view').hidden")
            assert evaljs("document.querySelector('#payment-cli').hidden")
            assert evaljs("document.querySelector('#payment-release-note').hidden")
            load('governance.html')
            assert evaljs("!document.querySelector('#control-panel').hidden")
            assert evaljs("document.querySelector('#action-form').elements.operation.options.length===16")
            assert evaljs("document.querySelector('#cli').hidden")
            evaljs("document.querySelector('#action-form').elements.operation.value='SetApprovalThreshold';document.querySelector('#action-form').elements.operation.dispatchEvent(new Event('change'))")
            assert evaljs("document.querySelector('#extra-label').textContent.includes('Threshold')")
            assert evaljs("!document.querySelector('#extra-label').hidden")
            print('PASS invoice and all sixteen governance controls visible, contextual inputs and Adena-only signing',flush=True)
        if '--network-switch' in sys.argv:
            # No extension, no signatures, no broadcast. Check actual navigation and isolation.
            for width in [320,375,768,1440]:
                call('Emulation.setDeviceMetricsOverride',{'width':width,'height':900,'deviceScaleFactor':1,'mobile':width<600})
                load('setup.html')
                assert evaljs("document.querySelector('#network-select').value==='onyx'")
                evaljs("document.querySelector('#network-select').value='mainnet';document.querySelector('#network-select').dispatchEvent(new Event('change'))")
                until("location.pathname.endsWith('/mainnet.html') && document.readyState==='complete' && !!document.querySelector('#network-select')")
                assert evaljs("document.querySelector('#network-select').value==='mainnet'")
                assert evaljs("document.documentElement.scrollWidth<=innerWidth+2")
                assert evaljs("!document.querySelector('#workspace-form') && !document.querySelector('#sign-wallet') && !document.querySelector('#invoice-card')")
                assert evaljs("(async()=>{const {deployment:d}=await import('./deployment.mjs');return d.chainId==='gnoland-1' && !d.signingEnabled && !d.realm && !d.vendor && !d.ledgerWeb})()")
                assert evaljs("(async()=>{try{(await import('./onyx-workspace.mjs')).assertSigningEnabled();return false}catch(e){return /read-only/.test(e.message)}})()")
                for theme in ['dark','light']:
                    evaljs("document.querySelector('#theme-select').value='"+theme+"';document.querySelector('#theme-select').dispatchEvent(new Event('change'))")
                    until("document.documentElement.dataset.theme==='"+theme+"'")
                    assert evaljs("document.documentElement.scrollWidth<=innerWidth+2")
                evaljs("document.querySelector('#network-select').value='onyx';document.querySelector('#network-select').dispatchEvent(new Event('change'))")
                until("location.pathname.endsWith('/setup.html') && document.readyState==='complete' && !!document.querySelector('#network-select')")
                assert evaljs("document.querySelector('#network-select').value==='onyx'")
                assert evaljs("(async()=>{const {deployment:d}=await import('./deployment.mjs');return d.chainId==='onyx-1' && d.signingEnabled && !!d.realm})()")
            print('PASS network selector round trips, mainnet signing lock, isolated deployment config and 8 mainnet theme/viewport layouts',flush=True)
        if '--premium-offline' in sys.argv:
            # Deliberately simulate RPC failure in this disposable browser only.
            call('Page.addScriptToEvaluateOnNewDocument',{'source':"window.fetch=async()=>{throw Error('Simulated RPC outage')};"})
            load('dashboard.html?program=1')
            until("document.querySelector('#notice').textContent.startsWith('Onyx network unavailable.')",20)
            assert evaljs("document.querySelector('#program-view').hidden && document.querySelector('#export').disabled")
            assert evaljs("document.querySelector('#program-lookup').elements.program.value==='1'")
            assert evaljs("!document.querySelector('#program-lookup button').disabled")
            print('PASS simulated outage: clear failure notice, no invented totals, retryable program lookup',flush=True)
        if '--offline-preview' in sys.argv:
            # Deterministic simulated outage, not a live chain test.
            call('Page.addScriptToEvaluateOnNewDocument',{'source':"window.fetch=async()=>{throw Error('Simulated RPC outage')};"})
            load('dashboard.html?program=1')
            until("document.querySelector('#notice').textContent.includes('Onyx network unavailable')",20)
            assert evaljs("document.querySelector('#program-view').hidden")
            assert evaljs("document.querySelector('#export').disabled")
            assert evaljs("!!document.querySelector('.network-access-note')")
            evaljs("document.querySelector('.rpc-health-control').click()")
            until("document.querySelector('.rpc-health-status').dataset.state==='error'",20)
            load('governance.html')
            assert evaljs("document.querySelector('#release-status').textContent.toLowerCase().includes('review only')")
            assert evaljs("(async()=>{const m=await import('./onyx-workspace.mjs');try{await m.signOnyx({});return false}catch(e){return e.message.includes('read-only')}})()")
            print('PASS offline preview hides unverified program totals, preserves read-only signing lock, and reports network failure',flush=True)
        assert not errors,errors
        print('PASS no uncaught JavaScript exceptions',flush=True)
        ws.close()
    finally:
        if browser:
            browser.terminate()
            try:browser.wait(timeout=5)
            except subprocess.TimeoutExpired:browser.kill()
        server.terminate();server.wait(timeout=5)
