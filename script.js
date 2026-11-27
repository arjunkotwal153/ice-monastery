/**
 * Frostgate Kitchen — Layered Scroll-Dive Hero
 * 
 * Monotone cubic Hermite spline interpolation through keys A (u=0), B (u=0.42), C (u=1)
 * Driven by Lenis smooth scroll and custom requestAnimationFrame loop.
 */

(function () {
  'use strict';

  // --- Monotone Hermite Spline Interpolator Factory ---
  function createHermiteEvaluator(A, B, C) {
    var d0 = (B - A) / 0.42;
    var d1 = (C - B) / 0.58;
    var m = 0;
    if ((d0 > 0 && d1 > 0) || (d0 < 0 && d1 < 0)) {
      m = 1.0 / (0.42 / d0 + 0.58 / d1);
    }

    return function (u) {
      if (u <= 0) return A;
      if (u >= 1) return C;

      if (u < 0.42) {
        var h = 0.42;
        var t = u / h;
        var t2 = t * t;
        var t3 = t2 * t;
        var h00 = 2 * t3 - 3 * t2 + 1;
        var h10 = t3 - 2 * t2 + t;
        var h01 = -2 * t3 + 3 * t2;
        var h11 = t3 - t2;
        // tangent at A = 0, tangent at B = m
        return h00 * A + h10 * h * 0 + h01 * B + h11 * h * m;
      } else {
        var h = 0.58;
        var t = (u - 0.42) / h;
        var t2 = t * t;
        var t3 = t2 * t;
        var h00 = 2 * t3 - 3 * t2 + 1;
        var h10 = t3 - 2 * t2 + t;
        var h01 = -2 * t3 + 3 * t2;
        var h11 = t3 - t2;
        // tangent at B = m, tangent at C = 0
        return h00 * B + h10 * h * m + h01 * C + h11 * h * 0;
      }
    };
  }

  // Common spline evaluator for frame pan: K(u) through (0, 0), (0.42, 1), (1, 1)
  var evalK = createHermiteEvaluator(0, 1, 1);

  // Evaluators for each layer's y position
  var evalSky = createHermiteEvaluator(0, 0, -0.12);
  var evalSide = createHermiteEvaluator(0, -0.15, -0.60);
  var evalStairsBase = createHermiteEvaluator(0, -0.10, -0.60);
  var evalHall = createHermiteEvaluator(0, -0.10, -0.60);
  var evalStairsB2 = createHermiteEvaluator(0, -0.15, -0.63);
  var evalPeopleB2 = createHermiteEvaluator(0, -0.15, -0.63);
  var evalStairsB3 = createHermiteEvaluator(0, -0.20, -0.66);
  var evalPeopleB3 = createHermiteEvaluator(0, -0.20, -0.66);
  var evalLarch = createHermiteEvaluator(0, -0.20, -0.80);
  var evalPav = createHermiteEvaluator(0, -0.20, -0.85);
  var evalMid = createHermiteEvaluator(0, -0.27, -0.95);
  var evalNear = createHermiteEvaluator(0, -0.36, -1.20);
  var evalFlags = createHermiteEvaluator(0.14, 0.14, 0);

  // Arch evaluators
  var evalArchY = createHermiteEvaluator(1.00, 0.16, -0.07);
  var evalArchS = createHermiteEvaluator(1.00, 1.00, 1.75);

  // Cave-in evaluators
  var evalCaveY = createHermiteEvaluator(0.22, 0.20, 0);
  var evalCaveS = createHermiteEvaluator(0.80, 0.80, 1.00);

  // DOM Elements
  var dive = document.getElementById('dive');
  var frame = document.getElementById('frame');

  var elSky = document.getElementById('layer-sky');
  var elSide = document.getElementById('layer-side');
  var elStairsBase = document.getElementById('layer-stairs-base');
  var elHall = document.getElementById('layer-hall');
  var elStairsB2 = document.getElementById('layer-stairs-b2');
  var elPeopleB2 = document.getElementById('layer-people-b2');
  var elStairsB3 = document.getElementById('layer-stairs-b3');
  var elPeopleB3 = document.getElementById('layer-people-b3');

  var elLarchL = document.getElementById('layer-larch-l');
  var elLarchR = document.getElementById('layer-larch-r');
  var elPav = document.getElementById('layer-pav');
  var elMidL = document.getElementById('layer-mid-l');
  var elMidR = document.getElementById('layer-mid-r');
  var elNearL = document.getElementById('layer-near-l');
  var elNearR = document.getElementById('layer-near-r');

  var elCave = document.getElementById('cave');
  var elCaveIn = document.getElementById('cave-in');
  var elArch = document.getElementById('layer-arch');
  var elFlags = document.getElementById('layer-flags');

  // Helper: apply linear gradient bottom mask
  // fade: max fade height in %, fadeSpeed: rate
  // topBand: optional top band start % (with 1.2% feather)
  function applyBottomFade(el, y, fadeAmount, fadeSpeed, topBand) {
    var speed = fadeSpeed !== undefined ? fadeSpeed : 6;
    var f = fadeAmount * Math.min(1, Math.max(0, -y * speed));

    if (topBand !== undefined) {
      // Band layer with top feathered edge
      var topFeather = topBand + 1.2;
      var bottomCut = 100 - f;
      var grad = 'linear-gradient(to bottom, transparent 0%, transparent ' + topBand + '%, black ' + topFeather + '%, black ' + bottomCut + '%, transparent 100%)';
      el.style.maskImage = grad;
      el.style.webkitMaskImage = grad;
    } else {
      if (f <= 0.01) {
        el.style.maskImage = 'none';
        el.style.webkitMaskImage = 'none';
      } else {
        var bottomCut = 100 - f;
        var grad = 'linear-gradient(to bottom, black 0%, black ' + bottomCut + '%, transparent 100%)';
        el.style.maskImage = grad;
        el.style.webkitMaskImage = grad;
      }
    }
  }

  // Render state
  var lastP = -999;
  var currentScroll = 0;

  function renderScene(p) {
    // u = (p - 0.03) / 0.94 clamped 0..1
    var u = (p - 0.03) / 0.94;
    if (u < 0) u = 0;
    if (u > 1) u = 1;

    // 1. Frame pan on tall 16:9 viewports
    var vh = window.innerHeight;
    var frameH = frame.offsetHeight;
    var spare = vh - frameH;
    if (spare < 0) {
      var panY = spare * 0.6 * evalK(u);
      frame.style.transform = 'translate3d(-50%, ' + panY.toFixed(2) + 'px, 0)';
    } else {
      frame.style.transform = 'translateX(-50%)';
    }

    // 2. Sky
    var ySky = evalSky(u);
    elSky.style.transform = 'translate3d(0, ' + (ySky * 100).toFixed(4) + '%, 0)';

    // 3. Side halls (soft bottom fade 10, default fadeSpeed 6)
    var ySide = evalSide(u);
    elSide.style.transform = 'translate3d(0, ' + (ySide * 100).toFixed(4) + '%, 0)';
    applyBottomFade(elSide, ySide, 10, 6);

    // 4. Stairs base & Hall
    var yStairsBase = evalStairsBase(u);
    elStairsBase.style.transform = 'translate3d(0, ' + (yStairsBase * 100).toFixed(4) + '%, 0)';

    var yHall = evalHall(u);
    elHall.style.transform = 'translate3d(0, ' + (yHall * 100).toFixed(4) + '%, 0)';

    // 5. Stairs band 2 & People band 2
    var yStairsB2 = evalStairsB2(u);
    elStairsB2.style.transform = 'translate3d(0, ' + (yStairsB2 * 100).toFixed(4) + '%, 0)';
    applyBottomFade(elStairsB2, yStairsB2, 5, 40, 66);

    var yPeopleB2 = evalPeopleB2(u);
    elPeopleB2.style.transform = 'translate3d(0, ' + (yPeopleB2 * 100).toFixed(4) + '%, 0)';

    // 6. Stairs band 3 & People band 3
    var yStairsB3 = evalStairsB3(u);
    elStairsB3.style.transform = 'translate3d(0, ' + (yStairsB3 * 100).toFixed(4) + '%, 0)';
    applyBottomFade(elStairsB3, yStairsB3, 7, 30, 72);

    var yPeopleB3 = evalPeopleB3(u);
    elPeopleB3.style.transform = 'translate3d(0, ' + (yPeopleB3 * 100).toFixed(4) + '%, 0)';

    // 7. Larch halves: dx = ±7%
    var yLarch = evalLarch(u);
    elLarchL.style.transform = 'translate3d(-7%, ' + (yLarch * 100).toFixed(4) + '%, 0)';
    elLarchR.style.transform = 'translate3d(7%, ' + (yLarch * 100).toFixed(4) + '%, 0)';
    applyBottomFade(elLarchL, yLarch, 30, 6);
    applyBottomFade(elLarchR, yLarch, 30, 6);

    // 8. Pavilions (bottom fade 14)
    var yPav = evalPav(u);
    elPav.style.transform = 'translate3d(0, ' + (yPav * 100).toFixed(4) + '%, 0)';
    applyBottomFade(elPav, yPav, 14, 6);

    // 9. Mid pines halves: dx = ±5%, bottom fade 18
    var yMid = evalMid(u);
    elMidL.style.transform = 'translate3d(-5%, ' + (yMid * 100).toFixed(4) + '%, 0)';
    elMidR.style.transform = 'translate3d(5%, ' + (yMid * 100).toFixed(4) + '%, 0)';
    applyBottomFade(elMidL, yMid, 18, 6);
    applyBottomFade(elMidR, yMid, 18, 6);

    // 10. Near pine boughs halves: dx = ±6%, bottom fade 34
    var yNear = evalNear(u);
    elNearL.style.transform = 'translate3d(-6%, ' + (yNear * 100).toFixed(4) + '%, 0)';
    elNearR.style.transform = 'translate3d(6%, ' + (yNear * 100).toFixed(4) + '%, 0)';
    applyBottomFade(elNearL, yNear, 34, 6);
    applyBottomFade(elNearR, yNear, 34, 6);

    // 11. Arch
    var ay = evalArchY(u);
    var as = evalArchS(u);
    elArch.style.transform = 'translate3d(0, ' + (ay * 100).toFixed(4) + '%, 0) scale(' + as.toFixed(4) + ')';

    // Arch bottom fade: past B (0.42), fb = 26 * clamp(tC / 0.35, 0, 1)
    if (u > 0.42) {
      var tC = (u - 0.42) / 0.58;
      var ratio = tC / 0.35;
      if (ratio > 1) ratio = 1;
      if (ratio < 0) ratio = 0;
      var fb = 26 * ratio;
      var cut = 100 - fb;
      var archGrad = 'linear-gradient(to bottom, black 0%, black ' + cut.toFixed(2) + '%, transparent 100%)';
      elArch.style.maskImage = archGrad;
      elArch.style.webkitMaskImage = archGrad;
    } else {
      elArch.style.maskImage = 'none';
      elArch.style.webkitMaskImage = 'none';
    }

    // 12. Cave group & Cave-in
    var caveY = evalCaveY(u);
    var caveS = evalCaveS(u);
    elCaveIn.style.transform = 'translate3d(0, ' + (caveY * 100).toFixed(4) + '%, 0) scale(' + caveS.toFixed(4) + ')';

    // Moving soft mask for the whole cave group
    // seal = (1 + (0.6 - 1) * as + ay) * 100%
    // feather = 11 * as %
    var seal = (1 + (0.6 - 1) * as + ay) * 100;
    var feather = 11 * as;
    var maskTop = seal - feather;

    if (maskTop >= 100) {
      elCave.style.visibility = 'hidden';
    } else {
      elCave.style.visibility = 'visible';
      var caveGrad = 'linear-gradient(to bottom, transparent 0%, transparent ' + maskTop.toFixed(2) + '%, black ' + seal.toFixed(2) + '%, black 100%)';
      elCave.style.maskImage = caveGrad;
      elCave.style.webkitMaskImage = caveGrad;
    }

    // 13. Flags
    var yFlags = evalFlags(u);
    elFlags.style.transform = 'translate3d(0, ' + (yFlags * 100).toFixed(4) + '%, 0)';

    // Opacity ramps 0 -> 1 linearly between u = 0.55 and u = 0.90
    var opacityFlags = 0;
    if (u <= 0.55) {
      opacityFlags = 0;
    } else if (u >= 0.90) {
      opacityFlags = 1;
    } else {
      opacityFlags = (u - 0.55) / (0.90 - 0.55);
    }
    elFlags.style.opacity = opacityFlags.toFixed(4);
  }

  // --- Reduced Motion Check ---
  var prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- Image Loading and Ready Event ---
  var images = Array.prototype.slice.call(document.querySelectorAll('img.layer'));
  var isReady = false;

  function markReady() {
    if (isReady) return;
    isReady = true;
    document.documentElement.classList.add('ready');

    if (prefersReduced) {
      renderScene(0.42);
    } else {
      renderScene(0);
    }
  }

  // Check decode promises
  var decodePromises = images.map(function (img) {
    if (img.decode) {
      return img.decode().catch(function () {
        return true;
      });
    } else {
      return new Promise(function (resolve) {
        if (img.complete) {
          resolve(true);
        } else {
          img.onload = img.onerror = function () {
            resolve(true);
          };
        }
      });
    }
  });

  Promise.all(decodePromises).then(function () {
    markReady();
  });

  // 5 s failsafe
  setTimeout(function () {
    markReady();
  }, 5000);

  // --- Scroll & Animation Loop ---
  if (prefersReduced) {
    // Reduced motion: freeze at p = 0.42, update on resize
    window.addEventListener('resize', function () {
      renderScene(0.42);
    });
  } else {
    // Initialize Lenis
    var lenis = null;
    if (typeof Lenis !== 'undefined') {
      lenis = new Lenis({
        lerp: 0.085,
        wheelMultiplier: 0.9,
        smoothWheel: true
      });

      lenis.on('scroll', function (e) {
        currentScroll = e.scroll;
      });
    } else {
      // Fallback if Lenis fails to load
      window.addEventListener('scroll', function () {
        currentScroll = window.scrollY || window.pageYOffset;
      }, { passive: true });
    }

    // Drive loop with custom requestAnimationFrame
    function rafLoop(now) {
      if (lenis) {
        lenis.raf(now);
      }

      var diveRect = dive.getBoundingClientRect();
      var diveTop = dive.offsetTop;
      var diveH = dive.offsetHeight;
      var winH = window.innerHeight;
      var maxScroll = diveH - winH;

      var scrollY = lenis ? currentScroll : (window.scrollY || window.pageYOffset);
      var p = maxScroll > 0 ? (scrollY - diveTop) / maxScroll : 0;
      if (p < 0) p = 0;
      if (p > 1) p = 1;

      if (Math.abs(p - lastP) > 0.00001) {
        lastP = p;
        renderScene(p);
      }

      requestAnimationFrame(rafLoop);
    }

    requestAnimationFrame(rafLoop);

    window.addEventListener('resize', function () {
      lastP = -999; // force re-render on next frame
    });
  }
})();
