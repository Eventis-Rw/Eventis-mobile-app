/**
 * Scenery for the 3D venue scene: procedural materials, people, furniture and buildings.
 *
 * This is plain browser JavaScript kept as a string, because it runs inside the WebView next to
 * the scene in venue3dSceneHtml.ts. Everything is generated in code, so nothing is downloaded.
 * Models face -Z (towards the default stage) and use metres.
 */
export const VENUE_3D_SCENERY_JS: string = String.raw`
function createScenery(THREE, renderer, lowPower, seeded) {
  var TEX = lowPower ? 128 : 256;

  // --- Procedural textures ---------------------------------------------------------
  function paint(w, h, draw) {
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    var ctx = c.getContext("2d");
    ctx.scale(w / 256, h / 256);
    draw(ctx, seeded(w * 7 + h));
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.userData.shared = true;
    return t;
  }
  function fill(ctx, color) { ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 256); }
  function speckle(ctx, rand, count, alpha, size) {
    for (var i = 0; i < count; i++) {
      ctx.fillStyle = (rand() < 0.5 ? "rgba(255,255,255," : "rgba(0,0,0,") + rand() * alpha + ")";
      ctx.fillRect(rand() * 256, rand() * 256, size * (0.5 + rand()), size * (0.5 + rand()));
    }
  }
  function planks(base, dark) {
    return function (ctx, rand) {
      fill(ctx, base);
      for (var row = 0; row < 8; row++) {
        var x = -rand() * 120;
        while (x < 256) {
          var len = 90 + rand() * 90;
          ctx.fillStyle = "rgba(" + (rand() < 0.5 ? "30,14,4," : "255,214,160,") + rand() * 0.2 + ")";
          ctx.fillRect(x, row * 32, len, 32);
          ctx.strokeStyle = "rgba(40,20,8,0.13)";
          for (var g = 0; g < 5; g++) {
            var y = row * 32 + 3 + rand() * 26;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.bezierCurveTo(x + len * 0.3, y + rand() * 6 - 3, x + len * 0.6, y + rand() * 6 - 3, x + len, y);
            ctx.stroke();
          }
          ctx.fillStyle = dark;
          ctx.fillRect(x + len - 1, row * 32, 1.4, 32);
          x += len;
        }
        ctx.fillStyle = dark;
        ctx.fillRect(0, row * 32, 256, 1.6);
      }
    };
  }
  function noisy(base, count, alpha, size) {
    return function (ctx, rand) { fill(ctx, base); speckle(ctx, rand, count, alpha, size); };
  }
  function tiles(base, line, n, vary) {
    return function (ctx, rand) {
      fill(ctx, base);
      var s = 256 / n;
      for (var i = 0; i < n * n; i++) {
        ctx.fillStyle = "rgba(" + (rand() < 0.5 ? "0,0,0," : "255,255,255,") + rand() * vary + ")";
        ctx.fillRect((i % n) * s, Math.floor(i / n) * s, s, s);
      }
      speckle(ctx, rand, 500, 0.05, 3);
      ctx.fillStyle = line;
      for (var k = 0; k < n; k++) { ctx.fillRect(k * s, 0, 1.6, 256); ctx.fillRect(0, k * s, 256, 1.6); }
    };
  }
  function folds(base) {
    return function (ctx, rand) {
      fill(ctx, base);
      var x = 0;
      while (x < 256) {
        var w = 13 + rand() * 12;
        var g = ctx.createLinearGradient(x, 0, x + w, 0);
        g.addColorStop(0, "rgba(0,0,0,0.42)");
        g.addColorStop(0.4, "rgba(255,255,255,0.12)");
        g.addColorStop(1, "rgba(0,0,0,0.3)");
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, w + 0.5, 256);
        x += w;
      }
    };
  }

  function dayView(ctx, rand) {
    var g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#7fb2e2");
    g.addColorStop(0.7, "#dcebf4");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    for (var b = 0; b < 17; b++) {
      var h = 30 + rand() * 70;
      ctx.fillStyle = ["#b9b2a8", "#a5a9ad", "#c7beb0"][b % 3];
      ctx.fillRect(b * 16 - 8, 226 - h, 17, h + 30);
      ctx.fillStyle = "rgba(70,90,110,0.5)";
      for (var w = 0; w < h / 7; w++) ctx.fillRect(b * 16 - 6 + (w % 3) * 4.6, 230 - h + w * 7, 2.6, 3.6);
    }
    for (var i = 0; i < 60; i++) {
      ctx.fillStyle = ["#5e7f45", "#48683a", "#75955a"][i % 3];
      ctx.beginPath();
      ctx.arc(rand() * 256, 236 + rand() * 12, 9 + rand() * 7, 0, 7);
      ctx.fill();
    }
  }

  // name: [metres per repeat, painter]
  var TEXTURES = {
    blank: [1, function (ctx) { fill(ctx, "#ffffff"); }],
    oak: [2.2, planks("#a9764a", "rgba(48,24,8,0.6)")],
    walnut: [1.6, function (ctx, rand) {
      fill(ctx, "#5e3b27");
      for (var i = 0; i < 90; i++) {
        var y = rand() * 256;
        ctx.strokeStyle = (rand() < 0.6 ? "rgba(26,12,5," : "rgba(168,112,74,") + (0.08 + rand() * 0.24) + ")";
        ctx.lineWidth = 0.6 + rand() * 2.4;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(80, y + rand() * 14 - 7, 170, y + rand() * 14 - 7, 256, y);
        ctx.stroke();
      }
    }],
    parquet: [1.6, function (ctx, rand) {
      fill(ctx, "#a8703f");
      for (var i = 0; i < 16; i++) {
        var x = (i % 4) * 64;
        var y = Math.floor(i / 4) * 64;
        for (var k = 0; k < 4; k++) {
          ctx.fillStyle = "rgba(" + (rand() < 0.5 ? "50,22,6," : "255,212,150,") + (0.06 + rand() * 0.2) + ")";
          if ((i + Math.floor(i / 4)) % 2) ctx.fillRect(x + k * 16, y, 15, 63); else ctx.fillRect(x, y + k * 16, 63, 15);
        }
      }
    }],
    brick: [1.5, function (ctx, rand) {
      fill(ctx, "#4b413d");
      for (var r = 0; r < 12; r++) {
        for (var b = -1; b < 5; b++) {
          var tone = 0.75 + rand() * 0.45;
          ctx.fillStyle = "rgb(" + Math.round(118 * tone) + "," + Math.round(62 * tone) + "," + Math.round(48 * tone) + ")";
          ctx.fillRect(b * 56 + (r % 2) * 28 + 1, r * 21.33 + 1, 53, 18.5);
        }
      }
      speckle(ctx, rand, 1600, 0.13, 3);
    }],
    plaster: [3, noisy("#d9cfc0", 1500, 0.035, 9)],
    white: [3, noisy("#ebe6dd", 900, 0.025, 8)],
    grey: [3, noisy("#a9adb3", 900, 0.03, 8)],
    concrete: [3.4, function (ctx, rand) {
      fill(ctx, "#6c6a6e");
      speckle(ctx, rand, 4200, 0.05, 3);
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.fillRect(0, 0, 256, 1.6);
      ctx.fillRect(0, 0, 1.6, 256);
    }],
    floorDark: [4, function (ctx, rand) { fill(ctx, "#36343b"); speckle(ctx, rand, 5200, 0.05, 2.4); }],
    slats: [1.2, function (ctx) {
      fill(ctx, "#24160e");
      for (var i = 0; i < 12; i++) {
        var g = ctx.createLinearGradient(i * 21.33, 0, i * 21.33 + 15, 0);
        g.addColorStop(0, "#6d4527");
        g.addColorStop(0.5, "#a3703f");
        g.addColorStop(1, "#5b381e");
        ctx.fillStyle = g;
        ctx.fillRect(i * 21.33, 0, 14.5, 256);
      }
    }],
    ballroomCarpet: [2, function (ctx, rand) {
      fill(ctx, "#3a2029");
      ctx.lineWidth = 3;
      for (var i = 0; i < 9; i++) {
        var x = (i % 3) * 128;
        var y = Math.floor(i / 3) * 128;
        ctx.strokeStyle = "#7d5a3c";
        for (var p = 0; p < 8; p++) {
          var a = (p / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.ellipse(x + Math.cos(a) * 23, y + Math.sin(a) * 23, 19, 8, a, 0, 7);
          ctx.stroke();
        }
        ctx.fillStyle = "#94703f";
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, 7);
        ctx.fill();
        ctx.strokeStyle = "#57343a";
        ctx.beginPath();
        ctx.arc(x + 64, y + 64, 24, 0, 7);
        ctx.stroke();
      }
      speckle(ctx, rand, 3200, 0.1, 2);
    }],
    officeCarpet: [2, function (ctx, rand) {
      tiles("#4a5564", "rgba(0,0,0,0.18)", 4, 0.1)(ctx, rand);
      speckle(ctx, rand, 5200, 0.11, 2);
    }],
    marble: [3, function (ctx, rand) {
      tiles("#bdb3a4", "rgba(80,68,54,0.5)", 4, 0.06)(ctx, rand);
      for (var i = 0; i < 26; i++) {
        ctx.strokeStyle = "rgba(120,108,96," + (0.08 + rand() * 0.2) + ")";
        ctx.lineWidth = 0.5 + rand() * 1.5;
        var x = rand() * 256;
        var y = rand() * 256;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.bezierCurveTo(x + 30, y + rand() * 60 - 30, x + 60, y + rand() * 60 - 30, x + 90, y + rand() * 80 - 40);
        ctx.stroke();
      }
    }],
    damask: [1.3, function (ctx, rand) {
      fill(ctx, "#8d7a5c");
      ctx.fillStyle = "rgba(214,194,152,0.34)";
      for (var i = 0; i < 8; i++) {
        var x = (i % 2) * 128 + (Math.floor(i / 2) % 2) * 64;
        var y = Math.floor(i / 2) * 64 + 32;
        for (var p = 0; p < 6; p++) {
          ctx.beginPath();
          ctx.ellipse(x + Math.cos(p * 1.047) * 13, y + Math.sin(p * 1.047) * 13, 13, 5, p * 1.047, 0, 7);
          ctx.fill();
        }
      }
      speckle(ctx, rand, 800, 0.05, 3);
    }],
    ivoryDrape: [2.6, folds("#e9dfcf")],
    blackDrape: [2.6, folds("#26242c")],
    wineDrape: [2.6, folds("#6d1f33")],
    linen: [1.6, folds("#efe9df")],
    leather: [1.1, function (ctx, rand) {
      fill(ctx, "#8a8a8a");
      for (var i = 0; i < 32; i++) {
        var x = (i % 4) * 64 + (Math.floor(i / 4) % 2) * 32;
        var y = Math.floor(i / 4) * 32;
        var g = ctx.createRadialGradient(x, y, 1, x, y, 30);
        g.addColorStop(0, "rgba(0,0,0,0.6)");
        g.addColorStop(0.2, "rgba(0,0,0,0.1)");
        g.addColorStop(1, "rgba(255,255,255,0.09)");
        ctx.fillStyle = g;
        ctx.fillRect(x - 32, y - 32, 64, 64);
      }
      speckle(ctx, rand, 700, 0.06, 2);
    }],
    grass: [5, function (ctx, rand) {
      fill(ctx, "#3b5226");
      for (var i = 0; i < 5200; i++) {
        ctx.fillStyle = ["rgba(86,120,48,0.5)", "rgba(40,60,24,0.5)", "rgba(120,132,66,0.35)"][Math.floor(rand() * 3)];
        ctx.fillRect(rand() * 256, rand() * 256, 1.4, 3 + rand() * 4);
      }
      for (var b = 0; b < 12; b++) {
        ctx.fillStyle = "rgba(96,76,48," + rand() * 0.22 + ")";
        ctx.beginPath();
        ctx.ellipse(rand() * 256, rand() * 256, 10 + rand() * 26, 7 + rand() * 14, rand() * 3, 0, 7);
        ctx.fill();
      }
    }],
    paving: [4, tiles("#5a565a", "rgba(20,18,22,0.6)", 6, 0.13)],
    steel: [1.2, function (ctx, rand) {
      fill(ctx, "#a7abb0");
      for (var i = 0; i < 240; i++) {
        ctx.fillStyle = "rgba(" + (rand() < 0.5 ? "255,255,255," : "0,0,0,") + rand() * 0.09 + ")";
        ctx.fillRect(0, rand() * 256, 256, 1);
      }
    }],
    kitchenTile: [0.8, tiles("#e4e3de", "rgba(120,120,116,0.8)", 6, 0.05)],
    bottles: [1.8, function (ctx, rand) {
      fill(ctx, "#1a0f0a");
      for (var s = 0; s < 4; s++) {
        var g = ctx.createLinearGradient(0, s * 64, 0, s * 64 + 60);
        g.addColorStop(0, "#5c3414");
        g.addColorStop(1, "#ffc061");
        ctx.fillStyle = g;
        ctx.fillRect(0, s * 64, 256, 57);
        for (var x = 4; x < 252; x += 9 + rand() * 4) {
          var h = 26 + rand() * 20;
          ctx.fillStyle = ["#3f7a4a", "#8f3f1d", "#e6c27a", "#274a78", "#d9e2e4", "#5a1a26", "#c98a2c"][Math.floor(rand() * 7)];
          ctx.fillRect(x, s * 64 + 57 - h, 7, h);
          ctx.fillRect(x + 2.2, s * 64 + 57 - h - 8, 2.6, 9);
          ctx.fillStyle = "rgba(255,255,255,0.55)";
          ctx.fillRect(x + 1, s * 64 + 59 - h, 1.2, h - 6);
          ctx.fillStyle = "rgba(255,248,230,0.8)";
          ctx.fillRect(x + 1, s * 64 + 57 - h * 0.6, 5, h * 0.25);
        }
        ctx.fillStyle = "#2a170c";
        ctx.fillRect(0, s * 64 + 57, 256, 7);
      }
    }],
    dayWindow: [4, dayView],
    nightWindow: [4, function (ctx, rand) {
      var g = ctx.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, "#0d1730");
      g.addColorStop(0.62, "#33406a");
      g.addColorStop(1, "#1a1c2c");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      for (var b = 0; b < 17; b++) {
        var h = 40 + rand() * 90;
        var x = b * 16 - 8;
        ctx.fillStyle = "#121628";
        ctx.fillRect(x, 226 - h, 17, h);
        for (var w = 0; w < h / 5; w++) {
          ctx.fillStyle = rand() < 0.6 ? "#ffcf85" : "#d5e2ff";
          if (rand() < 0.55) ctx.fillRect(x + 2 + Math.floor(rand() * 4) * 3.6, 228 - h + rand() * (h - 8), 2, 2.6);
        }
      }
    }],
    skyscraper: [22, function (ctx, rand) {
      fill(ctx, "#1b1a24");
      for (var y = 0; y < 12; y++) {
        for (var x = 0; x < 14; x++) {
          var on = rand();
          ctx.fillStyle = on > 0.62 ? (rand() < 0.7 ? "#e8b56c" : "#c9d6f5") : "#282938";
          ctx.fillRect(x * 18.3 + 3, y * 21.3 + 5, 11, 12);
        }
      }
    }],
    ceilingTile: [2.4, tiles("#d6d8da", "rgba(90,94,100,0.7)", 4, 0.03)],
    foliage: [1.3, function (ctx, rand) {
      fill(ctx, "#24391d");
      for (var i = 0; i < 900; i++) {
        ctx.fillStyle = ["#3d5d2b", "#1b2d15", "#54763a", "#2d4a21"][Math.floor(rand() * 4)];
        ctx.beginPath();
        ctx.ellipse(rand() * 256, rand() * 256, 7, 3, rand() * 3, 0, 7);
        ctx.fill();
      }
    }],
    flowers: [0.5, function (ctx, rand) {
      fill(ctx, "#40592f");
      for (var i = 0; i < 90; i++) {
        var x = rand() * 256;
        var y = rand() * 256;
        ctx.fillStyle = ["#f6e8e4", "#eec3c8", "#d98f9f", "#fff8ee"][Math.floor(rand() * 4)];
        for (var p = 0; p < 5; p++) {
          ctx.beginPath();
          ctx.arc(x + Math.cos(p * 1.257) * 8, y + Math.sin(p * 1.257) * 8, 8, 0, 7);
          ctx.fill();
        }
        ctx.fillStyle = "#c98a5a";
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, 7);
        ctx.fill();
      }
    }],
    // One repeat covers one row: empty seats on the tread, concrete on the riser
    standSeats: [1, function (ctx, rand) {
      fill(ctx, "#56505f");
      for (var i = 0; i < 4; i++) {
        ctx.fillStyle = "#241f38";
        ctx.fillRect(i * 64 + 6, 18, 52, 92);
        ctx.fillStyle = "#3c3462";
        ctx.fillRect(i * 64 + 9, 20, 46, 62);
        ctx.fillStyle = "#554a86";
        ctx.fillRect(i * 64 + 9, 84, 46, 22);
      }
      speckle(ctx, rand, 500, 0.08, 5);
    }]
  };

  var textures = {};
  function texture(name) {
    if (!textures[name]) textures[name] = paint(TEX, TEX, TEXTURES[name][1]);
    return textures[name];
  }

  // name: [texture or null, colour, roughness, metalness, glow]
  var MATERIALS = {
    oak: ["oak", 0xffffff, 0.45, 0], walnut: ["walnut", 0xffffff, 0.4, 0], parquet: ["parquet", 0xffffff, 0.3, 0],
    brick: ["brick", 0xffffff, 0.95, 0], plaster: ["plaster", 0xffffff, 0.92, 0], white: ["white", 0xffffff, 0.88, 0],
    grey: ["grey", 0xffffff, 0.9, 0], concrete: ["concrete", 0xffffff, 0.92, 0], floorDark: ["floorDark", 0xffffff, 0.36, 0.05],
    slats: ["slats", 0xffffff, 0.6, 0], ballroomCarpet: ["ballroomCarpet", 0xffffff, 1, 0], officeCarpet: ["officeCarpet", 0xffffff, 1, 0],
    marble: ["marble", 0xffffff, 0.22, 0], damask: ["damask", 0xffffff, 0.7, 0.05], ivoryDrape: ["ivoryDrape", 0xffffff, 0.95, 0],
    blackDrape: ["blackDrape", 0xffffff, 1, 0], wineDrape: ["wineDrape", 0xffffff, 0.9, 0], linen: ["linen", 0xffffff, 0.92, 0],
    linenTop: [null, 0xd6cfc2, 0.95, 0], sofa: ["leather", 0x9a5a48, 0.5, 0], sofaDark: ["leather", 0x5b4a6c, 0.5, 0],
    grass: ["grass", 0xffffff, 1, 0], paving: ["paving", 0xffffff, 0.95, 0], steel: ["steel", 0xffffff, 0.32, 0.75],
    kitchenTile: ["kitchenTile", 0xffffff, 0.3, 0], bottles: ["bottles", 0xffffff, 0.5, 0, 0.9], nightWindow: ["nightWindow", 0xffffff, 0.12, 0.1, 0.7],
    skyscraper: ["skyscraper", 0xffffff, 0.8, 0, 0.7], ceilingTile: ["ceilingTile", 0xffffff, 0.95, 0], foliage: ["foliage", 0xffffff, 1, 0],
    flowers: ["flowers", 0xffffff, 0.9, 0], black: [null, 0x121217, 0.72, 0.1], blackGloss: [null, 0x0d0d12, 0.18, 0.2],
    metal: [null, 0x8d9199, 0.34, 0.85], darkMetal: [null, 0x34363e, 0.42, 0.75], brass: [null, 0xc49a4e, 0.28, 0.9], chrome: [null, 0xcfd3d8, 0.14, 1],
    china: [null, 0xf5f2ec, 0.2, 0], glass: [null, 0xdcecf2, 0.04, 0.1, 0, 0.32], trunk: [null, 0x4a3626, 1, 0], tent: [null, 0xe9e5dc, 0.85, 0],
    skirting: [null, 0xf2ede3, 0.6, 0], paintDark: [null, 0x2a2730, 0.85, 0], red: [null, 0x9c2027, 0.7, 0], teal: [null, 0x1f5c66, 0.7, 0], rug: [null, 0x5e1f29, 1, 0],
    homeLight: [null, 0xd9a05c, 1, 0, 0.55],
    warmLight: [null, 0xffd9a0, 1, 0, 1.6], whiteLight: [null, 0xfff6e6, 1, 0, 1.25], greenLight: [null, 0x27d66b, 1, 0, 1.3],
    pinkLight: [null, 0xff2d86, 1, 0, 1.5], blueLight: [null, 0x3d7bff, 1, 0, 1.6], screenLight: [null, 0x8fc4ff, 1, 0, 0.9]
  };
  var materials = {};
  var envLevel = 0.5;
  function material(name) {
    if (materials[name]) return materials[name];
    var d = MATERIALS[name];
    // Few kinds of material keep start-up short: lamps, windows and glass ignore the lighting,
    // and plain colours use a white picture so they share one program with textured surfaces.
    var m;
    if (d[4] || d[5]) {
      m = new THREE.MeshBasicMaterial({ color: d[1], map: texture(d[0] || "blank"), side: THREE.DoubleSide });
      if (d[4]) m.color.multiplyScalar(d[4]);
      if (d[5]) { m.transparent = true; m.opacity = d[5]; m.depthWrite = false; }
    } else {
      m = new THREE.MeshStandardMaterial({
        color: d[1], roughness: d[2], metalness: d[3], map: texture(d[0] || "blank"), envMapIntensity: envLevel, side: THREE.DoubleSide
      });
    }
    m.userData.shared = true;
    materials[name] = m;
    return m;
  }
  function setReflections(level) {
    envLevel = level;
    Object.keys(materials).forEach(function (k) { materials[k].envMapIntensity = level; });
  }

  function setDaylight(day) {
    var glass = material("nightWindow");
    glass.map = texture(day ? "dayWindow" : "nightWindow");
    glass.color.setScalar(day ? 0.9 : 0.85);
    material("skyscraper").color.setScalar(day ? 1.5 : 0.8);
  }

  // Soft reflections: a small room with light panels, blurred once at start
  var environment = (function () {
    var room = new THREE.Scene();
    var shell = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 20), new THREE.MeshBasicMaterial({ color: 0x4a4650, side: THREE.BackSide }));
    room.add(shell);
    [[0, 4.8, 0, 8, 0.1, 3, 0xffffff], [-9.8, 1, 0, 0.1, 4, 6, 0xffc48a], [9.8, 1, 0, 0.1, 4, 6, 0x9db8ff], [0, 1, -9.8, 9, 4, 0.1, 0xffb0d0], [0, -4.9, 0, 20, 0.1, 20, 0x1c1a20]].forEach(function (p) {
      var c = new THREE.Color(p[6]);
      if (p[1] > 0) c.multiplyScalar(4);
      var m = new THREE.Mesh(new THREE.BoxGeometry(p[3], p[4], p[5]), new THREE.MeshBasicMaterial({ color: c }));
      m.position.set(p[0], p[1], p[2]);
      room.add(m);
    });
    var pm = new THREE.PMREMGenerator(renderer);
    var out = pm.fromScene(room, 0.035).texture;
    pm.dispose();
    return out;
  })();

  // --- Geometry batching: one draw call per material ---------------------------------
  function Batch() { this.sets = {}; }
  var nm = new THREE.Matrix3();
  var va = new THREE.Vector3();
  Batch.prototype.add = function (geo, name, matrix) {
    var g = geo.index ? geo.toNonIndexed() : geo;
    var p = g.attributes.position;
    var n = g.attributes.normal;
    var def = MATERIALS[name];
    var scale = def[0] ? TEXTURES[def[0]][0] : 1;
    var set = this.sets[name] || (this.sets[name] = { p: [], n: [], u: [], count: 0 });
    var P = new Float32Array(p.count * 3);
    var N = new Float32Array(p.count * 3);
    var U = new Float32Array(p.count * 2);
    if (matrix) nm.getNormalMatrix(matrix);
    var ax = 0, ay = 0, az = 0;
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (i % 3 === 0) {
        ax = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2));
        ay = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2));
        az = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
      }
      if (ay >= ax && ay >= az) { U[i * 2] = x / scale; U[i * 2 + 1] = z / scale; }
      else if (ax > az) { U[i * 2] = z / scale; U[i * 2 + 1] = y / scale; }
      else { U[i * 2] = x / scale; U[i * 2 + 1] = y / scale; }
      va.set(x, y, z);
      if (matrix) va.applyMatrix4(matrix);
      P[i * 3] = va.x; P[i * 3 + 1] = va.y; P[i * 3 + 2] = va.z;
      va.set(n.getX(i), n.getY(i), n.getZ(i));
      if (matrix) va.applyMatrix3(nm).normalize();
      N[i * 3] = va.x; N[i * 3 + 1] = va.y; N[i * 3 + 2] = va.z;
    }
    set.p.push(P); set.n.push(N); set.u.push(U); set.count += p.count;
    if (g !== geo) g.dispose();
    geo.dispose();
  };
  function join(list, size) {
    var out = new Float32Array(size);
    var at = 0;
    list.forEach(function (a) { out.set(a, at); at += a.length; });
    return out;
  }
  Batch.prototype.flush = function (group, shadows) {
    var sets = this.sets;
    Object.keys(sets).forEach(function (name) {
      var s = sets[name];
      var g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(join(s.p, s.count * 3), 3));
      g.setAttribute("normal", new THREE.BufferAttribute(join(s.n, s.count * 3), 3));
      g.setAttribute("uv", new THREE.BufferAttribute(join(s.u, s.count * 2), 2));
      var m = new THREE.Mesh(g, material(name));
      m.castShadow = !!shadows && !MATERIALS[name][4] && !MATERIALS[name][5];
      m.receiveShadow = true;
      group.add(m);
    });
    this.sets = {};
  };

  // Pens draw into a batch at a position and heading
  function pen(batch, base) {
    var local = new THREE.Matrix4();
    var q = new THREE.Quaternion();
    var e = new THREE.Euler();
    var one = new THREE.Vector3(1, 1, 1);
    function put(geo, name, x, y, z, ry, rx, rz) {
      q.setFromEuler(e.set(rx || 0, ry || 0, rz || 0));
      local.compose(va.set(x || 0, y || 0, z || 0).clone(), q, one);
      if (base) local.premultiply(base);
      batch.add(geo, name, local);
    }
    var api = {
      put: put,
      box: function (name, w, h, d, x, y, z, ry, rx, rz) { put(new THREE.BoxGeometry(w, h, d), name, x, y, z, ry, rx, rz); },
      cyl: function (name, r0, r1, h, x, y, z, seg, rx, rz) { put(new THREE.CylinderGeometry(r0, r1, h, seg || 14), name, x, y, z, 0, rx, rz); },
      ball: function (name, r, x, y, z, sy) {
        var g = new THREE.SphereGeometry(r, 12, 8);
        if (sy) g.scale(1, sy, 1);
        put(g, name, x, y, z);
      },
      bar: function (name, a, b, r) { put(limb(a, b, r, r, 5), name, 0, 0, 0); },
      // Four chords and zig-zag bracing, like real stage truss
      truss: function (a, b, size) {
        var A = new THREE.Vector3(a[0], a[1], a[2]);
        var dir = new THREE.Vector3(b[0], b[1], b[2]).sub(A);
        var len = dir.length();
        var m = new THREE.Matrix4().compose(A, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()), one);
        if (base) m.premultiply(base);
        var h = size / 2;
        var r = size * 0.09;
        [[-h, -h], [h, -h], [h, h], [-h, h]].forEach(function (c) {
          batch.add(new THREE.BoxGeometry(r * 1.6, len, r * 1.6).translate(c[0], len / 2, c[1]), "metal", m);
        });
        var n = Math.max(1, Math.min(26, Math.round(len / (size * 1.25))));
        for (var i = 0; i < n; i++) {
          var y0 = (i / n) * len;
          var y1 = ((i + 1) / n) * len;
          var s = i % 2 ? 1 : -1;
          batch.add(limb([-h * s, y0, h], [h * s, y1, h], r * 0.6, r * 0.6, 4), "metal", m);
          batch.add(limb([h, y0, -h * s], [h, y1, h * s], r * 0.6, r * 0.6, 4), "metal", m);
        }
      }
    };
    return api;
  }

  function limb(a, b, r0, r1, seg) {
    var A = new THREE.Vector3(a[0], a[1], a[2]);
    var B = new THREE.Vector3(b[0], b[1], b[2]);
    var dir = B.clone().sub(A);
    var g = new THREE.CylinderGeometry(r1, r0, dir.length(), seg || 6, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    return g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  }

  // Merge pieces that carry a part number the shader uses to pick a colour. "face" is the
  // direction from the middle of the head, which lets the shader draw eyes, lips and hairline.
  function mergeCoded(list) {
    var pos = [], nor = [], code = [], face = [];
    list.forEach(function (item) {
      var g = item[0].index ? item[0].toNonIndexed() : item[0];
      var p = g.attributes.position.array;
      var n = g.attributes.normal.array;
      var f = g.attributes.face ? g.attributes.face.array : null;
      for (var i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); face.push(f ? f[i] : 0); }
      for (var k = 0; k < p.length / 3; k++) code.push(item[1]);
      g.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute("part", new THREE.Float32BufferAttribute(code, 1));
    out.setAttribute("face", new THREE.Float32BufferAttribute(face, 3));
    out.userData.shared = true;
    return out;
  }

  // --- People ------------------------------------------------------------------------
  // Parts: 0 top, 1 skin, 2 hair and shoes, 3 trousers or skirt, 6 head
  var POSES = ["stand", "cheer", "sit", "standHer", "phoneHer", "sitHer"];
  function smooth(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function bump(x, w) { return Math.exp(-(x * x) / (w * w)); }

  // One sculpted skull: brow, eye sockets, nose, lips, cheeks, jaw and chin
  function headPoint(x, y, z, her) {
    var front = smooth(0.05, 0.75, -z);
    var low = smooth(0.05, 0.95, -y);
    var px = x * 0.077 * (1 - low * (her ? 0.36 : 0.26));
    var py = y * 0.114;
    var pz = z * 0.096 * (z > 0 ? 1 - low * 0.42 : 1 - low * 0.1);
    var out = 0;
    out += 0.019 * bump(x, 0.13 + 0.06 * smooth(0.1, -0.22, y)) * smooth(0.28, -0.12, y) * smooth(-0.36, -0.2, y);
    out -= 0.0075 * bump(Math.abs(x) - 0.37, 0.17) * bump(y - 0.12, 0.13);
    out += 0.0035 * bump(y - 0.3, 0.12) * bump(x, 0.6);
    out += 0.0055 * bump(x, 0.24) * bump(y + 0.47, 0.11);
    out -= 0.002 * bump(x, 0.2) * bump(y + 0.63, 0.06);
    out += 0.006 * bump(x, 0.28) * bump(y + 0.8, 0.14);
    out += 0.003 * bump(Math.abs(x) - 0.55, 0.2) * bump(y + 0.1, 0.2);
    return [px, py, pz - out * front];
  }
  function hairline(x, y, z) {
    return z < 0 ? 0.56 - 0.5 * smooth(0.5, 0.92, Math.abs(x)) : 0.06 - 0.6 * smooth(0, 0.75, z);
  }
  var FACE_GLSL = "float hairline(vec3 d) { return d.z < 0.0 ? 0.56 - 0.5 * smoothstep(0.5, 0.92, abs(d.x)) : 0.06 - 0.6 * smoothstep(0.0, 0.75, d.z); }";
  function headGeometry(her, lite, grow, hairOnly) {
    var g = (lite ? new THREE.SphereGeometry(1, 12, 9) : new THREE.SphereGeometry(1, 28, 22)).toNonIndexed();
    var a = g.attributes.position;
    var P = [], F = [], N = [];
    function at(x, y, z) {
      var l = Math.hypot(x, y, z);
      x /= l; y /= l; z /= l;
      var q = headPoint(x, y, z, her);
      var lift = hairOnly ? grow * smooth(-0.02, 0.22, y - hairline(x, y, z)) : 0;
      var m = Math.hypot(q[0], q[1], q[2]);
      return new THREE.Vector3(q[0] * (1 + lift / m), q[1] * (1 + lift * 1.25 / m), q[2] * (1 + lift / m));
    }
    for (var i = 0; i < a.count; i += 3) {
      if (hairOnly) {
        var inside = true;
        for (var c = 0; c < 3; c++) if (a.getY(i + c) < hairline(a.getX(i + c), 0, a.getZ(i + c)) - 0.05) inside = false;
        if (!inside) continue;
      }
      for (var k = 0; k < 3; k++) {
        var x = a.getX(i + k), y = a.getY(i + k), z = a.getZ(i + k);
        var p = at(x, y, z);
        // Normal from two nearby points on the same surface
        var up = Math.abs(y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
        var d = new THREE.Vector3(x, y, z);
        var t = up.clone().cross(d).normalize().multiplyScalar(0.03);
        var b = d.clone().cross(t).normalize().multiplyScalar(0.03);
        var n = at(x + t.x, y + t.y, z + t.z).sub(p).cross(at(x + b.x, y + b.y, z + b.z).sub(p)).normalize();
        if (n.dot(d) < 0) n.negate();
        P.push(p.x, p.y, p.z); F.push(x, y, z); N.push(n.x, n.y, n.z);
      }
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
    if (!hairOnly) out.setAttribute("face", new THREE.Float32BufferAttribute(F, 3));
    g.dispose();
    return out;
  }

  function buildHuman(pose, lite) {
    var her = pose.indexOf("Her") > 0;
    var kind = pose.replace("Her", "");
    var sit = kind === "sit";
    var y = sit ? -0.38 : 0;
    var seg = lite ? 5 : 12;
    var L = [];
    var body = [];
    var field = [];
    // Bones are both drawn and used to blend neighbouring parts into one smooth body
    function bone(a, b, r0, r1, code, rows) {
      field.push([a, b, r0, r1]);
      var A = new THREE.Vector3(a[0], a[1], a[2]);
      var dir = new THREE.Vector3(b[0], b[1], b[2]).sub(A);
      var len = dir.length();
      var g = new THREE.CylinderGeometry(r1, r0, len, seg, lite ? 1 : rows || 4, true).translate(0, len / 2, 0);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())).translate(a[0], a[1], a[2]);
      body.push([g, code]);
    }
    function joint(r, c, code) {
      if (!lite) body.push([new THREE.SphereGeometry(r, 8, 6).translate(c[0], c[1], c[2]), code]);
    }
    function blob(r, sx, sy, sz, x, py, z, code) { L.push([new THREE.SphereGeometry(r, lite ? 6 : 12, lite ? 4 : 9).scale(sx, sy, sz).translate(x, py, z), code]); }
    function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
    var thin = her ? 0.84 : 1;
    [-1, 1].forEach(function (s) {
      var hip = [s * 0.082, 0.9 + y, 0];
      var knee = sit ? [s * 0.1, 0.5, -0.42] : [s * 0.09, 0.49, -0.018];
      var foot = sit ? [s * 0.1, 0.08, -0.4] : [s * 0.1, 0.08, 0.012];
      var calf = mix(knee, foot, 0.3);
      calf[2] += 0.012;
      var bare = her ? 1 : 3;
      bone(hip, knee, 0.084, 0.055, her && !sit ? 1 : 3, 5);
      bone(knee, calf, 0.052, 0.052, bare, 2);
      bone(calf, foot, 0.052, her ? 0.031 : 0.044, bare, 4);
      joint(0.056, knee, her && !sit ? 1 : 3);
      blob(0.055, 0.8, 0.62, 1.95, foot[0], 0.032, foot[2] - 0.052, 2);
      if (!lite) blob(0.045, 0.85, 1, 1, foot[0], 0.06, foot[2] + 0.004, 2);
      var sh = [s * (her ? 0.136 : 0.16), 1.366 + y, 0.004];
      var el = [s * (her ? 0.2 : 0.235), 1.11 + y, 0.035];
      var ha = [s * 0.215, 0.89 + y, -0.06];
      if (sit) ha = [s * 0.12, 0.605, -0.29];
      if (kind === "cheer") { el = [s * 0.3, 1.58, -0.05]; ha = [s * 0.24, 1.82, -0.1]; }
      if (kind === "phone") {
        el = s > 0 ? [0.22, 1.19, -0.17] : [-0.22, 1.16, -0.12];
        ha = s > 0 ? [0.06, 1.46, -0.35] : [-0.07, 1.39, -0.33];
      }
      var mid = mix(sh, el, her ? 0.55 : 0.72);
      bone(sh, mid, 0.053 * thin, 0.05 * thin, 0);
      bone(mid, el, 0.046 * thin, 0.039 * thin, 1, 3);
      bone(el, ha, 0.04 * thin, 0.025 * thin, 1);
      joint(0.053 * thin, sh, 0);
      joint(0.039 * thin, el, 1);
      // Hand: palm, four fingers and a thumb
      var along = new THREE.Vector3(ha[0] - el[0], ha[1] - el[1], ha[2] - el[2]).normalize();
      if (sit) along.set(-s * 0.15, -0.25, -1).normalize();
      var across = new THREE.Vector3(sit || kind !== "stand" ? 1 : 0, 0, sit || kind !== "stand" ? 0 : 1);
      across.addScaledVector(along, -across.dot(along)).normalize();
      var palm = new THREE.SphereGeometry(1, lite ? 5 : 10, lite ? 4 : 7);
      palm.applyMatrix4(new THREE.Matrix4().makeBasis(across.clone().multiplyScalar(0.036), along.clone().multiplyScalar(0.05), across.clone().cross(along).multiplyScalar(0.016)));
      L.push([palm.translate(ha[0] + along.x * 0.035, ha[1] + along.y * 0.035, ha[2] + along.z * 0.035), 1]);
      if (!lite) {
        for (var f = 0; f < 5; f++) {
          var thumb = f === 4;
          var spread = thumb ? -s * 0.03 : (f - 1.5) * 0.0165;
          var start = thumb ? 0.03 : 0.066;
          var reach = thumb ? 0.045 : [0.052, 0.062, 0.059, 0.046][f];
          var A = [0, 1, 2].map(function (i) { return ha[i] + along.getComponent(i) * start + across.getComponent(i) * spread; });
          var Z = [0, 1, 2].map(function (i) { return A[i] + along.getComponent(i) * reach + across.getComponent(i) * (thumb ? spread * 0.7 : spread * 0.25); });
          L.push([limb(A, Z, 0.0088, 0.0068, 5), 1]);
          L.push([new THREE.SphereGeometry(0.0069, 5, 3).translate(Z[0], Z[1], Z[2]), 1]);
        }
      }
    });
    if (kind === "phone") L.push([new THREE.BoxGeometry(0.075, 0.15, 0.01).translate(0, 1.53, -0.4), 2]);

    var torso = her
      ? [[0.001, 0.87], [0.12, 0.88], [0.152, 0.93], [0.15, 1.0], [0.112, 1.13], [0.138, 1.24], [0.146, 1.3], [0.14, 1.36], [0.105, 1.41], [0.06, 1.445], [0.047, 1.47]]
      : [[0.001, 0.87], [0.12, 0.88], [0.146, 0.93], [0.143, 1.03], [0.146, 1.14], [0.168, 1.26], [0.174, 1.32], [0.164, 1.375], [0.118, 1.425], [0.068, 1.46], [0.056, 1.48]];
    var flat = 0.64;
    body.push([new THREE.LatheGeometry(torso.map(function (p) { return new THREE.Vector2(p[0], p[1] + y); }), lite ? 8 : 20).scale(1, 1, flat), 0]);
    if (her && !sit) L.push([new THREE.LatheGeometry([[0.13, 1.03], [0.163, 0.93], [0.185, 0.78], [0.208, 0.6], [0.216, 0.5]].map(function (p) { return new THREE.Vector2(p[0], p[1]); }), lite ? 8 : 20).scale(1, 1, 0.76), 3]);
    bone([0, 1.42 + y, 0.014], [0, 1.55 + y, 0], her ? 0.044 : 0.054, her ? 0.04 : 0.05, 1);

    function radiusAt(h) {
      for (var i = 1; i < torso.length; i++) {
        if (h < torso[i][1]) {
          var t = Math.max(0, (h - torso[i - 1][1]) / (torso[i][1] - torso[i - 1][1]));
          return torso[i - 1][0] + (torso[i][0] - torso[i - 1][0]) * t;
        }
      }
      return 0.04;
    }
    function distance(x, py, z) {
      var h = py - y;
      var d = Math.max((Math.hypot(x, z / flat) - radiusAt(h)) * 0.78, 0.87 - h, h - 1.49);
      for (var i = 0; i < field.length; i++) {
        var a = field[i][0], b = field[i][1];
        var bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
        var t = Math.max(0, Math.min(1, ((x - a[0]) * bx + (py - a[1]) * by + (z - a[2]) * bz) / (bx * bx + by * by + bz * bz)));
        var e = Math.hypot(x - a[0] - bx * t, py - a[1] - by * t, z - a[2] - bz * t) - (field[i][2] + (field[i][3] - field[i][2]) * t);
        var k = Math.max(0.035 - Math.abs(d - e), 0) / 0.035;
        d = Math.min(d, e) - k * k * 0.035 * 0.25;
      }
      return d;
    }
    var E = 0.004;
    body.forEach(function (item) {
      var g = item[0];
      var p = g.attributes.position;
      var n = g.attributes.normal;
      var skinTight = item[1] === 0 ? 0.011 : item[1] === 3 ? 0.006 : 0;
      for (var i = 0; i < p.count; i++) {
        var x = p.getX(i), py = p.getY(i), z = p.getZ(i);
        for (var pass = 0; pass < 2; pass++) {
          var d = distance(x, py, z);
          var gx = distance(x + E, py, z) - d, gy = distance(x, py + E, z) - d, gz = distance(x, py, z + E) - d;
          var l = Math.hypot(gx, gy, gz) || 1;
          if (Math.abs(d) < 0.04) { x -= (gx / l) * (d - skinTight); py -= (gy / l) * (d - skinTight); z -= (gz / l) * (d - skinTight); }
          n.setXYZ(i, gx / l, gy / l, gz / l);
        }
        p.setXYZ(i, x, py, z);
      }
      L.push([g, item[1]]);
    });

    var top = 1.632 + y;
    L.push([headGeometry(her, lite).translate(0, top, -0.006), 6]);
    if (!lite) {
      L.push([headGeometry(her, false, her ? 0.013 : 0.007, true).translate(0, top, -0.006), 2]);
      [-1, 1].forEach(function (s) { L.push([new THREE.SphereGeometry(0.021, 8, 7).scale(0.38, 1.15, 0.72).rotateY(s * 0.3).translate(s * 0.077, top - 0.008, 0.008), 1]); });
    }
    if (her) blob(0.083, 0.98, 1.75, 0.52, 0, top - 0.075, 0.062, 2);
    return mergeCoded(L);
  }
  var humans = {};
  function human(pose, lite) {
    var k = pose + (lite ? "~" : "");
    return humans[k] || (humans[k] = buildHuman(pose, lite));
  }

  var SKIN = "mix(vec3(0.085,0.04,0.024), vec3(0.4,0.215,0.125), look.x)";
  var PANTS = "(look.y < 0.45 ? vec3(0.03,0.045,0.09) : look.y < 0.75 ? vec3(0.018,0.018,0.022) : vec3(0.19,0.15,0.105))";
  var HAIR = "vec3(0.012,0.009,0.009)";
  // Draws hairline, brows, eyes and lips on the head
  var FACE = [
    "vec3 paintFace(vec3 d, vec3 skin) {",
    "  d = normalize(d);",
    "  vec3 c = skin;",
    "  if (d.z < 0.0) {",
    "    vec2 e = vec2(abs(d.x) - 0.36, d.y - 0.105);",
    "    float w = 0.012;",
    "    c = mix(c, skin * 0.72, 0.6 * exp(-dot(e, e) * 28.0));",
    "    c = mix(c, skin * vec3(1.18, 1.06, 1.02), 0.45 * exp(-dot(vec2(abs(d.x) - 0.5, d.y + 0.17), vec2(abs(d.x) - 0.5, d.y + 0.17)) * 22.0));",
    "    float lid = 0.052 * (1.0 - pow(abs(e.x) / 0.15, 2.0));",
    "    float open = smoothstep(-w, w, lid - abs(e.y * 1.0 + e.x * 0.05)) * step(abs(e.x), 0.15);",
    "    float iris = length(e - vec2(0.0, 0.006));",
    "    vec3 ball = mix(vec3(0.03, 0.014, 0.008), vec3(0.42, 0.4, 0.38), smoothstep(0.046, 0.058, iris));",
    "    ball = mix(vec3(0.9), ball, smoothstep(0.008, 0.016, length(e - vec2(0.018, 0.026))));",
    "    c = mix(c, ball, open);",
    "    float lash = smoothstep(0.02, 0.006, abs(e.y + e.x * 0.05 - lid)) * step(abs(e.x), 0.16);",
    "    c = mix(c, vec3(0.012), lash * 0.9);",
    "    float brow = d.y - 0.255 + 1.4 * pow(abs(d.x) - 0.36, 2.0);",
    "    c = mix(c, vec3(0.014, 0.01, 0.009), 0.85 * smoothstep(0.034, 0.014, abs(brow)) * smoothstep(0.19, 0.15, abs(abs(d.x) - 0.36)));",
    "    vec2 m = vec2(d.x / 0.215, (d.y + 0.47) / 0.085);",
    "    float lips = smoothstep(1.05, 0.8, m.x * m.x + abs(m.y) + 0.1 * cos(m.x * 6.0));",
    "    c = mix(c, skin * vec3(1.12, 0.62, 0.6), lips * 0.75);",
    "    c = mix(c, skin * 0.28, smoothstep(0.012, 0.004, abs(d.y + 0.47 - 0.02 * m.x * m.x)) * step(abs(m.x), 0.95) * 0.85);",
    "    c = mix(c, skin * 0.45, 0.6 * smoothstep(0.03, 0.014, length(vec2(abs(d.x) - 0.075, (d.y + 0.262) * 1.6))));",
    "  }",
    "  return mix(c, HAIR_COLOR, smoothstep(-0.03, 0.03, d.y - hairline(d)));",
    "}"
  ].join("\n").replace("HAIR_COLOR", HAIR);
  function codedMaterial(colors, options) {
    var m = new THREE.MeshStandardMaterial(Object.assign({ color: 0xffffff, roughness: 0.78, metalness: 0, envMapIntensity: 0.35 }, options || {}));
    m.onBeforeCompile = function (shader) {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float part; attribute vec2 look; attribute vec3 face; varying float vPart; varying vec2 vLook; varying vec3 vFace;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPart = part; vLook = look; vFace = face;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vPart; varying vec2 vLook; varying vec3 vFace;\n" + (colors[2] || ""))
        .replace("#include <color_fragment>", "vec2 look = vLook; " + colors[0])
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + (colors[1] || ""));
    };
    m.customProgramCacheKey = function () { return colors.join("|"); };
    return m;
  }
  function peopleMaterial() {
    return codedMaterial([
      "diffuseColor.rgb = vPart < 0.5 ? vColor : vPart < 1.5 ? " + SKIN + " : vPart < 2.5 ? " + HAIR + " : vPart < 3.5 ? " + PANTS + " : paintFace(vFace, " + SKIN + ");",
      "", FACE_GLSL + "\n" + FACE
    ]);
  }
  var CLOTHES = [0xe8e4dc, 0x1c1d22, 0x2f4668, 0x8c2f2b, 0xc58a2b, 0x2f6048, 0xd9c7a8, 0x5a3b6b, 0x9fb4c4, 0xb5556a, 0x3f3a36, 0x1f7a80, 0xf0d9d0, 0x73401f];
  function outfit(rand) { return CLOTHES[Math.floor(rand() * CLOTHES.length)]; }

  // --- Crowd sheet: the same people photographed from 4 sides and 3 heights -------------
  // Red holds shading for the top, green for skin, blue for everything dark
  function crowdSheet() {
    var cell = lowPower ? 80 : 128;
    var cols = 12;
    var rows = 6;
    var rt = new THREE.WebGLRenderTarget(cell * cols, cell * rows, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    var sheet = new THREE.Scene();
    var mat = new THREE.ShaderMaterial({
      vertexShader: "attribute float part; attribute vec3 face; varying float vP; varying vec3 vN; varying vec3 vF; void main() { vP = part; vF = face; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying float vP; varying vec3 vN; varying vec3 vF; " + FACE_GLSL + " void main() { bool hair = vP > 5.5 && normalize(vF).y > hairline(normalize(vF)); vec3 n = normalize(vN); float l = 0.3 + 0.42 * max(n.y, 0.0) + 0.5 * max(dot(n, normalize(vec3(0.3, 0.35, -0.85))), 0.0) + 0.12 * max(n.z, 0.0); gl_FragColor = vec4(vP < 0.5 ? l : 0.0, (vP > 0.5 && vP < 1.5) || (vP > 3.5 && !hair) ? l : 0.0, (vP > 1.5 && vP < 3.5) || hair ? l : 0.0, 1.0); }"
    });
    var cam = new THREE.OrthographicCamera(-1.1, 1.1, 1.1, -1.1, 0.1, 20);
    var before = renderer.getRenderTarget();
    var clear = renderer.getClearColor(new THREE.Color()).clone();
    var alpha = renderer.getClearAlpha();
    var auto = renderer.autoClear;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.autoClear = false;
    POSES.forEach(function (pose, i) {
      var body = new THREE.Mesh(human(pose, lowPower), mat);
      sheet.add(body);
      for (var az = 0; az < 4; az++) {
        for (var el = 0; el < 3; el++) {
          var pitch = [0.06, 0.62, 1.15][el];
          var a = az * Math.PI / 2;
          cam.position.set(Math.sin(a) * Math.cos(pitch) * 6, 0.95 + Math.sin(pitch) * 6, Math.cos(a) * Math.cos(pitch) * 6);
          cam.lookAt(0, 0.95, 0);
          var col = (i % 3) * 4 + az;
          var row = Math.floor(i / 3) * 3 + el;
          rt.viewport.set(col * cell, row * cell, cell, cell);
          rt.scissor.set(col * cell, row * cell, cell, cell);
          rt.scissorTest = true;
          renderer.setRenderTarget(rt);
          renderer.render(sheet, cam);
        }
      }
      sheet.remove(body);
    });
    renderer.autoClear = auto;
    renderer.setRenderTarget(before);
    renderer.setClearColor(clear, alpha);
    mat.dispose();
    rt.texture.userData.shared = true;
    return rt.texture;
  }

  // --- Chairs. Parts: 0 upholstery (price colour), 1 frame -------------------------------
  function buildChair(style) {
    var L = [];
    function b(code, w, h, d, x, y, z, rx) {
      var g = new THREE.BoxGeometry(w, h, d);
      if (rx) g.rotateX(rx);
      L.push([g.translate(x, y, z), code]);
    }
    function pad(code, w, h, d, x, y, z, rx) {
      // Rounded cushion
      var g = new THREE.SphereGeometry(0.5, 12, 8);
      var p = g.attributes.position;
      for (var i = 0; i < p.count; i++) {
        var v = [p.getX(i) * 2, p.getY(i) * 2, p.getZ(i) * 2].map(function (n) { return Math.sign(n) * Math.pow(Math.abs(n), 0.42) * 0.5; });
        p.setXYZ(i, v[0] * w, v[1] * h, v[2] * d);
      }
      g.computeVertexNormals();
      if (rx) g.rotateX(rx);
      L.push([g.translate(x, y, z), code]);
    }
    function legs(r, splay, top) {
      [-1, 1].forEach(function (sx) {
        [-1, 1].forEach(function (sz) {
          L.push([limb([sx * 0.18, top, sz * 0.17], [sx * (0.18 + splay), 0, sz * (0.17 + splay)], r, r * 0.8, 5), 1]);
        });
      });
    }
    if (style === "arena") {
      pad(0, 0.46, 0.09, 0.42, 0, 0.44, -0.02, -0.06);
      pad(0, 0.46, 0.5, 0.09, 0, 0.72, 0.22, 0.16);
      [-1, 1].forEach(function (s) { b(1, 0.035, 0.44, 0.3, s * 0.25, 0.22, 0.06); b(1, 0.045, 0.035, 0.34, s * 0.25, 0.63, 0.02); });
    } else if (style === "lounge") {
      pad(0, 0.66, 0.22, 0.66, 0, 0.36, -0.03);
      pad(0, 0.7, 0.5, 0.2, 0, 0.62, 0.3, 0.12);
      [-1, 1].forEach(function (s) { pad(0, 0.15, 0.36, 0.66, s * 0.37, 0.42, 0); });
      b(1, 0.74, 0.14, 0.66, 0, 0.16, 0);
      legs(0.02, 0.03, 0.1);
    } else if (style === "wedding") {
      pad(0, 0.42, 0.07, 0.4, 0, 0.47, 0);
      legs(0.016, 0.01, 0.45);
      [-1, 1].forEach(function (s) { L.push([limb([s * 0.19, 0.45, 0.19], [s * 0.18, 0.96, 0.25], 0.015, 0.013, 5), 1]); });
      for (var i = -2; i <= 2; i++) L.push([limb([i * 0.06, 0.56, 0.2], [i * 0.06, 0.92, 0.246], 0.008, 0.008, 4), 1]);
      b(1, 0.4, 0.035, 0.03, 0, 0.95, 0.25);
      b(1, 0.38, 0.025, 0.025, 0, 0.57, 0.205);
    } else if (style === "bistro") {
      pad(0, 0.43, 0.06, 0.42, 0, 0.47, 0);
      legs(0.02, 0.025, 0.46);
      [-1, 1].forEach(function (s) { L.push([limb([s * 0.19, 0.45, 0.18], [s * 0.19, 0.9, 0.26], 0.018, 0.016, 5), 1]); });
      pad(0, 0.42, 0.24, 0.05, 0, 0.78, 0.245, 0.16);
    } else {
      pad(0, 0.45, 0.09, 0.44, 0, 0.47, 0);
      pad(0, 0.43, 0.46, 0.08, 0, 0.78, 0.235, 0.14);
      legs(0.015, 0.02, 0.44);
    }
    return mergeCoded(L);
  }
  var chairs = {};
  function chair(style) { return chairs[style] || (chairs[style] = buildChair(style)); }
  var FRAMES = { arena: "vec3(0.05,0.05,0.06)", lounge: "vec3(0.05,0.03,0.02)", wedding: "vec3(0.55,0.4,0.18)", bistro: "vec3(0.13,0.065,0.03)", banquet: "vec3(0.42,0.3,0.13)", office: "vec3(0.3,0.31,0.33)" };
  function chairMaterial(style) {
    return codedMaterial([
      "diffuseColor.rgb = vPart < 0.5 ? vColor * 0.85 : " + (FRAMES[style] || FRAMES.office) + ";",
      "if (vPart < 0.5) totalEmissiveRadiance += vColor * 0.16;"
    ], { roughness: 0.6 });
  }

  // --- Furniture ----------------------------------------------------------------------
  function placeSetting(p, x, y, z, ry) {
    p.cyl("brass", 0.155, 0.15, 0.008, x, y + 0.004, z, 18);
    p.cyl("china", 0.125, 0.085, 0.018, x, y + 0.016, z, 18);
    p.box("wineDrape", 0.075, 0.02, 0.1, x, y + 0.034, z, ry);
    p.cyl("glass", 0.032, 0.02, 0.1, x + Math.cos(ry) * 0.17, y + 0.1, z - Math.sin(ry) * 0.17, 8);
    p.cyl("glass", 0.006, 0.03, 0.05, x + Math.cos(ry) * 0.17, y + 0.026, z - Math.sin(ry) * 0.17, 6);
  }
  function centrepiece(p, style, y, x, z) {
    if (style === "wedding" || style === "hotel") {
      p.cyl("brass", 0.03, 0.08, 0.42, x, y + 0.21, z, 10);
      p.ball("flowers", 0.2, x, y + 0.5, z, 0.75);
      for (var i = 0; i < 5; i++) p.ball("flowers", 0.1, x + Math.cos(i * 1.257) * 0.17, y + 0.42, z + Math.sin(i * 1.257) * 0.17);
      for (var c = 0; c < 3; c++) {
        p.cyl("china", 0.025, 0.025, 0.09, x + Math.cos(c * 2.1 + 0.5) * 0.32, y + 0.05, z + Math.sin(c * 2.1 + 0.5) * 0.32, 8);
        p.ball("warmLight", 0.018, x + Math.cos(c * 2.1 + 0.5) * 0.32, y + 0.115, z + Math.sin(c * 2.1 + 0.5) * 0.32, 1.7);
      }
    } else if (style === "club" || style === "concert" || style === "festival") {
      p.cyl("chrome", 0.11, 0.085, 0.2, x, y + 0.1, z, 14);
      p.cyl("teal", 0.035, 0.035, 0.24, x + 0.02, y + 0.24, z, 8, 0.2);
      p.cyl("glass", 0.035, 0.028, 0.1, x + 0.24, y + 0.05, z + 0.08, 8);
      p.cyl("glass", 0.035, 0.028, 0.1, x - 0.2, y + 0.05, z + 0.14, 8);
      p.ball("warmLight", 0.03, x - 0.16, y + 0.05, z - 0.14);
    } else {
      p.cyl("china", 0.04, 0.05, 0.13, x, y + 0.065, z, 10);
      p.ball("foliage", 0.075, x, y + 0.18, z);
      p.ball("warmLight", 0.022, x + 0.14, y + 0.04, z);
    }
  }
  function roundTable(p, r, seats, style) {
    if (style === "wedding" || style === "hotel" || style === "concert" || style === "custom") {
      var skirt = new THREE.CylinderGeometry(r, r * 1.05, 0.72, 48, 1, true);
      var a = skirt.attributes.position;
      for (var i = 0; i < a.count; i++) {
        if (a.getY(i) < 0) {
          var t = Math.atan2(a.getZ(i), a.getX(i));
          var k = 1 + Math.sin(t * 16) * 0.035;
          a.setX(i, a.getX(i) * k);
          a.setZ(i, a.getZ(i) * k);
        }
      }
      skirt.computeVertexNormals();
      p.put(skirt, style === "concert" ? "blackDrape" : "linen", 0, 0.38, 0);
      p.cyl(style === "concert" ? "blackGloss" : "linenTop", r, r, 0.025, 0, 0.752, 0, 48);
    } else {
      p.cyl(style === "club" ? "blackGloss" : "walnut", r, r, 0.045, 0, 0.74, 0, 40);
      p.cyl("darkMetal", 0.05, 0.05, 0.7, 0, 0.36, 0, 12);
      p.cyl("darkMetal", r * 0.42, r * 0.46, 0.03, 0, 0.02, 0, 24);
    }
    var n = Math.min(12, seats || 0);
    if (style !== "club" && style !== "concert") {
      for (var s = 0; s < n; s++) {
        var ang = (s / n) * Math.PI * 2 - Math.PI / 2;
        placeSetting(p, Math.cos(ang) * r * 0.74, 0.765, Math.sin(ang) * r * 0.74, -ang);
      }
    }
    centrepiece(p, style, 0.765, 0, 0);
  }
  function boxTable(p, w, d, seats, style) {
    p.box("walnut", w, 0.05, d, 0, 0.74, 0);
    [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) { p.box("darkMetal", 0.05, 0.72, 0.05, sx * (w / 2 - 0.09), 0.36, sz * (d / 2 - 0.09)); }); });
    var per = Math.max(1, Math.min(6, Math.ceil(seats / 2)));
    for (var i = 0; i < per; i++) {
      var x = ((i + 0.5) / per - 0.5) * w;
      placeSetting(p, x, 0.77, -d * 0.3, 0);
      placeSetting(p, x, 0.77, d * 0.3, Math.PI);
    }
    centrepiece(p, style, 0.765, 0, 0);
  }
  function leaves(p, r, x, y, z, rand, squash) {
    var g = new THREE.IcosahedronGeometry(r, 2);
    var a = g.attributes.position;
    var seed = rand() * 9;
    for (var i = 0; i < a.count; i++) {
      var X = a.getX(i) / r, Y = a.getY(i) / r, Z = a.getZ(i) / r;
      var k = 0.86 + 0.2 * Math.sin(X * 7 + seed) * Math.sin(Y * 8 + seed * 2) + 0.17 * Math.sin(Z * 13 + seed * 3 + X * 5);
      a.setXYZ(i, X * r * k, Y * r * k * squash, Z * r * k);
    }
    g.computeVertexNormals();
    p.put(g, "foliage", x, y, z);
  }
  function plant(p, x, z, h) {
    p.cyl("china", 0.2, 0.15, 0.4, x, 0.2, z, 14);
    var rand = seeded(Math.round(x * 90 + z * 31) + 5000);
    for (var i = 0; i < 9; i++) leaves(p, 0.16 + rand() * 0.12, x + (rand() - 0.5) * 0.4, 0.55 + rand() * h, z + (rand() - 0.5) * 0.4, rand, 1.3);
  }
  function tree(p, x, z, h, rand) {
    p.cyl("trunk", h * 0.022, h * 0.04, h * 0.5, x, h * 0.25, z, 7);
    for (var b = 0; b < 3; b++) {
      var ang = rand() * 6.28;
      p.bar("trunk", [x, h * 0.4, z], [x + Math.cos(ang) * h * 0.17, h * 0.66, z + Math.sin(ang) * h * 0.17], h * 0.011);
    }
    for (var i = 0; i < 11; i++) {
      var a = i * 2.4;
      var out = h * 0.2 * Math.sqrt(rand());
      leaves(p, h * (0.09 + rand() * 0.075), x + Math.cos(a) * out, h * (0.5 + (i / 11) * 0.38), z + Math.sin(a) * out, rand, 0.8);
    }
  }

  // Bar with stools on the +Z side and a lit bottle wall behind
  function bar(p, w, d, outdoor) {
    var c = Math.min(0.75, d * 0.34);
    var zc = d / 2 - c / 2 - 0.35;
    p.box("walnut", w, 1.04, c, 0, 0.52, zc);
    for (var i = 0; i < Math.round(w / 0.9); i++) p.box("oak", 0.05, 0.86, 0.03, -w / 2 + 0.45 + i * 0.9, 0.52, zc + c / 2 + 0.015);
    p.box("marble", w + 0.12, 0.05, c + 0.16, 0, 1.065, zc + 0.03);
    p.box("warmLight", w * 0.98, 0.025, 0.02, 0, 1.02, zc + c / 2 + 0.03);
    p.bar("brass", [-w / 2, 0.2, zc + c / 2 + 0.12], [w / 2, 0.2, zc + c / 2 + 0.12], 0.022);
    p.box("walnut", w, 2.5, 0.3, 0, 1.25, -d / 2 + 0.17);
    p.box("bottles", w * 0.94, 1.35, 0.03, 0, 1.65, -d / 2 + 0.34);
    p.box("marble", w, 0.05, 0.5, 0, 0.93, -d / 2 + 0.42);
    var n = Math.max(2, Math.floor(w / 0.85));
    for (var s = 0; s < n; s++) {
      var x = ((s + 0.5) / n - 0.5) * w;
      p.cyl("sofa", 0.18, 0.17, 0.08, x, 0.78, d / 2 + 0.12, 14);
      p.cyl("darkMetal", 0.025, 0.025, 0.74, x, 0.37, d / 2 + 0.12, 8);
      p.cyl("darkMetal", 0.17, 0.19, 0.025, x, 0.015, d / 2 + 0.12, 14);
      if (s % 2) p.cyl("glass", 0.04, 0.03, 0.12, x + 0.1, 1.15, zc + 0.1, 8);
    }
    for (var t = 0; t < 3; t++) p.cyl("brass", 0.02, 0.02, 0.3, -0.16 + t * 0.16, 1.24, zc - 0.1, 8);
    return outdoor ? 3 : 2.6;
  }
  function kitchen(p, w, d) {
    p.box("kitchenTile", w, 2.4, 0.14, 0, 1.2, -d / 2 + 0.08);
    p.box("steel", w, 0.9, 0.62, 0, 0.45, -d / 2 + 0.48);
    p.box("steel", w, 0.95, 0.55, 0, 0.475, d / 2 - 0.3);
    p.box("marble", w + 0.06, 0.05, 0.7, 0, 0.975, d / 2 - 0.3);
    p.box("steel", w * 0.42, 0.5, 0.75, -w * 0.18, 2.05, -d / 2 + 0.5);
    for (var i = 0; i < 4; i++) {
      p.cyl("black", 0.13, 0.13, 0.03, -w * 0.3 + i * 0.36, 0.92, -d / 2 + 0.48, 14);
      if (i % 2) p.cyl("steel", 0.12, 0.11, 0.15, -w * 0.3 + i * 0.36, 1.0, -d / 2 + 0.48, 14);
    }
    p.box("warmLight", w * 0.8, 0.03, 0.05, 0, 1.75, d / 2 - 0.3);
    p.box("steel", w * 0.86, 0.04, 0.4, 0, 1.79, d / 2 - 0.3);
    [-1, 1].forEach(function (s) { p.box("steel", 0.04, 0.85, 0.04, s * w * 0.42, 1.38, d / 2 - 0.3); });
    for (var k = 0; k < 5; k++) p.cyl("china", 0.13, 0.09, 0.02, (k - 2) * w * 0.16, 1.01, d / 2 - 0.3, 14);
    return 2.4;
  }
  function restroom(p, w, d, outdoor) {
    if (outdoor) {
      var n = Math.max(3, Math.floor(w / 1.35));
      for (var i = 0; i < n; i++) {
        var x = ((i + 0.5) / n - 0.5) * w;
        p.box("teal", 1.15, 2.25, 1.2, x, 1.125, 0);
        p.box("grey", 0.82, 1.95, 0.05, x, 1.03, 0.62);
        p.box("white", 1.2, 0.12, 1.25, x, 2.3, 0);
        p.box("greenLight", 0.09, 0.05, 0.02, x + 0.28, 1.15, 0.65);
      }
      return 2.5;
    }
    p.box("white", w, 2.4, 0.1, 0, 1.2, -d / 2);
    p.box("plaster", w, 2.4, 0.1, 0, 1.2, d / 2);
    p.box("plaster", 0.1, 2.4, d, -w / 2, 1.2, 0);
    p.box("plaster", 0.1, 2.4, d, w / 2, 1.2, 0);
    p.box("plaster", 0.1, 2.4, d, 0, 1.2, 0);
    p.box("kitchenTile", w, 0.03, d, 0, 0.03, 0);
    [-1, 1].forEach(function (s) {
      p.box("walnut", 0.85, 2.05, 0.06, s * w * 0.25, 1.03, d / 2 + 0.06);
      p.box("brass", 0.03, 0.2, 0.05, s * w * 0.25 + 0.32, 1, d / 2 + 0.12);
      p.cyl("white", 0.11, 0.11, 0.02, s * w * 0.25, 1.65, d / 2 + 0.1, 16, Math.PI / 2);
      p.box("china", 0.42, 0.42, 0.55, s * w * 0.3, 0.24, -d / 2 + 0.4);
      p.box("china", 0.55, 0.16, 0.4, s * w * 0.12, 0.82, -d / 2 + 0.26);
    });
    return 2.4;
  }
  function doorway(p, w, h, exit) {
    p.box("walnut", w + 0.24, h + 0.12, 0.12, 0, (h + 0.12) / 2, 0.02);
    [-1, 1].forEach(function (s) {
      p.box(exit ? "grey" : "oak", w / 2 - 0.03, h, 0.07, s * w / 4, h / 2, 0.07);
      p.box(exit ? "paintDark" : "nightWindow", w / 2 - 0.42, h * 0.42, 0.02, s * w / 4, h * 0.66, 0.11);
      if (exit) p.box("metal", w / 2 - 0.2, 0.06, 0.06, s * w / 4, 1.02, 0.14);
      else p.bar("brass", [s * 0.09, 0.85, 0.16], [s * 0.09, 1.35, 0.16], 0.018);
    });
    p.box("greenLight", 0.62, 0.2, 0.05, 0, h + 0.32, 0.1);
  }
  function stanchions(p, w, d) {
    [-1, 1].forEach(function (s) {
      var last = null;
      for (var i = 0; i < 3; i++) {
        var z = (i / 2 - 0.5) * d;
        var x = s * w / 2;
        p.cyl("brass", 0.025, 0.025, 0.92, x, 0.46, z, 8);
        p.cyl("brass", 0.13, 0.15, 0.03, x, 0.02, z, 14);
        p.ball("brass", 0.045, x, 0.95, z);
        if (last !== null) {
          p.bar("red", [x, 0.86, last], [x, 0.7, (last + z) / 2], 0.022);
          p.bar("red", [x, 0.7, (last + z) / 2], [x, 0.86, z], 0.022);
        }
        last = z;
      }
    });
  }
  function desk(p, w, d) {
    p.box("white", w, 0.98, 0.1, 0, 0.5, d / 2 - 0.1);
    p.box("teal", w * 0.94, 0.5, 0.02, 0, 0.52, d / 2 - 0.04);
    p.box("oak", w + 0.1, 0.05, Math.min(0.75, d * 0.7), 0, 1.01, d / 2 - 0.36);
    [-1, 1].forEach(function (s) { p.box("white", 0.08, 0.98, 0.6, s * (w / 2 - 0.04), 0.5, d / 2 - 0.36); });
    var n = Math.max(2, Math.round(w / 1.8));
    for (var i = 0; i < n; i++) {
      var x = ((i + 0.5) / n - 0.5) * w;
      p.box("darkMetal", 0.36, 0.02, 0.25, x, 1.045, d / 2 - 0.36);
      p.box("darkMetal", 0.36, 0.24, 0.015, x, 1.16, d / 2 - 0.22, 0, -0.25);
      p.box("screenLight", 0.33, 0.2, 0.004, x, 1.16, d / 2 - 0.232, 0, -0.25);
    }
    [-1, 1].forEach(function (s) {
      p.box("teal", 0.75, 1.9, 0.03, s * (w / 2 + 0.7), 1, 0);
      p.box("white", 0.6, 0.35, 0.035, s * (w / 2 + 0.7), 1.55, 0.002);
      p.box("metal", 0.8, 0.05, 0.25, s * (w / 2 + 0.7), 0.03, 0);
    });
  }
  function soundBooth(p, w, d) {
    p.box("black", w, 0.5, d, 0, 0.25, 0);
    [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) { p.truss([sx * (w / 2 - 0.2), 0, sz * (d / 2 - 0.2)], [sx * (w / 2 - 0.2), 4, sz * (d / 2 - 0.2)], 0.3); }); });
    p.box("black", w + 0.4, 0.16, d + 0.4, 0, 4.1, 0);
    var tw = Math.min(6, w * 0.6);
    p.box("black", tw, 0.75, 0.8, 0, 0.88, -d * 0.2);
    p.box("darkMetal", tw, 0.09, 0.85, 0, 1.3, -d * 0.2, 0, 0.18);
    for (var i = 0; i < 24; i++) p.box(["greenLight", "warmLight", "pinkLight"][i % 3], 0.03, 0.02, 0.03, (i / 23 - 0.5) * tw * 0.92, 1.37 + (i % 2) * 0.02, -d * 0.2 - 0.08 + (i % 4) * 0.07);
    [-0.3, 0.3].forEach(function (x) { p.box("black", 0.62, 0.4, 0.04, x * tw, 1.68, -d * 0.2 - 0.35); p.box("screenLight", 0.56, 0.34, 0.01, x * tw, 1.68, -d * 0.2 - 0.325); });
    return 4.3;
  }
  // Metal crowd barriers around a standing area, open at the back
  function barriers(p, w, d) {
    function run(ax, az, bx, bz) {
      var len = Math.hypot(bx - ax, bz - az);
      var n = Math.max(1, Math.min(14, Math.round(len / 2.4)));
      p.bar("metal", [ax, 1.08, az], [bx, 1.08, bz], 0.024);
      p.bar("metal", [ax, 0.18, az], [bx, 0.18, bz], 0.02);
      for (var i = 0; i <= n * 4; i++) {
        var t = i / (n * 4);
        var x = ax + (bx - ax) * t;
        var z = az + (bz - az) * t;
        p.bar("metal", [x, i % 4 ? 0.18 : 0, z], [x, 1.08, z], i % 4 ? 0.009 : 0.022);
      }
    }
    run(-w / 2, -d / 2, w / 2, -d / 2);
    run(-w / 2, -d / 2, -w / 2, d / 2);
    run(w / 2, -d / 2, w / 2, d / 2);
  }

  return {
    environment: environment, Batch: Batch, pen: pen, limb: limb, material: material, texture: texture, setReflections: setReflections, setDaylight: setDaylight,
    human: human, POSES: POSES, peopleMaterial: peopleMaterial, outfit: outfit, crowdSheet: crowdSheet, SKIN: SKIN, PANTS: PANTS,
    chair: chair, chairMaterial: chairMaterial, roundTable: roundTable, boxTable: boxTable, centrepiece: centrepiece, plant: plant, tree: tree,
    bar: bar, kitchen: kitchen, restroom: restroom, doorway: doorway, stanchions: stanchions, desk: desk, soundBooth: soundBooth, barriers: barriers
  };
}
`;
