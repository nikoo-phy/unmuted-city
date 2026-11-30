(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const audio = window.cityAudio;
  const places = {
    tram: { name: 'Kennedy Town Tram Terminus', en: 'CATCHICK STREET', x: 20, y: 48, description: 'At the western end of Hong Kong’s tramway, double-decker trams finish their run on Catchick Street. The bell, the curve of the rails and the pause at the platform are part of the neighbourhood’s daily rhythm.', position: '50% 55%' },
    terminus: { name: 'Kennedy Town Bus Terminus', en: 'SHING SAI ROAD', x: 70, y: 21, description: 'Near the waterfront, buses arrive, wait and set off again. For people coming home or changing routes, the terminus is both the end of one journey and the start of another.' },
    garden: { name: 'Catchick Street Garden', en: 'CATCHICK STREET', x: 24, y: 38, description: 'The playground and its small patch of greenery sit close to the tram terminus and surrounding apartment blocks. Street traffic is still within earshot, even inside the garden.' },
    waterfront: { name: 'Belcher Bay Promenade', en: 'KENNEDY TOWN WATERFRONT', x: 81, y: 10, description: 'People stop along the harbour to sit, walk and look across the water. The open waterfront brings wind, waves and passing vessels into earshot of a dense residential neighbourhood.' },
    marketStall: { name: 'Smithfield Market: Stalls', en: 'COOKED FOOD CENTRE', x: 72, y: 75, description: 'At the cooked food stalls, the work of making a meal is on display. Chopping boards, fans and orders called across a counter mark the pace of a busy service.' },
    marketHall: { name: 'Smithfield Market: Dining Hall', en: 'COOKED FOOD CENTRE', x: 77, y: 67, description: 'Beyond the stalls, the dining hall is a place to sit down and eat. Bowls, moving chairs and conversations mingle in a room shared by diners.' }
  };
  const options = {
    tram: ['terminus', 'garden'],
    terminus: ['waterfront', 'marketStall'],
    garden: ['waterfront', 'marketHall']
  };
  const zones = [
    { id: 'entrance', name: 'Entrance', x: 17, y: 75 },
    { id: 'table', name: 'Listening table', x: 53, y: 57 },
    { id: 'screen', name: 'Screen', x: 74, y: 31 },
    { id: 'other', name: 'Elsewhere', x: 82, y: 79 }
  ];
  const legacyZoneIds = { '入口': 'entrance', '装置台': 'table', '弧幕旁': 'screen', '其他位置': 'other' };
  const blank = { x: 52, y: 82 };
  const state = { stage: 'welcome', mode: null, path: [], current: null, previewed: new Set(), request: 0, activeZone: null, attempt: 0 };
  let archiveURL, archivePlayingId, draftURL, draft, recorder, recordTimer, endingTimer, dbPromise;
  const initialMusic = .88;
  const initialSurroundings = .13;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const waveState = { time: 0, sampledAt: 0, energy: 0, target: 0, phase: 0, canvas: null };

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function button(label, className, action) {
    const node = element('button', className, label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function notify(message) {
    $('journey-status').textContent = message;
  }

  function setEntryLabel(label, arrow) {
    const icon = element('span', '', arrow);
    icon.setAttribute('aria-hidden', 'true');
    $('enter').replaceChildren(document.createTextNode(label + ' '), icon);
  }

  function stopSource() {
    state.request++;
    audio.stop();
    paintPlayer();
  }

  function paintPlayer() {
    const playing = Boolean(audio.playing);
    $('source-play').setAttribute('aria-pressed', String(playing));
    $('source-play').firstChild.nodeValue = playing ? '■ ' : '▶ ';
    $('source-play').querySelector('span').textContent = playing ? 'Stop sound' : 'Play sound';
  }

  async function play(id, duration, onDone) {
    if (state.stage === 'ending' || state.stage === 'archive') return;
    const request = ++state.request;
    try {
      const result = await audio.play(id, duration, () => {
        if (state.request !== request) return;
        paintPlayer();
        onDone?.();
      });
      if (state.request !== request || result.interrupted) return;
      paintPlayer();
      return result;
    } catch {
      if (state.request === request) notify('The sound could not play. Check your browser’s audio settings.');
    }
  }

  async function listenAtWelcome(mode) {
    const micStatus = $('mic-status');
    const attempt = ++state.attempt;
    $('enter').disabled = true;
    $('demo').disabled = true;
    micStatus.textContent = '';
    try {
      audio.audible = true;
      await audio.start();
      if (mode === 'live') {
        try { await audio.connectMic(); }
        catch { mode = 'demo'; }
      }
      if (state.attempt !== attempt) return;
      if (mode === 'demo') await audio.startDemoWaveform();
      if (state.attempt !== attempt) return;
      state.mode = mode;
      state.stage = 'headphones';
      setEntryLabel('Open the map', '→');
      $('demo').hidden = true;
    } catch {
      if (state.attempt !== attempt) return;
      audio.reset();
      micStatus.textContent = 'Audio could not start. Check your browser’s sound settings and try again.';
    } finally {
      if (state.attempt === attempt) {
        $('enter').disabled = false;
        $('demo').disabled = false;
      }
    }
  }

  $('enter').addEventListener('click', () => {
    if (state.stage === 'headphones') {
      audio.stopDemoWaveform();
      $('welcome').hidden = true;
      $('journey').hidden = false;
      visit('tram');
      $('journey-title').focus();
    } else listenAtWelcome('live');
  });
  $('demo').addEventListener('click', () => listenAtWelcome('demo'));
  $('guide').addEventListener('click', () => $('instructions').showModal());
  $('close-guide').addEventListener('click', () => $('instructions').close());

  function setMusic(level) {
    audio.musicLevel = level;
    $('music-level').value = level * 100;
    audio.levels();
  }

  $('music-level').addEventListener('input', event => setMusic(Number(event.target.value) / 100));
  function setSurroundings(level) {
    audio.environmentLevel = level;
    $('environment-level').value = level * 100;
    audio.levels();
  }
  $('environment-level').addEventListener('input', event => setSurroundings(Number(event.target.value) / 100));
  $('sound-toggle').addEventListener('click', () => {
    audio.muted = !audio.muted;
    $('archive-player').muted = audio.muted;
    $('sound-toggle').setAttribute('aria-pressed', String(audio.muted));
    $('sound-toggle').setAttribute('aria-label', audio.muted ? 'Unmute' : 'Mute');
    $('sound-toggle').querySelector('span').textContent = audio.muted ? 'Muted' : 'Sound on';
    audio.levels();
  });
  $('source-play').addEventListener('click', () => {
    if (audio.playing) stopSource();
    else if (state.stage === 'map') play(state.current);
    else if (state.stage === 'question' || state.stage === 'final') play('live');
  });
  $('stereo-test').addEventListener('click', async event => {
    const trigger = event.currentTarget;
    const status = $('stereo-status');
    if (audio.muted) {
      status.hidden = false;
      status.textContent = 'Turn sound on to test your headphones.';
      return;
    }
    const attempt = state.attempt;
    trigger.disabled = true;
    status.hidden = false;
    try {
      await audio.checkStereo(ear => { status.textContent = 'Playing: ' + ear; });
      if (attempt === state.attempt) status.textContent = 'If both tones played in both ears, check that mono audio is off on your device.';
    } catch {
      if (attempt === state.attempt) status.textContent = 'The headphone test could not play.';
    } finally {
      if (attempt === state.attempt && !['ending', 'archive'].includes(state.stage)) trigger.disabled = false;
    }
  });

  function visit(id) {
    state.stage = 'map';
    state.current = id;
    state.path.push(id);
    state.previewed.clear();
    $('stereo-guide').hidden = false;
    renderMap();
    renderPlace();
    play(id).then(result => {
      if (!result || state.current !== id || state.stage !== 'map') return;
      const label = $('story').querySelector('.source-label');
      if (label) label.textContent = result.authentic ? 'Field recording · Right channel' : 'Demo soundscape · Right channel';
    });
  }

  function storyFrame({ kicker, heading, photo, position, copy, effect }) {
    const root = $('story');
    root.replaceChildren();
    if (photo) {
      const img = element('img', 'place-photo');
      img.src = 'assets/' + photo + '.jpg';
      img.alt = heading;
      if (position) img.style.objectPosition = position;
      root.append(img, element('p', 'photo-cap', kicker));
    }
    const body = element('div', 'story-inner');
    if (!photo) body.append(element('p', 'eyebrow', kicker));
    const title = element('h3', '', heading);
    title.tabIndex = -1;
    body.append(title);
    if (copy) body.append(element('p', 'story-copy', copy));
    if (effect) body.append(element('p', 'scene-effect', effect));
    root.append(body);
    return { body, title };
  }

  function renderPlace() {
    const id = state.current;
    const place = places[id];
    const { body, title } = storyFrame({ kicker: place.en, heading: place.name, photo: id, position: place.position, copy: place.description });
    body.append(element('small', 'source-label', 'Demo soundscape · Right channel'));
    if (!options[id]) {
      body.append(
        element('h4', '', 'One sound remains'),
        element('p', 'story-copy', 'This time, you’re locating a sound rather than choosing a route. Listen to the clip, then tap the highlighted point you think it comes from.'),
        button('Listen to the final sound', 'primary final-clip', askLocation)
      );
      title.focus({ preventScroll: true });
      return;
    }
    body.append(element('h4', '', 'Which sound will you follow?'));
    const list = element('div', 'options');
    options[id].forEach((target, index) => {
      const letter = String.fromCharCode(65 + index);
      const row = element('div', 'option');
      const preview = button('', 'preview', async () => {
        const result = await play(target, 3, () => preview.classList.remove('here'));
        if (!result || state.stage !== 'map' || state.current !== id) return;
        state.previewed.add(target);
        choose.disabled = false;
        for (const node of list.querySelectorAll('.preview')) node.classList.toggle('here', node === preview && audio.playing === target);
      });
      const shortcut = element('span', 'letter', letter);
      shortcut.setAttribute('aria-hidden', 'true');
      preview.append(shortcut, element('span', '', 'Preview sound ' + letter));
      const choose = button('Follow →', 'secondary', () => visit(target));
      choose.disabled = !state.previewed.has(target);
      choose.setAttribute('aria-label', 'Follow sound ' + letter);
      row.append(preview, choose);
      list.append(row);
    });
    body.append(list);
    if (state.path.length > 1) title.focus({ preventScroll: true });
  }

  function askLocation() {
    state.stage = 'question';
    $('mix-tip').hidden = true;
    renderMap();
    const { body, title } = storyFrame({
      kicker: 'THE FINAL SOUND', heading: 'Where is this sound coming from?',
      copy: 'Listen for a clue about the space. When you’re ready, tap one of the three highlighted pins on the map.'
    });
    const actions = element('div', 'story-actions');
    actions.append(
      button('Lower music and listen again', 'secondary', () => {
        setMusic(.06);
        setSurroundings(Math.max(audio.environmentLevel, .6));
        play('live');
      })
    );
    const status = element('p', 'prompt-status');
    status.id = 'answer-hint';
    status.setAttribute('role', 'status');
    body.append(actions, status);
    if (matchMedia('(max-width: 680px)').matches) {
      const firstPin = $('pins').querySelector('.guess-pin');
      firstPin?.focus({ preventScroll: true });
      $('map-body').scrollIntoView({ block: 'nearest' });
    } else {
      title.focus({ preventScroll: true });
    }
    setSurroundings(Math.max(audio.environmentLevel, .38));
    play('live');
  }

  function chooseLocation(id, pin) {
    if (id === 'unknown') reveal();
    else {
      pin.classList.add('tried');
      pin.setAttribute('aria-label', pin.textContent + ': ' + places[id].name + ', already tried');
      $('route-history').textContent = 'Try another highlighted pin';
      $('answer-hint').textContent = 'Try another pin. Can you match anything you hear to what’s around you?';
      play('live');
    }
  }

  function reveal() {
    state.stage = 'final';
    renderMap();
    const { body, title } = storyFrame({
      kicker: 'YOU ARE HERE', heading: 'The last stop is here.',
      copy: state.mode === 'live' && audio.stream?.active
        ? 'That sound came from the room you’re in. It was part of the opening waveform, too.'
        : 'In the full experience, this final sound comes from the room you’re in. The demo uses a simulated room sound.',
      effect: 'Take off your headphones. Give this room five seconds.'
    });
    const actions = element('div', 'story-actions');
    actions.append(button('Listen for five seconds', 'primary', startEnding));
    body.append(roomWave(), actions);
    title.focus({ preventScroll: true });
  }

  function startEnding() {
    state.stage = 'ending';
    audio.audible = false;
    setMusic(0);
    stopSource();
    $('source-play').disabled = true;
    $('stereo-test').disabled = true;
    $('music-level').disabled = true;
    $('environment-level').disabled = true;
    const { body, title } = storyFrame({ kicker: 'HERE, NOW', heading: 'Listen to this room.', copy: 'Notice one sound you missed a moment ago.' });
    const count = element('p', 'ending-count', '00:05');
    const actions = element('div', 'story-actions');
    actions.append(count);
    body.append(roomWave(), actions);
    title.focus({ preventScroll: true });
    const start = performance.now();
    endingTimer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil(5 - (performance.now() - start) / 1000));
      count.textContent = '00:0' + remaining;
      if (!remaining) {
        clearInterval(endingTimer);
        showArchive();
      }
    }, 100);
  }

  function canvasSize(canvas) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * ratio);
    const h = Math.round(rect.height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
  }

  function renderMap() {
    const inRoom = ['final', 'ending', 'archive'].includes(state.stage);
    $('map-body').classList.toggle('room-map', inRoom);
    const mapImage = $('map-image');
    if (inRoom) {
      mapImage.setAttribute('role', 'img');
      mapImage.setAttribute('aria-label', 'Installation concept showing a curved street projection and the listening table');
    } else {
      mapImage.removeAttribute('role');
      mapImage.removeAttribute('aria-label');
    }
    const guessing = state.stage === 'question';
    $('map-title').textContent = inRoom ? 'HERE, NOW' : 'KENNEDY TOWN';
    $('map-credit').textContent = inRoom ? 'Installation concept image' : 'Map © AMap';
    $('route-history').textContent = guessing ? 'Tap a highlighted pin' : state.stage === 'archive'
      ? 'Choose an area to hear recordings' : inRoom ? 'The installation' : 'Stops explored: ' + state.path.length;
    const marks = $('pins');
    marks.replaceChildren();
    if (inRoom) {
      for (const zone of state.stage === 'archive' ? zones : []) {
        const marker = button(zone.name, 'pin', () => {
          if (state.stage === 'archive') {
            state.activeZone = state.activeZone === zone.id ? null : zone.id;
            $('archive-zone').value = zone.id;
            renderClips();
          }
        });
        marker.style.left = zone.x + '%';
        marker.style.top = zone.y + '%';
        marks.append(marker);
      }
    } else {
      const found = state.path.map(id => places[id]);
      const masks = found.map(loc => 'radial-gradient(ellipse 29% 26% at ' + loc.x + '% ' + loc.y + '%, #000 3%, #000 27%, #0007 62%, transparent 100%)');
      if (guessing) masks.push('radial-gradient(ellipse 12% 14% at 52% 82%, #0009, transparent 100%)');
      for (let i = 1; i < found.length; i++) {
        for (let step = 1; step < 5; step++) {
          const x = found[i - 1].x + (found[i].x - found[i - 1].x) * step / 5;
          const y = found[i - 1].y + (found[i].y - found[i - 1].y) * step / 5;
          masks.push('radial-gradient(ellipse 11% 10% at ' + x + '% ' + y + '%, #000b, transparent 100%)');
        }
      }
      mapImage.style.maskImage = masks.join(',');
      found.forEach((loc, index) => {
        const id = state.path[index];
        const candidate = guessing && (index === 0 || index === found.length - 1);
        const className = 'pin' + (candidate ? ' guess-pin' : !guessing && id === state.current ? ' current' : '');
        const label = candidate ? (index === 0 ? 'A' : 'C') : String(index + 1).padStart(2, '0');
        const marker = button(label, className, event => {
          if (state.stage === 'map') play(id);
          else if (candidate) chooseLocation(id, event.currentTarget);
        });
        marker.disabled = guessing && !candidate;
        marker.setAttribute('aria-label', candidate ? label + ': ' + loc.name : loc.name);
        marker.style.left = loc.x + '%';
        marker.style.top = loc.y + '%';
        marks.append(marker);
      });
      if (guessing) {
        const marker = button('B', 'pin guess-pin', () => chooseLocation('unknown'));
        marker.setAttribute('aria-label', 'B: Unnamed point');
        marker.style.left = blank.x + '%';
        marker.style.top = blank.y + '%';
        marks.append(marker);
      }
    }
    drawRoute();
  }

  function drawRoute() {
    const sized = canvasSize($('route'));
    if (!sized) return;
    const { ctx, w, h } = sized;
    ctx.clearRect(0, 0, w, h);
    if (['final', 'ending', 'archive'].includes(state.stage)) return;
    const points = state.path.map(id => places[id]);
    ctx.beginPath();
    ctx.strokeStyle = '#d97245';
    ctx.shadowColor = '#d97245';
    ctx.shadowBlur = 9;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 5]);
    points.forEach((point, index) => {
      const x = w * point.x / 100;
      const y = h * point.y / 100;
      if (index) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function roomWave() {
    const canvas = element('canvas', 'room-wave');
    canvas.id = 'room-wave';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', state.mode === 'live' ? 'Room sound waveform' : 'Room sound waveform, demo');
    return canvas;
  }

  function drawWave(time) {
    requestAnimationFrame(drawWave);
    const canvas = $('welcome').hidden ? $('room-wave') : $('wave');
    if (!canvas) return;
    const sized = canvasSize(canvas);
    if (!sized) return;
    const { ctx, w, h } = sized;
    ctx.clearRect(0, 0, w, h);
    const opening = canvas.id === 'wave';
    const analyser = opening ? audio.openingAnalyser : audio.analyser;
    const samples = opening ? audio.openingSamples : audio.samples;
    const active = audio.context?.state === 'running' && analyser && (opening || audio.stream?.active);
    if (waveState.canvas !== canvas) {
      Object.assign(waveState, { canvas, time, sampledAt: 0, energy: 0, target: 0, phase: 0 });
    }
    const elapsed = Math.min(Math.max(0, time - waveState.time), 60);
    waveState.time = time;
    if (time - waveState.sampledAt > 100) {
      waveState.sampledAt = time;
      if (active) {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        waveState.target = Math.min(1, Math.sqrt(sum / samples.length) * (opening ? 8 : 12));
      } else {
        waveState.target = 0;
      }
    }
    const response = waveState.target > waveState.energy ? 460 : 950;
    waveState.energy += (waveState.target - waveState.energy) * (1 - Math.exp(-elapsed / response));
    if (!reduceMotion.matches && active) waveState.phase += elapsed * .00062;
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#ece3d238';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      ctx.strokeStyle = ['#d97245', '#8fbcb8b0', '#ece3d277'][layer];
      ctx.shadowColor = '#d9724580';
      ctx.shadowBlur = 5 - layer;
      for (let i = 0; i <= 220; i++) {
        const p = i / 220;
        const shape = Math.sin(Math.PI * p) ** 1.35;
        const phase = waveState.phase - layer * .29;
        const curve = .72 * Math.sin(p * 13 - phase) + .28 * Math.sin(p * 22 + phase * .55);
        const signal = waveState.energy * curve * (reduceMotion.matches ? .19 : .34);
        const x = w * p;
        const y = h * (.5 + shape * Math.max(-.46, Math.min(.46, signal * (1 + layer * .15))));
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  }

  function database() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('Storage unavailable'));
      const request = indexedDB.open('unmuted-city-archive', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('clips', { keyPath: 'id', autoIncrement: true });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  }

  async function archiveOperation(mode, action) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('clips', mode);
      const request = action(transaction.objectStore('clips'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  function showArchive() {
    state.stage = 'archive';
    renderMap();
    const { body, title } = storyFrame({
      kicker: 'THE ROOM ARCHIVE', heading: 'Leave eight seconds for the next listener.',
      copy: 'Find a spot in the room. Listen for a moment, then record eight seconds and leave a cue for the next listener.'
    });
    const form = element('form', 'archive-form');
    const zone = element('select');
    zone.id = 'archive-zone';
    zone.setAttribute('aria-label', 'Recording area');
    for (const item of zones) {
      const option = element('option', '', item.name);
      option.value = item.id;
      zone.append(option);
    }
    const note = element('input');
    note.type = 'text';
    note.maxLength = 80;
    note.placeholder = 'For example: listen after the door closes';
    note.setAttribute('aria-label', 'A cue for the next listener');
    const row = element('div', 'archive-row');
    row.append(zone, note);
    const record = button('Record 8 seconds', 'secondary', () => recordClip(record, save, preview, result));
    const upload = element('input');
    upload.type = 'file';
    upload.accept = 'audio/*,.m4a,.mp3,.wav,.ogg,.webm';
    upload.setAttribute('aria-label', 'Upload an existing audio clip');
    upload.addEventListener('change', () => {
      const file = upload.files[0];
      if (file && file.size <= 5 * 1024 * 1024) {
        setDraft(file, preview, save);
        result.textContent = 'Preview your clip before saving. Aim for about eight seconds.';
      } else if (file) {
        setDraft(null, preview, save);
        result.textContent = 'Choose an audio file under 5 MB.';
      }
    });
    const preview = element('audio');
    preview.controls = true;
    preview.hidden = true;
    preview.setAttribute('aria-label', 'Preview your recording');
    const consentLabel = element('label');
    const consent = element('input');
    consent.type = 'checkbox';
    consent.required = true;
    consentLabel.append(consent, ' I agree to let visitors play this clip on this device during the exhibition.');
    const save = element('button', 'primary', 'Leave this sound');
    save.type = 'submit';
    save.disabled = true;
    const result = element('p', 'prompt-status');
    result.setAttribute('role', 'status');
    form.append(element('p', 'muted', 'Clips stay in this browser. Avoid recording identifiable private conversations.'), row, record, upload, preview, consentLabel, save, result);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!draft || !consent.checked) return;
      save.disabled = true;
      const toSave = draft;
      try {
        await archiveOperation('readwrite', store => store.add({ zone: zone.value, note: note.value.trim(), body: toSave, created: Date.now() }));
        if (state.stage !== 'archive') return;
        state.activeZone = null;
        note.value = '';
        upload.value = '';
        consent.checked = false;
        setDraft(null, preview, save);
        result.textContent = 'Saved. The next listener can play it below.';
        renderClips();
      } catch {
        if (state.stage !== 'archive') return;
        result.textContent = 'Could not save the clip. Check your browser’s storage settings and try again.';
        save.disabled = false;
      }
    });
    const clipsTitle = element('h4', '', 'Sounds left by visitors');
    clipsTitle.id = 'clips-title';
    const clips = element('ul', 'clip-list');
    clips.id = 'clip-list';
    body.append(form, clipsTitle, clips);
    title.focus({ preventScroll: true });
    renderClips();
  }

  function setDraft(blob, preview, save) {
    if (draftURL) URL.revokeObjectURL(draftURL);
    draftURL = blob ? URL.createObjectURL(blob) : null;
    draft = blob;
    preview.pause();
    preview.hidden = !blob;
    if (blob) preview.src = draftURL;
    else preview.removeAttribute('src');
    save.disabled = !blob;
  }

  async function recordClip(button, save, preview, status) {
    if (!window.MediaRecorder) {
      status.textContent = 'Recording is unavailable in this browser. You can upload an audio file.';
      return;
    }
    button.disabled = true;
    const attempt = state.attempt;
    let ownedStream;
    try {
      const stream = audio.stream?.active ? audio.stream : (ownedStream = await navigator.mediaDevices.getUserMedia({ audio: true }));
      if (attempt !== state.attempt) {
        ownedStream?.getTracks().forEach(track => track.stop());
        return;
      }
      const chunks = [];
      const rec = recorder = new MediaRecorder(stream);
      rec.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      rec.onstop = () => {
        ownedStream?.getTracks().forEach(track => track.stop());
        if (recorder === rec) recorder = null;
        if (attempt !== state.attempt || state.stage !== 'archive') return;
        button.disabled = false;
        if (!chunks.length) {
          status.textContent = 'No sound was recorded. Please try again.';
          return;
        }
        const blob = new Blob(chunks, { type: rec.mimeType || chunks[0].type });
        setDraft(blob, preview, save);
        status.textContent = 'Recording complete. Preview, record again or save.';
      };
      rec.start();
      status.textContent = 'Recording… It will stop after eight seconds.';
      recordTimer = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 8000);
    } catch {
      ownedStream?.getTracks().forEach(track => track.stop());
      if (attempt !== state.attempt) return;
      status.textContent = 'Could not access the microphone. Check permissions or upload an audio file.';
      button.disabled = false;
    }
  }

  async function renderClips() {
    const list = $('clip-list');
    if (!list) return;
    list.replaceChildren();
    const zone = state.activeZone;
    $('clips-title').textContent = zones.find(item => item.id === zone)?.name || 'Sounds left by visitors';
    try {
      const clips = await archiveOperation('readonly', store => store.getAll());
      if (state.stage !== 'archive' || zone !== state.activeZone || !list.isConnected) return;
      const visible = clips.filter(clip => !zone || (legacyZoneIds[clip.zone] || clip.zone) === zone).reverse();
      if (!visible.length) list.append(element('li', '', 'There are no recordings for this area yet.'));
      for (const clip of visible) {
        const row = element('li');
        const time = new Date(clip.created).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        const zoneId = legacyZoneIds[clip.zone] || clip.zone;
        const label = zones.find(item => item.id === zoneId)?.name || 'Elsewhere';
        row.append(element('span', '', label + ' · ' + time + (clip.note ? ' · ' + clip.note : '')));
        const actions = element('div', 'recording-actions');
        actions.append(button('Play ▶', 'secondary', async event => {
          const trigger = event.currentTarget;
          const player = $('archive-player');
          player.pause();
          if (archiveURL) URL.revokeObjectURL(archiveURL);
          archiveURL = URL.createObjectURL(clip.body);
          archivePlayingId = clip.id;
          player.src = archiveURL;
          try {
            await player.play();
          } catch {
            notify('This recording could not play.');
            trigger.textContent = 'Could not play';
          }
        }));
        const remove = button('Delete', 'text-button', async () => {
          const confirmation = $('delete-recording');
          $('delete-description').textContent = label + ' · ' + time + '. This removes the clip from this browser.';
          confirmation.returnValue = 'cancel';
          confirmation.showModal();
          await new Promise(resolve => confirmation.addEventListener('close', resolve, { once: true }));
          if (confirmation.returnValue !== 'delete') return;
          remove.disabled = true;
          try {
            await archiveOperation('readwrite', store => store.delete(clip.id));
            if (archivePlayingId === clip.id) {
              const player = $('archive-player');
              player.pause();
              player.removeAttribute('src');
              if (archiveURL) URL.revokeObjectURL(archiveURL);
              archiveURL = archivePlayingId = null;
            }
            renderClips();
          } catch {
            remove.textContent = 'Delete failed';
            remove.disabled = false;
          }
        });
        remove.setAttribute('aria-label', 'Delete recording: ' + label + ' · ' + time);
        actions.append(remove);
        row.append(actions);
        list.append(row);
      }
    } catch {
      list.append(element('li', '', 'This browser could not read the room archive.'));
    }
  }

  function restart() {
    state.attempt++;
    clearTimeout(recordTimer);
    clearInterval(endingTimer);
    if (recorder?.state === 'recording') recorder.stop();
    $('archive-player').pause();
    $('archive-player').removeAttribute('src');
    if (archiveURL) URL.revokeObjectURL(archiveURL);
    if (draftURL) URL.revokeObjectURL(draftURL);
    archiveURL = draftURL = null;
    archivePlayingId = null;
    draft = null;
    stopSource();
    audio.reset();
    setMusic(initialMusic);
    setSurroundings(initialSurroundings);
    Object.assign(state, { stage: 'welcome', mode: null, path: [], current: null, activeZone: null });
    $('story').replaceChildren();
    for (const id of ['enter', 'demo', 'source-play', 'music-level', 'environment-level', 'stereo-test']) $(id).disabled = false;
    setEntryLabel('Start listening', '↗');
    $('mix-tip').hidden = false;
    $('stereo-status').hidden = true;
    $('stereo-guide').hidden = true;
    $('mic-status').textContent = '';
    $('demo').hidden = false;
    $('journey').hidden = true;
    $('welcome').hidden = false;
    $('enter').focus();
    window.scrollTo(0, 0);
  }

  $('restart').addEventListener('click', restart);
  $('home').addEventListener('click', event => {
    if (location.hash !== '#explore') return;
    event.preventDefault();
    history.pushState(null, '', location.pathname + location.search);
    syncMode(true);
  });

  function syncMode(focus) {
    const exploring = location.hash === '#explore';
    $('mode-select').hidden = exploring;
    $('guide').hidden = $('sound-toggle').hidden = !exploring;
    if (exploring) {
      $('explore-nav').setAttribute('aria-current', 'page');
      $('welcome').hidden = !$('journey').hidden;
      if (focus) $('hero-title').focus();
    } else {
      if (state.stage !== 'welcome' || $('enter').disabled) restart();
      $('welcome').hidden = true;
      $('journey').hidden = true;
      $('explore-nav').removeAttribute('aria-current');
      if (focus) $('site-title').focus();
    }
  }

  window.addEventListener('hashchange', () => syncMode(true));
  window.addEventListener('pagehide', () => {
    $('archive-player').pause();
    audio.reset();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      restart();
      syncMode(false);
    }
  });
  syncMode(false);
  new ResizeObserver(drawRoute).observe($('map-body'));
  requestAnimationFrame(drawWave);
})();
