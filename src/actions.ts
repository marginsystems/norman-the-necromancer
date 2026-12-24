import * as sprites from "./sprites.json";
import * as fx from "./fx";
import { Damage, Death, GameObject } from "./game";
import { clamp, randomFloat, randomInt, vectorFromAngle } from "./helpers";
import { Corpse, Spell, Skeleton } from "./objects";
import { CORPSE, LIVING, MOBILE, PLAYER } from "./tags";
import { playCastSfx, playHitSfx, playHurtSfx, playResurrectSfx } from "./sounds";
import { recordKill, recordResurrect } from "./owa-ui";

export function Damage(
  object: GameObject,
  amount: number,
  dealer?: GameObject,
) {
  let damage: Damage = { amount, dealer };
  object.onDamage(damage);
  if (damage.amount > 0) {
    if (object.is(PLAYER)) playHurtSfx();
    else if (object.is(LIVING)) playHitSfx();
  }
  object.hp = clamp(object.hp - damage.amount, 0, object.maxHp);
  if (!object.hp) Die(object, dealer);
}

export function Die(object: GameObject, killer?: GameObject) {
  let death: Death = {
    object,
    killer,
    souls: object.souls,
  };

  if (object.is(MOBILE)) {
    let center = object.center();

    fx
      .bones()
      .extend(center)
      .burst(2 + randomInt(3))
      .remove();

    for (let ritual of game.rituals) {
      ritual.onDeath?.(death);
    }

    if (randomFloat() <= object.corpseChance) {
      game.spawn(Corpse(), center.x, center.y);
    }

    game.addSouls(death.souls);
    if (object.is(LIVING)) recordKill(death.souls || object.maxHp || 5);
  }

  object.onDeath(death);

  game.despawn(object);
}

let castAnimationTimeout = 0;
let castGroupId = 1;

export function Cast() {
  let { spell, player } = game;

  if (spell.casts === 0) return;
  spell.casts--;
  playCastSfx();

  player.sprite = sprites.norman_arms_up;
  clearTimeout(castAnimationTimeout);
  castAnimationTimeout = window.setTimeout(() => player.sprite = sprites.norman_arms_down, 500);

  let power = spell.basePower;
  // Spread around the aim, so a single skull flies along the arc on screen and not 3 degrees below it.
  let targetAngle = spell.targetAngle - ((spell.shotsPerRound - 1) * spell.shotOffsetAngle) / 2;
  let groupId = castGroupId++;

  for (let j = 0; j < spell.shotsPerRound; j++) {
    let projectile = Spell();
    let angle = targetAngle + j * spell.shotOffsetAngle;
    let [vx, vy] = vectorFromAngle(angle);
    let { x, y } = game.getCastingPoint();
    projectile.x = x - projectile.sprite[2] / 2;
    projectile.y = y - projectile.sprite[3] / 2;
    projectile.vx = vx * power;
    projectile.vy = vy * power;
    projectile.groupId = groupId;
    game.spawn(projectile);
    game.onCast(projectile);
  }
}

export function Resurrect() {
  if (game.ability.timer < game.ability.cooldown) {
    return;
  }

  game.ability.timer = 0;

  for (let ritual of game.rituals) {
    ritual.onResurrect?.();
  }

  let corpses = game.objects.filter(object => object.is(CORPSE));
  if (corpses.length > 0) {
    playResurrectSfx();
    recordResurrect(corpses.length);
  }

  for (let corpse of corpses) {
    game.despawn(corpse);

    let unit = Skeleton();
    game.spawn(unit, corpse.x, 0);
    fx.resurrect(unit).burst(10).remove();

    for (let ritual of game.rituals) {
      ritual.onResurrection?.(unit);
    }
  }
}
