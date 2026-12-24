"use strict";

(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const scoreElement = document.getElementById("score");
  const highScoreElement = document.getElementById("high-score");
  const environmentElement = document.getElementById("environment");

  if (!ctx) {
    throw new Error("Santa Run could not initialize a 2D canvas context.");
  }

  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const GROUND_Y = 228;
  const FIXED_STEP = 1 / 120;
  const ENVIRONMENT_SCORE_INTERVAL = 300;
  const ENVIRONMENTS = ["North Pole", "Enchanted Forest", "Christmas Village"];
  const HIGH_SCORE_KEY = "santa-run-high-score";
  const SANTA_X = 88;
  const SANTA_SPRITE_FRAME_WIDTH = 320;
  const SANTA_SPRITE_FRAME_HEIGHT = 360;
  const SANTA_SPRITE_SCALE = 0.175;
  // Measured non-transparent source rectangles; every frame's visible bottom is row 350.
  const SANTA_SPRITE_FRAMES = [
    { x: 33, y: 20, width: 253, height: 330 },
    { x: 24, y: 28, width: 272, height: 322 },
    { x: 24, y: 20, width: 271, height: 330 },
    { x: 28, y: 22, width: 264, height: 328 },
    { x: 26, y: 38, width: 267, height: 312 },
    { x: 38, y: 165, width: 244, height: 185 }
  ];
  const GRAVITY = 1850;
  const JUMP_VELOCITY = -680;
  const MAX_FRAME_TIME = 0.1;
  const santaSpriteSheet = new Image();
  let santaSpriteLoaded = false;

  santaSpriteSheet.addEventListener("load", () => {
    if (santaSpriteSheet.naturalWidth !== SANTA_SPRITE_FRAME_WIDTH * 6 ||
        santaSpriteSheet.naturalHeight !== SANTA_SPRITE_FRAME_HEIGHT) {
      console.warn("Santa Run sprite sheet has unexpected dimensions; using the Canvas Santa.");
      return;
    }
    santaSpriteLoaded = true;
  });
  santaSpriteSheet.addEventListener("error", (error) => {
    console.warn("Santa Run could not load its sprite sheet; using the Canvas Santa.", error);
  });
  santaSpriteSheet.src = "assets/santa-run-spritesheet.png";
  const keys = new Set();
  const snowflakes = Array.from({ length: 42 }, (_, index) => ({
    x: (index * 167 + 31) % WIDTH,
    y: (index * 79 + 13) % HEIGHT,
    radius: 0.8 + (index % 3) * 0.45,
    drift: 8 + (index % 5) * 3,
    fall: 18 + (index % 7) * 4
  }));

  let state = "ready";
  let score = 0;
  let highScore = readHighScore();
  let speed = 310;
  let distanceSinceObstacle = 0;
  let nextObstacleDistance = 400;
  let worldDistance = 0;
  let elapsed = 0;
  let previousTime = 0;
  let accumulator = 0;
  let focused = document.hasFocus();
  let lastEnvironment = 0;
  let debugDraw = false;
  let santaSpriteDestination = null;
  let obstacles = [];

  const santa = {
    y: GROUND_Y - 52,
    velocityY: 0,
    grounded: true,
    ducking: false,
    runTime: 0
  };

  function readHighScore() {
    try {
      const stored = Number(window.localStorage.getItem(HIGH_SCORE_KEY));
      return Number.isFinite(stored) && stored > 0 ? Math.floor(stored) : 0;
    } catch (error) {
      console.warn("Santa Run could not read the saved high score.", error);
      return 0;
    }
  }

  function saveHighScore() {
    try {
      window.localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
    } catch (error) {
      console.warn("Santa Run could not save the high score.", error);
    }
  }

  function updateScoreDisplay() {
    scoreElement.textContent = String(Math.floor(score)).padStart(5, "0");
    highScoreElement.textContent = String(highScore).padStart(5, "0");
    const environmentIndex = Math.floor(score / ENVIRONMENT_SCORE_INTERVAL) % ENVIRONMENTS.length;
    if (environmentIndex !== lastEnvironment) {
      lastEnvironment = environmentIndex;
      environmentElement.textContent = ENVIRONMENTS[environmentIndex];
    }
  }

  function resetGame() {
    state = "running";
    score = 0;
    speed = 310;
    distanceSinceObstacle = 0;
    nextObstacleDistance = 410;
    worldDistance = 0;
    elapsed = 0;
    obstacles = [];
    santa.y = GROUND_Y - 52;
    santa.velocityY = 0;
    santa.grounded = true;
    santa.ducking = false;
    santa.runTime = 0;
    lastEnvironment = 0;
    environmentElement.textContent = ENVIRONMENTS[0];
    updateScoreDisplay();
  }

  function jump() {
    if (state === "ready" || state === "gameover") {
      resetGame();
    }
    if (santa.grounded) {
      santa.velocityY = JUMP_VELOCITY;
      santa.grounded = false;
      santa.ducking = false;
    }
  }

  function startOrJump() {
    if (state === "ready" || state === "gameover") {
      jump();
    } else if (state === "running" && santa.grounded) {
      jump();
    }
  }

  function getSantaHitbox() {
    if (santa.ducking && santa.grounded) {
      return { x: SANTA_X + 7, y: GROUND_Y - 29, width: 39, height: 25 };
    }
    return { x: SANTA_X + 9, y: santa.y + 8, width: 31, height: 40 };
  }

  function spawnObstacle() {
    const canFly = score >= 180;
    const roll = Math.random();
    let obstacle;

    if (canFly && roll < 0.24) {
      const lowFlight = Math.random() < 0.62;
      obstacle = {
        type: "owl",
        x: WIDTH + 24,
        y: lowFlight ? GROUND_Y - 58 : GROUND_Y - 91,
        width: 42,
        height: 29
      };
    } else {
      const types = ["pine", "candy", "gift", "snowman"];
      const type = types[Math.floor(Math.random() * types.length)];
      const sizes = {
        pine: [36, 54],
        candy: [30, 48],
        gift: [38, 37],
        snowman: [39, 49]
      };
      const [width, height] = sizes[type];
      obstacle = { type, x: WIDTH + 24, y: GROUND_Y - height, width, height };
    }
    obstacles.push(obstacle);

    const minimumGap = obstacle.type === "owl" ? 420 : 360;
    const speedAdjustedGap = Math.max(0, (speed - 310) * 0.35);
    nextObstacleDistance = minimumGap + Math.random() * 175 + speedAdjustedGap;
    distanceSinceObstacle = 0;
  }

  function update(dt) {
    elapsed += dt;
    for (const flake of snowflakes) {
      flake.y += flake.fall * dt;
      flake.x += Math.sin(elapsed + flake.y * 0.03) * flake.drift * dt;
      if (flake.y > HEIGHT) {
        flake.y = -4;
        flake.x = Math.random() * WIDTH;
      }
      if (flake.x < 0) flake.x += WIDTH;
      if (flake.x > WIDTH) flake.x -= WIDTH;
    }

    if (state !== "running") return;

    santa.ducking = keys.has("ArrowDown") && santa.grounded;
    santa.runTime += dt * (speed / 105);
    if (!santa.grounded) {
      santa.velocityY += GRAVITY * dt;
      santa.y += santa.velocityY * dt;
      if (santa.y >= GROUND_Y - 52) {
        santa.y = GROUND_Y - 52;
        santa.velocityY = 0;
        santa.grounded = true;
      }
    }

    speed = Math.min(540, 310 + Math.floor(score / 80) * 10);
    worldDistance += speed * dt;
    score += speed * dt / 6.2;
    distanceSinceObstacle += speed * dt;
    if (distanceSinceObstacle >= nextObstacleDistance) spawnObstacle();

    for (const obstacle of obstacles) {
      obstacle.x -= speed * dt;
    }
    obstacles = obstacles.filter((obstacle) => obstacle.x + obstacle.width > -10);

    const santaBox = getSantaHitbox();
    for (const obstacle of obstacles) {
      const padding = obstacle.type === "owl" ? 5 : 6;
      const obstacleBox = {
        x: obstacle.x + padding,
        y: obstacle.y + padding,
        width: obstacle.width - padding * 2,
        height: obstacle.height - padding * 2
      };
      if (intersects(santaBox, obstacleBox)) {
        endGame();
        break;
      }
    }
    updateScoreDisplay();
  }

  function intersects(a, b) {
    return a.x < b.x + b.width &&
      a.x + a.width > b.x &&
      a.y < b.y + b.height &&
      a.y + a.height > b.y;
  }

  function endGame() {
    state = "gameover";
    santa.ducking = false;
    const finalScore = Math.floor(score);
    if (finalScore > highScore) {
      highScore = finalScore;
      saveHighScore();
      updateScoreDisplay();
    }
  }

  function environmentIndex() {
    return Math.floor(score / ENVIRONMENT_SCORE_INTERVAL) % ENVIRONMENTS.length;
  }

  function drawBackground() {
    const environment = environmentIndex();
    const palettes = [
      ["#a9dff0", "#e7f5f7"],
      ["#25365d", "#6c6591"],
      ["#324e70", "#a9b9ce"]
    ];
    const gradient = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    gradient.addColorStop(0, palettes[environment][0]);
    gradient.addColorStop(1, palettes[environment][1]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    if (environment === 0) drawNorthPole();
    if (environment === 1) drawEnchantedForest();
    if (environment === 2) drawVillage();
    drawSnow();
  }

  function drawNorthPole() {
    ctx.fillStyle = "rgba(255,255,255,.62)";
    ctx.beginPath();
    ctx.arc(565, 56, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.1)";
    ctx.beginPath();
    ctx.arc(565, 56, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(119,168,190,.34)";
    ctx.beginPath();
    ctx.moveTo(0, 181);
    ctx.lineTo(76, 115);
    ctx.lineTo(143, 166);
    ctx.lineTo(253, 76);
    ctx.lineTo(341, 170);
    ctx.lineTo(432, 105);
    ctx.lineTo(548, 177);
    ctx.lineTo(637, 113);
    ctx.lineTo(700, 153);
    ctx.lineTo(700, 228);
    ctx.lineTo(0, 228);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(244,251,255,.85)";
    ctx.beginPath();
    ctx.moveTo(51, 137);
    ctx.lineTo(76, 115);
    ctx.lineTo(99, 132);
    ctx.lineTo(78, 126);
    ctx.lineTo(69, 135);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(218, 104);
    ctx.lineTo(253, 76);
    ctx.lineTo(286, 111);
    ctx.lineTo(258, 97);
    ctx.lineTo(245, 109);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(403, 126);
    ctx.lineTo(432, 105);
    ctx.lineTo(463, 124);
    ctx.lineTo(434, 118);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(613, 132);
    ctx.lineTo(637, 113);
    ctx.lineTo(662, 130);
    ctx.lineTo(638, 124);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(229,244,249,.42)";
    ctx.beginPath();
    ctx.moveTo(0, 202);
    ctx.lineTo(99, 157);
    ctx.lineTo(174, 196);
    ctx.lineTo(283, 139);
    ctx.lineTo(384, 202);
    ctx.lineTo(490, 153);
    ctx.lineTo(585, 199);
    ctx.lineTo(700, 152);
    ctx.lineTo(700, 228);
    ctx.lineTo(0, 228);
    ctx.closePath();
    ctx.fill();

    drawPineSilhouette(16, 215, 0.54, "#83aeb9");
    drawPineSilhouette(71, 216, 0.42, "#98bdc5");
    drawPineSilhouette(468, 169, 0.82, "#7caeb8");
    drawPineSilhouette(628, 164, 1.08, "#7caeb8");
    drawPineSilhouette(431, 216, 0.5, "#91b8c0");
    drawDecoratedTree(559, 215, 0.44);
  }

  function drawEnchantedForest() {
    ctx.globalAlpha = 0.7;
    for (let i = 0; i < 36; i += 1) {
      const x = (i * 97 + 23) % WIDTH;
      const y = 18 + ((i * 43) % 115);
      ctx.fillStyle = i % 4 === 0 ? "#fff2bc" : "#e2e8ff";
      ctx.fillRect(x, y, i % 3 === 0 ? 2 : 1, i % 3 === 0 ? 2 : 1);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(74, 226, 190, .22)";
    ctx.beginPath();
    ctx.moveTo(130, 0);
    ctx.bezierCurveTo(180, 51, 238, 35, 285, 0);
    ctx.bezierCurveTo(328, 51, 379, 56, 430, 0);
    ctx.lineTo(454, 0);
    ctx.bezierCurveTo(395, 91, 321, 78, 280, 34);
    ctx.bezierCurveTo(217, 83, 171, 75, 130, 0);
    ctx.fill();

    ctx.fillStyle = "rgba(150, 121, 218, .12)";
    ctx.beginPath();
    ctx.moveTo(62, 0);
    ctx.bezierCurveTo(130, 72, 196, 67, 254, 0);
    ctx.bezierCurveTo(307, 67, 371, 77, 438, 0);
    ctx.lineTo(458, 0);
    ctx.bezierCurveTo(382, 103, 302, 81, 252, 37);
    ctx.bezierCurveTo(183, 96, 116, 72, 62, 0);
    ctx.fill();

    ctx.fillStyle = "rgba(35, 50, 82, .28)";
    ctx.beginPath();
    ctx.moveTo(0, 188);
    ctx.lineTo(91, 145);
    ctx.lineTo(183, 187);
    ctx.lineTo(282, 139);
    ctx.lineTo(389, 190);
    ctx.lineTo(511, 151);
    ctx.lineTo(623, 190);
    ctx.lineTo(700, 158);
    ctx.lineTo(700, 228);
    ctx.lineTo(0, 228);
    ctx.closePath();
    ctx.fill();

    for (let i = 0; i < 10; i += 1) {
      const x = i * 88 - ((worldDistance * 0.035) % 88);
      drawPineSilhouette(x, 205, 0.48 + (i % 3) * 0.06, "#344563");
    }
    for (let i = 0; i < 8; i += 1) {
      const x = i * 102 - ((worldDistance * 0.08) % 102);
      drawPineSilhouette(x, 202, 0.72 + (i % 3) * 0.12, i % 2 ? "#253c56" : "#304964");
    }
  }

  function drawVillage() {
    const distantOffset = (worldDistance * 0.06) % 210;
    const distantHouse = {
      wall: "#62758a",
      roof: "#8797a8",
      trim: "#e5eef0",
      door: "#45556a"
    };
    drawHouse(18 - distantOffset, 153, 0.46, distantHouse);
    drawHouse(228 - distantOffset, 159, 0.42, distantHouse);
    drawHouse(438 - distantOffset, 150, 0.48, distantHouse);
    drawHouse(648 - distantOffset, 157, 0.43, distantHouse);

    drawHouse(30 - (worldDistance * 0.12 % 180), 151, 0.82);
    drawHouse(290 - (worldDistance * 0.12 % 180), 162, 0.72);
    drawHouse(535 - (worldDistance * 0.12 % 180), 145, 0.9);
    for (let i = 0; i < 3; i += 1) {
      const x = 170 + i * 235 - (worldDistance * 0.38 % 700);
      drawDecoratedTree(x, 203, 0.72 + (i % 2) * 0.12);
    }
    for (let i = 0; i < 3; i += 1) {
      const x = 245 + i * 250 - (worldDistance * 0.28 % 750);
      ctx.fillStyle = "#263449";
      ctx.fillRect(x, 119, 5, 90);
      ctx.fillStyle = "#f4c96b";
      ctx.beginPath();
      ctx.arc(x + 2, 118, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(244,201,107,.18)";
      ctx.beginPath();
      ctx.arc(x + 2, 119, 17, 0, Math.PI * 2);
      ctx.fill();
    }

    const lightOffset = (worldDistance * 0.12) % 48;
    ctx.strokeStyle = "rgba(46, 48, 65, .56)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -lightOffset; x <= WIDTH + 48; x += 8) {
      const y = 116 + Math.sin((x + lightOffset) / 700 * Math.PI * 2) * 7;
      if (x === -lightOffset) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let i = -1; i < 17; i += 1) {
      const x = i * 48 - lightOffset;
      const y = 116 + Math.sin((x + lightOffset) / 700 * Math.PI * 2) * 7;
      ctx.fillStyle = i % 3 === 0 ? "#f5ca67" : i % 3 === 1 ? "#e77b78" : "#82d6cc";
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawHouse(x, y, scale, palette) {
    const wallColor = palette && palette.wall ? palette.wall : "#8b6878";
    const roofColor = palette && palette.roof ? palette.roof : "#ac7473";
    const trimColor = palette && palette.trim ? palette.trim : "#f2e8e4";
    const doorColor = palette && palette.door ? palette.door : "#573e50";
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = wallColor;
    ctx.fillRect(0, 25, 112, 63);
    ctx.fillStyle = "#6b4c56";
    ctx.fillRect(79, 2, 12, 24);
    ctx.fillStyle = trimColor;
    ctx.fillRect(77, 0, 16, 4);
    ctx.fillStyle = trimColor;
    ctx.beginPath();
    ctx.moveTo(-9, 28);
    ctx.lineTo(55, -10);
    ctx.lineTo(121, 28);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = roofColor;
    ctx.beginPath();
    ctx.moveTo(1, 25);
    ctx.lineTo(55, -7);
    ctx.lineTo(109, 25);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(248,252,255,.95)";
    ctx.beginPath();
    ctx.moveTo(-5, 24);
    ctx.lineTo(55, -8);
    ctx.lineTo(115, 24);
    ctx.lineTo(104, 24);
    ctx.lineTo(55, -1);
    ctx.lineTo(5, 25);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(255,204,115,.14)";
    ctx.fillRect(10, 39, 27, 28);
    ctx.fillRect(72, 39, 27, 28);
    ctx.fillStyle = "#ffd57d";
    ctx.fillRect(14, 43, 19, 20);
    ctx.fillRect(76, 43, 19, 20);
    ctx.strokeStyle = "#f4e3ba";
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 41, 23, 24);
    ctx.strokeRect(74, 41, 23, 24);
    ctx.beginPath();
    ctx.moveTo(23.5, 42);
    ctx.lineTo(23.5, 64);
    ctx.moveTo(13, 53);
    ctx.lineTo(34, 53);
    ctx.moveTo(85.5, 42);
    ctx.lineTo(85.5, 64);
    ctx.moveTo(75, 53);
    ctx.lineTo(96, 53);
    ctx.stroke();
    ctx.fillStyle = doorColor;
    ctx.fillRect(47, 52, 19, 36);
    ctx.fillStyle = "#e7bb67";
    ctx.beginPath();
    ctx.arc(61, 70, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d94852";
    ctx.beginPath();
    ctx.arc(57, 34, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#397965";
    ctx.beginPath();
    ctx.arc(55, 33, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPineSilhouette(x, baseY, scale, color) {
    ctx.save();
    ctx.translate(x, baseY);
    ctx.scale(scale, scale);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -72);
    ctx.lineTo(-29, -32);
    ctx.lineTo(-17, -34);
    ctx.lineTo(-39, -5);
    ctx.lineTo(-22, -9);
    ctx.lineTo(-46, 22);
    ctx.lineTo(46, 22);
    ctx.lineTo(22, -9);
    ctx.lineTo(39, -5);
    ctx.lineTo(17, -34);
    ctx.lineTo(29, -32);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#684a36";
    ctx.fillRect(-4, 15, 8, 15);
    ctx.strokeStyle = "rgba(240,249,253,.92)";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-26, -31);
    ctx.lineTo(-18, -33);
    ctx.moveTo(26, -31);
    ctx.lineTo(18, -33);
    ctx.moveTo(-34, -4);
    ctx.lineTo(-22, -8);
    ctx.moveTo(34, -4);
    ctx.lineTo(22, -8);
    ctx.moveTo(-40, 20);
    ctx.lineTo(-20, 15);
    ctx.moveTo(40, 20);
    ctx.lineTo(20, 15);
    ctx.stroke();
    ctx.restore();
  }

  function drawDecoratedTree(x, baseY, scale) {
    drawPineSilhouette(x, baseY, scale, "#276b69");
    ctx.save();
    ctx.translate(x, baseY);
    ctx.scale(scale, scale);
    for (let i = 0; i < 5; i += 1) {
      ctx.fillStyle = i % 2 ? "#e45858" : "#f4c96b";
      ctx.beginPath();
      ctx.arc((i % 2 ? -1 : 1) * (8 + i * 3), -13 - i * 10, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#f6d878";
    ctx.beginPath();
    ctx.moveTo(0, -79);
    ctx.lineTo(2, -74);
    ctx.lineTo(7, -74);
    ctx.lineTo(3, -71);
    ctx.lineTo(5, -66);
    ctx.lineTo(0, -69);
    ctx.lineTo(-5, -66);
    ctx.lineTo(-3, -71);
    ctx.lineTo(-7, -74);
    ctx.lineTo(-2, -74);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawSnow() {
    ctx.fillStyle = "rgba(255,255,255,.86)";
    ctx.fillRect(0, GROUND_Y, WIDTH, HEIGHT - GROUND_Y);
    ctx.fillStyle = "rgba(123,177,198,.34)";
    ctx.fillRect(0, GROUND_Y, WIDTH, 3);
    const offset = worldDistance % 46;
    ctx.fillStyle = "rgba(107,157,179,.38)";
    for (let i = -1; i < 17; i += 1) {
      const x = i * 46 - offset;
      ctx.fillRect(x, GROUND_Y + 18 + (i % 3) * 8, 15, 2);
      ctx.fillRect(x + 23, GROUND_Y + 35 + (i % 2) * 7, 8, 2);
    }
    ctx.fillStyle = "#fff";
    for (const flake of snowflakes) {
      ctx.globalAlpha = 0.45 + flake.radius * 0.15;
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawSanta() {
    if (santaSpriteLoaded) {
      drawSantaSprite();
      return;
    }

    const ducking = santa.ducking && santa.grounded;
    const runningFrame = Math.floor(santa.runTime * 7) % 2;
    const baseY = ducking ? GROUND_Y - 4 : santa.y + 52;
    const scaleX = ducking ? 1.2 : 1;
    ctx.save();
    ctx.translate(SANTA_X, baseY);
    ctx.scale(scaleX, ducking ? 0.78 : 1);

    if (ducking) {
      drawRect(1, -24, 16, 15, "#9a583b");
      drawRect(4, -26, 13, 5, "#c07a4d");
      drawRect(15, -33, 25, 21, "#b82235");
      drawRect(14, -33, 27, 5, "#f7f1df");
      drawRect(34, -45, 16, 17, "#f0c49d");
      drawBeard(34, -31);
      drawHat(38, -48, true);
      drawRect(5, -12, 19, 5, "#202735");
      drawRect(4, -7, 17, 5, "#1a202b");
      drawRect(28, -12, 17, 5, "#202735");
      drawRect(28, -7, 17, 5, "#1a202b");
    } else {
      drawRect(3, -39, 16, 18, "#9a583b");
      drawRect(2, -42, 17, 6, "#c07a4d");
      drawRect(17, -36, 25, 26, "#bb2638");
      drawRect(15, -18, 30, 7, "#202735");
      drawRect(26, -18, 7, 7, "#f4c96b");
      drawRect(14, -35, 7, 20, "#f0c49d");
      drawRect(38, -35, 7, 20, "#f0c49d");
      drawRect(17, -11, 10, 8, "#202735");
      drawRect(31, -11, 10, 8, "#202735");
      if (santa.grounded && runningFrame === 0) {
        drawRect(16, -5, 9, 7, "#202735");
        drawRect(35, -5, 9, 7, "#202735");
        drawRect(13, 1, 14, 4, "#141922");
        drawRect(32, 1, 14, 4, "#141922");
      } else {
        drawRect(12, -6, 12, 8, "#202735");
        drawRect(35, -6, 12, 8, "#202735");
        drawRect(10, 1, 15, 4, "#141922");
        drawRect(34, 1, 15, 4, "#141922");
      }
      drawRect(25, -31, 4, 4, "#fff8e9");
      drawRect(33, -31, 4, 4, "#fff8e9");
      drawRect(29, -21, 5, 4, "#f4c96b");
      drawBeard(23, -29);
      drawHat(23, -47, false);
    }
    ctx.restore();
  }

  function drawSantaSprite() {
    let frameIndex;
    if (!santa.grounded) {
      frameIndex = 4;
    } else if (santa.ducking) {
      frameIndex = 5;
    } else {
      frameIndex = Math.floor(santa.runTime * 2.2) % 4;
    }

    const frame = SANTA_SPRITE_FRAMES[frameIndex];
    const sourceX = frameIndex * SANTA_SPRITE_FRAME_WIDTH + frame.x;
    const sourceBottom = frame.y + frame.height;
    const destinationBaseY = santa.y + 52;
    const destinationX = SANTA_X - 6 + frame.x * SANTA_SPRITE_SCALE;
    const destinationY = destinationBaseY - sourceBottom * SANTA_SPRITE_SCALE;
    santaSpriteDestination = {
      x: destinationX,
      y: destinationY + frame.y * SANTA_SPRITE_SCALE,
      width: frame.width * SANTA_SPRITE_SCALE,
      height: frame.height * SANTA_SPRITE_SCALE
    };
    ctx.drawImage(
      santaSpriteSheet,
      sourceX,
      frame.y,
      frame.width,
      frame.height,
      santaSpriteDestination.x,
      santaSpriteDestination.y,
      santaSpriteDestination.width,
      santaSpriteDestination.height
    );
  }

  function drawBeard(x, y) {
    ctx.fillStyle = "#fff9e9";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 7, y - 4);
    ctx.lineTo(x + 16, y);
    ctx.lineTo(x + 22, y + 8);
    ctx.lineTo(x + 20, y + 18);
    ctx.lineTo(x + 16, y + 14);
    ctx.lineTo(x + 12, y + 20);
    ctx.lineTo(x + 8, y + 14);
    ctx.lineTo(x + 3, y + 17);
    ctx.closePath();
    ctx.fill();
    drawRect(x + 5, y + 4, 14, 5, "#f0eadb");
  }

  function drawHat(x, y, tilted) {
    ctx.fillStyle = "#c62237";
    ctx.beginPath();
    ctx.moveTo(x, y + 11);
    ctx.lineTo(x + 6, y - 7);
    ctx.lineTo(x + (tilted ? 25 : 23), y + 8);
    ctx.closePath();
    ctx.fill();
    drawRect(x - 1, y + 8, 25, 6, "#fff8e9");
    ctx.fillStyle = "#fff8e9";
    ctx.beginPath();
    ctx.arc(x + (tilted ? 24 : 22), y + 7, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawObstacles() {
    for (const obstacle of obstacles) {
      if (obstacle.type === "pine") drawObstaclePine(obstacle);
      if (obstacle.type === "candy") drawCandyCane(obstacle);
      if (obstacle.type === "gift") drawGift(obstacle);
      if (obstacle.type === "snowman") drawSnowman(obstacle);
      if (obstacle.type === "owl") drawOwl(obstacle);
    }
  }

  function drawObstaclePine(o) {
    ctx.save();
    ctx.fillStyle = "#163f39";
    ctx.beginPath();
    ctx.moveTo(o.x + 18, o.y + 1);
    ctx.lineTo(o.x + 7, o.y + 21);
    ctx.lineTo(o.x + 12, o.y + 20);
    ctx.lineTo(o.x + 1, o.y + 37);
    ctx.lineTo(o.x + 7, o.y + 36);
    ctx.lineTo(o.x + 1, o.y + o.height - 1);
    ctx.lineTo(o.x + o.width, o.y + o.height);
    ctx.lineTo(o.x + 29, o.y + 36);
    ctx.lineTo(o.x + 35, o.y + 37);
    ctx.lineTo(o.x + 24, o.y + 20);
    ctx.lineTo(o.x + 29, o.y + 21);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#286f50";
    ctx.beginPath();
    ctx.moveTo(o.x + 18, o.y + 5);
    ctx.lineTo(o.x + 10, o.y + 21);
    ctx.lineTo(o.x + 16, o.y + 19);
    ctx.lineTo(o.x + 5, o.y + 37);
    ctx.lineTo(o.x + 16, o.y + 32);
    ctx.lineTo(o.x + 12, o.y + 51);
    ctx.lineTo(o.x + 25, o.y + 51);
    ctx.lineTo(o.x + 20, o.y + 32);
    ctx.lineTo(o.x + 31, o.y + 37);
    ctx.lineTo(o.x + 20, o.y + 19);
    ctx.lineTo(o.x + 26, o.y + 21);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#684a36";
    ctx.fillRect(o.x + 15, o.y + 47, 6, 6);
    ctx.strokeStyle = "#f4fbff";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(o.x + 8, o.y + 21);
    ctx.lineTo(o.x + 15, o.y + 19);
    ctx.moveTo(o.x + 3, o.y + 37);
    ctx.lineTo(o.x + 14, o.y + 32);
    ctx.moveTo(o.x + 23, o.y + 32);
    ctx.lineTo(o.x + 33, o.y + 37);
    ctx.moveTo(o.x + 4, o.y + 51);
    ctx.lineTo(o.x + 31, o.y + 51);
    ctx.stroke();

    ctx.fillStyle = "#ed5d59";
    ctx.beginPath();
    ctx.arc(o.x + 12, o.y + 28, 1.5, 0, Math.PI * 2);
    ctx.arc(o.x + 25, o.y + 43, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f4cf67";
    ctx.beginPath();
    ctx.arc(o.x + 24, o.y + 26, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawCandyCane(o) {
    function canePath() {
      ctx.beginPath();
      ctx.moveTo(o.x + 6, o.y + o.height - 2);
      ctx.lineTo(o.x + 6, o.y + 15);
      ctx.quadraticCurveTo(o.x + 6, o.y + 5, o.x + 15, o.y + 5);
      ctx.lineTo(o.x + 22, o.y + 5);
      ctx.lineTo(o.x + 22, o.y + 13);
      ctx.lineTo(o.x + 15, o.y + 13);
      ctx.quadraticCurveTo(o.x + 14, o.y + 13, o.x + 14, o.y + 15);
      ctx.lineTo(o.x + 14, o.y + o.height - 2);
      ctx.closePath();
    }

    ctx.save();
    ctx.fillStyle = "#fff5e3";
    canePath();
    ctx.fill();

    ctx.save();
    canePath();
    ctx.clip();
    ctx.strokeStyle = "#c8323e";
    ctx.lineWidth = 5;
    ctx.lineCap = "butt";
    ctx.beginPath();
    for (let y = o.y + 10; y < o.y + o.height + 8; y += 9) {
      ctx.moveTo(o.x + 2, y + 5);
      ctx.lineTo(o.x + 28, y - 11);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,.62)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(o.x + 8, o.y + 18);
    ctx.lineTo(o.x + 8, o.y + o.height - 5);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = "#b98278";
    ctx.lineWidth = 1.25;
    ctx.lineJoin = "round";
    canePath();
    ctx.stroke();
    ctx.restore();
  }

  function drawGift(o) {
    ctx.save();
    ctx.fillStyle = "rgba(36,48,61,.2)";
    ctx.fillRect(o.x + 5, o.y + o.height - 3, o.width - 8, 3);

    ctx.fillStyle = "#a62039";
    ctx.fillRect(o.x + 3, o.y + 11, o.width - 6, o.height - 13);
    ctx.fillStyle = "#cc3546";
    ctx.fillRect(o.x + 5, o.y + 12, o.width - 15, o.height - 16);
    ctx.fillStyle = "#8c1f37";
    ctx.beginPath();
    ctx.moveTo(o.x + 27, o.y + 12);
    ctx.lineTo(o.x + o.width - 3, o.y + 12);
    ctx.lineTo(o.x + o.width - 3, o.y + o.height - 2);
    ctx.lineTo(o.x + 27, o.y + o.height - 2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#e8b94f";
    ctx.fillRect(o.x + 16, o.y + 10, 6, o.height - 12);
    ctx.fillRect(o.x + 2, o.y + 7, o.width - 4, 7);
    ctx.fillStyle = "#ffda79";
    ctx.fillRect(o.x + 18, o.y + 11, 2, o.height - 14);
    ctx.fillRect(o.x + 3, o.y + 8, o.width - 6, 2);
    ctx.strokeStyle = "#783042";
    ctx.lineWidth = 1;
    ctx.strokeRect(o.x + 3.5, o.y + 11.5, o.width - 7, o.height - 14);

    ctx.fillStyle = "#f4cc62";
    ctx.beginPath();
    ctx.ellipse(o.x + 14, o.y + 5, 6, 3, -.45, 0, Math.PI * 2);
    ctx.ellipse(o.x + 24, o.y + 5, 6, 3, .45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#b47d32";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(o.x + 14, o.y + 5, 6, 3, -.45, 0, Math.PI * 2);
    ctx.ellipse(o.x + 24, o.y + 5, 6, 3, .45, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#fff1bd";
    ctx.beginPath();
    ctx.arc(o.x + 19, o.y + 5, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawSnowman(o) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = "#74523d";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(o.x + 7, o.y + 29);
    ctx.lineTo(o.x + 3, o.y + 26);
    ctx.moveTo(o.x + 32, o.y + 29);
    ctx.lineTo(o.x + 36, o.y + 26);
    ctx.stroke();

    ctx.fillStyle = "#d0e0e8";
    ctx.beginPath();
    ctx.arc(o.x + 20, o.y + 33, 15, 0, Math.PI * 2);
    ctx.arc(o.x + 20, o.y + 14, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fbfdff";
    ctx.beginPath();
    ctx.arc(o.x + 19, o.y + 31, 15, 0, Math.PI * 2);
    ctx.arc(o.x + 19, o.y + 13, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#a9c5d0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(o.x + 19, o.y + 31, 15, 0, Math.PI * 2);
    ctx.arc(o.x + 19, o.y + 13, 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#b52d42";
    ctx.fillRect(o.x + 8, o.y + 20, 23, 5);
    ctx.beginPath();
    ctx.moveTo(o.x + 25, o.y + 23);
    ctx.lineTo(o.x + 31, o.y + 23);
    ctx.lineTo(o.x + 29, o.y + 32);
    ctx.lineTo(o.x + 24, o.y + 29);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f1c96a";
    ctx.fillRect(o.x + 9, o.y + 22, 21, 1);
    ctx.fillRect(o.x + 26, o.y + 25, 2, 3);

    ctx.fillStyle = "#263549";
    ctx.fillRect(o.x + 8, o.y + 4, 22, 4);
    ctx.fillRect(o.x + 12, o.y + 1, 14, 8);
    ctx.fillStyle = "#ba3345";
    ctx.fillRect(o.x + 12, o.y + 6, 14, 2);
    ctx.fillStyle = "#e8f4f8";
    ctx.fillRect(o.x + 14, o.y + 2, 3, 2);

    ctx.fillStyle = "#27374a";
    ctx.beginPath();
    ctx.arc(o.x + 16, o.y + 11, 1.4, 0, Math.PI * 2);
    ctx.arc(o.x + 23, o.y + 11, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f0a172";
    ctx.beginPath();
    ctx.arc(o.x + 12, o.y + 15, 2, 0, Math.PI * 2);
    ctx.arc(o.x + 27, o.y + 15, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#eb9a43";
    ctx.beginPath();
    ctx.moveTo(o.x + 19, o.y + 13);
    ctx.lineTo(o.x + 29, o.y + 15);
    ctx.lineTo(o.x + 19, o.y + 17);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#43566c";
    ctx.beginPath();
    ctx.arc(o.x + 19, o.y + 29, 1.5, 0, Math.PI * 2);
    ctx.arc(o.x + 19, o.y + 37, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.75)";
    ctx.beginPath();
    ctx.arc(o.x + 14, o.y + 28, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawOwl(o) {
    ctx.save();
    ctx.fillStyle = "#574e56";
    ctx.beginPath();
    ctx.ellipse(o.x + 21, o.y + 17, 17, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#b5d3dd";
    ctx.beginPath();
    ctx.ellipse(o.x + 21, o.y + 16, 16, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#e8f4f6";
    ctx.beginPath();
    ctx.moveTo(o.x + 10, o.y + 10);
    ctx.lineTo(o.x + 7, o.y + 4);
    ctx.lineTo(o.x + 16, o.y + 8);
    ctx.closePath();
    ctx.moveTo(o.x + 26, o.y + 8);
    ctx.lineTo(o.x + 35, o.y + 4);
    ctx.lineTo(o.x + 32, o.y + 11);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#fffaf0";
    ctx.beginPath();
    ctx.ellipse(o.x + 21, o.y + 20, 10, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d0e3e8";
    ctx.beginPath();
    ctx.ellipse(o.x + 12, o.y + 19, 5, 7, -.45, 0, Math.PI * 2);
    ctx.ellipse(o.x + 30, o.y + 19, 5, 7, .45, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(o.x + 16, o.y + 14, 4, 0, Math.PI * 2);
    ctx.arc(o.x + 26, o.y + 14, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#332b36";
    ctx.beginPath();
    ctx.arc(o.x + 17, o.y + 14, 1.8, 0, Math.PI * 2);
    ctx.arc(o.x + 27, o.y + 14, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f0a647";
    ctx.beginPath();
    ctx.moveTo(o.x + 19, o.y + 17);
    ctx.lineTo(o.x + 23, o.y + 17);
    ctx.lineTo(o.x + 21, o.y + 21);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#b83b4b";
    ctx.fillRect(o.x + 11, o.y + 24, 20, 3);
    ctx.fillStyle = "#f4d276";
    ctx.fillRect(o.x + 14, o.y + 24, 3, 2);
    ctx.fillRect(o.x + 25, o.y + 24, 3, 2);
    ctx.fillStyle = "#d98b49";
    ctx.fillRect(o.x + 17, o.y + 27, 3, 2);
    ctx.fillRect(o.x + 23, o.y + 27, 3, 2);
    ctx.restore();
  }

  function drawRect(x, y, width, height, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  }

  function drawOverlay() {
    if (state === "running") return;
    ctx.save();
    ctx.fillStyle = "rgba(8, 20, 37, .46)";
    ctx.fillRect(0, 0, WIDTH, GROUND_Y);

    const panel = { x: 90, y: 45, width: 520, height: 138 };
    ctx.fillStyle = "rgba(10, 25, 44, .91)";
    ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
    ctx.strokeStyle = "rgba(216, 235, 243, .3)";
    ctx.lineWidth = 1;
    ctx.strokeRect(panel.x + .5, panel.y + .5, panel.width - 1, panel.height - 1);
    ctx.fillStyle = "#f4c96b";
    ctx.fillRect(WIDTH / 2 - 20, panel.y + 13, 40, 2);

    ctx.textAlign = "center";
    if (state === "ready") {
      ctx.fillStyle = "#fffaf0";
      ctx.font = "700 28px Segoe UI, sans-serif";
      ctx.fillText("Ready, Santa?", WIDTH / 2, 91);
      ctx.fillStyle = "#f5f2e9";
      ctx.font = "600 14px Segoe UI, sans-serif";
      ctx.fillText("Space / ↑ or click to start", WIDTH / 2, 120);
      ctx.fillStyle = "#b8cbd9";
      ctx.font = "12px Segoe UI, sans-serif";
      ctx.fillText("Hold ↓ to duck under low owls", WIDTH / 2, 147);
    } else {
      ctx.fillStyle = "#f4c96b";
      ctx.font = "700 10px Segoe UI, sans-serif";
      ctx.fillText("RUN COMPLETE", WIDTH / 2, 75);
      ctx.fillStyle = "#fffaf0";
      ctx.font = "700 23px Segoe UI, sans-serif";
      ctx.fillText("Oh, snow!", WIDTH / 2, 103);
      ctx.fillStyle = "#b8cbd9";
      ctx.font = "11px Segoe UI, sans-serif";
      ctx.fillText("FINAL SCORE", WIDTH / 2, 123);
      ctx.fillStyle = "#fff3de";
      ctx.font = "700 21px Consolas, monospace";
      ctx.fillText(String(Math.floor(score)).padStart(5, "0"), WIDTH / 2, 146);
      ctx.fillStyle = "#f4c96b";
      ctx.font = "600 11px Segoe UI, sans-serif";
      ctx.fillText(`BEST  ${String(highScore).padStart(5, "0")}`, WIDTH / 2, 164);
      ctx.fillStyle = "#dceaf0";
      ctx.font = "11px Segoe UI, sans-serif";
      ctx.fillText("Space / ↑ or click to run again", WIDTH / 2, 177);
    }
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    drawBackground();
    drawObstacles();
    drawSanta();
    drawOverlay();
    if (debugDraw) drawDebugOverlay();
  }

  function drawDebugOverlay() {
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#ff2f55";
    const santaHitbox = getSantaHitbox();
    ctx.strokeRect(santaHitbox.x, santaHitbox.y, santaHitbox.width, santaHitbox.height);

    ctx.strokeStyle = "#ffe14a";
    for (const obstacle of obstacles) {
      const padding = obstacle.type === "owl" ? 5 : 6;
      ctx.strokeRect(
        obstacle.x + padding,
        obstacle.y + padding,
        obstacle.width - padding * 2,
        obstacle.height - padding * 2
      );
    }

    if (santaSpriteLoaded && santaSpriteDestination) {
      ctx.strokeStyle = "#47e5ff";
      ctx.strokeRect(
        santaSpriteDestination.x,
        santaSpriteDestination.y,
        santaSpriteDestination.width,
        santaSpriteDestination.height
      );
    }

    ctx.strokeStyle = "#55f28c";
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(WIDTH, GROUND_Y);
    ctx.stroke();
    ctx.restore();
  }

  function frame(timestamp) {
    if (!previousTime) previousTime = timestamp;
    const frameTime = Math.min((timestamp - previousTime) / 1000, MAX_FRAME_TIME);
    previousTime = timestamp;

    if (focused && !document.hidden) {
      accumulator += frameTime;
      while (accumulator >= FIXED_STEP) {
        update(FIXED_STEP);
        accumulator -= FIXED_STEP;
      }
    } else {
      accumulator = 0;
    }
    render();
    window.requestAnimationFrame(frame);
  }

  function onKeyDown(event) {
    const key = event.key === " " ? "Space" : event.key;
    if (["Space", "ArrowUp", "ArrowDown"].includes(key)) {
      event.preventDefault();
    }
    if (event.repeat) return;
    if (key === "F2") {
      debugDraw = !debugDraw;
      event.preventDefault();
      return;
    }
    keys.add(key);
    if (key === "Space" || key === "ArrowUp") {
      startOrJump();
    }
  }

  function onKeyUp(event) {
    const key = event.key === " " ? "Space" : event.key;
    keys.delete(key);
  }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", () => {
    focused = false;
    keys.clear();
    previousTime = 0;
  });
  window.addEventListener("focus", () => {
    focused = true;
    previousTime = 0;
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      keys.clear();
      previousTime = 0;
    }
  });
  canvas.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    startOrJump();
  });

  updateScoreDisplay();
  render();
  window.requestAnimationFrame(frame);
})();
