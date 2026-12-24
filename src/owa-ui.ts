import { INTRO, LOSE, PLAYING, SHOPPING, WIN } from "./game";
import { buy, selectShopIndex, shop } from "./shop";
import { isAudioActive, playBuySfx, toggleMute } from "./sounds";
import { CORPSE } from "./tags";

const SAVE_KEY = "norman_owa_v2";

// A phone or tablet: no keys and no right button to tell anyone about.
const TOUCH = matchMedia("(hover: none) and (pointer: coarse)").matches;
const SPRING = getComputedStyle(document.documentElement).getPropertyValue("--nm-spring").trim() || "ease-out";

const ICONS = {
  pause: `<svg class="nm-i" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z"/></svg>`,
  play: `<svg class="nm-i" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5v9l7.5-4.5z"/></svg>`,
  sound: `<svg class="nm-i" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 4.2h2L6 1.6v8.8L3 7.8H1zM7.4 3.4l.8-.8a4.8 4.8 0 0 1 0 6.8l-.8-.8a3.7 3.7 0 0 0 0-5.2z"/></svg>`,
  muted: `<svg class="nm-i" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 4.2h2L6 1.6v8.8L3 7.8H1zM7.2 4.6l.7-.7 1.3 1.3 1.3-1.3.7.7L9.9 5.9l1.3 1.3-.7.7-1.3-1.3-1.3 1.3-.7-.7 1.3-1.3z"/></svg>`,
};

interface SaveStats {
  bestScore: number;
  bestWave: number;
  victories: number;
}

function loadSave(): SaveStats {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return { bestScore: 0, bestWave: 0, victories: 0 };
    const p = JSON.parse(raw);
    return {
      bestScore: Number(p.bestScore) || 0,
      bestWave: Number(p.bestWave) || 0,
      victories: Number(p.victories) || 0,
    };
  } catch (_) {
    return { bestScore: 0, bestWave: 0, victories: 0 };
  }
}

function writeSave(s: SaveStats) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch (_) {}
}

export interface NormanCallbacks {
  onStartGame: () => void;
  onRestartRun: () => void;
  onResurrect: () => void;
  onTogglePause: () => boolean;
  isPaused: () => boolean;
}

let cbs: NormanCallbacks | null = null;
let save: SaveStats = loadSave();

let score = 0;
let lastSubmitted = 0;
let kills = 0;
let resurrectedCount = 0;
let ritualsBought = 0;
let hasResurrectedOnce = false;
let guideOpen = false;
let endScreenShown = false;
let openedAt = 0;

let titleLayer: HTMLDivElement | null = null;
let guideLayer: HTMLDivElement | null = null;
let shopLayer: HTMLDivElement | null = null;
let endLayer: HTMLDivElement | null = null;
let pauseLayer: HTMLDivElement | null = null;
let hudEl: HTMLDivElement | null = null;
let bottomBar: HTMLDivElement | null = null;
let tipEl: HTMLDivElement | null = null;
let resBtn: HTMLButtonElement | null = null;
let scoreEl: HTMLElement | null = null;
let waveEl: HTMLElement | null = null;
let pauseBtn: HTMLButtonElement | null = null;
let muteHudBtn: HTMLButtonElement | null = null;
let muteTitleBtn: HTMLButtonElement | null = null;
let statsEl: HTMLElement | null = null;
let shopCardEl: HTMLDivElement | null = null;

function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Changes a line of text with a short fade, and only when it says something new. */
function say(el: HTMLElement | null, text: string) {
  if (!el || el.textContent === text) return;
  el.textContent = text;
  el.animate([{ opacity: 0.2, transform: "translateY(2px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: SPRING });
}

/** The same for a button with an icon, which is all that a small screen shows of it. */
function face(btn: HTMLElement | null, icon: string, text: string) {
  if (!btn || btn.dataset.says === text) return;
  btn.dataset.says = text;
  btn.setAttribute("aria-label", text);
  btn.innerHTML = `${icon}<span class="nm-t">${text}</span>`;
  btn.firstElementChild!.animate([{ transform: "scale(0.6)" }, { transform: "none" }], { duration: 320, easing: SPRING });
}

/**
 * The shop and the end screen open by themselves, in the middle of a fight. For a moment they take no click or key, so
 * a cast on its way does not buy a ritual, and Space does not skip the summary.
 */
export function acceptsInput(): boolean {
  return performance.now() - openedAt > 600;
}

function formatGlyphText(s: string): string {
  return esc(s)
    .replace(/\*/g, "HP")
    .replace(/\x7f/g, "Cast")
    .replace(/\$/g, "Souls ");
}

export function getScore(): number {
  return Math.round(score);
}

export function submitOwaScore(finalFlag = false) {
  const val = Math.max(0, Math.round(score));
  const waveNum = Math.min(10, (game?.level ?? 0) + 1);
  if (val > save.bestScore) {
    save.bestScore = val;
    writeSave(save);
  }
  if (waveNum > save.bestWave) {
    save.bestWave = waveNum;
    writeSave(save);
  }
  if (val <= 0) return;
  if (!finalFlag && val <= lastSubmitted) return;
  lastSubmitted = Math.max(lastSubmitted, val);
  try {
    const owa = (window as any).OWA;
    if (owa && typeof owa.score === "function") {
      owa.score(val, { unit: "pts", checkpoint: !finalFlag });
    }
  } catch (_) {}
}

export function resetRunStats() {
  score = 0;
  lastSubmitted = 0;
  kills = 0;
  resurrectedCount = 0;
  ritualsBought = 0;
  hasResurrectedOnce = false;
  endScreenShown = false;
  if (endLayer) endLayer.hidden = true;
  if (shopLayer) shopLayer.hidden = true;
  syncHud();
}

export function recordKill(soulsValue: number) {
  kills += 1;
  score += Math.max(25, Math.round(soulsValue * 5));
  syncHud();
}

export function recordResurrect(count: number) {
  if (count <= 0) return;
  hasResurrectedOnce = true;
  resurrectedCount += count;
  score += count * 60;
  syncHud();
}

export function recordWaveCleared(levelIdx: number) {
  score += 350 + levelIdx * 90;
  submitOwaScore(false);
  syncHud();
}

export function recordRitualBought(cost: number) {
  ritualsBought += 1;
  score += 180 + Math.round(cost * 0.5);
  playBuySfx();
  submitOwaScore(false);
  syncHud();
}

export function isModalBlocking(): boolean {
  return guideOpen || Boolean(titleLayer && !titleLayer.hidden) || Boolean(endLayer && !endLayer.hidden);
}

export function openGuide() {
  guideOpen = true;
  if (guideLayer) guideLayer.hidden = false;
}

export function closeGuide() {
  guideOpen = false;
  if (guideLayer) guideLayer.hidden = true;
}

/** Marks the selected ritual without drawing the shop again. From the keyboard, it also comes into view. */
export function highlightShop(reveal = true) {
  shopCardEl?.querySelectorAll<HTMLElement>(".nm-shop-item").forEach((el, i) => {
    const on = i === shop.selectedIndex;
    el.classList.toggle("is-selected", on);
    if (on && reveal) el.scrollIntoView({ block: "nearest" });
  });
}

export function renderShopOverlay() {
  if (!shopLayer || !shopCardEl) return;
  if (game.state !== SHOPPING) {
    shopLayer.hidden = true;
    return;
  }
  const before = new Map<string, number>();
  if (shopLayer.hidden) openedAt = performance.now();
  else shopCardEl.querySelectorAll<HTMLElement>("[data-ritual]").forEach((el) => before.set(el.dataset.ritual!, el.getBoundingClientRect().top));
  shopLayer.hidden = false;

  const souls = Math.floor(game.souls);
  const nextWave = Math.min(10, game.level + 2);
  const itemsHtml = shop.items
    .map((item, idx) => {
      const isContinue = item.name === "Continue";
      const canAfford = isContinue || item.cost <= souls;
      const selected = idx === shop.selectedIndex;
      const cls =
        "nm-shop-item" +
        (selected ? " is-selected" : "") +
        (!canAfford ? " is-disabled" : "") +
        (isContinue ? " is-continue" : "");
      const costText = isContinue ? `Begin Wave ${nextWave} →` : `${item.cost}<span class="nm-unit"> Souls</span>`;
      const desc = isContinue ? `Enter Wave ${nextWave} of 10` : formatGlyphText(item.description);
      return (
        `<button type="button" class="${cls}" data-shop-idx="${idx}" data-ritual="${esc(item.name)}" ${!canAfford ? 'aria-disabled="true"' : ""}>` +
          `<span class="nm-shop-what">` +
            `<span class="nm-shop-name">${esc(item.name)}</span>` +
            `<span class="nm-shop-desc">${desc}</span>` +
          `</span>` +
          `<span class="nm-shop-cost">${costText}</span>` +
        `</button>`
      );
    })
    .join("");

  shopCardEl.innerHTML =
    `<div class="nm-shop-head">` +
      `<div>` +
        `<p class="nm-kicker">Wave ${game.level + 1} Cleared · Dark Grimoire</p>` +
        `<h2 class="nm-title is-small">RITUAL SHOP</h2>` +
        `<div class="nm-shop-meta">` +
          `<span class="nm-chip is-gold"><span>SOULS</span><strong>${souls}</strong></span>` +
          `<span class="nm-chip"><span>HP</span><strong>${game.player.hp}/${game.player.maxHp}</strong></span>` +
          `<span class="nm-chip"><span>CASTS</span><strong>${game.spell.maxCasts}</strong></span>` +
          `<span class="nm-chip is-extra"><span>RITUALS</span><strong>${game.rituals.length - 1}</strong></span>` +
        `</div>` +
      `</div>` +
    `</div>` +
    `<div class="nm-shop-list">${itemsHtml}</div>` +
    (TOUCH ? "" : `<p class="nm-credit is-hint">Click a ritual to buy it, or use ↑ / ↓ and Enter</p>`);

  // What is left moves up into the place of a ritual that was bought.
  shopCardEl.querySelectorAll<HTMLElement>("[data-ritual]").forEach((el) => {
    const was = before.get(el.dataset.ritual!);
    const by = was === undefined ? 0 : was - el.getBoundingClientRect().top;
    if (by) el.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: 420, easing: SPRING });
  });

  shopCardEl.querySelectorAll<HTMLButtonElement>("[data-shop-idx]").forEach((btn) => {
    const idx = Number(btn.dataset.shopIdx);
    // The mouse and the Tab key move the same highlight as the arrow keys: Enter always buys the lit one.
    const light = () => {
      if (shop.selectedIndex === idx) return;
      selectShopIndex(idx - shop.selectedIndex);
      highlightShop(false);
    };
    btn.addEventListener("mouseenter", light);
    btn.addEventListener("focus", light);
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!acceptsInput()) return;
      selectShopIndex(idx - shop.selectedIndex);
      buy();
      renderShopOverlay();
    });
  });
}

export function showEndScreen(victory: boolean) {
  if (endScreenShown || !endLayer) return;
  endScreenShown = true;
  if (victory) {
    score += 2500;
    save.victories += 1;
    save.bestWave = 10;
    writeSave(save);
  }
  submitOwaScore(true);
  syncHud();

  const waveReached = Math.min(10, game.level + 1);
  const kicker = victory ? "THE KING HAS FALLEN · WAVE 10 CLEARED" : `NORMAN FELL ON WAVE ${waveReached} OF 10`;
  const heading = victory ? "PEACE IN THE GRAVEYARD" : "BACK TO THE CRYPT";
  const lead = victory
    ? "The King's army lies in ruin. Norman can finally study his forbidden tomes in peace, until the next mob arrives."
    : "The villagers overwhelmed Norman, but for any self-respecting necromancer death is only a brief setback.";
  const tone = victory ? "is-gold" : "is-crimson";

  endLayer.innerHTML =
    `<div class="nm-card ${tone}" role="dialog" aria-modal="true">` +
      `<p class="nm-kicker">${kicker}</p>` +
      `<h2 class="nm-title is-end">${heading}</h2>` +
      `<p class="nm-lead">${lead}</p>` +
      `<div class="nm-summary-grid">` +
        `<div class="nm-stat-cell is-jade"><span>Final Score</span><strong>${Math.round(score).toLocaleString()}</strong></div>` +
        `<div class="nm-stat-cell is-gold"><span>Personal Best</span><strong>${save.bestScore.toLocaleString()}</strong></div>` +
        `<div class="nm-stat-cell"><span>Enemies Vanquished</span><strong>${kills}</strong></div>` +
        `<div class="nm-stat-cell"><span>Skeletons Raised</span><strong>${resurrectedCount}</strong></div>` +
      `</div>` +
      `<div class="nm-actions">` +
        `<button type="button" class="nm-btn is-primary" id="nm-btn-retry">Rise Again${TOUCH ? "" : " [Enter]"}</button>` +
      `</div>` +
    `</div>`;
  void endLayer.offsetWidth; // The card starts from its hidden place, so it can move in.
  openedAt = performance.now();
  endLayer.hidden = false;

  document.getElementById("nm-btn-retry")?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (acceptsInput()) cbs?.onRestartRun();
  });
}

export function syncHud() {
  const state = typeof game !== "undefined" ? game.state : INTRO;
  const activeAudio = isAudioActive();

  if (titleLayer) titleLayer.hidden = state !== INTRO;
  if (hudEl) hudEl.hidden = state === INTRO;
  if (bottomBar) bottomBar.hidden = state !== PLAYING;
  if (shopLayer && state !== SHOPPING) shopLayer.hidden = true;
  if (pauseLayer) pauseLayer.hidden = !(state === PLAYING && cbs?.isPaused());

  if (scoreEl) scoreEl.textContent = Math.round(score).toLocaleString();
  if (waveEl && typeof game !== "undefined") {
    waveEl.textContent = `${Math.min(10, game.level + 1)}/10`;
  }
  say(muteTitleBtn, `Sound: ${activeAudio ? "on" : "off"}`);
  muteTitleBtn?.classList.toggle("is-muted", !activeAudio);
  face(muteHudBtn, activeAudio ? ICONS.sound : ICONS.muted, activeAudio ? "Sound on" : "Sound off");
  muteHudBtn?.classList.toggle("is-muted", !activeAudio);
  if (cbs) face(pauseBtn, cbs.isPaused() ? ICONS.play : ICONS.pause, cbs.isPaused() ? "Resume" : "Pause");
  if (statsEl) {
    if (save.bestScore > 0) {
      statsEl.hidden = false;
      statsEl.textContent = `BEST SCORE ${save.bestScore.toLocaleString()}   ·   FURTHEST WAVE ${save.bestWave}/10` +
        (save.victories > 0 ? `   ·   VICTORIES ${save.victories}` : "");
    } else {
      statsEl.hidden = true;
    }
  }

  if (state === PLAYING && typeof game !== "undefined") {
    const corpses = game.objects.filter((o) => o.is(CORPSE)).length;
    const ready = game.ability.timer >= game.ability.cooldown;
    if (resBtn) {
      resBtn.classList.toggle("is-ready", ready && corpses > 0);
      const keys = TOUCH ? "" : " [Space / right-click]";
      if (ready) {
        say(resBtn, corpses > 0 ? `Resurrect ${corpses} Corpse${corpses === 1 ? "" : "s"}${keys}` : `Resurrect Ready${keys}`);
      } else {
        const rem = Math.ceil((game.ability.cooldown - game.ability.timer) / 1000);
        resBtn.textContent = `Resurrect (${rem}s)`;
      }
    }
    if (tipEl) {
      if (game.level === 0 && !hasResurrectedOnce) {
        tipEl.hidden = false;
        say(tipEl, corpses > 0
          ? `Corpse ready! ${TOUCH ? "Tap Resurrect" : "Press Space or right-click"} to raise a skeleton ally`
          : `${TOUCH ? "Tap where you want" : "Aim with the mouse and click"} to lob arcane skulls at the villagers`);
      } else {
        tipEl.hidden = true;
      }
    }
  }
}

export function initUi(callbacks: NormanCallbacks) {
  cbs = callbacks;
  if (titleLayer) return;

  // 1. Title screen overlay
  titleLayer = document.createElement("div");
  titleLayer.className = "nm-backdrop";
  titleLayer.id = "nm-title";
  titleLayer.innerHTML =
    `<div class="nm-card">` +
      `<p class="nm-kicker">Gothic Necromancy Roguelike · 10 Waves</p>` +
      `<h1 class="nm-title">NORMAN THE <span>NECROMANCER</span></h1>` +
      `<p class="nm-lead is-long">The villagers keep hunting you down. Lob arcane skull bolts, resurrect fallen foes into a marching skeleton army, and stack 20 forbidden rituals to dethrone The King.</p>` +
      `<p class="nm-lead is-short">${TOUCH ? "Tap" : "Click"} to lob skulls at the villagers. Resurrect the fallen to fight for you. Survive 10 waves.</p>` +
      `<div class="nm-keys-bar">` +
        (TOUCH
          ? `<span class="nm-qk"><span class="nm-key">Tap</span> Cast skull</span>` +
            `<span class="nm-qk"><span class="nm-key">Resurrect</span> Raise the fallen</span>`
          : `<span class="nm-qk"><span class="nm-key">Click</span> Cast skull</span>` +
            `<span class="nm-qk"><span class="nm-key">Space</span> / <span class="nm-key">Right-click</span> Resurrect</span>` +
            `<span class="nm-qk"><span class="nm-key">P</span> Pause</span>` +
            `<span class="nm-qk"><span class="nm-key">M</span> Sound</span>`) +
      `</div>` +
      `<div class="nm-stats-strip" id="nm-stats-strip" hidden></div>` +
      `<div class="nm-actions">` +
        `<button type="button" class="nm-btn is-primary" id="nm-btn-play">Raise the Dead</button>` +
        `<button type="button" class="nm-btn" id="nm-btn-guide">How to Play</button>` +
        `<button type="button" class="nm-btn" id="nm-btn-title-mute">Sound: on</button>` +
      `</div>` +
      (TOUCH ? `<p class="nm-credit is-turn">Turn your phone sideways for a bigger stage</p>` : "") +
      `<p class="nm-credit">Original game by Dan Prince, public domain · Open Web Arcade edition</p>` +
    `</div>`;
  document.body.appendChild(titleLayer);
  statsEl = document.getElementById("nm-stats-strip");
  muteTitleBtn = document.getElementById("nm-btn-title-mute") as HTMLButtonElement;

  document.getElementById("nm-btn-play")?.addEventListener("click", (e) => {
    e.stopPropagation();
    cbs?.onStartGame();
  });
  document.getElementById("nm-btn-guide")?.addEventListener("click", (e) => {
    e.stopPropagation();
    openGuide();
  });
  muteTitleBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMute();
    syncHud();
  });

  // 2. Top-right HUD
  hudEl = document.createElement("div");
  hudEl.className = "nm-hud";
  hudEl.hidden = true;
  hudEl.innerHTML =
    `<div class="nm-chip"><span>WAVE</span><strong id="nm-hud-wave">1/10</strong></div>` +
    `<div class="nm-chip is-gold"><span>SCORE</span><strong id="nm-hud-score">0</strong></div>` +
    `<button type="button" class="nm-btn sm" id="nm-hud-pause"></button>` +
    `<button type="button" class="nm-btn sm" id="nm-hud-help" aria-label="How to Play">?</button>` +
    `<button type="button" class="nm-btn sm" id="nm-hud-mute"></button>`;
  document.body.appendChild(hudEl);
  waveEl = document.getElementById("nm-hud-wave");
  scoreEl = document.getElementById("nm-hud-score");
  pauseBtn = document.getElementById("nm-hud-pause") as HTMLButtonElement;
  muteHudBtn = document.getElementById("nm-hud-mute") as HTMLButtonElement;

  pauseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cbs?.onTogglePause();
    syncHud();
  });
  document.getElementById("nm-hud-help")?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (guideOpen) closeGuide();
    else openGuide();
  });
  muteHudBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMute();
    syncHud();
  });

  // 3. Bottom contextual bar + Resurrect click button
  bottomBar = document.createElement("div");
  bottomBar.className = "nm-bottom-bar";
  bottomBar.hidden = true;
  bottomBar.innerHTML =
    `<div class="nm-tip" id="nm-tip"></div>` +
    `<button type="button" class="nm-res-btn" id="nm-res-btn">Resurrect Ready</button>`;
  document.body.appendChild(bottomBar);
  tipEl = document.getElementById("nm-tip") as HTMLDivElement;
  resBtn = document.getElementById("nm-res-btn") as HTMLButtonElement;
  resBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cbs?.onResurrect();
    syncHud();
  });

  // 4. Interactive Ritual Shop layer
  shopLayer = document.createElement("div");
  shopLayer.className = "nm-backdrop";
  shopLayer.hidden = true;
  shopCardEl = document.createElement("div");
  shopCardEl.className = "nm-card nm-shop-card";
  shopLayer.appendChild(shopCardEl);
  document.body.appendChild(shopLayer);

  // 5. Defeat / Victory summary layer
  endLayer = document.createElement("div");
  endLayer.className = "nm-backdrop";
  endLayer.hidden = true;
  document.body.appendChild(endLayer);

  // Paused: the fight stands still, and it says why
  pauseLayer = document.createElement("div");
  pauseLayer.className = "nm-backdrop";
  pauseLayer.hidden = true;
  pauseLayer.innerHTML =
    `<div class="nm-card is-narrow" role="dialog" aria-modal="true" aria-label="Paused">` +
      `<h2 class="nm-title is-small">PAUSED</h2>` +
      `<div class="nm-actions"><button type="button" class="nm-btn is-primary" id="nm-btn-resume">Resume${TOUCH ? "" : " [P]"}</button></div>` +
    `</div>`;
  document.body.appendChild(pauseLayer);
  document.getElementById("nm-btn-resume")?.addEventListener("click", (e) => {
    e.stopPropagation();
    cbs?.onTogglePause();
    syncHud();
  });

  // 6. How to Play modal
  guideLayer = document.createElement("div");
  guideLayer.id = "nm-guide";
  guideLayer.className = "nm-backdrop";
  guideLayer.hidden = true;
  guideLayer.innerHTML =
    `<div class="nm-card" role="dialog" aria-modal="true">` +
      `<div class="nm-shop-head">` +
        `<h2 class="nm-title is-small">HOW TO PLAY</h2>` +
        `<button type="button" class="nm-btn sm" id="nm-guide-close">Close${TOUCH ? "" : " (Esc)"}</button>` +
      `</div>` +
      `<div class="nm-guide-list">` +
        `<div class="nm-guide-row"><span class="nm-key">${TOUCH ? "Tap" : "Click"}</span><div><strong>Aim &amp; Cast Arcane Skulls</strong><p>${TOUCH ? "Tap where the skull should fly. Hold and drag to see its arc first." : "Move the cursor to angle Norman's arc and click to lob a skull."} Your casts refill by themselves.</p></div></div>` +
        `<div class="nm-guide-row"><span class="nm-key">${TOUCH ? "Raise" : "Space"}</span><div><strong>Resurrect Fallen Corpses</strong><p>Slain villagers leave skulls on the ground. ${TOUCH ? "Tap the Resurrect button" : "Press Space, right-click, or click the Resurrect button"} to raise every corpse as a fighting skeleton!</p></div></div>` +
        `<div class="nm-guide-row"><span class="nm-key">Shop</span><div><strong>Harvest Souls &amp; Master Rituals</strong><p>Between waves, spend Souls on healing, extra casts, and wild synergistic Rituals (Bleed, Doubleshot, Bouncing, Lightning, Giants) to survive 10 waves and defeat The King.</p></div></div>` +
      `</div>` +
      `<div class="nm-actions is-end">` +
        `<button type="button" class="nm-btn is-primary" id="nm-guide-ok">Got It</button>` +
      `</div>` +
    `</div>`;
  guideLayer.addEventListener("click", (e) => {
    if (e.target === guideLayer) closeGuide();
  });
  document.body.appendChild(guideLayer);
  document.getElementById("nm-guide-close")?.addEventListener("click", closeGuide);
  document.getElementById("nm-guide-ok")?.addEventListener("click", closeGuide);

  (window as any).__NM_SYNC_HUD = syncHud;
  syncHud();
}
