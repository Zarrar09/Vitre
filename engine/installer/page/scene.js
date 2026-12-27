// What moves in the installer's window (issue #375). The window is the logo come alive: the notch at its
// left edge throws coloured light across it, and how far the install is can be seen in how far the light
// goes. The cat lives on the notch, as in the browser, and walks along the bar meanwhile. In the
// JavaScript of 2009, as window.js.
var Scene = (function () {
  'use strict';

  var FRAME = 33;
  var LEAST = 0.2;                              // of the light, when an install begins
  var CAT = 48, FEET = 1;                       // its size, and how far its feet go into what it stands on
  var LEAP = 0.055, HEIGHT = 54;                // of a jump: how much of it in a frame, and how high

  var $ = function (id) { return document.getElementById(id); };
  var beams = document.querySelectorAll('.beam'), glow = $('glow'), cat = $('cat');
  var moves = true, light = 0, aim = 0, far = 0, frame = 0;
  var place = 'notch', leap = null, hops = 0;   // where the cat is, and how it gets somewhere else

  function between(from, to, part) { return from + (to - from) * part; }
  function pose(name) { if (cat.getAttribute('data-pose') !== name) cat.setAttribute('data-pose', name); }

  // Where the cat stands, in the window.
  function spot() {
    var box = $(place === 'notch' ? 'notch' : 'track').getBoundingClientRect();
    return {
      x: place === 'notch' ? (box.left + box.right - CAT) / 2 : box.left + (box.right - box.left) * far / 100 - CAT / 2,
      y: box.top - CAT + FEET
    };
  }

  function drawLight() {
    // The beams open one after the other, like a fan.
    for (var i = 0; i < beams.length; i++) {
      var much = Math.max(0, Math.min(1, light * 1.24 - i * 0.12));
      beams[i].style.opacity = Math.min(1, much * 1.25).toFixed(3);
      beams[i].style.transform = 'scale(' + between(0.34, 1, much).toFixed(4) + ')';
    }
    glow.style.opacity = between(0.35, 1, light).toFixed(3);
  }

  function drawCat() {
    var at = spot(), hop = hops > 0 ? 16 * Math.abs(Math.sin(hops * Math.PI)) : 0;
    if (leap) {
      at.x = between(leap.x, at.x, leap.t);
      at.y = between(leap.y, at.y, leap.t * leap.t) - Math.sin(leap.t * Math.PI) * HEIGHT;
    }
    cat.style.transform = 'translate(' + at.x.toFixed(1) + 'px,' + (at.y - hop).toFixed(1) + 'px)';
  }

  // A frame of everything that moves by itself. Nothing is drawn while nothing does.
  function tick() {
    frame++;
    if (Math.abs(aim - light) > 0.002) {
      light += (aim - light) * 0.07;
      drawLight();
    }
    if (leap && (leap.t += LEAP) >= 1) leap = null;
    if (hops > 0) hops = Math.max(0, hops - 0.05);
    if (place === 'track' || leap || hops) drawCat();
    if (place === 'track' && !leap) pose(Math.floor(frame / 4) % 2 ? 'step' : 'stand');
    else pose(frame % 118 < 5 ? 'blink' : 'stand');
  }

  function go(to) {
    var from = spot();
    place = to;
    leap = moves ? { x: from.x, y: from.y, t: 0 } : null;
    drawCat();
  }

  function shine(much) {
    aim = much;
    if (!moves) { light = much; drawLight(); }
  }

  return {
    // isMoving: not for people who turned movement off in Windows.
    start: function (isMoving) {
      moves = isMoving;
      drawLight();
      drawCat();
      shine(1);
      cat.onmousedown = function () { if (moves && !hops) hops = 1; return false; };
      if (moves) setInterval(tick, FRAME);
    },
    // The install begins: the light goes back into the notch, and the cat comes down to the bar.
    leave: function () { far = 0; shine(LEAST); go('track'); },
    // percent: how far it is.
    show: function (percent) {
      far = percent;
      shine(between(LEAST, 1, percent / 100));
      if (!moves) drawCat();
    },
    // Back to the notch, glad or not.
    home: function (isGlad) {
      shine(isGlad ? 1 : LEAST);
      go('notch');
      if (isGlad && moves) setTimeout(function () { hops = 3; }, 700);
    }
  };
})();
