# Plugins

This repository contains a curated collection of Codex plugin examples.

Each plugin lives under `plugins/<name>/` with a required
`.codex-plugin/plugin.json` manifest and optional companion surfaces such as
`skills/`, `.app.json`, `.mcp.json`, plugin-level `agents/`, `commands/`,
`hooks.json`, `assets/`, and other supporting files.

The default marketplace lives at `.agents/plugins/marketplace.json` and points
at the standard `plugins/` directory. API key login users have a separate
marketplace at `.agents/plugins/api_marketplace.json`.

Highlighted richer examples in this repo include:

- `plugins/figma` for `use_figma`, Code to Canvas, Code Connect, and design system rules
- `plugins/notion` for planning, research, meetings, and knowledge capture
- `plugins/build-ios-apps` for SwiftUI implementation, refactors, performance, and debugging
- `plugins/build-macos-apps` for macOS SwiftUI/AppKit workflows, build/run/debug loops, and packaging guidance
- `plugins/build-web-apps` for deployment, UI, payments, and database workflows
- `plugins/expo` for Expo and React Native apps, SDK upgrades, EAS workflows, and Codex Run actions
- `plugins/netlify`, `plugins/remotion`, and `plugins/google-slides` for additional public skill- and MCP-backed plugin bundles
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Snake Mobile</title>
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      user-select: none;
      -webkit-user-select: none;
      touch-action: manipulation;
    }

    body {
      background: #0d1117;
      color: #e6edf3;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      min-height: 100dvh;
      padding: 1rem;
    }

    header {
      width: 100%;
      max-width: 380px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.75rem;
    }

    h1 {
      font-size: 1.25rem;
      color: #3fb950;
    }

    .scores {
      display: flex;
      gap: 0.75rem;
      font-size: 0.9rem;
      color: #8b949e;
    }

    .scores span strong {
      color: #e6edf3;
    }

    .game-wrap {
      position: relative;
      width: 100%;
      max-width: 380px;
      aspect-ratio: 1 / 1;
    }

    canvas {
      width: 100%;
      height: 100%;
      background: #161b22;
      border: 2px solid #30363d;
      border-radius: 12px;
      display: block;
    }

    .overlay {
      position: absolute;
      inset: 0;
      background: rgba(13, 17, 23, 0.85);
      border-radius: 12px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 1.5rem;
      gap: 0.75rem;
    }

    .overlay.hidden {
      display: none;
    }

    .overlay h2 {
      font-size: 1.5rem;
      color: #e6edf3;
    }

    .overlay p {
      color: #8b949e;
      font-size: 0.95rem;
    }

    .btn-play {
      background: #2ea043;
      color: #fff;
      border: none;
      border-radius: 8px;
      padding: 0.75rem 1.75rem;
      font-size: 1rem;
      font-weight: 700;
      cursor: pointer;
    }

    .btn-play:active {
      background: #3fb950;
      transform: scale(0.97);
    }

    .controls {
      width: 100%;
      max-width: 240px;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      grid-template-rows: repeat(2, 62px);
      gap: 0.6rem;
      margin-top: 1rem;
    }

    .dpad-btn {
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 12px;
      color: #e6edf3;
      font-size: 1.5rem;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }

    .dpad-btn:active {
      background: #2ea043;
      border-color: #3fb950;
    }

    .up { grid-column: 2; grid-row: 1; }
    .left { grid-column: 1; grid-row: 2; }
    .down { grid-column: 2; grid-row: 2; }
    .right { grid-column: 3; grid-row: 2; }
  </style>
</head>
<body>
  <header>
    <h1>🐍 Snake</h1>
    <div class="scores">
      <span>Pontos: <strong id="score">0</strong></span>
      <span>Recorde: <strong id="best">0</strong></span>
    </div>
  </header>

  <div class="game-wrap" id="gameWrap">
    <canvas id="canvas" width="360" height="360"></canvas>
    <div class="overlay" id="overlay">
      <h2 id="overlayTitle">Snake Mobile</h2>
      <p id="overlayText">Use os botões abaixo ou deslize o dedo na tela para jogar.</p>
      <button class="btn-play" id="startBtn" type="button">Jogar</button>
    </div>
  </div>

  <div class="controls">
    <button class="dpad-btn up" data-dir="up" type="button" aria-label="Cima">▲</button>
    <button class="dpad-btn left" data-dir="left" type="button" aria-label="Esquerda">◀</button>
    <button class="dpad-btn down" data-dir="down" type="button" aria-label="Baixo">▼</button>
    <button class="dpad-btn right" data-dir="right" type="button" aria-label="Direita">▶</button>
  </div>

  <script>
    const canvas = document.getElementById("canvas");
    const ctx = canvas.getContext("2d");
    const scoreEl = document.getElementById("score");
    const bestEl = document.getElementById("best");
    const overlay = document.getElementById("overlay");
    const overlayTitle = document.getElementById("overlayTitle");
    const overlayText = document.getElementById("overlayText");
    const startBtn = document.getElementById("startBtn");

    const gridSize = 18;
    const tileCount = canvas.width / gridSize;

    let snake = [];
    let food = {};
    let dir = { x: 1, y: 0 };
    let nextDir = { x: 1, y: 0 };
    let score = 0;
    let best = Number(localStorage.getItem("snake_best") || 0);
    let gameLoop = null;
    let isRunning = false;

    bestEl.textContent = best;

    function spawnFood() {
      let valid = false;
      while (!valid) {
        food = {
          x: Math.floor(Math.random() * tileCount),
          y: Math.floor(Math.random() * tileCount)
        };
        valid = !snake.some(part => part.x === food.x && part.y === food.y);
      }
    }

    function startGame() {
      snake = [
        { x: 9, y: 10 },
        { x: 8, y: 10 },
        { x: 7, y: 10 }
      ];
      dir = { x: 1, y: 0 };
      nextDir = { x: 1, y: 0 };
      score = 0;
      scoreEl.textContent = score;
      spawnFood();
      overlay.classList.add("hidden");
      isRunning = true;

      if (gameLoop) clearInterval(gameLoop);
      gameLoop = setInterval(update, 130);
    }

    function endGame() {
      isRunning = false;
      clearInterval(gameLoop);
      if (score > best) {
        best = score;
        localStorage.setItem("snake_best", best);
        bestEl.textContent = best;
      }
      overlayTitle.textContent = "Fim de Jogo!";
      overlayText.textContent = `Você fez ${score} ponto(s).`;
      startBtn.textContent = "Jogar Novamente";
      overlay.classList.remove("hidden");
    }

    function update() {
      dir = { ...nextDir };
      const head = { x: snake[0].x + dir.x, y: snak
        




