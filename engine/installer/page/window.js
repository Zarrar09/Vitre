// The installer's window (issues #348 and #375). It only shows and asks: what is done is in window.nsi,
// whose functions are on `external`, each taking and giving one word. The picture is scene.js. In the JavaScript of 2009, the last
// that this Windows part knows.
(function () {
  'use strict';

  var K = 1024, LOOK_AGAIN = 250, FRAME = 40, LEAVES = 200, READS = 3600, SEEN = 900, LONG = 15000;
  var FOLDER = /^([a-z]:([\\\/]|$)|\\\\[^\\]+\\[^\\]+)[^<>"|?*:]*$/i;
  // How much of the bar each stage takes, in percent, and what is said meanwhile.
  var PARTS = {
    unpack: { from: 0, to: 40, says: 'Unpacking' },
    wait: { from: 40, to: 41, says: 'Waiting for Vitre to close' },
    ask: { from: 40, to: 41, says: 'Windows asks for your permission' },
    copy: { from: 40, to: 96, says: 'Copying files' },
    last: { from: 96, to: 99, says: 'Almost there' },
    check: { from: 96, to: 99, says: 'Looking at every file' }
  };
  // What the window says for each Vitre that can be in the folder already.
  var TITLES = {
    none: 'The browser made of glass',
    older: 'Update Vitre',
    same: 'You have Vitre {version} already',
    broken: 'Repair Vitre',
    newer: 'You have a newer Vitre'
  };
  var SUBTITLES = {
    none: 'The page gets the whole window.',
    older: 'Your tabs, bookmarks and settings stay.',
    same: 'Every file is replaced if you install it again. Your tabs stay.',
    broken: 'Some of its files are missing. Your tabs, bookmarks and settings stay.',
    newer: 'This installer is older, with Vitre {version}. Nothing was changed.'
  };
  // What can be wrong, in the words of the window. {drive} is the drive of the folder.
  var WRONG = {
    path: 'Vitre cannot go there. Take a folder on a drive of this computer.',
    room: 'There is not enough room on {drive}. Vitre needs 850 MB to install.',
    unpacking: 'Windows\' own drive needs 450 MB free while Vitre installs.',
    running: 'Vitre is open. Close its windows, then try again.',
    restart: 'Windows has to restart first, to finish what an earlier install began.'
  };

  var $ = function (id) { return document.getElementById(id); };
  var folder = $('folder'), note = $('note'), main = $('main'), other = $('other');
  var icons = [$('desktop'), $('start')];
  var known = {}, version = '', files = 0, moves = true, updating = false, timer = 0, chosen = false;

  function say(el, text) { el.textContent = text; }
  function close() { external.close(''); }
  function stage(name) {
    document.body.removeAttribute('data-leaving');
    document.body.setAttribute('data-stage', name);
    $('shut').disabled = false;
  }
  function driveOf(path) { return /^[a-z]:/i.test(path) ? path.slice(0, 2).toUpperCase() : path; }
  function size(mb) { return mb < K ? mb + ' MB' : mb < K * K ? Math.round(mb / K) + ' GB' : (mb / K / K).toFixed(1) + ' TB'; }

  // Choosing

  function look(path) {
    var is = external.look(path || '').split('|');
    known = { folder: is[0], there: is[1], update: is[1] !== 'none', free: Number(is[2]), problem: is[3] };
    folder.value = known.folder;
    folder.title = known.folder;
    // An update brings back no shortcut that somebody took away.
    if (!chosen) icons.forEach(function (icon, i) { icon.checked = !known.update || is[4 + i] === '1'; });
    show();
  }

  // The Vitre that is there is this one or a newer one. Then it stays, unless somebody wants this one once more.
  function stays() { return known.there === 'same' || known.there === 'newer'; }

  function show() {
    var wrong = stays() ? '' : known.problem;
    note.className = wrong ? 'wrong' : '';
    say(note, wrong ? WRONG[wrong].replace('{drive}', driveOf(known.folder)) :
      known.update ? '' : 'Needs 350 MB, ' + size(known.free) + ' free');
    $('panel').className = note.textContent ? 'glass' : 'glass quiet';
    say($('title'), TITLES[known.there].replace('{version}', version));
    say($('subtitle'), SUBTITLES[known.there].replace('{version}', version));
    say(main, stays() ? 'Open Vitre' : known.there === 'broken' ? 'Repair' : known.update ? 'Update' : 'Install');
    main.disabled = wrong === 'path' || wrong === 'room';
    main.onclick = go;
    say(other, 'Install it again');
    other.onclick = begin;
    other.hidden = known.there !== 'same';
    document.body.setAttribute('data-there', known.there);
  }

  function typed() {
    var path = folder.value.replace(/^[\s"]+|[\s"]+$/g, '').replace(/^([a-z]:)$/i, '$1\\');
    if (path === known.folder) return;
    if (FOLDER.test(path)) { look(path); return; }
    known.folder = path;
    known.problem = 'path';
    known.there = 'none';
    known.update = false;
    show();
  }

  function refused() {
    if (updating) {
      ended('Vitre was not updated', 'It needs a yes from Windows.');
      say(other, 'Open Vitre');                         // the one there was
      other.onclick = function () { external.open(''); };
      return;
    }
    var instead = document.createElement('button');
    instead.type = 'button';
    say(instead, 'Install it only for you');
    instead.onclick = function () { look(external.onlyForMe('')); main.focus(); };
    stage('choose');
    Scene.home(true);
    external.bar('0');
    show();
    $('panel').className = 'glass';
    note.className = 'wrong';
    say(note, 'That folder needs a yes from Windows. ');
    note.appendChild(instead);
    instead.focus();
  }

  // Working

  var shown = 0, goal = 0, limit = 0, walking = 0, telling = 0, told = -1, waits = 0;

  function go() {
    var was = known.there;
    typed();
    if (main.disabled) return;
    if (!stays()) begin();
    else if (known.there === was) external.open('');    // or the window has only now said what is there
  }

  function begin() {
    var wrong = external.install(icons[0].checked + ',' + icons[1].checked);
    if (wrong) { known.problem = wrong; show(); return; }
    shown = 0;
    goal = 0;
    limit = 0;
    waits = 0;
    main.disabled = true;
    if (moves && !updating) document.body.setAttribute('data-leaving', '');
    setTimeout(function () {
      say($('title'), known.update ? 'Updating Vitre' : 'Installing Vitre');
      say($('subtitle'), '');
      stage('work');
      Scene.leave();
      draw();
      timer = setTimeout(ask, 60);                      // so that the picture is there first
      walk();
      tell();
    }, moves && !updating ? LEAVES : 0);
  }

  function ask() {
    var is = external.progress('').split('|'), name = is[0], percent = Number(is[1]);
    if (name === 'refused') { stop(); refused(); return; }
    if (name === 'failed') { stop(); failed(); return; }
    if (name === 'done') { stop(); done(); return; }
    var part = name === 'copy' && percent >= 100 ? PARTS.last : PARTS[name];
    if (part) {
      goal = part.from + (part.to - part.from) * (part === PARTS.last ? 0 : percent) / 100;
      limit = part.to;
      waits = name === 'wait' ? waits + LOOK_AGAIN : 0;
      say($('doing'), waits > LONG ? 'Close the other windows of Vitre' : part.says + (part === PARTS.copy ? ', ' + is[2] + ' of ' + files : ''));
      $('shut').disabled = name === 'copy' || name === 'check'; // see .onUserAbort
    }
    timer = setTimeout(ask, LOOK_AGAIN);
  }

  function stop() { clearTimeout(timer); clearInterval(walking); clearInterval(telling); }

  // It goes to where things are, and a little on by itself while a big file takes its time.
  function walk() {
    walking = setInterval(function () {
      var by = goal > shown ? (goal - shown) * 0.12 : (limit - shown) * 0.004;
      if (by > 0) shown += by;
      draw();
    }, FRAME);
  }

  // What Vitre does, one thing at a time.
  function tell() {
    var news = $('news').children, at = -1;
    function next() {
      for (var i = 0; i < news.length; i++) news[i].className = i === at ? 'was' : '';
      at = (at + 1) % news.length;
      news[at].className = 'on';
    }
    next();
    telling = setInterval(next, READS);
  }

  function draw() {
    var percent = Math.round(shown);
    Scene.show(shown);
    $('fill').style.width = shown + '%';
    if (percent === told) return;
    told = percent;
    say($('percent'), percent);
    $('track').setAttribute('aria-valuenow', percent);
    external.bar(String(percent));
  }

  function done() {
    shown = 100;
    draw();
    external.bar('done');
    say($('title'), known.update ? 'Vitre is up to date' : 'Vitre is ready');
    say($('subtitle'), 'All ' + files + ' files are in place.');
    ends('Open Vitre', function () { external.open(''); });
    stage('done');
    Scene.home(true);
    main.focus();
    if (updating) setTimeout(main.onclick, SEEN);       // who pressed Update wants to go on
  }

  function failed() { ended('That did not work', updating ? 'Try once more.' : 'Try once more, or take another folder.'); }

  function ended(what, how) {
    say($('title'), what);
    say($('subtitle'), how);
    Scene.home(false);
    external.bar('failed');
    ends('Try again', function () {
      external.bar('0');
      if (updating) { main.disabled = false; begin(); return; }
      stage('choose');
      Scene.home(true);
      look('');
    });
    stage('failed');
    main.focus();
  }

  function ends(what, then) {
    say(main, what);
    main.disabled = false;
    main.onclick = then;
    say(other, 'Close');
    other.onclick = close;
    other.hidden = false;
  }

  // Starting

  main.onclick = go;
  $('shut').onclick = close;
  $('minimize').onclick = function () { external.minimize(''); };
  $('grip').onmousedown = function (e) { if (e.button === 0) external.drag(''); };
  $('browse').onclick = function () {
    var picked = external.browse('');
    if (picked) look(picked);
  };
  folder.onblur = typed;
  icons.forEach(function (icon) { icon.onchange = function () { chosen = true; }; });
  $('choose').onsubmit = function () { go(); return false; };
  // The ring around what has the focus is for the keyboard.
  document.onkeydown = function (e) {
    if (e.keyCode === 9) document.body.classList.add('keys');
    if (e.keyCode === 27 && !$('shut').disabled) external.close('');
  };
  document.onmousedown = function () { document.body.classList.remove('keys'); };
  document.ondragstart = function () { return false; };

  window.onload = function () {
    var is = external.begin('').split('|');
    version = is[0];
    moves = is[1] !== '0';
    updating = is[2] === '1';
    files = Number(is[3]);
    if (moves) document.body.classList.add('moves');
    look('');
    main.focus();
    Scene.start(moves);
    setTimeout(function () { external.show(''); if (updating) begin(); }, 60);
  };
})();
