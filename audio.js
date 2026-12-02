(() => {
  'use strict';

  const locationFiles = {
    tram: 'tram', terminus: 'terminus', garden: 'garden',
    waterfront: 'waterfront', marketStall: 'market-stall', marketHall: 'market-hall',
    davis: 'davis', smithfield: 'smithfield', winstons: 'winstons', waterfrontOld: 'waterfront-original'
  };
  // Add original recordings to assets/audio using the filenames above.
  const musicGain = 2.35;
  const audio = {
    context: null, stream: null, source: null, playing: null, sequence: 0, cache: {},
    muted: false, audible: false, musicLevel: .88, environmentLevel: .13
  };

  audio.start = async function () {
    if (this.context?.state === 'closed') this.context = null;
    if (!this.context) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) throw new Error('AudioContext unavailable');
      const ctx = this.context = new Context();
      this.left = ctx.createGain();
      this.right = ctx.createGain();
      for (const bus of [this.left, this.right]) {
        bus.channelCount = 1;
        bus.channelCountMode = 'explicit';
        bus.channelInterpretation = 'speakers';
      }
      this.left.gain.value = this.musicLevel * musicGain;
      this.right.gain.value = this.environmentLevel * .70;
      this.liveGain = ctx.createGain();
      this.liveGain.gain.value = 0;
      this.master = ctx.createGain();
      this.master.channelCount = 2;
      this.master.channelCountMode = 'explicit';
      this.master.channelInterpretation = 'discrete';
      this.master.gain.value = this.audible && !this.muted ? .7 : 0;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.samples = new Float32Array(this.analyser.fftSize);
      this.openingAnalyser = ctx.createAnalyser();
      this.openingAnalyser.fftSize = 512;
      this.openingSamples = new Float32Array(this.openingAnalyser.fftSize);

      const stereo = this.stereo = ctx.createChannelMerger(2);
      try {
        if (ctx.destination.maxChannelCount >= 2) ctx.destination.channelCount = 2;
      } catch {
        // Some mobile browsers manage the output format for the active device.
      }
      this.left.connect(stereo, 0, 0);
      this.right.connect(stereo, 0, 1);
      this.liveGain.connect(this.right);
      stereo.connect(this.master).connect(ctx.destination);
      const music = this.music = ctx.createBufferSource();
      music.buffer = makeMusic(ctx);
      music.loop = true;
      music.connect(this.left);
      music.connect(this.openingAnalyser);
      music.start();
      this.levels();
    }
    if (this.context.state !== 'running') await this.context.resume();
  };

  audio.connectMic = async function () {
    if (this.stream?.getAudioTracks().some(track => track.readyState === 'live')) return this.stream;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone unavailable');
    const context = this.context;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
    });
    if (this.context !== context || !context || context.state === 'closed') {
      stream.getTracks().forEach(track => track.stop());
      throw new Error('Session ended');
    }
    this.stream = stream;
    this.micNode?.disconnect();
    this.micNode = this.context.createMediaStreamSource(stream);
    this.micNode.connect(this.analyser);
    this.micNode.connect(this.openingAnalyser);
    this.micNode.connect(this.liveGain);
    return stream;
  };

  audio.startDemoWaveform = async function () {
    const context = this.context;
    const { buffer } = await this.bufferFor('room');
    if (!context || this.context !== context) return;
    this.stopDemoWaveform();
    const source = this.demoWaveform = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this.openingAnalyser);
    source.start();
  };

  audio.stopDemoWaveform = function () {
    if (!this.demoWaveform) return;
    this.demoWaveform.stop();
    this.demoWaveform.disconnect();
    this.demoWaveform = null;
  };

  audio.levels = function () {
    if (!this.context) return;
    const now = this.context.currentTime;
    this.left.gain.setTargetAtTime(this.checking ? 0 : this.musicLevel * musicGain, now, .05);
    this.right.gain.setTargetAtTime(this.checking ? 0 : this.environmentLevel * .70, now, .05);
    this.master.gain.setTargetAtTime(this.audible && !this.muted ? .7 : 0, now, .03);
  };

  audio.checkStereo = async function (onStep) {
    if (this.checking) return;
    await this.start();
    const context = this.context;
    this.checking = true;
    this.levels();
    try {
      for (const [channel, label] of ['Left ear', 'Right ear'].entries()) {
        if (this.context !== context) break;
        onStep(label);
        await new Promise(resolve => {
          const tone = context.createOscillator();
          const level = context.createGain();
          const now = context.currentTime + .14;
          level.gain.value = 0;
          level.gain.setValueAtTime(0, now);
          level.gain.linearRampToValueAtTime(.13, now + .05);
          level.gain.setValueAtTime(.13, now + .42);
          level.gain.linearRampToValueAtTime(0, now + .63);
          tone.frequency.value = channel === 0 ? 440 : 660;
          tone.connect(level).connect(this.stereo, 0, channel);
          const finish = () => {
            clearTimeout(timeout);
            tone.onended = null;
            tone.disconnect();
            level.disconnect();
            resolve();
          };
          const timeout = setTimeout(finish, 3000);
          tone.onended = finish;
          tone.start(now);
          tone.stop(now + .64);
        });
      }
    } finally {
      if (this.context === context) {
        this.checking = false;
        this.levels();
      }
    }
  };

  audio.stop = function () {
    this.sequence++;
    if (!this.context) return;
    this.liveGain.gain.setTargetAtTime(0, this.context.currentTime, .025);
    if (this.source) {
      const source = this.source;
      this.source = null;
      try { source.stop(); } catch {}
      source.disconnect();
    }
    this.playing = null;
  };

  audio.reset = function () {
    this.audible = false;
    this.checking = false;
    this.stop();
    this.stopDemoWaveform();
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.music?.stop();
    this.music = null;
    this.context?.close().catch(() => {});
    this.context = null;
    this.micNode = null;
    this.cache = {};
  };

  audio.bufferFor = function (id) {
    if (this.cache[id]) return this.cache[id];
    this.cache[id] = getScene(this.context, id);
    return this.cache[id];
  };

  async function getScene(ctx, id) {
    if (locationFiles[id] && assets[locationFiles[id]]) {
      try {
        const response = await fetch('assets/audio/' + locationFiles[id] + '.mp3');
        if (response.ok) {
          const decoded = await ctx.decodeAudioData(await response.arrayBuffer());
          return { buffer: decoded, authentic: true };
        }
      } catch {}
    }
    return { buffer: makeScene(ctx, id), authentic: false };
  }

  audio.play = async function (id, duration, onFinished) {
    this.stop();
    const turn = this.sequence;
    await this.start();
    if (this.sequence !== turn) return { interrupted: true };
    this.playing = id;
    if (id === 'live' && this.stream?.getAudioTracks().some(track => track.readyState === 'live')) {
      this.liveGain.gain.setTargetAtTime(.82, this.context.currentTime, .05);
      return { live: true };
    }
    const { buffer, authentic } = await this.bufferFor(id === 'live' ? 'room' : id);
    if (this.sequence !== turn) return { interrupted: true };
    const ctx = this.context;
    const source = ctx.createBufferSource();
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, ctx.currentTime);
    envelope.gain.linearRampToValueAtTime(1, ctx.currentTime + .09);
    source.buffer = buffer;
    source.connect(envelope).connect(this.right);
    const length = Math.min(duration || buffer.duration, buffer.duration);
    envelope.gain.setValueAtTime(1, ctx.currentTime + Math.max(.1, length - .14));
    envelope.gain.linearRampToValueAtTime(0, ctx.currentTime + length);
    source.onended = () => {
      source.disconnect();
      envelope.disconnect();
      if (this.sequence !== turn) return;
      this.source = null;
      this.playing = null;
      onFinished?.();
    };
    this.source = source;
    source.start(0, 0, length);
    return { authentic };
  };

  // List available per-location recordings here when they are supplied.
  const assets = {};
  const TAU = 2 * Math.PI;
  const birds = [0.55, 0.88, 1.68, 3.49, 3.79, 6.3, 6.55, 9.4];
  const tone = (t, hz) => Math.sin(TAU * t * hz);
  const hit = (t, at, decay) => t < at ? 0 : Math.exp(-(t - at) / decay);
  const swell = (t, at, length) => Math.exp(-(((t - at) / length) ** 2));

  function makeMusic(ctx) {
    const seconds = 16;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const track = buffer.getChannelData(0);
    const notes = [261.63, 329.63, 392, 493.88, 440, 329.63, 293.66, 220];
    for (let i = 0; i < track.length; i++) {
      const t = i / ctx.sampleRate;
      let sound = 0;
      for (let offset = 0; offset < 5; offset++) {
        const step = Math.floor(t / .80) - offset;
        const age = t - step * .80;
        const note = notes[(step % notes.length + notes.length) % notes.length];
        const env = Math.min(1, age * 29) * Math.exp(-age * 1.8);
        sound += env * (.14 * tone(age, note) + .028 * tone(age, note * 2.003));
      }
      track[i] = sound * Math.min(1, t * 2, (seconds - t) * 2);
    }
    return buffer;
  }

  function makeScene(ctx, id) {
    const seconds = 11;
    const sampleRate = Math.min(ctx.sampleRate, 24000);
    const buffer = ctx.createBuffer(1, sampleRate * seconds, sampleRate);
    const track = buffer.getChannelData(0);
    let low = 0;
    let slow = 0;
    let seed = [...id].reduce((sum, character) => Math.imul(sum, 31) + character.charCodeAt(0), 32411);
    for (let i = 0; i < track.length; i++) {
      const t = i / sampleRate;
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const noise = (seed / 4294967296) * 2 - 1;
      low += (noise - low) * .17;
      slow += (low - slow) * .012;
      let sound;
      if (id === 'tram') {
        const bell = hit(t, .47, .23) + .95 * hit(t, .93, .26) + .6 * hit(t, 5.3, .3);
        const roll = swell(t, 2.3, 1.1) + .7 * swell(t, 6.1, .9);
        sound = bell * (.25 * tone(t, 782) + .095 * tone(t, 1347) + .07 * tone(t, 1872)) +
          roll * (.55 * slow + low * .16 + .08 * tone(t, 94 - t * 3)) + .065 * low;
      } else if (id === 'terminus') {
        const engine = .09 * tone(t, 51 + 3 * tone(t, .28)) + .04 * tone(t, 103 + 2 * tone(t, .16));
        const door = swell(t, 1.5, .19) + swell(t, 4.8, .26) + swell(t, 8.3, .16);
        sound = engine * (.5 + .5 * swell(t, 3, 2)) + door * low * .63 + .19 * slow;
      } else if (id === 'garden') {
        const chirp = birds.reduce((sum, n) => sum + swell(t, n, .055), 0);
        sound = .30 * low * (.45 + .38 * tone(t, .55)) + .16 * chirp * tone(t, 2450 + 220 * tone(t, 14)) + .14 * slow;
      } else if (id === 'waterfront' || id === 'waterfrontOld') {
        const shift = id === 'waterfrontOld' ? .4 : 0;
        sound = low * (.16 + .48 * swell(t, 1.34 + shift, .8) + .48 * swell(t, 5 + shift, 1) + .2 * swell(t, 8, .75)) + .35 * slow +
          .09 * (swell(t, 1.3, .24) + swell(t, 6.9, .32)) * tone(t, 115);
      } else if (id === 'marketStall' || id === 'marketHall') {
        const stall = id === 'marketStall';
        const tick = hit(t, .56, .034) + hit(t, .86, .032) + hit(t, 1.38, .04) + hit(t, 3.2, .055) + hit(t, 6.35, .05) + hit(t, 8.15, .035);
        const murmur = .09 * slow + low * (.22 + .1 * tone(t, .81));
        sound = murmur + tick * (.14 * noise + .18 * tone(t, stall ? 330 : 1540) + .1 * tone(t, stall ? 759 : 2111));
      } else if (id === 'davis') {
        const pass = swell(t, 2.1, .8) + .6 * swell(t, 7.9, .9);
        const steps = hit(t, .35, .04) + hit(t, .82, .05) + hit(t, 1.29, .07) + hit(t, 6.1, .06);
        sound = .18 * low + pass * (.27 * low + .10 * tone(t, 88 - t * 4)) + .21 * steps * noise;
      } else if (id === 'smithfield') {
        const shutter = swell(t, 1.15, .55) + .5 * swell(t, 7, .4);
        sound = .13 * low + .46 * shutter * (low + .16 * tone(t, 197 + 25 * tone(t, 7))) + .16 * hit(t, 1.9, .13) * noise;
      } else if (id === 'winstons') {
        const cup = hit(t, .78, .09) + hit(t, 1.12, .07) + hit(t, 4.5, .09) + hit(t, 8.3, .04);
        sound = .16 * low + .16 * slow + cup * (.13 * tone(t, 1110) + .10 * tone(t, 1597)) + .22 * swell(t, 5.7, .81) * low;
      } else {
        const air = .09 * low + .055 * tone(t, 73) + .023 * tone(t, 147);
        sound = air * .55 + .27 * slow * (swell(t, 1.3, .1) + swell(t, 2, .1) + swell(t, 6.5, .1)) +
          hit(t, 2.25, .052) * (.074 * tone(t, 253) + .033 * noise);
      }
      track[i] = sound * Math.min(1, t * 24, (seconds - t) * 9);
    }
    return buffer;
  }

  audio.getScene = getScene;
  window.cityAudio = audio;
})();
