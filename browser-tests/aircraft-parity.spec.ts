import { manualLeadCommand } from './manual-pilot';
import { test, expect } from '@playwright/test';
import { Quaternion, Vector3 } from 'three';
import { FLIGHT_FOV, getFlightCameraPose } from '../src/flight-view';
const cameraTest = test.extend({
  screenshot: 'off',
  trace: 'off',
});
const snapshot = (page: any) => page.evaluate(() => (window as any).flightSnapshot());
const cameraProbe = (page: any) => page.evaluate(() => (window as any).__flightCameraProbe);

async function installActualCameraProbe(page: any) {
  await page.evaluate(async () => {
    // Vite resolves this URL to the same module instance imported by main.ts.
    const sceneModuleUrl = '/src/scene.ts';
    const { FlightScene } = await import(sceneModuleUrl);
    const prototype: any = FlightScene.prototype;
    if (prototype.__flightCameraProbeInstalled) throw new Error('camera probe was installed twice');
    const originalRender = prototype.render;
    prototype.__flightCameraProbeOriginalRender = originalRender;
    (window as any).__flightCameraProbe = { calls: 0, samples: [] as any[] };
    const observedRender = function (this: any, state: any, dt: number, alpha = 1) {
      const result = originalRender.call(this, state, dt, alpha);
      const view = this.presentedGame() ?? state;
      const probe = (window as any).__flightCameraProbe;
      probe.calls += 1;
      // Sample one in every three real renders, capped at 96; capture camera and
      // player state from this same render immediately after the original render.
      if (state.phase === 'playing' && probe.calls % 3 === 0) {
        probe.samples.push({
          phase: state.phase, mode: state.mode, elapsed: state.elapsed, dt, alpha,
          camera: {
            position: this.camera.position.toArray(),
            quaternion: this.camera.quaternion.toArray(),
            aspect: this.camera.aspect, fov: this.camera.fov,
          },
          player: {
            position: view.player.position.toArray(), quaternion: view.player.quaternion.toArray(),
            pitch: view.player.pitch, yaw: view.player.yaw, bank: view.player.bank, speed: view.player.speed,
          },
          renderedPlayerQuaternion: this.playerVisual.root.quaternion.toArray(),
        });
        if (probe.samples.length > 96) probe.samples.shift();
      }
      return result;
    };
    prototype.__flightCameraProbeInstalled = true;
    prototype.render = observedRender;
  });
}

async function restoreActualCameraProbe(page: any) {
  await page.evaluate(async () => {
    const sceneModuleUrl = '/src/scene.ts';
    const { FlightScene } = await import(sceneModuleUrl);
    const prototype: any = FlightScene.prototype;
    if (prototype.__flightCameraProbeInstalled) {
      prototype.render = prototype.__flightCameraProbeOriginalRender;
      delete prototype.__flightCameraProbeOriginalRender;
      delete prototype.__flightCameraProbeInstalled;
    }
    delete (window as any).__flightCameraProbe;
  });
}

async function latestCameraSample(page: any) {
  const probe = await cameraProbe(page);
  expect(probe?.calls).toBeGreaterThan(0);
  expect(probe?.samples.length).toBeGreaterThan(0);
  return probe.samples[probe.samples.length - 1];
}

function expectRenderedPoseMatchesFlightView(sample: any) {
  expect(sample.phase).toBe('playing');
  const player: any = {
    position: new Vector3().fromArray(sample.player.position),
    quaternion: new Quaternion().fromArray(sample.player.quaternion),
    bank: sample.player.bank,
  };
  const expectedPosition = new Vector3(), expectedQuaternion = new Quaternion();
  getFlightCameraPose(player, sample.mode, expectedPosition, expectedQuaternion);
  const actualPosition = new Vector3().fromArray(sample.camera.position);
  const actualQuaternion = new Quaternion().fromArray(sample.camera.quaternion);
  const renderedPlayerQuaternion = new Quaternion().fromArray(sample.renderedPlayerQuaternion);
  expect(expectedPosition.distanceTo(actualPosition)).toBeLessThan(1e-9);
  expectEquivalentQuaternions(expectedQuaternion, actualQuaternion);
  expectEquivalentQuaternions(player.quaternion, renderedPlayerQuaternion);
  expect(sample.camera.fov).toBe(FLIGHT_FOV);
}

function expectEquivalentQuaternions(expected: Quaternion, actual: Quaternion) {
  const expectedComponents = expected.toArray();
  const actualComponents = actual.toArray();
  const directDifference = Math.max(...expectedComponents.map((component, index) => Math.abs(component - actualComponents[index])));
  const negatedDifference = Math.max(...expectedComponents.map((component, index) => Math.abs(component + actualComponents[index])));
  // q and -q encode the same rotation. Component comparison avoids angleTo's
  // acos rounding floor while retaining a strict numerical check.
  expect(Math.min(directDifference, negatedDifference)).toBeLessThan(1e-12);
}

async function advanceRenderedClock(page: any, milliseconds: number) {
  // This gameplay fixture uses bounded virtual time, but each real WebGL frame
  // must finish before the next advance. It does not measure frame performance.
  for (let remaining = milliseconds; remaining > 0;) {
    const step = Math.min(100, remaining);
    await page.clock.fastForward(step);
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#flight');
      const gl = canvas?.getContext('webgl2');
      if (!gl || gl.isContextLost()) throw new Error('The real flight WebGL context must be ready');
      gl.finish();
    });
    remaining -= step;
  }
}

async function advanceContinuousFireClock(page: any, milliseconds: number) {
  // Keep each fake-clock batch bounded while allowing enough real frames for
  // the simulation's fixed 60 Hz updates to account for long firing windows.
  for (let remaining = milliseconds; remaining > 0;) {
    const step = Math.min(250, remaining);
    await page.clock.fastForward(step);
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#flight');
      const gl = canvas?.getContext('webgl2');
      if (!gl || gl.isContextLost()) throw new Error('The real flight WebGL context must be ready');
      gl.finish();
    });
    remaining -= step;
  }
}

async function aimUsingPointerUntilKill(page:any) {
  const box=await page.locator('#flight').boundingBox();
  const origin={x:box.x+box.width*.3,y:box.y+box.height*.5};
  await page.mouse.move(origin.x,origin.y);await page.mouse.down();
  let previous=await snapshot(page);
  for(let i=0;i<240;i++) {
    const s=await snapshot(page);if(s.kills>0)break;
    expect(s.phase).toBe('playing');
    const enemy=s.enemies.find((e:any)=>e.health>0);
    if(enemy){
      const pos=new Vector3().fromArray(enemy.position), player=new Vector3().fromArray(s.player.position);
      const prior=previous.enemies.find((e:any)=>e.id===enemy.id);
      const dt=s.elapsed-previous.elapsed;
      const velocity=prior&&dt>0?pos.clone().sub(new Vector3().fromArray(prior.position)).divideScalar(dt):new Vector3();
      const {turn,climb}=manualLeadCommand(player,new Quaternion().fromArray(s.player.quaternion),pos,velocity);
      const length=Math.hypot(turn,climb),distance=36*(.08+.92*Math.min(1,length));
      await page.mouse.move(origin.x+(length?turn/length*distance:0),origin.y-(length?climb/length*distance:0));
    }
    previous=s;
    await advanceRenderedClock(page,100);
    const advanced=await snapshot(page);
    expect(advanced.phase).toBe('playing');
    expect(advanced.elapsed).toBeGreaterThanOrEqual(s.elapsed+.1-1e-8);
  }
  await page.mouse.up();expect((await snapshot(page)).kills).toBeGreaterThan(0);
}
test.beforeEach(async ({page}) => {
  // All production network/leaderboard operations are replaced in this isolated context.
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.fulfill({status:200,contentType:'application/json',body:'[]'}));
});
for (const mode of ['easy','normal']) test(`${mode}: actual HUD, steering recovery, pause, and saved controls`,async ({page},info)=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.clock.install({ time: new Date('2026-11-05T00:00:00Z') });
  await page.goto('/');await expect(page.locator('#home')).toBeVisible();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
  await page.locator(`input[name="game-mode"][value="${mode}"]`).check();
  await page.locator('#start').click();
  await page.clock.runFor(250);
  expect((await snapshot(page)).elapsed).toBeGreaterThan(0.2);
  expect((await snapshot(page)).mode).toBe(mode);
  await expect(page.locator('#reticle')).toBeVisible();
  await expect(page.locator('#reticle')).toHaveCSS('border-top-width','1px');
  if(mode==='normal'){
    await page.keyboard.down('Space');
    await page.clock.runFor(250);
    await page.waitForFunction(()=>(window as any).flightSnapshot().bullets>0);
  }
  await page.screenshot({path:info.outputPath(`${mode}-hud.png`)});
  if(mode==='normal')await page.keyboard.up('Space');
  const canvas=page.locator('#flight');const box=await canvas.boundingBox();expect(box).not.toBeNull();
  const x=box!.x+box!.width*.35,y=box!.y+box!.height*.5;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+55,y-25);
  await expect(page.locator('#joystick')).toHaveClass(/visible/);
  await page.mouse.up();await expect(page.locator('#joystick')).not.toHaveClass(/visible/);
  await page.locator('#pause').click();const paused=await snapshot(page);
  await page.locator('#pause-controls').click();await expect(page.locator('#control-settings')).toBeVisible();await page.locator('#control-editor-touch').click();
  const ids=await page.locator('[id]').evaluateAll(nodes=>nodes.map(n=>n.id));expect(new Set(ids).size).toBe(ids.length);
  await page.screenshot({path:info.outputPath(`${mode}-settings.png`)});
  await page.locator('#control-cancel').click();expect((await snapshot(page)).elapsed).toBe(paused.elapsed);
  await page.locator('#resume').click();await page.clock.runFor(250);
  expect((await snapshot(page)).elapsed).toBeGreaterThan(paused.elapsed);
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-40,y);
  await expect(page.locator('#joystick')).toHaveClass(/visible/);await page.mouse.up();
  expect(errors).toEqual([]);
});
for(const size of [{width:320,height:568},{width:852,height:393}]) test(`settings fit ${size.width}x${size.height}`,async({page},info)=>{
  await page.setViewportSize(size);await page.goto('/');await page.locator('#home-controls').click();
  await expect(page.locator('#control-settings')).toBeVisible();await page.locator('#control-editor-touch').click();
  const save=page.locator('#control-save');await save.scrollIntoViewIfNeeded();await expect(save).toBeInViewport();
  await page.screenshot({path:info.outputPath('settings.png')});
  await page.locator('#control-size').press('End');const sizeValue=await page.locator('#control-size').inputValue();await save.click();
  await page.locator('#home-controls').click();await expect(page.locator('#control-settings')).toBeVisible();await page.locator('#control-editor-touch').click();
  await expect(page.locator('#control-size')).toHaveValue(sizeValue);
  await page.locator('#control-cancel').click();await expect(page.locator('#home')).toBeVisible();
});
test('normal continuous fire keeps unlimited HUD and resumes after a real pause',async({page},info)=>{
  await page.clock.install({time:new Date('2026-11-06T00:00:00Z')});
  await page.goto('/');
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
  await page.locator('input[name="game-mode"][value="normal"]').check();await page.locator('#start').click();
  await page.clock.runFor(250);
  await page.waitForFunction(()=>(window as any).flightSnapshot?.().phase==='playing');
  const initial=await snapshot(page);
  await page.keyboard.down('Space');
  await advanceContinuousFireClock(page,12_500);
  const active=await snapshot(page);
  expect(active.elapsed).toBeGreaterThan(12);
  expect(active.shots-initial.shots).toBeGreaterThan(384,'real Space input fires beyond the former paired magazines');
  expect(active.phase).toBe('playing');
  expect(active.player.mg).toBe(288);expect(active.player.cannon).toBe(96);expect(active.player.reloadTicksRemaining).toBe(0);
  await expect(page.locator('#ammo-title')).toContainText('無制限');
  await expect(page.locator('#ammo-total')).toHaveText('∞');
  await expect(page.locator('#mg')).toHaveText('∞');
  await expect(page.locator('#cannon')).toHaveText('∞');
  await expect(page.locator('#reload-status')).toHaveCount(0);
  await page.screenshot({path:info.outputPath('normal-unlimited-ammo.png')});

  await page.keyboard.up('Space');await page.locator('#pause').click();
  const paused=await snapshot(page);expect(paused.phase).toBe('paused');
  await page.clock.fastForward(750);
  const stillPaused=await snapshot(page);
  expect(stillPaused.elapsed).toBe(paused.elapsed);expect(stillPaused.shots).toBe(paused.shots);
  expect(stillPaused.player.mg).toBe(paused.player.mg);expect(stillPaused.player.cannon).toBe(paused.player.cannon);

  await page.locator('#resume').click();await page.keyboard.down('Space');
  await advanceContinuousFireClock(page,1_500);
  const resumed=await snapshot(page);
  expect(resumed.phase).toBe('playing');expect(resumed.shots).toBeGreaterThan(paused.shots);
  expect(resumed.player.mg).toBe(288);expect(resumed.player.cannon).toBe(96);expect(resumed.player.reloadTicksRemaining).toBe(0);
  await page.keyboard.up('Space');
  await expect(page.locator('#ammo-total')).toHaveText('∞');
  await expect(page.locator('#reload-status')).toHaveCount(0);
});

test('manually aimed Easy destruction pauses, expires and clears on replay',async({page},info)=>{
 await page.clock.install({time:new Date('2026-11-07T00:00:00Z')});
 await page.clock.pauseAt(new Date('2026-11-07T00:00:01Z'));
 await page.goto('/');await page.locator('input[name="game-mode"][value="easy"]').check();await page.locator('#start').click();
 await advanceRenderedClock(page,200);
 await test.step('start advancing flight, recording at most one known startup slow-frame pause',async()=>{
  await page.waitForFunction(()=>{const state=(window as any).flightSnapshot?.();return state&&(state.elapsed>.1||state.phase==='paused');});
  const startup=await snapshot(page);
  if(startup.phase==='paused'){
   const reason=await page.locator('#pause-note').textContent();
   expect(reason).toBe('画面の更新が止まったため一時停止しました。準備ができたら再開できます。');
   expect(startup.elapsed).toBeLessThanOrEqual(.1);
   console.log(JSON.stringify({startupSlowFramePause:{mode:startup.mode,elapsed:startup.elapsed,reason,resumeAttempts:1}}));
   // This single trusted UI resume belongs to setup only. Later pauses remain failures.
   await page.locator('#resume').click();
   await advanceRenderedClock(page,200);
  }
  await page.waitForFunction(()=>(window as any).flightSnapshot?.().elapsed>.1);
  expect((await snapshot(page)).phase).toBe('playing');
 });
 await aimUsingPointerUntilKill(page);
 await page.locator('#pause').click();const paused=await snapshot(page);
 expect(paused.render.wreckModels).toBe(paused.wrecks.length);expect(paused.render.persistentDamageSmoke).toBe(0);
 const id=paused.wrecks[0].id,age=paused.wrecks[0].age;
 await page.screenshot({path:info.outputPath('wreck-paused-overlay-hidden.png'),style:'#pause-screen { visibility: hidden !important; }'});
 await page.locator('#pause-controls').click();await page.locator('#control-cancel').click();
 await advanceRenderedClock(page,250);
 expect((await snapshot(page)).wrecks.find((w:any)=>w.id===id).age).toBe(age);
 await page.locator('#resume').click();
 for(let step=0;step<70&&(await snapshot(page)).wrecks.some((w:any)=>w.id===id);step++){
  expect((await snapshot(page)).phase).toBe('playing');
  await advanceRenderedClock(page,100);
 }
 expect((await snapshot(page)).wrecks.some((w:any)=>w.id===id)).toBe(false);
 await page.screenshot({path:info.outputPath('wreck-expired.png')});
 await page.locator('#pause').click();await page.locator('#quit').click();await expect(page.locator('#home')).toBeVisible();
 await page.locator('input[name="game-mode"][value="normal"]').check();await page.locator('#start').click();
 await advanceRenderedClock(page,250);
 await page.waitForFunction(()=>(window as any).flightSnapshot().elapsed>.2);const replay=await snapshot(page);
 expect(replay.kills).toBe(0);expect(replay.render.wreckModels).toBe(0);expect(replay.render.aircraftParticles).toBe(0);
 expect(replay.render.tracerSegments).toBe(0);
});

test.describe('dense mobile tracer rendering',()=>{
 test.use({deviceScaleFactor:3});
 test('readable real bullets retain CSS width across portrait/landscape and clear on replay',async({page},info)=>{
  await page.clock.install({time: new Date('2026-12-08T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-12-08T00:00:01Z'));
  await page.goto('/');await page.locator('input[name="game-mode"][value="normal"]').check();await page.locator('#start').click();
  await page.keyboard.down('Space');
  for(let tick=0;tick<30;tick++){
   await advanceRenderedClock(page,100);
   const state=await snapshot(page);
   expect(state.phase).toBe('playing');
   if(state.elapsed>.4&&state.render.tracerSegments>0)break;
  }
  const firing=await snapshot(page);
  expect(firing.elapsed).toBeGreaterThan(.4);
  expect(firing.render.tracerSegments).toBeGreaterThan(0);
  await page.keyboard.up('Space');await page.locator('#pause').click();
  await expect(page.locator('#pause-screen')).toBeVisible();
  const paused=await snapshot(page);expect(paused.phase).toBe('paused');expect(paused.render.tracerCoreWidth).toBe(1.5);expect(paused.render.tracerOutlineWidth).toBe(2.5);
  expect(await page.evaluate(()=>devicePixelRatio)).toBe(3);
  for(const size of [{width:393,height:852},{width:852,height:393}]){
   await page.setViewportSize(size);
   await expect(page.locator('#reticle')).toHaveCSS('border-top-width','1px');
   await page.screenshot({path:info.outputPath(`tracers-dpr3-${size.width}-paused-overlay-hidden.png`),style:'#pause-screen { visibility:hidden !important; }'});
   const s=await snapshot(page);expect(s.elapsed).toBe(paused.elapsed);expect(s.render.tracerSegments).toBe(paused.render.tracerSegments);
  }
  await page.locator('#quit').click();await page.locator('#start').click();
  for(let tick=0;tick<20&&(await snapshot(page)).elapsed<=.2;tick++){
   await advanceRenderedClock(page,100);
   expect((await snapshot(page)).phase).toBe('playing');
  }
  const replay=await snapshot(page);
  expect(replay.phase).toBe('playing');
  expect(replay.elapsed).toBeGreaterThan(.2);
  expect(replay.render.tracerSegments).toBe(0);
 });
});

const cameraViewports = [
  { width: 393, height: 852 },
  { width: 393, height: 648 },
  { width: 568, height: 320 },
  { width: 852, height: 393 },
  { width: 1280, height: 720 },
];

const cameraContracts = {
  motion: 'rendered camera follows live input across held-pointer resizing and release',
  viewport: 'rendered camera matches an active flight across all viewport rotations',
  reset: 'camera pose resets through pause, replay and mode changes',
} as const;
for (const mode of ['easy', 'normal'] as const) for (const contract of ['motion', 'viewport', 'reset'] as const)
cameraTest(`${mode}: ${cameraContracts[contract]}`, async ({ page }) => {
  await page.addInitScript(() => {
    const events: any[] = [];
    (window as any).__flightViewportEvents = events;
    const record = (event: Event) => {
      events.push({ type: event.type, width: innerWidth, height: innerHeight,
        target: (event.target as HTMLElement)?.id ?? '', angle: screen.orientation?.angle,
        pointerId: (event as PointerEvent).pointerId });
      if (events.length > 80) events.shift();
    };
    for (const name of ['resize', 'orientationchange', 'blur', 'pointercancel', 'lostpointercapture', 'pointerup']) {
      window.addEventListener(name, record, true);
    }
    window.visualViewport?.addEventListener('resize', record);
  });
  await page.route('http://127.0.0.1:4177/src/main.ts', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() +
      '\nObject.defineProperty(window, "flightInputSnapshot", { value: () => controls.peek() });\n' });
  });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install({ time: new Date('2026-10-17T00:00:00Z') });
  let currentStage = 'load home', primaryError: unknown;
  const stage = (name: string, action: () => Promise<void>) => cameraTest.step(name, async () => {
    currentStage = name;
    console.log(JSON.stringify({ mode, cameraStage: name, status: 'start' }));
    await action();
    console.log(JSON.stringify({ mode, cameraStage: name, status: 'end' }));
  });
  await stage('load home and wait for enabled start', async () => {
    if (contract === 'reset') await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.locator('#start').waitFor({ state: 'visible' });
    await page.waitForFunction(() => !(document.querySelector('#start') as HTMLButtonElement).disabled);
  });
  try {
    await stage('start controlled flight and obtain first real camera sample', async () => {
    await installActualCameraProbe(page);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await page.locator(`input[name="game-mode"][value="${mode}"]`).check();
    await page.locator('#start').click();
    await page.clock.runFor(250);
    expect((await snapshot(page)).phase).toBe('playing');
    expect((await snapshot(page)).elapsed).toBeGreaterThan(0.1);
    await page.waitForFunction(() => (window as any).__flightCameraProbe?.samples.length > 0);

    });
    if (contract === 'motion') {
    // Real pointer drag, then release: the rendered aircraft and optical axis both move.
    const canvas = page.locator('#flight');
    await stage('pointer hold, height-only resize, continued movement and release', async () => {
    const pointerStart = await latestCameraSample(page);
    const initialBox = await canvas.boundingBox();
    expect(initialBox).not.toBeNull();
    const origin = { x: initialBox!.x + initialBox!.width * 0.32, y: initialBox!.y + initialBox!.height * 0.5 };
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x + 31, origin.y - 19, { steps: 3 });
    await expect(page.locator('#joystick')).toHaveClass(/visible/);
    await page.clock.runFor(250);
    const pointerMoved = await latestCameraSample(page);
    expect(Math.abs(pointerMoved.player.pitch - pointerStart.player.pitch)
      + Math.abs(pointerMoved.player.yaw - pointerStart.player.yaw)).toBeGreaterThan(0.001);
    expectRenderedPoseMatchesFlightView(pointerMoved);
    // Keep the same pointer held at neutral; the pitch must hold in either mode.
    await page.mouse.move(origin.x, origin.y);
    await page.clock.runFor(100);
    const held = await latestCameraSample(page);
    await page.clock.runFor(200);
    expect((await latestCameraSample(page)).player.pitch).toBeCloseTo(held.player.pitch, 10);
    // Browser chrome changes only height. The owner survives and its next move rebases.
    const beforeViewport = await page.evaluate(() => ({width:innerWidth,height:innerHeight,input:(window as any).flightInputSnapshot()}));
    await page.setViewportSize({width:393,height:798});
    await page.clock.runFor(100);
    console.log(JSON.stringify({mode,viewportTransition:{before:beforeViewport,after:await page.evaluate(() => ({
      width:innerWidth,height:innerHeight,input:(window as any).flightInputSnapshot(),events:(window as any).__flightViewportEvents,
    }))}}));
    await expect(page.locator('#joystick')).toHaveClass(/visible/);
    await page.mouse.move(origin.x, origin.y - 54);
    await page.clock.runFor(100);
    expect((await latestCameraSample(page)).player.pitch).toBeCloseTo(held.player.pitch, 10);
    await page.mouse.move(origin.x + 10, origin.y - 64);
    await page.clock.runFor(200);
    expect((await latestCameraSample(page)).player.pitch).toBeGreaterThan(held.player.pitch + .001);
    await page.mouse.up();
    await expect(page.locator('#joystick')).not.toHaveClass(/visible/);
    await page.clock.runFor(200);

    });

    // Normal keyboard input raises pitch; horizontal steering alone holds it,
    // and releasing that key allows the bounded neutral return to level.
    if (mode === 'normal') await stage('keyboard climb, horizontal pitch hold and released leveling', async () => {
      const beforeKeys = await latestCameraSample(page);
      await page.keyboard.down('ArrowUp');
      await page.keyboard.down('ArrowRight');
      await page.clock.runFor(250);
      const climbed = await latestCameraSample(page);
      expect(climbed.player.pitch).toBeGreaterThan(beforeKeys.player.pitch + 0.02);
      expectRenderedPoseMatchesFlightView(climbed);

      await page.keyboard.up('ArrowUp');
      await page.clock.runFor(100);
      const horizontalStart = await latestCameraSample(page);
      await page.clock.runFor(250);
      const horizontalEnd = await latestCameraSample(page);
      expect(Math.abs(horizontalEnd.player.pitch - horizontalStart.player.pitch)).toBeLessThan(1e-9);
      expectRenderedPoseMatchesFlightView(horizontalEnd);

      await page.keyboard.up('ArrowRight');
      await page.clock.runFor(250);
      const released = await latestCameraSample(page);
      expect(released.player.pitch).toBeLessThan(horizontalEnd.player.pitch - 0.01);
      expectRenderedPoseMatchesFlightView(released);
    });

    }
    if (contract === 'viewport') {
    const canvas = page.locator('#flight');
    // Establish meaningful attitude before validating real camera samples through rotations.
    await stage('establish flight attitude before changing viewport', async () => {
      const before = await latestCameraSample(page);
      await page.keyboard.down('ArrowUp');
      await page.keyboard.down('ArrowRight');
      await page.clock.runFor(250);
      await page.keyboard.up('ArrowUp');
      await page.keyboard.up('ArrowRight');
      const moved = await latestCameraSample(page);
      expect(moved.player.pitch).toBeGreaterThan(before.player.pitch + .02);
      expectRenderedPoseMatchesFlightView(moved);
    });
    // Actual portrait, short-portrait, landscape and desktop viewports. The
    // 200% case scales the document root font size only; it is not native
    // text-only browser zoom. Orientation changes happen during active flight.
    for (const size of cameraViewports) await stage(`render viewport ${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      const rootFont200 = size.width === 393 && size.height === 648;
      if (rootFont200) await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      else if (await page.evaluate(() => document.documentElement.style.fontSize === '200%')) {
        await page.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });
      }
      await page.clock.runFor(150);
      if (rootFont200) expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('32px');
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      const sample = await latestCameraSample(page);
      expect(sample.mode).toBe(mode);
      expect(sample.elapsed).toBeGreaterThan(0);
      expect(sample.camera.aspect).toBeCloseTo(box!.width / box!.height, 6);
      expectRenderedPoseMatchesFlightView(sample);
    });

    } else if (contract === 'reset') {
    // Keep reset verification independent of the full viewport/input matrix.
    // Give its real departure a nonzero position and attitude history first.
    await stage('establish nonzero flight history before resetting', async () => {
      const before = await snapshot(page);
      await page.keyboard.down('ArrowUp');
      await page.keyboard.down('ArrowRight');
      await page.clock.runFor(250);
      await page.keyboard.up('ArrowUp');
      await page.keyboard.up('ArrowRight');
      const moved = await snapshot(page), sample = await latestCameraSample(page);
      expect(moved.player.position).not.toEqual(before.player.position);
      expect(moved.player.quaternion).not.toEqual(before.player.quaternion);
      expect(sample.player.pitch).toBeGreaterThan(.02);
      expectRenderedPoseMatchesFlightView(sample);
    });
    // Pause freezes gameplay time; quitting and starting again creates a fresh flight.
    await stage('freeze pause, quit and restart a fresh flight', async () => {
    await page.locator('#pause').click();
    const paused = await snapshot(page);
    expect(paused.phase).toBe('paused');
    await page.clock.runFor(200);
    expect((await snapshot(page)).elapsed).toBe(paused.elapsed);
    await page.locator('#quit').click();
    await expect(page.locator('#home')).toBeVisible();
    const reset = await snapshot(page);
    expect(reset.elapsed).toBe(0);
    expect(reset.kills).toBe(0);
    await page.locator('#start').click();
    await page.clock.runFor(250);
    const replay = await snapshot(page);
    expect(replay.phase).toBe('playing');
    expect(replay.mode).toBe(mode);
    expect(replay.elapsed).toBeGreaterThan(0.1);
    const replaySample = await latestCameraSample(page);
    expect(replaySample.mode).toBe(mode);
    expectRenderedPoseMatchesFlightView(replaySample);
    });

    // Switch modes in the same page/context to verify the new flight state and
    // its same-render camera sample are both reset through the real UI path.
    await stage('switch modes and verify fresh camera samples', async () => {
    await page.locator('#pause').click();
    expect((await snapshot(page)).phase).toBe('paused');
    await page.locator('#quit').click();
    await expect(page.locator('#home')).toBeVisible();
    const oppositeMode = mode === 'easy' ? 'normal' : 'easy';
    await page.locator(`input[name="game-mode"][value="${oppositeMode}"]`).check();
    await page.locator('#start').click();
    await page.clock.runFor(250);
    const switched = await snapshot(page);
    expect(switched.phase).toBe('playing');
    expect(switched.mode).toBe(oppositeMode);
    expect(switched.elapsed).toBeGreaterThan(0.1);
    expect(switched.elapsed).toBeLessThan(0.4);
    await page.waitForFunction((expectedMode: string) => {
      const samples = (window as any).__flightCameraProbe?.samples;
      return samples?.some((sample: any) => sample.mode === expectedMode && sample.elapsed > 0);
    }, oppositeMode);
    const switchedSample = await latestCameraSample(page);
    expect(switchedSample.mode).toBe(oppositeMode);
    expect(switchedSample.elapsed).toBeGreaterThan(0);
    expectRenderedPoseMatchesFlightView(switchedSample);
    });
    }
    expect(errors).toEqual([]);
  } catch (error) {
    primaryError = error;
    console.log(JSON.stringify({ mode, failedCameraStage: currentStage, error: String(error) }));
    throw error;
  } finally {
    if (!page.isClosed()) {
      try {
        const probe = await cameraProbe(page);
        if (probe !== undefined) console.log(JSON.stringify({ mode, viewports: cameraViewports, probe }));
        await restoreActualCameraProbe(page);
      } catch (cleanupError) {
        // A timed-out test may already have closed its page. Keep its original
        // pending operation/error instead of replacing it with cleanup failure.
        if (primaryError === undefined) throw cleanupError;
        console.log(JSON.stringify({ mode, cleanupAfterPrimaryError: String(cleanupError) }));
      }
    }
  }
});
