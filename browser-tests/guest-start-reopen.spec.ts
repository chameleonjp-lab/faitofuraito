import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block', deviceScaleFactor: 0.75 });
const pendingKey = 'faitofuraito.ranking-pending.v1';
const fixturePlay = '10000000-0000-4000-8000-000000000041';
const base = Date.parse('2026-12-11T23:55:00+09:00');

for (const mode of ['normal', 'easy'] as const) {
  test(`anonymous ${mode}: flight starts once and opening a new tab respects its saved wait`, async ({ page, context }, info) => {
    const origin = new URL(String(info.project.use.baseURL)).origin;
    const starts: Array<Record<string, unknown>> = [];
    const unexpected: string[] = [];
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === origin) return route.continue();
      if (url.hostname !== 'mlpnjgezrnhdxsxolyzj.supabase.co' || !url.pathname.startsWith('/rest/v1/rpc/')) {
        unexpected.push(url.href);
        return route.abort();
      }
      const headers = { 'access-control-allow-origin': origin, 'access-control-allow-headers': '*',
        'access-control-allow-methods': 'POST, OPTIONS', 'access-control-expose-headers': 'Retry-After' };
      if (req.method() === 'OPTIONS') return route.fulfill({status:204,headers});
      const op = url.pathname.split('/').at(-1);
      if (op === 'get_best_score_ranking') return route.fulfill({json:[],headers});
      if (op !== 'start_faitofuraito_guest_play_v1') {
        unexpected.push(String(op));
        return route.abort();
      }
      const body = req.postDataJSON() as Record<string, unknown>;
      starts.push(body);
      if (starts.length === 1) return route.fulfill({status:429,headers:{...headers,'retry-after':'600'},body:'fixture busy'});
      return route.fulfill({headers,json:{
        accepted:true,duplicate:false,start_id:body.p_start_id,game_slug:body.p_game_slug,play_id:fixturePlay,
      }});
    });
    await page.clock.install({time:new Date(base)});
    await page.goto('/');
    await expect(page.locator('#start')).toBeEnabled();
    await page.locator(`input[name="game-mode"][value="${mode}"]`).check();
    await expect(page.locator('#pilot-name')).toHaveValue('');
    expect(starts).toEqual([]);
    await page.locator('#start').click();
    await expect(page.locator('#hud')).toBeVisible();
    const read = async (p:typeof page) => p.evaluate(
      key=>JSON.parse(localStorage.getItem(key) ?? '[]') as Array<{guestRetryNotBefore?:number;startId:string}>,pendingKey);
    await expect.poll(async ()=>(await read(page))[0]?.guestRetryNotBefore ?? 0).toBeGreaterThan(base);
    const [original] = await read(page);
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({p_start_id:original.startId,p_game_slug:'faitofuraito_'+mode});
    await page.close();

    const reopened = await context.newPage();
    const deadline = original.guestRetryNotBefore!;
    await reopened.clock.install({time:new Date(deadline-30_000)});
    await reopened.goto('/');
    await expect(reopened.locator('#start')).toBeEnabled();
    await reopened.clock.fastForward(5_000);
    expect((await read(reopened))[0]?.startId).toBe(original.startId);
    expect(starts).toHaveLength(1);
    await reopened.clock.fastForward(31_000);
    await expect.poll(()=>starts.length).toBe(2);
    expect(starts[1]).toEqual(starts[0]);
    await expect.poll(()=>read(reopened)).toEqual([]);
    expect(unexpected).toEqual([]);
  });
}

for (const mode of ['normal','easy'] as const) {
  test(`anonymous ${mode}: a denied primary save keeps the original legacy receipt and delay`, async ({page,context},info)=>{
    const origin=new URL(String(info.project.use.baseURL)).origin;
    const fakeRpc='https://ranking-flight-fixture.test';
    const externalSupabase='https://mlpnjgezrnhdxsxolyzj.supabase.co';
    const peerPath='/__legacy_receipt_peer';
    const calls:Array<Record<string,unknown>>=[];
    const unexpected:string[]=[];
    await context.addInitScript(key=>{
      const old=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k===key)throw new DOMException('fixture quota','QuotaExceededError');
        return old.call(this,k,v);
      };
    },pendingKey);
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===origin){
        if(!['GET','HEAD'].includes(req.method()))return route.abort();
        if(url.pathname===peerPath)return route.fulfill({contentType:'text/html',body:
          '<!doctype html><title>Isolated browser receipt peer</title>'});
        if(url.pathname==='/src/ranking.ts'){
          const source=await route.fetch({maxRedirects:0});
          const body=await source.text();
          const isolated=body.replaceAll(externalSupabase,fakeRpc);
          if(!source.ok()||isolated===body||isolated.includes(externalSupabase)){
            unexpected.push('isolated ranking module not available');return route.abort();
          }
          return route.fulfill({contentType:'text/javascript',body:isolated});
        }
        return route.continue();
      }
      if(url.origin!==fakeRpc||!url.pathname.startsWith('/rest/v1/rpc/')){
        unexpected.push(url.href);return route.abort();
      }
      const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*',
        'access-control-allow-methods':'POST, OPTIONS','access-control-expose-headers':'Retry-After'};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
      if(url.pathname.endsWith('/get_best_score_ranking'))return route.fulfill({headers,json:[]});
      if(!url.pathname.endsWith('/start_faitofuraito_guest_play_v1')){
        unexpected.push(url.pathname);return route.abort();
      }
      const body=req.postDataJSON() as Record<string,unknown>;calls.push(body);
      if(calls.length===1)return route.fulfill({status:503,headers:mode==='normal'?{...headers,'retry-after':'600'}:headers,body:'fixture unavailable'});
      return route.fulfill({headers,json:{accepted:true,duplicate:false,start_id:body.p_start_id,game_slug:body.p_game_slug,play_id:fixturePlay}});
    });
    const read=(p:typeof page)=>p.evaluate(()=>new Promise<Array<{entry:{startId:string};startedAt:number;due?:number}>>(resolve=>{
      const req=indexedDB.open('faitofuraito:legacy-guest-rescue:v1');
      req.onupgradeneeded=()=>req.transaction?.abort();req.onerror=()=>resolve([]);
      req.onsuccess=()=>{
        const db=req.result;
        const query=db.transaction('starts').objectStore('starts').getAll();
        query.onsuccess=()=>{db.close();resolve(query.result);};query.onerror=()=>{db.close();resolve([]);};
      };
    }));
    await page.clock.install({time:new Date(base)});
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await expect(page.locator('#start')).toBeEnabled();
    await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,value:false}));
    await page.locator(`input[name="game-mode"][value="${mode}"]`).check();
    await page.locator('#start').click();
    await expect(page.locator('#hud')).toBeVisible();
    await expect.poll(async()=>(await read(page)).length).toBe(1);
    const original=(await read(page))[0];
    expect(original.startedAt).toBeGreaterThanOrEqual(base);
    expect(calls).toHaveLength(0);
    await page.close();
    const first=await context.newPage();
    await first.clock.install({time:new Date(base+310_000)});
    await first.goto('/',{waitUntil:'domcontentloaded'});
    await expect.poll(()=>calls.length).toBe(1);
    await expect.poll(async()=>(await read(first))[0]?.due??0).toBeGreaterThan(base+310_000);
    const deadline=(await read(first))[0].due!;
    expect(deadline).toBeGreaterThanOrEqual(base+310_000+(mode==='normal'?600_000:30_000));
    expect(calls[0]).toMatchObject({p_start_id:original.entry.startId,p_game_slug:'faitofuraito_'+mode});
    await first.close();
    const two=await Promise.all([context.newPage(),context.newPage()]);
    // The two reopen peers run the same browser singleton and share real IndexedDB
    // and Web Locks. Avoid rendering two extra Three.js home scenes in software GL.
    await Promise.all(two.map(p=>p.goto(peerPath,{waitUntil:'domcontentloaded'})));
    // Playwright Clock belongs to the BrowserContext, not the individual tab.
    // Install and advance it once while both tabs share storage and Web Locks.
    const start=new Date(deadline-30_000);
    const clock=two[0].clock;
    await clock.install({time:new Date(start.getTime()-60_000)});
    await clock.pauseAt(start);
    await Promise.all(two.map(p=>p.evaluate(async()=>{ await import(String('/src/ranking.ts')); })));
    expect(await Promise.all(two.map(p=>p.evaluate(()=>Date.now())))).toEqual([start.getTime(),start.getTime()]);
    await clock.runFor(10_000);
    expect(calls).toHaveLength(1);
    await clock.runFor(21_000);
    // Leave the clock paused while the mocked 200 response is delivered. Fast
    // virtual time during that real network await would test request timeout instead.
    expect(await Promise.all(two.map(p=>p.evaluate(()=>Date.now())))).toEqual([deadline+1_000,deadline+1_000]);
    await expect.poll(()=>calls.length).toBe(2);
    expect(calls[1]).toEqual(calls[0]);
    await expect.poll(()=>read(two[0])).toEqual([]);
    await Promise.all(two.map(async p=>{
      await p.reload({waitUntil:'domcontentloaded'});
      await p.evaluate(async()=>{ await import(String('/src/ranking.ts')); });
    }));
    await new Promise(r=>setTimeout(r,250));
    expect(calls).toHaveLength(2);
    expect(unexpected).toEqual([]);
  });
}

for(const denyPrimary of [false,true])test('a denied IndexedDB accessor does not stop a flight (primary denied: '+denyPrimary+')', async ({page,context},info)=>{
  const origin=new URL(String(info.project.use.baseURL)).origin;
  const starts:Array<Record<string,unknown>>=[],errors:string[]=[],unexpected:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(primary=>{
    Object.defineProperty(window,'indexedDB',{configurable:true,get(){throw new DOMException('fixture DB refused','SecurityError');}});
    const set=Storage.prototype.setItem;
    if(primary)Storage.prototype.setItem=function(k,v){
      if(k==='faitofuraito.ranking-pending.v1')throw new DOMException('fixture primary refused','QuotaExceededError');
      return set.call(this,k,v);
    };
  },denyPrimary);
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===origin)return route.continue();
    if(url.hostname!=='mlpnjgezrnhdxsxolyzj.supabase.co'||!url.pathname.startsWith('/rest/v1/rpc/')){
      unexpected.push(url.href);return route.abort();
    }
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'POST, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const op=url.pathname.split('/').at(-1);
    if(op==='get_best_score_ranking')return route.fulfill({json:[],headers});
    if(op!=='start_faitofuraito_guest_play_v1'){unexpected.push(String(op));return route.abort();}
    const body=req.postDataJSON();
    starts.push(body);
    return route.fulfill({headers,json:{accepted:true,duplicate:false,start_id:body.p_start_id,
      game_slug:body.p_game_slug,play_id:fixturePlay}});
  });
  await page.goto('/');
  await expect(page.locator('#start')).toBeEnabled();
  await page.locator('input[name="game-mode"][value="normal"]').check();
  await page.locator('#start').click();
  await expect(page.locator('#hud')).toBeVisible();
  if(denyPrimary) {
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    expect(await page.evaluate(key=>localStorage.getItem(key),pendingKey)).toBeNull();
    expect(starts).toEqual([]);
  }else{
    await expect.poll(()=>starts.length).toBe(1);
    expect(starts[0]).toMatchObject({p_game_slug:'faitofuraito_normal'});
  }
  expect(errors).toEqual([]);
  expect(unexpected).toEqual([]);
});
