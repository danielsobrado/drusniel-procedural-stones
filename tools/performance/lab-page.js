// What lab.py runs inside the page of the Lab. Every wait has an end, and whatever is changed is put back.
window.bench = (() => {
  const lab = window.stoneLab, r = lab.renderer, gl = r.renderer.getContext();
  const pause = (ms = 0) => new Promise((done) => setTimeout(done, ms));
  const short = (value) => (value === null || value === undefined ? null : Math.round(value * 1000) / 1000);

  async function until(ready, what, ms) {
    const started = performance.now();
    while (!ready()) {
      if (performance.now() - started > ms) throw new Error(`Timed out after ${ms} ms waiting for ${what}.`);
      await pause(20);
    }
  }

  /** Put own properties of an object aside; call the result to have them back. */
  function keep(object, ...names) {
    const own = names.map((name) => [name, Object.getOwnPropertyDescriptor(object, name)]);
    return () => own.forEach(([name, was]) => (was ? Object.defineProperty(object, name, was) : delete object[name]));
  }

  /** Run steps that undo things, all of them, even when one fails. */
  function undo(steps) {
    let failure;
    for (const step of steps) {
      try { step(); } catch (error) { failure ??= error; }
    }
    if (failure) throw failure;
  }

  function keepCamera() {
    const { camera, controls } = r;
    const [place, turn, target, aspect] = [camera.position.clone(), camera.quaternion.clone(), controls.target.clone(), camera.aspect];
    return () => {
      camera.position.copy(place);
      camera.quaternion.copy(turn);
      controls.target.copy(target);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    };
  }

  const size = () => ({ width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, ratio: r.renderer.getPixelRatio() });
  const picture = () => r.renderer.domElement.toDataURL('image/jpeg', 0.88);

  /** What a run was made with, to tell whether two runs can be compared. */
  function inputs() {
    const { state } = lab.state;
    return {
      preset: state.presetId, seed: state.seed, quality: state.surface.quality, project: JSON.stringify(state), buffer: size(),
      camera: [...r.camera.position.toArray(), ...r.controls.target.toArray()].map(short)
    };
  }

  /** Choose a preset and tell when its rough and finished scenes were first drawn, and what the time went into. Times count from the choice. */
  async function open(key, { settleMs }) {
    const stages = [], draws = [], restore = keep(r, 'draw'), usual = r.draw;
    const before = lab.milestones.listener;
    lab.milestones.listener = (stage) => stages.push(stage);
    r.draw = function () {
      const from = performance.now();
      usual.call(r);
      draws.push([from, performance.now()]);
    };
    const chosen = performance.now();
    try {
      document.querySelector(`[data-preset="${key}"]`).click();
      await until(() => lab.state.state.presetId === key, `the choice of ${key}`, 5000);
      await until(() => stages.some(({ stage, draft }) => stage === 'stage' && !draft) && lab.settled, `${key} to settle`, settleMs);
      const settled = performance.now();
      // The first drawing after a scene is put up also sends its meshes and textures to the card.
      const firstDraw = (rough) => {
        const put = stages.find(({ stage, draft }) => stage === 'stage' && draft === rough);
        return put && draws.find(([from]) => from >= put.to);
      };
      const [rough, full] = [firstDraw(true), firstDraw(false)];
      return {
        scene: key, draftMs: rough ? short(rough[1] - chosen) : null, fullMs: full ? short(full[1] - chosen) : null, settledMs: short(settled - chosen),
        firstDrawCpuMs: { draft: rough ? short(rough[1] - rough[0]) : null, full: full ? short(full[1] - full[0]) : null },
        stages: stages.map(({ request, stage, draft, from, to }) => ({ request, stage, draft, from: short(from - chosen), to: short(to - chosen) }))
      };
    } finally {
      undo([restore, () => { lab.milestones.listener = before; }]);
    }
  }

  async function quality(level, { settleMs }) {
    lab.state.update('surface', (draft) => { draft.surface.quality = level; draft.surface.figure = false; });
    await pause(300);
    await until(() => lab.settled, `quality ${level}`, settleMs);
  }

  /**
   * Fixed size: `tick()` called by hand with a readback after it. This leaves out the loop with its shadow
   * cadence, idling and governor, and compares parts of a scene. Variants are drawn in turn, round after
   * round, so that a clock that rises or falls is shared by all.
   */
  async function fixed({ width, height, ratio, without, warmup, counted, rounds, queryMs }) {
    const parts = { crystals: r.cave.crystals.group, water: r.cave.water, rocks: r.stoneGroup, floor: r.floor.mesh, powder: r.powder.mesh, falls: r.falls.mesh };
    const visible = Object.entries(parts).filter(([, part]) => part).map(([, part]) => [part, part.visible]);
    const usual = { steps: r.cave.uniforms.uIceSteps.value, mirror: r.cave.mirrorShare, post: r.post, shadow: r.sun.castShadow };
    const [timerBack, cameraBack, pixels] = [keep(r, 'gpuTimer'), keepCamera(), r.renderer.getPixelRatio()];
    const whole = () => {
      visible.forEach(([part, was]) => { part.visible = was; });
      r.cave.uniforms.uIceSteps.value = usual.steps;
      r.cave.mirrorShare = usual.mirror;
      r.cave.setMirror();
      r.post = usual.post;
      r.sun.castShadow = usual.shadow;
    };
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const pixel = new Uint8Array(4);
    const frame = async () => {
      const query = timer && gl.createQuery();
      if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      const started = performance.now();
      try {
        r.tick();
      } finally {
        if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
      }
      const cpu = performance.now() - started;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const sample = { cpu: short(cpu), whole: short(performance.now() - started), gpu: null, lost: 'unsupported' };
      if (!query) return sample;
      const asked = performance.now();
      while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        if (performance.now() - asked > queryMs) {
          gl.deleteQuery(query);
          return { ...sample, lost: 'timeout' };
        }
        await pause();
      }
      const disjoint = gl.getParameter(timer.GPU_DISJOINT_EXT);
      const gpu = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(query);
      return disjoint ? { ...sample, lost: 'disjoint' } : { ...sample, gpu: short(gpu), lost: null };
    };
    try {
      r.renderer.setAnimationLoop(null);
      r.gpuTimer = { supported: false, lost: { disjoint: 0, skipped: 0 }, begin() {}, end() {} };
      r.renderer.setPixelRatio(ratio);
      r.renderer.setSize(width, height, false);
      r.camera.aspect = width / height;
      r.camera.updateProjectionMatrix();
      if (timer) gl.getParameter(timer.GPU_DISJOINT_EXT);
      const first = await frame(), found = {}, given = inputs();
      for (let round = 0; round < rounds; round += 1) {
        for (const [name, code] of [['whole scene', ''], ...Object.entries(without)]) {
          whole();
          new Function('r', code)(r);
          for (let index = 0; index < warmup; index += 1) await frame();
          const samples = [];
          for (let index = 0; index < counted; index += 1) samples.push(await frame());
          const { calls, triangles } = r.renderer.info.render;
          (found[name] ??= []).push({
            gpu: samples.map((sample) => sample.gpu), lost: samples.map((sample) => sample.lost).filter(Boolean),
            cpu: samples.map((sample) => sample.cpu), whole: samples.map((sample) => sample.whole), calls, triangles
          });
        }
      }
      whole();
      r.tick();
      return { timer: timer !== null, inputs: given, firstFrameAfterSwitchMs: first.whole, found, picture: picture(), memory: { ...r.renderer.info.memory, programs: r.renderer.info.programs.length } };
    } finally {
      undo([whole, timerBack, cameraBack, () => r.renderer.setPixelRatio(pixels), () => r.resize(), () => r.renderer.setAnimationLoop(r.loop)]);
    }
  }

  /**
   * The loop as people get it, watched without a readback. Frames that the idling stage leaves out are
   * no frames here. `move` is called with the seconds gone by before each one.
   */
  async function watch(seconds, move = () => {}) {
    const { shadowMap, info } = r.renderer;
    const back = [keep(r, 'tick', 'draw', 'gpuListener'), keep(shadowMap, 'render'), keep(info, 'autoReset')];
    const [tick, draw, shadows, told] = [r.tick, r.draw, shadowMap.render, r.gpuListener];
    const frames = [], gpu = [], lost = { ...r.gpuTimer.lost };
    let last = null, began = 0, drawn = 0, drew = 0, shadow = 0, calls = 0, triangles = 0;
    const started = performance.now();
    try {
      r.gpuListener = (ms) => { gpu.push(short(ms)); told?.(ms); };
      shadowMap.render = function (lights, ...rest) {
        if (shadowMap.enabled && lights.length > 0 && (shadowMap.autoUpdate || shadowMap.needsUpdate)) shadow += 1;
        return shadows.call(this, lights, ...rest);
      };
      r.draw = function () {
        drawn = performance.now();
        draw.call(r);
        drew = performance.now();
        ({ calls, triangles } = info.render);
      };
      r.tick = () => {
        const now = performance.now();
        move((now - started) / 1000);
        shadow = 0;
        began = performance.now();
        tick();
        const { width, height } = size();
        frames.push([last === null ? null : short(now - last), short(drawn - began), short(drew - drawn), short(performance.now() - began), short(r.renderer.getPixelRatio() / r.fullPixelRatio), shadow, width, height, calls, triangles]);
        last = now;
      };
      await pause(seconds * 1000);
    } finally {
      undo(back);
    }
    return {
      seconds, timer: r.gpuTimer.supported, columns: ['interval', 'update', 'submit', 'cpu', 'scale', 'shadows', 'width', 'height', 'calls', 'triangles'], frames, gpu,
      lost: { disjoint: r.gpuTimer.lost.disjoint - lost.disjoint, skipped: r.gpuTimer.lost.skipped - lost.skipped }
    };
  }

  /** The loop at rest, and while the camera is dragged to and fro. */
  async function loop({ seconds, swing }) {
    const back = keepCamera(), { camera, controls } = r;
    await pause(1500);
    const given = inputs(), rest = await watch(seconds);
    const arm = camera.position.clone().sub(controls.target), spoke = arm.clone(), up = camera.up.clone();
    let turn;
    controls.dispatchEvent({ type: 'start' });
    try {
      turn = await watch(seconds, (time) => {
        spoke.copy(arm).applyAxisAngle(up, Math.sin(time * 1.2) * swing);
        camera.position.copy(controls.target).add(spoke);
        r.wake();
      });
    } finally {
      undo([() => controls.dispatchEvent({ type: 'end' }), back, () => r.wake()]);
    }
    return { inputs: given, rest, turn };
  }

  async function walk({ seconds }, { settleMs }) {
    document.querySelector('[data-mode=walk]').click();
    await until(() => lab.walk && lab.settled, 'the walk', settleMs);
    await pause(2500);
    const given = inputs(), started = performance.now();
    const steering = setInterval(() => lab.walk.mode.steer(Math.sin((performance.now() - started) / 2600) * 0.7, 1, true), 60);
    try {
      const watched = await watch(seconds);
      r.tick();
      return { inputs: given, walk: watched, picture: picture() };
    } finally {
      clearInterval(steering);
      lab.walk?.mode.steer(0, 0, false);
    }
  }

  function card() {
    const told = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(told ? told.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  }

  return { open, quality, fixed, loop, walk, card, inputs };
})();
