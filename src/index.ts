import "./style.css";
import * as sprites from "./sprites.json";
import { clearEffects, init, updateParticles, updateTweens } from "./engine";
import { Game, INTRO, LOSE, PLAYING, SHOPPING, WIN } from "./game";
import { render, screenToSceneCoords } from "./renderer";
import { Cast, Resurrect } from "./actions";
import { angleBetweenPoints } from "./helpers";
import { Player } from "./objects";
import { isComplete, isLevelFinished, resetLevels, updateLevel } from "./levels";
import { Studious, Bleed, Bouncing, Tearstone, Ceiling, Drunkard, Salvage, Chilly, Hunter, Knockback, Rain, Seer, Doubleshot, Streak, Weightless, Electrodynamics, Impatience, Giants, Avarice, Hardened, Allegiance } from "./rituals";
import { buy, enterShop, selectShopIndex, shop } from "./shop";
import { dust } from "./fx";
import { BPM, play, playWinSfx, toggleMute, useLevelSynths } from "./sounds";
import { March } from "./behaviours";
import {
  acceptsInput,
  closeGuide,
  highlightShop,
  initUi,
  isModalBlocking,
  openGuide,
  recordWaveCleared,
  resetRunStats,
  showEndScreen,
  syncHud,
} from "./owa-ui";

const ALL_RITUALS = [
  Bouncing,
  Ceiling,
  Rain,
  Doubleshot,
  Hunter,
  Weightless,
  Knockback,
  Drunkard,
  Seer,
  Tearstone,
  Impatience,
  Bleed,
  Salvage,
  Studious,
  Electrodynamics,
  Chilly,
  Giants,
  Avarice,
  Hardened,
  Allegiance,
];

let player = Player();
player.sprite = sprites.skull;
let game = new Game(player);
let paused = false;
let normanIsBouncing = false;
let lastHudSync = 0;

function isUiTarget(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  if (!t || !t.closest) return false;
  return Boolean(t.closest(".nm-backdrop, .nm-hud, .nm-bottom-bar"));
}

function startGameFromIntro() {
  if (game.state !== INTRO) return;
  play();
  game.dialogue = [];
  game.state = PLAYING;
  game.player.sprite = sprites.norman_arms_down;
  syncHud();
}

function restartRun() {
  paused = false;
  normanIsBouncing = false;
  resetLevels();
  clearEffects();
  player = Player();
  player.sprite = sprites.norman_arms_down;
  game = new Game(player);
  dust().burst(200);
  game.addRitual(Streak);
  shop.rituals = [...ALL_RITUALS];
  shop.selectedIndex = 0;
  game.state = PLAYING;
  game.dialogue = [];
  resetRunStats();
  play();
  useLevelSynths();
  syncHud();
}

window.addEventListener("contextmenu", (e) => {
  e.preventDefault();
});

window.addEventListener("pointerup", (e) => {
  if (isUiTarget(e) || isModalBlocking()) return;
  if (game.state === PLAYING) {
    if (paused) return;
    if (e.button === 2) {
      Resurrect();
      syncHud();
    } else if (e.button === 0) {
      aimAt(e);
      Cast();
    }
  }
});

function aimAt(e: PointerEvent) {
  let p1 = player.center();
  let p2 = screenToSceneCoords(e.clientX, e.clientY);
  game.spell.targetAngle = angleBetweenPoints(p1, p2);
}

window.addEventListener("pointermove", aimAt);

// A finger that taps never moves first: without this the skull goes where the last tap aimed.
window.addEventListener("pointerdown", (e) => {
  if (!isUiTarget(e)) aimAt(e);
});

window.addEventListener("keydown", (e) => {
  const code = e.code;

  if (code === "KeyM") {
    toggleMute();
    syncHud();
    return;
  }
  if (code === "KeyH") {
    if (isModalBlocking() && game.state !== INTRO && game.state !== LOSE && game.state !== WIN) closeGuide();
    else if (game.state === PLAYING || game.state === SHOPPING || game.state === INTRO) openGuide();
    return;
  }
  if (code === "Escape") {
    closeGuide();
    return;
  }

  if (game.state === INTRO) {
    if ((code === "Enter" || code === "Space") && !document.querySelector(".nm-backdrop:not([hidden])#nm-guide")) {
      e.preventDefault();
      startGameFromIntro();
    }
    return;
  }

  if (game.state === LOSE || game.state === WIN) {
    if (code === "Enter" || code === "Space") {
      e.preventDefault();
      if (!e.repeat && acceptsInput()) restartRun();
    }
    return;
  }

  if (isModalBlocking()) return;

  if (game.state === PLAYING) {
    if (code === "Space") {
      e.preventDefault();
      if (!paused) {
        Resurrect();
        syncHud();
      }
    }
    if (code === "KeyP") {
      paused = !paused;
      syncHud();
    }
  } else if (game.state === SHOPPING) {
    if (code === "ArrowUp" || code === "KeyW") {
      e.preventDefault();
      selectShopIndex(-1);
      highlightShop();
    }
    if (code === "ArrowDown" || code === "KeyS") {
      e.preventDefault();
      selectShopIndex(+1);
      highlightShop();
    }
    if (code === "Enter" || code === "Space") {
      e.preventDefault();
      if (!e.repeat && acceptsInput()) buy();
    }
  }
});

function update(dt: number) {
  render(dt);

  const now = performance.now();
  if (now - lastHudSync > 200) {
    lastHudSync = now;
    syncHud();
  }

  if (paused || isModalBlocking()) return;

  if (game.state === PLAYING) {
    updateLevel(dt);
  }

  if (game.state === PLAYING || game.state === SHOPPING) {
    game.update(dt);
  }

  updateTweens(dt);
  updateParticles(dt);

  if (game.state === PLAYING && isLevelFinished()) {
    recordWaveCleared(game.level);
    if (isComplete()) {
      onWin();
    } else {
      game.onLevelEnd();
      enterShop();
    }
  }

  if (game.level === 2 && !normanIsBouncing) {
    game.player.addBehaviour(new March(game.player, 0));
    game.player.updateClock = 100;
    game.player.updateSpeed = (60_000 / BPM) * 2;
    normanIsBouncing = true;
  }
}

function onWin() {
  game.state = WIN;
  playWinSfx();
  showEndScreen(true);
}

game.addRitual(Streak);
shop.rituals = [...ALL_RITUALS];

initUi({
  onStartGame: startGameFromIntro,
  onRestartRun: restartRun,
  onResurrect: () => {
    if (game.state === PLAYING && !paused) Resurrect();
  },
  onTogglePause: () => {
    if (game.state === PLAYING) paused = !paused;
    return paused;
  },
  isPaused: () => paused,
});

init(game.stage.width, game.stage.height, update);
dust().burst(200);
