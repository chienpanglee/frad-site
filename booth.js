/* The booth page: looks for a frad-booth container on this machine (localhost:8080) and, when
   it answers, shows the node's console, the nodes and the Ceph dashboard from it. */
(function () {
  var BASE = 'http://localhost:8080';
  var absent = document.getElementById('absent');
  var panes = document.getElementById('panes'), con = document.getElementById('console'), frame = document.getElementById('dashframe');
  var open = document.getElementById('open'), state = document.getElementById('state'), nodesEl = document.getElementById('nodes'), err = document.getElementById('err');
  var booth = false, ready = false, misses = 0, current = 'h1', kvm = true, installed = false;
  var dl = document.getElementById('downloads'), dlist = document.getElementById('dlist'), dlnote = document.getElementById('dlnote'), dlrel = document.getElementById('dlrel');
  var embed = false, probeFrame = null, probeTimer = null;   // can the dashboard live in a frame here? (frad #423)
  var IMAGE = 'ghcr.io/chienpanglee/frad-booth', TAG = '', CMD = '';   // booth.json names the current image; the run line pins its tag
  // One tab per system, landed on by a best-effort guess; the visitor's pick is remembered. Docker on
  // macOS (and Windows without KVM in WSL2) refuses --device for a missing device: those lines omit it.
  var os = 'linux', winLite = false, phone = false;
  function guessOS() {
    var ua = navigator.userAgent, p = ((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '').toLowerCase();
    phone = /android|iphone|ipad|ipod|mobile/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    return /macintosh|mac os x/i.test(ua) ? 'macos' : /windows/i.test(ua) ? 'windows' : /mac/.test(p) ? 'macos' : /win/.test(p) ? 'windows' : 'linux';
  }
  function full() { return os === 'linux' || (os === 'windows' && !winLite); }
  function setImage(image, tag) {
    IMAGE = image || IMAGE; TAG = tag || '';
    CMD = 'docker run --rm --pull always --name booth ' + (full() ? '--device /dev/kvm --device /dev/net/tun --cap-add NET_ADMIN --tmpfs /booth/flash:size=18g ' : '') +
      '-p 8080:8080 ' + (full() ? '-p 2049:2049 -p 8888:8888 -p 8890:8890 ' : '') + IMAGE + (TAG ? ':' + TAG : '');
  }
  setImage(IMAGE, '');
  // Release or daily build (#2502): booth.json names both; the flip picks the tag of the run line and
  // shows the day that image was built. The choice rides in the URL (?build=daily), nowhere else.
  var BUILDS = { release: null, daily: null }, build = /[?&]build=daily\b/.test(location.search) ? 'daily' : 'release';
  var flip = document.getElementById('flip'), LABEL = { release: 'Release', daily: 'Daily build' };
  function daysOld(d) { return Math.floor((Date.now() - Date.parse(d + 'T00:00:00Z')) / 864e5); }
  function showBuild() {
    var b = BUILDS[build] || BUILDS.release;
    if (!b) return;
    setImage(IMAGE, b.tag);
    Array.prototype.forEach.call(flip.querySelectorAll('button'), function (x) {   // each side names its own build (#3201), or its date
      var k = x.dataset.build, d = BUILDS[k] && BUILDS[k].built, r = BUILDS[k] && BUILDS[k].release, n = d ? daysOld(d) : NaN;
      x.setAttribute('aria-pressed', k === build ? 'true' : 'false');
      x.textContent = LABEL[k] + (r ? ' (' + r + ')' : isNaN(n) ? '' : ' (' + d + ')');   // nothing rather than a wrong one
      x.classList.toggle('old', k === 'daily' && n > 3);
      x.title = isNaN(n) ? '' : 'built ' + d + ', ' + (n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago');
    });
    if (!booth) waiting(idleText());
    showRunning();
    showChanges();
  }
  // What changed since the previous release or daily build (#2572): booth.json carries the notes the
  // publish step collected (Site-note: lines of the commits between the two images) and the count of
  // the other commits. Nothing known: nothing drawn. Text only, never markup.
  var changes = document.getElementById('changes');
  function showChanges() {
    var b = BUILDS[build], ns = b && b.notes || [], more = b && b.more > 0 ? b.more : 0;
    changes.textContent = '';
    changes.hidden = !!booth || !b || !b.prev_built || (!ns.length && !more);
    if (changes.hidden) return;
    function el(t, s, c) { var e = document.createElement(t); e.textContent = s; if (c) e.className = c; changes.appendChild(e); return e; }
    el('p', 'Since the ' + (build === 'daily' ? 'daily build' : 'release') + ' of ' + b.prev_built + (b.commits ? ': ' + b.commits + ' commits' : ''), 'head');
    if (ns.length) {
      var ul = document.createElement('ul');
      ns.forEach(function (s) { var li = document.createElement('li'); li.textContent = s; ul.appendChild(li); });
      changes.appendChild(ul);
    }
    if (more) el('p', (ns.length ? 'and ' : '') + more + ' other ticket' + (more === 1 ? '' : 's') + ' (kb and docs only, or still open)', 'more');
  }
  // A running booth names its own build day (the release name's stamp, /api/media), whatever the flip
  // says; when neither offered image is of that day (a day's slack: two clocks), it says so.
  var running = document.getElementById('running'), runBuilt = '', runName = '';
  function showRunning() {
    running.hidden = !booth || !runBuilt;
    if (running.hidden) return;
    var ds = ['release', 'daily'].map(function (k) { return BUILDS[k] && BUILDS[k].built; }).filter(Boolean);
    var cur = !ds.length || ds.some(function (d) { return Math.abs(Date.parse(d) - Date.parse(runBuilt)) <= 864e5; });
    running.textContent = 'This booth: ' + runName + (cur ? '' : ', not the current build');
    running.classList.toggle('old', !cur);
    running.title = cur ? '' : 'now offered: ' + ['release', 'daily'].filter(function (k) { return BUILDS[k] && BUILDS[k].built; })
      .map(function (k) { return LABEL[k].toLowerCase() + ' ' + BUILDS[k].built; }).join(', ') + '; End booth, then run the line again';
  }
  flip.addEventListener('click', function (e) {
    var k = e.target && e.target.dataset && e.target.dataset.build;
    if (!k || k === build || !BUILDS[k]) return;
    build = k;
    try { history.replaceState(null, '', k === 'daily' ? '?build=daily' : location.pathname); } catch (x) {}
    showBuild();
  });
  var boot = document.getElementById('boot'), T = window.FRADTerm(boot, { keep: 20 }), copy = document.getElementById('copy');
  var dashnote = document.getElementById('dashnote'), paneTitle = document.getElementById('paneTitle');
  // Before the install the controls (install buttons, state line, End booth) sit in a console-sized
  // window on the pool art instead of the header strip; from the install on they move back (#1431).
  var nonode = document.getElementById('nonode'), nonodeRow = document.getElementById('nonodeRow'), stopBtn = document.getElementById('stop'), parked = false;
  function park(on) {
    if (on === parked) return;
    parked = on; nonode.hidden = !on;
    if (on) { nonodeRow.appendChild(nodesEl); nonodeRow.appendChild(state); nonodeRow.appendChild(stopBtn); }
    else { dashnote.parentNode.insertBefore(nodesEl, dashnote); copy.parentNode.insertBefore(state, copy); copy.parentNode.appendChild(stopBtn); }
  }
  function waiting(text) {
    T.clear();
    T.play([{ k: 'type', prompt: '$ ', s: CMD }, { k: 'note', s: '# ' + text }].concat(build === 'daily' && BUILDS.daily
      ? [{ k: 'note', s: '# daily build: the latest main that passed the full nightly test; unsigned, not a release' }] : []), null, true);
  }
  function idleText() {
    return 'paste this into ' + (os === 'windows' ? 'the WSL2 shell' : os === 'macos' ? 'Terminal' : 'a terminal') + ' on this machine; ' +
      (full() ? 'this box becomes the console once the booth answers' : 'the downloads appear here once the booth answers');
  }
  var hint = document.getElementById('osHint'), winLine = document.getElementById('winLine');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.ostabs [role=tab]'));
  function pick(o, remember) {
    os = o;
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-os') === o;
      t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    if (remember) { try { localStorage.setItem('frad-booth-os', o); } catch (e) {} hint.textContent = ''; }
    setImage(IMAGE, TAG);
    if (!booth) waiting(idleText());
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { pick(t.getAttribute('data-os'), true); });
    t.addEventListener('keydown', function (ev) {            // arrow keys move along the tabs
      var d = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      var n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); n.click();
    });
  });
  winLine.addEventListener('click', function () {
    winLite = !winLite; winLine.textContent = winLite ? 'Use the line with KVM' : 'Use the downloads-only line';
    setImage(IMAGE, TAG); if (!booth) waiting(idleText());
  });
  (function () {
    var saved = null; try { saved = localStorage.getItem('frad-booth-os'); } catch (e) {}
    var g = guessOS();
    pick(saved || g, false);
    hint.textContent = phone ? 'The booth needs a computer: watch the replays meanwhile.'
      : saved ? '' : 'Detected: ' + { linux: 'Linux', macos: 'macOS', windows: 'Windows' }[g] + '. Not right? Pick your system.';
  })();
  timed('booth.json').then(function (r) { return r.json(); }).then(function (j) {
    IMAGE = j.image || IMAGE;
    BUILDS.release = { tag: j.tag, built: j.built, release: j.release, prev_built: j.prev_built, notes: j.notes, more: j.more, commits: j.commits };
    if (j.daily && j.daily.tag) { BUILDS.daily = j.daily; flip.hidden = booth; } else build = 'release';   // no flip with nothing behind it
    showBuild();
  }).catch(function () {});
  copy.addEventListener('click', function () {
    navigator.clipboard.writeText(CMD).then(function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy the command'; }, 2000); }, function () { copy.textContent = 'Select it and copy'; });
  });

  function timed(url, opts) {                   // a request that hangs is a failure too
    var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, 4000);
    opts = opts || {}; opts.signal = ac.signal; opts.cache = 'no-store';
    return fetch(url, opts).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
  }
  function api(method, path, body) {
    var o = { method: method };
    if (body) o.body = JSON.stringify(body);   // text/plain: a simple request, no preflight (booths up to 6de500a allow no Content-Type)
    return timed(BASE + path, o).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; }); });
  }
  // The flip: the dashboard fills the frame, or the console does. Flipping back keeps the
  // dashboard loaded (its login stays); a node going down or the booth going away unloads it.
  function split(on, keep) {
    panes.classList.toggle('split', on);
    if (on && !frame.getAttribute('src')) frame.src = BASE + '/ceph/';
    if (!on && !keep) frame.removeAttribute('src');
    paneTitle.textContent = on ? 'Dashboard' : booth ? '' : 'Start the booth';   // a showing console needs no title
  }
  // The dashboard's cookies are cross-site from this page. The booth's probe sets one with the
  // same attributes in a hidden frame and says whether the browser sent it back; no answer
  // (an older booth has no probe) means a tab.
  // The dashboard button shows with the node and works once the dashboard answers (/ready).
  function openTitle() { open.title = !ready ? 'the Ceph dashboard comes with the cluster: the setup screen on the console' : embed ? '' : 'Opens in a new tab: user admin, the password the setup set'; }
  function setEmbed(v) { embed = v; openTitle(); }
  function unprobe() { if (probeTimer) clearTimeout(probeTimer); probeTimer = null; if (probeFrame) probeFrame.remove(); probeFrame = null; }
  function probe() {
    unprobe(); setEmbed(false);
    probeFrame = document.createElement('iframe'); probeFrame.hidden = true; probeFrame.title = 'cookie probe'; probeFrame.src = BASE + '/probe.html';
    document.body.appendChild(probeFrame);
    probeTimer = setTimeout(unprobe, 5000);
  }
  window.addEventListener('message', function (ev) {
    if (ev.origin !== BASE || !ev.data || ev.data.fradBooth !== 'probe') return;
    setEmbed(!!ev.data.cookies); unprobe();
  });
  // A fresh, empty console frame: removing only its src keeps the old ttyd page loaded, and an
  // older booth's ttyd then still asks "Leave site?" when the visitor leaves this page.
  function idle(on) { panes.classList.toggle('idle', on); }   // no node runs: a short box, the downloads below in view
  function dropConsole() {
    var n = con.cloneNode(false); n.removeAttribute('src'); con.parentNode.replaceChild(n, con); con = n;
  }
  function setBooth(on) {                     // the one box: the command to run, then the console it starts
    if (on === booth) return;
    booth = on;
    absent.hidden = on;
    boot.hidden = on; con.hidden = !on; copy.hidden = on;
    flip.hidden = on || !BUILDS.daily;
    showChanges();
    if (!on) runBuilt = '';
    showRunning();
    document.getElementById('stop').hidden = !on;
    paneTitle.textContent = on ? '' : 'Start the booth';
    idle(!on);
    if (on) { document.getElementById('ended').hidden = true; T.cancel(); con.src = BASE + '/console/'; probe(); loadMedia(); state.textContent = ''; }
    else { dropConsole(); park(false); document.getElementById('remove').hidden = true; document.getElementById('key').hidden = true; document.getElementById('keyline').hidden = true; split(false); unprobe(); setEmbed(false); ready = false; open.hidden = true; nodesEl.textContent = ''; state.textContent = 'no booth answered at localhost:8080 yet; this page keeps looking'; waiting('the booth went away; run it again and this box is its console'); dl.hidden = true; dlist.textContent = ''; }
  }
  // Without KVM the booth is a download server: the console pane goes, the downloads stay.
  function setKvm(on) {
    if (on === kvm) return;
    kvm = on; panes.hidden = !on;
    if (!on) state.textContent = '';
  }
  // What the image carries (/api/media): the ISO and, on a signed build, its evidence, as links to /dl/.
  function mb(n) { return n >= 1 << 30 ? (n / (1 << 30)).toFixed(2) + ' GB' : n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + ' MB' : (n / 1024).toFixed(0) + ' kB'; }
  function loadMedia() {
    api('GET', '/api/media').then(function (m) {
      dlist.textContent = '';
      m.files.forEach(function (f) {
        var li = document.createElement('li'), a = document.createElement('a'), s = document.createElement('span');
        a.href = BASE + '/dl/' + encodeURIComponent(f.name); a.textContent = f.name; a.setAttribute('download', f.name);
        s.className = 'muted'; s.textContent = mb(f.size) + (f.sha256 ? '  sha256 ' + f.sha256.slice(0, 12) + '…' : '');
        if (f.sha256) s.title = f.sha256;
        li.appendChild(a); li.appendChild(s); dlist.appendChild(li);
      });
      dlrel.textContent = m.release + (m.version ? ' (' + m.version + ')' : '');
      var st = /_(\d{4})(\d\d)(\d\d)-\d{4,6}_/.exec(m.release || '');
      runBuilt = st ? st[1] + '-' + st[2] + '-' + st[3] : ''; runName = m.release; showRunning();
      dlnote.innerHTML = m.signed
        ? 'The image is signed: check the ISO against its signature bundle and the release public key listed above' + (m.howto ? ', or follow <a href="' + BASE + '/dl/' + m.howto + '">' + m.howto + '</a>' : '') + '. The same ISO installs from a CD or a USB stick.'
        : 'An unsigned development build (' + (m.version || m.release) + '): no bundle, no SBOM; the sha256 is what the image says it is. The same ISO installs from a CD or a USB stick.';
      dl.hidden = false;
    }).catch(function () { dl.hidden = true; });
  }
  function setReady(up) {
    if (up === ready) return;
    ready = up;
    open.disabled = !up; openTitle();
    if (installed) state.textContent = up ? '' : 'the node is not reachable';
    if (!up) split(false);
  }
  function button(label, on, go) {
    var b = document.createElement('button'); b.className = on ? 'on' : ''; b.textContent = label; b.addEventListener('click', go); nodesEl.appendChild(b); return b;
  }
  // Before the install: two buttons boot the image's ISO as a CD or a USB stick and the install runs
  // unattended in the console; the disk it writes is then booted by h1. After it: the nodes.
  function drawNodes(j) {
    if (j.current) current = j.current;          // the console is shared: what it shows is what the booth says
    var st = (j.install || {}).state || 'installed', cur = j.nodes.filter(function (n) { return n.name === current; })[0];
    nodeNames = j.nodes.map(function (n) { return n.name; });
    if (removing && nodeNames.indexOf(removing) < 0) removing = '';
    installed = st === 'installed';
    nodesEl.textContent = '';
    document.getElementById('remove').hidden = !cur;
    keyBtn.hidden = !cur;
    if (cur) api('GET', '/api/key').then(function (k) {      // greyed, a press says why, unless a node shows its admin prompt or the setup's key prompt (#3199)
      keyBtn.setAttribute('aria-disabled', String(!k.ready)); keyBtn.title = k.ready ? 'types: ' + k.line : whyNot(k.why);
      if (k.ready && keyWhy) keySays('');
    }).catch(function () { keyBtn.hidden = true; });        // a booth image older than the key (#2908)
    if (st !== 'installed') {
      idle(st !== 'installing' && st !== 'booting'); open.hidden = true;
      if (st === 'installing' || st === 'booting') {
        park(false);
        state.textContent = st === 'installing' ? 'installing from the ' + (j.install.media === 'usb' ? 'USB stick' : 'CD') + '; the node powers off when done' : 'h1 boots the installed disk for the first time';
      } else {
        park(true);
        ['iso', 'usb'].forEach(function (m) {
          button(m === 'iso' ? 'Install via CDROM' : 'Install via USB', false, function () {
            err.textContent = '';
            api('POST', '/api/install', { media: m }).then(function () { return api('GET', '/api/nodes'); }).then(drawNodes).catch(function (e) { err.textContent = e.message; });
          }).classList.add('next');   // the next step for the audience: the buttons pulse (#1419)
        });
        state.textContent = st === 'failed' ? 'the install failed: ' + j.install.error : 'no node yet: install one from the image (' + (j.h1_mb || 6144) + ' MB of memory, a few minutes)';
      }
      return;
    }
    var alive = j.nodes.filter(function (n) { return n.alive; }).length;
    park(!alive);                               // no console to show (last node removed, all off): the controls in the window on the art (#1433)
    idle(!alive); open.hidden = !j.nodes.length; openTitle();   // an off node has no console
    j.nodes.forEach(function (n) {
      var b = document.createElement('button'); b.className = n.name === current ? 'on' : ''; b.textContent = n.name + (n.alive ? '' : ' (off)');
      b.addEventListener('click', function () { api('POST', '/api/console/' + n.name).then(function () { current = n.name; drawNodes(j); }); });
      nodesEl.appendChild(b);
    });
    var add = button('Add node', false, function () {
      add.disabled = true; err.textContent = '';
      api('POST', '/api/nodes').then(function (r) { current = r.name; return api('GET', '/api/nodes'); }).then(drawNodes)
        .catch(function (e) { err.textContent = e.message; add.disabled = false; });
    });
    add.title = j.free_mb + ' MB free on this machine; a node takes ' + j.node_mb + ' MB';
    // Not while a removed node is still going: the booth would add a next node beside it.
    add.disabled = !!removing; if (removing) add.title = removing + ' is still going; Add node when it is gone';
    addEl = add;
    if (!alive) add.classList.add('next');   // the next step for the audience
    state.textContent = alive ? '' : 'no node runs: Add node boots a new one (' + j.node_mb + ' MB of memory)';
  }
  // Clean-up: a node away, or the booth gone. Each asks twice.
  function twice(b, label, go, warn) {
    b.addEventListener('click', function () {
      if (b.dataset.armed) { delete b.dataset.armed; b.textContent = label; err.textContent = ''; go(); return; }
      var w = warn ? warn() : '';
      b.dataset.armed = '1'; b.textContent = label + '? press again'; err.textContent = w;
      setTimeout(function () { delete b.dataset.armed; b.textContent = label; if (w && err.textContent === w) err.textContent = ''; }, 5000);
    });
  }
  // h1 started the cluster: its only control node, monitor and VIP. Removing it while others run
  // leaves them without a cluster (no monitor, no dashboard); say so before the second press.
  var nodeNames = [];
  function removeWarning() {
    var others = nodeNames.filter(function (n) { return n !== current; });
    return current === 'h1' && others.length ? 'h1 holds the cluster (monitor, VIP, dashboard): ' + others.join(', ') + ' lose it; remove them first' : '';
  }
  var removing = '', addEl;                    // the node Remove took away, until the booth no longer lists it
  // The booth's own key (#2908, #2911): typed as one command into the node's console; the visitor presses Enter.
  var keyBtn = document.getElementById('key'), keyLine = document.getElementById('keyline');
  // Why it is greyed, in red for 8 s or until the prompt is there, not until the next press (#3199).
  var keyWhy = 0;
  function keySays(s) { clearTimeout(keyWhy); keyWhy = 0; err.textContent = s; if (s) keyWhy = setTimeout(function () { keySays(''); }, 8000); }
  // a booth image older than #3199 names its prompts in its own words, and takes the key only after the login
  function whyNot(s) { return /not at the admin prompt \(/.test(s) ? 'Log in as admin first, then press Booth key' : s; }
  keyBtn.addEventListener('click', function () {
    keySays('');
    api('POST', '/api/key').then(function (t) { return t && t.line ? t : api('GET', '/api/key'); }).then(function (k) {   // the line typed; an older booth does not say it (#3199)
      document.getElementById('keycmd').textContent = k.line; keyLine.hidden = false;
    }).catch(function (e) { keySays(whyNot(e.message)); });
  });
  twice(document.getElementById('remove'), 'Remove node', function () { removing = current; if (addEl) addEl.disabled = true; api('DELETE', '/api/nodes/' + current).then(function () { current = 'h1'; }).catch(function (e) { removing = ''; err.textContent = e.message; }); }, removeWarning);
  var stopping = 0;                            // after Stop: the console goes at once, the booth is ignored until it is gone
  twice(document.getElementById('stop'), 'End booth', function () {
    api('POST', '/api/stop').catch(function () {});
    stopping = Date.now(); setBooth(false); document.getElementById('ended').hidden = false;
    state.textContent = 'the booth is stopping'; waiting('the booth is stopping; run it again and this box is its console');
  });
  (function poll() {
    timed(BASE + '/health').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json().catch(function () { return {}; }); })
      .then(function (h) {
        if (stopping && Date.now() - stopping < 90000) return;   // still the booth being stopped (or one that would not stop: 90 s)
        stopping = 0; setBooth(true); misses = 0; setKvm(h.kvm !== false);
      })
      .catch(function () { stopping = 0; if (++misses >= 2) setBooth(false); })
      .then(function () {
        if (!booth || !kvm) return;
        return timed(BASE + '/ready', { method: 'HEAD' }).then(function (r) { setReady(r.ok); }, function () { setReady(false); })
          .then(function () { return api('GET', '/api/nodes').then(function (j) { drawNodes(j); }).catch(function () {}); });
      })
      .then(function () { setTimeout(poll, 3000); }, function () { setTimeout(poll, 3000); });
  })();
  open.addEventListener('click', function () { if (embed) split(true); else window.open(BASE + '/ceph/', '_blank', 'noopener'); });
  document.getElementById('back').addEventListener('click', function () { split(false, true); });
  document.getElementById('tab').addEventListener('click', function () { window.open(BASE + '/ceph/', '_blank', 'noopener'); split(false); });
})();
