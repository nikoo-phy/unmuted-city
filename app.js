(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const audio = window.cityAudio;
  const places = {
    tram: { name: '坚尼地城电车总站', en: 'TRAM TERMINUS', x: 20, y: 48, prompt: '先听一遍。等最响的声音过去，再决定往哪走。', description: '留意声音什么时候靠近，什么时候从身边经过。', position: '50% 55%' },
    terminus: { name: '坚尼地城巴士总站', en: 'BUS TERMINUS', x: 70, y: 21, prompt: '你跟着一个还在移动的声音到了这里。', description: '留意一下停顿。你听到的是离开的声音，还是在等待的声音？' },
    garden: { name: '吉席街花园', en: 'CATCHICK STREET GARDEN', x: 24, y: 38, prompt: '你转进了花园。', description: '把注意力移到比较轻的声音上。街道还留在你听到的声音里吗？' },
    waterfront: { name: '卑路乍湾海滨', en: 'BELCHER BAY PROMENADE', x: 81, y: 10, prompt: '沿着一个起伏的声音走到了海边。', description: '试着分别听最远和最近的声音。哪一层声音更容易抓住你的注意力？' },
    marketStall: { name: '士美非路熟食中心 · 档口', en: 'SMITHFIELD MARKET · STALLS', x: 72, y: 75, prompt: '这些短促的声音把你带到了档口。', description: '留意重复的动作。仅靠这些声音，你能想象这里正在进行怎样的工作吗？' },
    marketHall: { name: '士美非路熟食中心 · 用餐区', en: 'SMITHFIELD MARKET · DINING HALL', x: 77, y: 67, prompt: '你跟着零碎的动静走进了用餐区。', description: '试着在房间的底声里找一个特别清楚的瞬间。它给了你什么线索？' }
  };
  const options = {
    tram: [['terminus', '跟着还在移动的声音'], ['garden', '等最响的一声过去']],
    terminus: [['waterfront', '追随一个起伏的声音'], ['marketStall', '跟上短促、重复的节奏']],
    garden: [['waterfront', '再走向开阔一点的地方'], ['marketHall', '走向那些零碎的动静']]
  };
  const zones = [
    { name: '入口', x: 28, y: 71 },
    { name: '装置台', x: 47, y: 46 },
    { name: '弧幕旁', x: 68, y: 29 },
    { name: '其他位置', x: 69, y: 70 }
  ];
  const blank = { x: 52, y: 82 };
  const state = { stage: 'welcome', mode: null, path: [], current: null, previewed: new Set(), request: 0, activeZone: null, attempt: 0 };
  let archiveURL, draftURL, draft, recorder, recordTimer, endingTimer, dbPromise;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    $('source-play').querySelector('span').textContent = playing ? '停止当前声音' : '播放当前声音';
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
      if (state.request === request) notify('声音无法播放。请检查浏览器的音频设置。');
    }
  }

  async function listenAtWelcome(mode) {
    const micStatus = $('mic-status');
    const attempt = ++state.attempt;
    $('enter').disabled = true;
    $('demo').disabled = true;
    micStatus.textContent = mode === 'live' ? '等待麦克风权限…' : '';
    try {
      await audio.start();
      if (mode === 'live') await audio.connectMic();
      if (state.attempt !== attempt) return;
      state.mode = mode;
      if (mode === 'live') {
        state.stage = 'standby';
        $('field-status').textContent = '现场声 · 实时';
        $('field-indicator').classList.add('on');
        micStatus.textContent = '现在只显示现场波纹。戴好耳机以后，再开启聆听。';
        setEntryLabel('戴好耳机，开始聆听', '→');
      } else {
        $('field-status').textContent = '现场声 · 模拟演示';
        await activateHeadphones();
      }
      $('demo').hidden = true;
    } catch {
      if (state.attempt !== attempt) return;
      audio.reset();
      micStatus.textContent = mode === 'live'
        ? '麦克风未连接。可检查浏览器权限后重试，或使用无麦克风体验。'
        : '当前浏览器无法启动声音，请检查音频设置。';
    } finally {
      if (state.attempt === attempt) {
        $('enter').disabled = false;
        $('demo').disabled = false;
      }
    }
  }

  async function activateHeadphones() {
    state.stage = 'headphones';
    audio.audible = true;
    audio.levels();
    $('mic-status').textContent = state.mode === 'live' ? '左耳是音乐。右耳是这个房间。' : '左耳是音乐。右耳是模拟房间音。';
    setEntryLabel('开始地图探索', '→');
    await play('live');
  }

  $('enter').addEventListener('click', () => {
    if (state.stage === 'headphones') {
      $('welcome').hidden = true;
      $('journey').hidden = false;
      visit('tram');
      $('journey-title').focus();
    } else if (state.stage === 'standby') activateHeadphones();
    else listenAtWelcome('live');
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
  $('environment-level').addEventListener('input', event => {
    audio.environmentLevel = Number(event.target.value) / 100;
    audio.levels();
  });
  $('sound-toggle').addEventListener('click', () => {
    audio.muted = !audio.muted;
    $('archive-player').muted = audio.muted;
    $('sound-toggle').setAttribute('aria-pressed', String(audio.muted));
    $('sound-toggle').setAttribute('aria-label', audio.muted ? '取消静音' : '静音');
    $('sound-toggle').querySelector('span').textContent = audio.muted ? '已静音' : '声音开启';
    audio.levels();
  });
  $('source-play').addEventListener('click', () => {
    if (audio.playing) stopSource();
    else if (state.stage === 'map') play(state.current);
    else if (state.stage === 'question' || state.stage === 'final') play('live');
  });

  function visit(id) {
    state.stage = 'map';
    state.current = id;
    state.path.push(id);
    state.previewed.clear();
    renderMap();
    renderPlace();
    play(id).then(result => {
      if (!result || state.current !== id || state.stage !== 'map') return;
      const label = $('story').querySelector('.source-label');
      if (label) label.textContent = result.authentic ? '实地录音 · R 声道' : '声音示意 · R 声道';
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
    const { body, title } = storyFrame({ kicker: place.en, heading: place.name, photo: id, position: place.position, copy: place.description, effect: place.prompt });
    body.append(element('small', 'source-label', '声音示意 · R 声道'));
    body.append(element('h4', '', options[id] ? '下一站，跟着哪一段声音？' : '下一站只剩一个声音'));
    const list = element('div', 'options');
    const status = element('p', 'prompt-status');
    status.setAttribute('role', 'status');
    (options[id] || [['live', '地图边缘传来一个声音']]).forEach(([target, hint], index) => {
      const row = element('div', 'option');
      const preview = button('', 'preview', async () => {
        const result = await play(target, target === 'live' ? null : 3, () => preview.classList.remove('here'));
        if (!result || state.stage !== 'map' || state.current !== id) return;
        state.previewed.add(target);
        choose.disabled = false;
        for (const node of list.querySelectorAll('.preview')) node.classList.toggle('here', node === preview && audio.playing === target);
        status.textContent = hint;
      });
      const label = target === 'live' ? '试听最后一个声音' : '试听声音 ' + String.fromCharCode(65 + index);
      const shortcut = element('span', 'letter', String.fromCharCode(65 + index));
      shortcut.setAttribute('aria-hidden', 'true');
      preview.append(shortcut, element('span', '', label));
      const choose = button(target === 'live' ? '辨认位置 →' : '跟随 →', 'secondary', () => {
        if (target === 'live') askLocation();
        else visit(target);
      });
      choose.disabled = !state.previewed.has(target);
      choose.setAttribute('aria-label', target === 'live' ? '开始辨认位置' : '跟随声音 ' + String.fromCharCode(65 + index));
      row.append(preview, choose);
      list.append(row);
    });
    body.append(list, status);
    if (state.path.length > 1) title.focus({ preventScroll: true });
  }

  function askLocation() {
    state.stage = 'question';
    renderMap();
    const { body, title } = storyFrame({
      kicker: 'THE FINAL SOUND', heading: '这个声音从哪里来？',
      copy: '先听耳机里的声音。把播放音乐的左耳摘下一会儿，或把音乐调低。',
      effect: '刚才耳机里的声音，有没有同时出现在你身边？'
    });
    if (state.mode === 'demo' || !audio.stream?.active) {
      const letter = element('small', 'source-label', '演示模式：这里用模拟房间音代替实时收音。');
      body.append(letter);
    }
    const actions = element('div', 'story-actions');
    actions.append(
      button('调低音乐，再听一次', 'secondary', () => { setMusic(.06); play('live'); }),
      button('暂时关闭音乐', 'text-button', () => { setMusic(0); notify('音乐已暂停。请听环境声。'); })
    );
    const answers = element('div', 'options');
    const status = element('p', 'prompt-status');
    status.id = 'answer-hint';
    status.setAttribute('role', 'status');
    for (const id of ['tram', state.current, 'unknown']) {
      const label = id === 'unknown' ? '地图边缘的无名点' : places[id].name;
      answers.append(button(label, 'secondary', () => chooseLocation(id)));
    }
    body.append(actions, element('h4', '', '你觉得它在哪里？'), answers,
      button('我还不确定，揭晓位置', 'text-button', reveal), status);
    title.focus({ preventScroll: true });
    play('live');
  }

  function chooseLocation(id) {
    if (id === 'unknown') reveal();
    else {
      $('answer-hint').textContent = '再听一次。这一站可能比地图上已经出现的地方更近。';
      play('live');
    }
  }

  function reveal() {
    state.stage = 'final';
    renderMap();
    const { body, title } = storyFrame({
      kicker: 'YOU ARE HERE', heading: '你到了。这里就是最后一站。',
      copy: state.mode === 'live' && audio.stream?.active ? '最后一个声音来自你现在所在的房间。' : '最后一站指向你所在的房间。这次用模拟声音演示了耳机里的部分。',
      effect: '摘下剩下的一耳。给这个房间五秒钟。'
    });
    const actions = element('div', 'story-actions');
    actions.append(button('我摘下了，开始聆听', 'primary', startEnding));
    body.append(roomWave(), actions);
    title.focus({ preventScroll: true });
  }

  function startEnding() {
    state.stage = 'ending';
    audio.audible = false;
    setMusic(0);
    stopSource();
    $('source-play').disabled = true;
    $('music-level').disabled = true;
    $('environment-level').disabled = true;
    const { body, title } = storyFrame({ kicker: 'HERE, NOW', heading: '听这个房间。', copy: '留意一个刚才没有注意到的声音。' });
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
    $('map-title').textContent = inRoom ? 'HERE, NOW · 展览现场' : 'KENNEDY TOWN';
    $('map-credit').textContent = inRoom ? '展厅示意图' : '底图 © AMap / 高德';
    $('route-history').textContent = inRoom ? '选择区域，聆听留下的声音' : '已探索 ' + state.path.length + ' 站';
    const marks = $('pins');
    marks.replaceChildren();
    if (inRoom) {
      for (const zone of zones) {
        const marker = button(zone.name, 'pin', () => {
          if (state.stage === 'archive') {
            state.activeZone = state.activeZone === zone.name ? null : zone.name;
            $('archive-zone').value = zone.name;
            renderClips();
          }
        });
        marker.style.left = zone.x + '%';
        marker.style.top = zone.y + '%';
        marker.disabled = state.stage !== 'archive';
        marks.append(marker);
      }
    } else {
      const found = state.path.map(id => places[id]);
      const masks = found.map(loc => 'radial-gradient(ellipse 29% 26% at ' + loc.x + '% ' + loc.y + '%, #000 3%, #000 27%, #0007 62%, transparent 100%)');
      for (let i = 1; i < found.length; i++) {
        for (let step = 1; step < 5; step++) {
          const x = found[i - 1].x + (found[i].x - found[i - 1].x) * step / 5;
          const y = found[i - 1].y + (found[i].y - found[i - 1].y) * step / 5;
          masks.push('radial-gradient(ellipse 11% 10% at ' + x + '% ' + y + '%, #000b, transparent 100%)');
        }
      }
      $('map-image').style.maskImage = masks.join(',');
      found.forEach((loc, index) => {
        const id = state.path[index];
        const marker = button(String(index + 1).padStart(2, '0'), 'pin' + (id === state.current ? ' current' : ''), () => {
          if (state.stage === 'map') play(id);
          else if (state.stage === 'question') chooseLocation(id);
        });
        marker.setAttribute('aria-label', loc.name);
        marker.style.left = loc.x + '%';
        marker.style.top = loc.y + '%';
        marks.append(marker);
      });
      if (state.stage === 'question') {
        const marker = button('?', 'pin unknown', () => chooseLocation('unknown'));
        marker.setAttribute('aria-label', '地图边缘的无名点');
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
    if (state.stage === 'question') points.push(blank);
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
    canvas.setAttribute('aria-label', state.mode === 'live' ? '现场声音波纹' : '现场声音波纹示意');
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
    const active = audio.stream?.active && audio.analyser;
    if (active) audio.analyser.getFloatTimeDomainData(audio.samples);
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
      ctx.shadowBlur = 8 - layer * 2;
      for (let i = 0; i <= 220; i++) {
        const p = i / 220;
        const shape = Math.sin(Math.PI * p) ** .9;
        const signal = active ? audio.samples[Math.floor(p * (audio.samples.length - 1))] * 3.4
          : .11 * Math.sin(p * 43 + layer * .8 + (reduceMotion ? 0 : time * .0013)) +
            .13 * Math.sin(p * 13 - layer * .6) * Math.sin(p * 82 + layer * .5);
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
      kicker: 'THE ROOM ARCHIVE', heading: '留八秒给下一位。',
      copy: '在展厅找一个位置。先听一会儿，再录一小段环境声。回到这里，给你的录音留一句提示。'
    });
    const form = element('form', 'archive-form');
    const zone = element('select');
    zone.id = 'archive-zone';
    zone.setAttribute('aria-label', '录音区域');
    for (const item of zones) {
      const option = element('option', '', item.name);
      option.value = item.name;
      zone.append(option);
    }
    const note = element('input');
    note.type = 'text';
    note.maxLength = 80;
    note.placeholder = '例如：听门合上以后';
    note.setAttribute('aria-label', '给下一位的提示');
    const row = element('div', 'archive-row');
    row.append(zone, note);
    const record = button('录制 8 秒', 'secondary', () => recordClip(record, save, preview, result));
    const upload = element('input');
    upload.type = 'file';
    upload.accept = 'audio/*,.m4a,.mp3,.wav,.ogg,.webm';
    upload.setAttribute('aria-label', '上传已录好的音频');
    upload.addEventListener('change', () => {
      const file = upload.files[0];
      if (file && file.size <= 5 * 1024 * 1024) {
        setDraft(file, preview, save);
        result.textContent = '请先试听。建议只保留约八秒的环境声。';
      } else if (file) {
        setDraft(null, preview, save);
        result.textContent = '请选取小于 5 MB 的音频。';
      }
    });
    const preview = element('audio');
    preview.controls = true;
    preview.hidden = true;
    preview.setAttribute('aria-label', '试听待提交录音');
    const consentLabel = element('label');
    const consent = element('input');
    consent.type = 'checkbox';
    consent.required = true;
    consentLabel.append(consent, ' 我同意本次展览在这台装置上播放这段录音。');
    const save = element('button', 'primary', '留给下一位');
    save.type = 'submit';
    save.disabled = true;
    const result = element('p', 'prompt-status');
    result.setAttribute('role', 'status');
    form.append(element('p', 'muted', '留给下一位的录音会保存在这台设备。请避开可辨认的私人对话。'), row, record, upload, preview, consentLabel, save, result);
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
        result.textContent = '已加入展厅声景。下一位可以在下面听到。';
        renderClips();
      } catch {
        if (state.stage !== 'archive') return;
        result.textContent = '保存失败，请检查浏览器存储设置后重试。';
        save.disabled = false;
      }
    });
    const clipsTitle = element('h4', '', '展厅里留下的声音');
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
      status.textContent = '这个浏览器暂时无法直接录音，可以上传已录好的文件。';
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
          status.textContent = '没有录到声音，请重试。';
          return;
        }
        const blob = new Blob(chunks, { type: rec.mimeType || chunks[0].type });
        setDraft(blob, preview, save);
        status.textContent = '录制完成。可以试听、重录或提交。';
      };
      rec.start();
      status.textContent = '录制中…八秒后自动结束。';
      recordTimer = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 8000);
    } catch {
      ownedStream?.getTracks().forEach(track => track.stop());
      if (attempt !== state.attempt) return;
      status.textContent = '麦克风未连接。请检查权限，或上传已录好的文件。';
      button.disabled = false;
    }
  }

  async function renderClips() {
    const list = $('clip-list');
    if (!list) return;
    list.replaceChildren();
    const zone = state.activeZone;
    $('clips-title').textContent = zone || '展厅里留下的声音';
    try {
      const clips = await archiveOperation('readonly', store => store.getAll());
      if (state.stage !== 'archive' || zone !== state.activeZone || !list.isConnected) return;
      const visible = clips.filter(clip => !zone || clip.zone === zone).reverse();
      if (!visible.length) list.append(element('li', '', '这一处还没有留下的录音。'));
      for (const clip of visible) {
        const row = element('li');
        const time = new Date(clip.created).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        row.append(element('span', '', clip.zone + ' · ' + time + (clip.note ? ' · ' + clip.note : '')));
        row.append(button('播放 ▶', 'secondary', async event => {
          const trigger = event.currentTarget;
          const player = $('archive-player');
          player.pause();
          if (archiveURL) URL.revokeObjectURL(archiveURL);
          archiveURL = URL.createObjectURL(clip.body);
          player.src = archiveURL;
          try {
            await player.play();
          } catch {
            notify('这段录音无法播放。');
            trigger.textContent = '无法播放';
          }
        }));
        list.append(row);
      }
    } catch {
      list.append(element('li', '', '当前浏览器无法读取展厅录音。'));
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
    draft = null;
    stopSource();
    audio.reset();
    setMusic(.4);
    audio.environmentLevel = .6;
    $('environment-level').value = 60;
    Object.assign(state, { stage: 'welcome', mode: null, path: [], current: null, activeZone: null });
    $('story').replaceChildren();
    for (const id of ['enter', 'demo', 'source-play', 'music-level', 'environment-level']) $(id).disabled = false;
    setEntryLabel('开启现场聆听', '↗');
    $('field-status').textContent = '现场声 · 待连接';
    $('field-indicator').classList.remove('on');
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
