// The installer's window (issue #348). It only shows and asks: what is done is in window.nsi, whose
// functions are on `external`, each taking and giving one word. In the JavaScript of 2009, the last
// that this Windows part knows.
(function () {
  'use strict';

  var MB_IN_GB = 1024, LOOK_AGAIN = 250, FRAME = 40;
  var FOLDER = /^([a-z]:([\\\/]|$)|\\\\[^\\]+\\[^\\]+)[^<>"|?*:]*$/i;
  // How much of the bar each stage takes, in percent, and what is said meanwhile.
  var PARTS = {
    unpack: { from: 0, to: 40, says: 'Unpacking' },
    ask: { from: 40, to: 41, says: 'Windows asks for your permission' },
    copy: { from: 40, to: 96, says: 'Copying files' },
    last: { from: 96, to: 99, says: 'Almost there' }
  };
  // What can be wrong, in the words of the window. {drive} is the drive of the folder.
  var WRONG = {
    path: 'Vitre cannot go there. Take a folder on a drive of this computer.',
    room: 'There is not enough room on {drive}. Vitre needs up to 850 MB while it installs, and 350 MB after.',
    unpacking: 'Windows\' own drive needs 450 MB free while Vitre installs.',
    running: 'Vitre is open. Close its windows, then try again.',
    restart: 'Windows has to restart first, to finish what an earlier install began.'
  };

  var $ = function (id) { return document.getElementById(id); };
  var folder = $('folder'), note = $('note'), main = $('main'), other = $('other');
  var icons = [$('desktop'), $('start')];
  var known = {}, version = '', moves = true, timer = 0, chosen = false;

  function say(el, text) { el.textContent = text; }
  function stage(name) { document.body.setAttribute('data-stage', name); }
  function driveOf(path) { return /^[a-z]:/i.test(path) ? path.slice(0, 2).toUpperCase() : path; }
  function size(mb) { return mb < MB_IN_GB ? mb + ' MB' : Math.round(mb / MB_IN_GB) + ' GB'; }

  // Choosing

  function look(path) {
    var is = external.look(path || '').split('|');
    known = { folder: is[0], update: is[1] === '1', asks: is[2] === '1', free: Number(is[3]), problem: is[4] };
    folder.value = known.folder;
    folder.title = known.folder;
    // An update brings back no shortcut that somebody took away.
    if (!chosen) icons.forEach(function (icon, i) { icon.checked = !known.update || is[5 + i] === '1'; });
    show();
  }

  function show() {
    var wrong = known.problem;
    note.className = wrong ? 'wrong' : '';
    say(note, wrong ? WRONG[wrong].replace('{drive}', driveOf(known.folder)) :
      known.update ? 'Vitre is there already. This brings it up to date.' :
      'Needs 350 MB. ' + size(known.free) + ' free on ' + driveOf(known.folder));
    say($('title'), known.update ? 'Update Vitre' : 'Install Vitre');
    say($('subtitle'), known.update ? 'Your tabs, bookmarks and settings stay.' : 'Version ' + version + ', an early trial.');
    say($('asks'), wrong ? '' : known.asks ? 'Windows will ask for your permission.' : 'Only for you, so Windows does not have to ask.');
    say(main, known.update ? 'Update' : 'Install');
    main.disabled = wrong === 'path' || wrong === 'room';
    other.hidden = true;
  }

  function typed() {
    var path = folder.value.replace(/^[\s"]+|[\s"]+$/g, '').replace(/^([a-z]:)$/i, '$1\\');
    if (path === known.folder) return;
    if (FOLDER.test(path)) { look(path); return; }
    known.folder = path;
    known.problem = 'path';
    known.update = false;
    show();
  }

  function refused() {
    var instead = document.createElement('button');
    instead.type = 'button';
    say(instead, 'Install it only for you');
    instead.onclick = function () { look(external.onlyForMe('')); main.focus(); };
    stage('choose');
    show();
    note.className = 'wrong';
    say(note, 'That folder needs a yes from Windows. ');
    note.appendChild(instead);
    instead.focus();
  }

  // Working

  var shown = 0, goal = 0, limit = 0, pose = 0;

  function begin() {
    typed();
    if (main.disabled) return;
    var wrong = external.install(icons[0].checked + ',' + icons[1].checked);
    if (wrong) { known.problem = wrong; show(); return; }
    shown = 0;
    goal = 0;
    say($('title'), known.update ? 'Updating Vitre' : 'Installing Vitre');
    say($('subtitle'), known.folder);
    stage('work');
    draw();
    timer = setTimeout(ask, 60);                        // so that the bar is there first
    walk();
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
      say($('doing'), part.says);
    }
    timer = setTimeout(ask, LOOK_AGAIN);
  }

  function stop() { clearTimeout(timer); clearInterval(pose); pose = 0; }

  // The bar goes to where things are, and a little on by itself while a big file takes its time.
  function walk() {
    var frame = 0;
    pose = setInterval(function () {
      var by = goal > shown ? (goal - shown) * 0.12 : (limit - shown) * 0.004;
      if (by > 0) shown += by;
      if (moves) $('walking').setAttribute('data-pose', Math.floor(frame++ / 4) % 2 ? 'step' : 'stand');
      draw();
    }, FRAME);
  }

  function draw() {
    $('fill').style.width = shown + '%';
    $('walking').style.left = Math.max(6, shown) + '%';
    $('bar').setAttribute('aria-valuenow', Math.round(shown));
  }

  function done() {
    shown = 100;
    draw();
    $('walking').setAttribute('data-pose', 'stand');
    say($('title'), known.update ? 'Vitre is up to date' : 'Vitre is ready');
    say($('subtitle'), known.update ? 'Your tabs are where you left them.' : 'It starts with a short tour.');
    say($('doing'), '');
    say($('asks'), '');
    ends('Open Vitre', function () { external.open(''); });
    stage('done');
    main.focus();
    if (moves) hop($('walking'));
  }

  function hop(cat) {
    var t = 0, jump = setInterval(function () {
      t += 0.09;
      cat.style.bottom = (8 + 16 * Math.abs(Math.sin(t * Math.PI))) + 'px';
      if (t >= 2) { clearInterval(jump); cat.style.bottom = ''; }
    }, 25);
  }

  function failed() {
    say($('title'), 'That did not work');
    say($('subtitle'), 'Vitre could not be installed in ' + known.folder + '. Try once more, or take another folder.');
    say($('asks'), '');
    ends('Try again', function () { main.onclick = begin; stage('choose'); look(''); });
    stage('failed');
    main.focus();
  }

  function ends(what, then) {
    say(main, what);
    main.disabled = false;
    main.onclick = then;
    say(other, 'Close');
    other.hidden = false;
  }

  // Starting

  main.onclick = begin;
  other.onclick = function () { external.close(''); };
  $('browse').onclick = function () {
    var picked = external.browse('');
    if (picked) look(picked);
  };
  folder.onblur = typed;
  icons.forEach(function (icon) { icon.onchange = function () { chosen = true; }; });
  $('choose').onsubmit = function () { begin(); return false; };
  // The ring around what has the focus is for the keyboard.
  document.onkeydown = function (e) { if (e.keyCode === 9) document.body.className = 'keys'; };
  document.onmousedown = function () { document.body.className = ''; };
  document.ondragstart = function () { return false; };

  window.onload = function () {
    var is = external.begin('').split('|');
    version = is[0];
    moves = is[1] !== '0';
    look('');
    main.focus();
    var cat = $('sitting');
    if (moves) setInterval(function () {
      cat.setAttribute('data-pose', 'blink');
      setTimeout(function () { cat.setAttribute('data-pose', 'stand'); }, 160);
    }, 3800);
    setTimeout(function () { external.show(''); }, 60);
  };
})();
