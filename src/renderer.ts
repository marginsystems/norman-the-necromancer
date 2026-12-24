import * as sprites from "./sprites.json";
import { canvas, clear, ctx, drawNineSlice, drawSceneSprite, drawSprite, particleEmitters, Sprite, write } from "./engine";
import { clamp, Point, randomInt, vectorFromAngle } from "./helpers";
import { INTRO, PLAYING, SHOPPING } from "./game";
import { shop } from "./shop";
import { Frozen } from "./behaviours";

const ICON_SOULS = "$";

let screenShakeTimer = 0;

export function screenshake(time: number) {
  screenShakeTimer = time;
}

let sceneOrigin = Point(0, 150);

export function screenToSceneCoords(x: number, y: number): Point {
  let r = canvas.getBoundingClientRect();
  let sx = (x - r.x) * (canvas.width / r.width) | 0;
  let sy = (y - r.y) * (canvas.height / r.height) | 0;
  return { x: sx, y: sceneOrigin.y - sy };
}

export function render(dt: number) {
  clear();
  ctx.save();

  if (screenShakeTimer > 0) {
    screenShakeTimer -= dt;
    ctx.translate(randomInt(2), randomInt(2));
  }

  ctx.translate(sceneOrigin.x, sceneOrigin.y);
  drawBackground();
  drawParticles();
  drawObjects();
  if (game.state === PLAYING) drawReticle();
  ctx.restore();

  drawHud();
}

function drawShop() {
  write("Rituals\n\n", 160, 20);
  let selected = shop.items[shop.selectedIndex];
  for (let item of shop.items) {
    write(
      `${item === selected ? ">" : " "}${
        item.name
      } $${item.cost}\n`,
    );
  }
  write("\n" + selected?.description + "\n");
}

/**
 * The arcade's own button sits in the window's top left corner, 8 to 38 pixels down. When the stage reaches up there (a wide
 * window, a phone on its side), health and casts start below it. The small player on a phone has no such button.
 */
function hudTop() {
  let { top, height } = canvas.getBoundingClientRect();
  return innerWidth < 480 ? 2 : Math.max(2, Math.ceil(((46 - top) * canvas.height) / height));
}

function drawHud() {
  if (game.dialogue.length) {
    write(game.dialogue[0], 75, 50);
  }

  if (game.state === INTRO) return;

  let top = hudTop();
  drawSprite(sprites.norman_icon, 2, top);

  for (let i = 0; i < game.player.maxHp; i++) {
    let sprite = i < game.player.hp ? sprites.health_orb : sprites.health_orb_empty;
    drawSprite(sprite, 13 + i * 4, top);
  }

  for (let i = 0; i < game.spell.maxCasts; i++) {
    let sprite = i < game.spell.casts ? sprites.cast_orb : sprites.cast_orb_empty;
    drawSprite(sprite, 13 + i * 4, top + 6);
  }

  let souls = game.souls | 0;
  if (souls) {
    let multiplier = game.getStreakMultiplier();
    let bonus = multiplier ? `(+${Math.round(multiplier * 100)}%)` : "";
    let narrow = innerWidth < 680;
    write(`${ICON_SOULS}${souls} ${bonus}`, narrow ? 13 : canvas.width / 2 - 24, narrow ? top + 13 : 2);
  }
}

function drawOrbs(
  x: number,
  y: number,
  value: number,
  maxValue: number,
  sprite: Sprite,
  emptySprite: Sprite,
) {
  let x0 = x - (maxValue * 4) / 2;
  for (let i = 0; i < maxValue; i++) {
    drawSceneSprite(i < value ? sprite : emptySprite, x0 + i * 4, y);
  }
}

function drawObjects() {
  for (let object of game.objects) {
    drawSceneSprite(object.sprite, object.x, object.y + object.hop);

    if (object.getBehaviour(Frozen)) {
      drawNineSlice(sprites.ice, object.x, -object.sprite[3], object.sprite[2], object.sprite[3]);
    }

    if (object.maxHp > 1 && object !== game.player) {
      if (object.maxHp < 10) {
        let { x } = object.center();
        drawOrbs(x, -6, object.hp, object.maxHp, sprites.health_orb, sprites.health_orb_empty);
      } else {
        drawSceneSprite(sprites.health_orb, object.x, -6);
        write(`${object.hp}/${object.maxHp}`, object.x + 6, 0);
      }
    }

    let { x } = object;
    for (let behaviour of object.behaviours) {
      if (behaviour.sprite) {
        drawSceneSprite(behaviour.sprite, x, -12);
        x += behaviour.sprite[2] + 1;
      }
    }
  }
}

function drawBackground() {
  for (let i = 0; i < game.stage.width / 16; i++) {
    let sprite = i % 5 ? sprites.wall : sprites.door;
    drawSceneSprite(sprite, i * 16, 0);
    drawSceneSprite(sprites.floor, i * 16, -sprites.floor[3]);
    drawSceneSprite(sprites.ceiling, i * 16, game.stage.ceiling);
  }
}

function drawReticle() {
  let { x, y } = game.getCastingPoint();
  let sprite = sprites.reticle;
  drawSceneSprite(sprite, x - sprite[2] / 2, y - sprite[3] / 2);

  // Subtle parabolic trajectory pips for crisp aiming
  const [vxDir, vyDir] = vectorFromAngle(game.spell.targetAngle);
  const vx = vxDir * game.spell.basePower;
  const vy = vyDir * game.spell.basePower;
  const gAcc = 100;
  ctx.save();
  for (let step = 1; step <= 5; step++) {
    const t = step * 0.14;
    const px = x + vx * t;
    const py = y + vy * t - 0.5 * gAcc * t * t;
    if (py < 0) break;
    ctx.fillStyle = `rgba(100, 232, 154, ${(0.72 - step * 0.11).toFixed(2)})`;
    ctx.fillRect((px | 0), (-py | 0) - 1, 2, 2);
  }
  ctx.restore();
}

function drawParticles() {
  for (let emitter of particleEmitters) {
    for (let particle of emitter.particles) {
      let variant = emitter.variants[particle.variant];
      let progress = particle.elapsed / particle.duration;
      let sprite = variant[progress * variant.length | 0];
      drawSceneSprite(sprite, particle.x, particle.y);
    }
  }
}
