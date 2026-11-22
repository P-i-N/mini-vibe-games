'use strict';
/* Brick Bazaar — Tech Tree, Paddle Chassis, Modular Attachments, Fever Flavours, Boss Teas & Ball Career Ranks.
   Pure data + flavour table loaded before game.js as window.BB_TECH. */
window.BB_TECH = {
  BRANCHES: [
    { id: 'striker', name: 'Striker', icon: '⚡', color: '#5ef0ff', sub: 'Kinetic paddle & ball mastery' },
    { id: 'ordnance', name: 'Ordnance', icon: '🔫', color: '#ff9a3d', sub: 'Guns, clips & barrage rigs' },
    { id: 'swarm', name: 'Swarm', icon: '🛰️', color: '#7cf2a8', sub: 'Drones, magnets & field control' },
    { id: 'tycoon', name: 'Tycoon', icon: '🪙', color: '#ffd84a', sub: 'Bazaar coin alchemy & deals' },
  ],

  // Each node sits on a 4-tier (row 0..3) grid inside its branch (col 0..1: 0.5 = centered, 0 = left split, 1 = right split).
  // tp = Tech Points cost per rank, cost = base coin cost (immune to priceIndex!).
  NODES: [
    // ---- STRIKER ----
    { id: 't_sweet', branch: 'striker', tier: 0, col: 0.5, req: [], max: 2, tp: 1, cost: 35, icon: '🎯', name: 'Wide Sweet',
      desc: (l) => `Sweet spot +${(l + 1) * 35}% wider. Pip painted it with glow-in-the-dark moss.`, note: 'Pip insists it is regulation.' },
    { id: 't_whip', branch: 'striker', tier: 1, col: 0, req: ['t_sweet'], max: 2, tp: 1, cost: 80, icon: '💨', name: 'Kinetic Ignite',
      desc: (l) => `Fast paddle swings ignite the ball (+${(l + 1) * 35}% dmg & fire trail for 3s).`, note: 'Ambrose lent us his turbo-scarf.' },
    { id: 't_smash', branch: 'striker', tier: 1, col: 1, req: ['t_sweet'], max: 2, tp: 1, cost: 80, icon: '💥', name: 'Shockwave Smash',
      desc: (l) => `Smashing a ball fires a rising shockwave cone (${l === 0 ? '1×' : '1.8×'} ball dmg) that rattles coins.`, note: 'Mind the crockery.' },
    { id: 't_ricochet', branch: 'striker', tier: 2, col: 0.5, req: ['t_whip', 't_smash'], anyReq: true, max: 2, tp: 2, cost: 160, icon: '🎱', name: 'Bank Cascade',
      desc: (l) => `Each wall bounce charges the ball +${(l + 1) * 30}% damage (stacks up to 3×).`, note: 'Geometry pays rent.' },
    { id: 't_hyper', branch: 'striker', tier: 3, col: 0.5, req: ['t_ricochet'], max: 1, tp: 3, cost: 320, cap: true, icon: '🌟', name: 'HYPER PADDLE',
      desc: () => 'CAPSTONE: Every 5th paddle bounce unleashes an Overdrive Shockwave & spawns a blazing bonus mini-ball!', note: 'Void in three parishes.' },

    // ---- ORDNANCE ----
    { id: 't_reload', branch: 'ordnance', tier: 0, col: 0.5, req: [], max: 2, tp: 1, cost: 35, icon: '⏩', name: 'Quick Loader',
      desc: (l) => `Paddle bounces shave +${(l + 1) * 45}% extra time off gun reloads.`, note: 'Greased with prime lettuce oil.' },
    { id: 't_twin', branch: 'ordnance', tier: 1, col: 0, req: ['t_reload'], max: 2, tp: 1, cost: 90, icon: '🧨', name: 'Overbarrel',
      desc: (l) => `${(l + 1) * 20}% chance any gun shot fires a bonus double-barrel round.`, note: 'Two barrels, one warranty.' },
    { id: 't_homing', branch: 'ordnance', tier: 1, col: 1, req: ['t_reload'], max: 2, tp: 1, cost: 90, icon: '🧲', name: 'Smart Clip',
      desc: (l) => `The last ${l + 2} shots of every clip deal +${(l + 1) * 40}% dmg & burst sparks on impact.`, note: 'The bullets learned to read.' },
    { id: 't_combo', branch: 'ordnance', tier: 2, col: 0.5, req: ['t_twin', 't_homing'], anyReq: true, max: 1, tp: 2, cost: 180, icon: '🧩', name: 'Synergy Rig',
      desc: () => 'Gun Combos activate at Level 4 instead of 5, and all gun damage +25%.', note: 'Duct tape is a legal fastener.' },
    { id: 't_barrage', branch: 'ordnance', tier: 3, col: 0.5, req: ['t_combo'], max: 1, tp: 3, cost: 340, cap: true, icon: '🎆', name: 'ARSENAL BARRAGE',
      desc: () => 'CAPSTONE: Every DING ×3 sweet-spot streak fires ALL owned guns in a free synchronized barrage!', note: 'Mortimer puts on earmuffs.' },

    // ---- SWARM ----
    { id: 't_dock', branch: 'swarm', tier: 0, col: 0.5, req: [], max: 2, tp: 1, cost: 35, icon: '⚙️', name: 'Turbo Dock',
      desc: (l) => `All drones & bots work ${(l + 1) * 25}% faster and hit harder.`, note: 'Fresh wind-up keys.' },
    { id: 't_botbuff', branch: 'swarm', tier: 1, col: 0, req: ['t_dock'], max: 2, tp: 1, cost: 85, icon: '📡', name: 'Paddle Link',
      desc: (l) => `Paddle bounces surge all drones (${l === 0 ? '2×' : '3×'} faster charge for 2.5s).`, note: 'Pip waves a little flag.' },
    { id: 't_magzap', branch: 'swarm', tier: 1, col: 1, req: ['t_dock'], max: 2, tp: 1, cost: 85, icon: '⚡', name: 'Static Pull',
      desc: (l) => `Every ${l === 0 ? 5 : 3} coins pulled by your magnet zap a nearby brick for ball damage.`, note: 'Coins are basically copper.' },
    { id: 't_minibot', branch: 'swarm', tier: 2, col: 0.5, req: ['t_botbuff', 't_magzap'], anyReq: true, max: 2, tp: 2, cost: 165, icon: '🛸', name: 'Capsule Drone',
      desc: (l) => `Catching any capsule spawns ${l + 1} temporary laser striker orb(s) for 12s.`, note: 'Free with every wrapper.' },
    { id: 't_hive', branch: 'swarm', tier: 3, col: 0.5, req: ['t_minibot'], max: 1, tp: 3, cost: 320, cap: true, icon: '🐝', name: 'HIVE MIND',
      desc: () => 'CAPSTONE: Every sweet-spot DING makes all active drones & orbs fire a synchronized prism laser!', note: 'Union-approved laser show.' },

    // ---- TYCOON ----
    { id: 't_mint', branch: 'tycoon', tier: 0, col: 0.5, req: [], max: 2, tp: 1, cost: 35, icon: '📈', name: 'Brick Interest',
      desc: (l) => `Coins that rested on a brick pay +${(l + 1) * 35}% extra when caught.`, note: 'Compounded daily, loosely.' },
    { id: 't_fat', branch: 'tycoon', tier: 1, col: 0, req: ['t_mint'], max: 2, tp: 1, cost: 85, icon: '💰', name: 'Fat Forge',
      desc: (l) => `Coins merge into Fat Coins at ${l === 0 ? 4 : 3} coins (instead of 5) & fat toss pays +50%.`, note: 'Heavier pockets, louder clinks.' },
    { id: 't_bounty', branch: 'tycoon', tier: 1, col: 1, req: ['t_mint'], max: 2, tp: 1, cost: 85, icon: '📌', name: 'Pin Bounty',
      desc: (l) => `Pip bullseyes erupt in +${(l + 1) * 3} bonus coins & grant +${(l + 1) * 10}% Fever.`, note: 'Pip gets 2% in crumbs.' },
    { id: 't_deals', branch: 'tycoon', tier: 2, col: 0.5, req: ['t_fat', 't_bounty'], anyReq: true, max: 1, tp: 2, cost: 170, icon: '🏷️', name: 'VIP Bazaar Pass',
      desc: () => '+2 extra shop sales every visit & sales cut prices by 40% instead of 30%.', note: 'Stamped in purple slime.' },
    { id: 't_midas', branch: 'tycoon', tier: 3, col: 0.5, req: ['t_deals'], max: 1, tp: 3, cost: 340, cap: true, icon: '👑', name: 'MIDAS CANNON',
      desc: () => 'CAPSTONE: Every 6th coin caught fires a piercing Golden Bolt straight up for 2× ball damage!', note: 'Literally throwing money at bricks.' },
  ],

  // 5 Paddle Chassis Evolutions — each upgradeable Lv 1..3 in the Paddle Lab.
  CHASSIS: [
    { id: 'mk1', name: 'MK-I Bazaar Plank', icon: '🪵', at: 1, cost: 0, upCost: 60, upTp: 1, wMul: 1.0, speed: 1.0, color: '#5ef0ff', trim: '#2f8cff',
      perk: 'Balanced classic hull. Upgrading widens hull (+8%/lv) & boosts sweet-spot damage.',
      lore: 'Mortimer carved it from a crate marked DO NOT CARVE.' },
    { id: 'mk2', name: 'MK-II Mag-Rail Sled', icon: '🚄', at: 4, cost: 110, tp: 1, upCost: 90, upTp: 1, wMul: 1.02, speed: 1.45, color: '#7cf2ff', trim: '#ff5ea8',
      perk: 'Twin thrusters! +45% snappier speed, easier Wall Thumps & speed afterimage catches coins.',
      lore: 'Stolen off Ambrose when he stopped to blink.' },
    { id: 'mk3', name: 'MK-III Parabolic Dish', icon: '📡', at: 8, cost: 180, tp: 2, upCost: 120, upTp: 1, wMul: 1.08, speed: 1.1, color: '#c48bff', trim: '#5ef0ff',
      perk: 'Curved dish bends outer-edge balls safely inward, +25% wider sweet spot & taller coin scoop.',
      lore: 'Picks up three radio stations and loose change.' },
    { id: 'mk4', name: 'MK-IV Pinball Flipper', icon: '🎰', at: 13, cost: 260, tp: 2, upCost: 160, upTp: 1, wMul: 1.06, speed: 1.2, color: '#ffe680', trim: '#ff7a3d',
      perk: 'SUPER FLIP: Tap near a bounce to kick the paddle upward (+35% ball speed, wider smash window & pierce!).',
      lore: 'Spring-loaded with three salvaged sofa coils.' },
    { id: 'mk5', name: 'MK-V Dreadnought', icon: '🚀', at: 20, cost: 400, tp: 3, upCost: 220, upTp: 2, wMul: 1.24, speed: 1.05, color: '#ffd84a', trim: '#7cf2a8',
      perk: 'Wide armored flight deck, regenerating 1-hit Energy Shield every 18s & +30% attachment power!',
      lore: 'Too wide for the alley. Mortimer knocked down a lamppost.' },
  ],

  SLOTS: [
    { id: 'left', name: 'Left Mount', icon: '⬅️', hint: 'Bolted to the port shoulder' },
    { id: 'right', name: 'Right Mount', icon: '➡️', hint: 'Bolted to the starboard shoulder' },
    { id: 'core', name: 'Underbelly Core', icon: '⬇️', hint: 'Mounted beneath the hull' },
    { id: 'tips', name: 'Wing Tips', icon: '↔️', hint: 'Capped onto both paddle ends' },
  ],

  // 12 Modular Visible Paddle Attachments (3 per hardpoint).
  ATTACHMENTS: [
    // LEFT MOUNT
    { id: 'att_saw', slot: 'left', icon: '🪚', name: 'Saw-Launcher', at: 3, cost: 95, tp: 1, color: '#ffd6a0',
      desc: 'Fires a spinning mini buzz-saw straight up on every 3rd paddle bounce.',
      lore: 'Pip refuses to sit on the left side.' },
    { id: 'att_cryo', slot: 'left', icon: '❄️', name: 'Cryo Emitter', at: 6, cost: 135, tp: 1, color: '#8ee8ff',
      desc: 'Projects a visible frost cone on the left that slows enemy shots by 55% and chills passing balls into ice.',
      lore: 'Made from an upside-down fridge.' },
    { id: 'att_jar', slot: 'left', icon: '🏺', name: 'Mortimer’s Tip Jar', at: 2, cost: 75, tp: 1, color: '#ffe680',
      desc: 'Glass jar bolted to your paddle! Coins caught on the left fill it (up to ×3!). Wall Thump to bank safely — foe hits shatter it!',
      lore: 'Labelled: FOR LETTUCE (STRICTLY).' },

    // RIGHT MOUNT
    { id: 'att_prism', slot: 'right', icon: '🔮', name: 'Prism Turret', at: 5, cost: 120, tp: 1, color: '#ff7cf0',
      desc: 'Every ball bouncing off the right half fires a piercing rainbow laser beam straight up!',
      lore: 'Cut from a chandelier that fell off a cart.' },
    { id: 'att_tesla', slot: 'right', icon: '⚡', name: 'Tesla Pylon', at: 7, cost: 150, tp: 1, color: '#9ab8ff',
      desc: 'Moving the paddle fast charges the coil; at 100% it chain-zaps 2 bricks or foes with lightning!',
      lore: 'Static cling, weaponised.' },
    { id: 'att_mortar', slot: 'right', icon: '💣', name: 'Pip’s Mortar', at: 4, cost: 110, tp: 1, color: '#ff9a3d',
      desc: 'Every sweet-spot DING lobs an explosive mortar shell at a pinned or random brick!',
      lore: 'Fires acorns, pebbles, and strongly worded notes.' },

    // CORE / UNDERBELLY
    { id: 'att_grav', slot: 'core', icon: '🌌', name: 'Gravity Well', at: 5, cost: 130, tp: 1, color: '#b47cff',
      desc: 'Glowing purple vortex gently curves falling balls toward the paddle center and vacuums nearby coins.',
      lore: 'Slightly bends light and spoons.' },
    { id: 'att_burn', slot: 'core', icon: '🔥', name: 'Afterburner', at: 6, cost: 140, tp: 1, color: '#ff6b3d',
      desc: 'Blazing jet trail underneath! Every Wall Thump launches 2 scorching fireballs straight up the walls.',
      lore: 'Smells faintly of burnt toast.' },
    { id: 'att_furnace', slot: 'core', icon: '🏭', name: 'Coin Furnace', at: 3, cost: 100, tp: 1, color: '#ffb02e',
      desc: 'Every 8 coins caught superheats the hull — your next ball bounce becomes an explosive Fireball!',
      lore: 'Warm coins are happier coins.' },

    // WING TIPS
    { id: 'att_spring', slot: 'tips', icon: '🌀', name: 'Spring Coils', at: 3, cost: 95, tp: 1, color: '#ff9a3d',
      desc: 'Coiled springs on both tips compress on edge bounces and launch the ball as a scorching Fireball!',
      lore: 'BOING is a technical term.' },
    { id: 'att_bumper', slot: 'tips', icon: '🎯', name: 'Pinball Bumpers', at: 6, cost: 145, tp: 1, color: '#ff5ea8',
      desc: 'Neon arcade bumpers on both ends: tip bounces deal +100% damage, ring loudly, and spray 3 coins!',
      lore: 'Salvaged from the 1984 Bazaar Arcade.' },
    { id: 'att_blades', slot: 'tips', icon: '⚔️', name: 'Plasma Blades', at: 9, cost: 185, tp: 2, color: '#5ef0ff',
      desc: 'Twin energy blades extend ±14px past the hull (+width) and slice falling enemy shots in half!',
      lore: 'Also great for slicing cabbages.' },
  ],

  // 5 Rotating Fever Flavours
  FEVERS: [
    { id: 'pinball', name: 'PINBALL FEVER!', icon: '🎰', color: '#ff5ea8', desc: 'Neon wall bumpers! Wall hits spit coins!' },
    { id: 'disco', name: 'DISCO FEVER!', icon: '🪩', color: '#c48bff', desc: 'Hit bricks on the beat for 2.5× shatter waves!' },
    { id: 'boulder', name: 'BOULDER FEVER!', icon: '🪨', color: '#ffb02e', desc: 'Giant 2× balls smash straight through weak bricks!' },
    { id: 'monsoon', name: 'THUMBTACK MONSOON!', icon: '📌', color: '#5ef0ff', desc: 'Pip throws 4 pins! Bullseyes chain lightning!' },
    { id: 'tea', name: 'ANTIGRAVITY TEA!', icon: '🫖', color: '#7cf2a8', desc: 'Coins float upward in slow arcs & balls curve to them!' },
  ],

  // 4 Pre-Boss Tea Sabotages
  TEAS: [
    { id: 'decaf', icon: '🌼', name: 'Decaf Chamomile', cost: 45,
      desc: 'Boss moves 30% slower and occasionally yawns, pausing attacks for 2s.',
      sip: 'Mmm... chamomile... *YAWN*' },
    { id: 'pepper', icon: '🌶️', name: 'Mortimer’s Ghost Pepper', cost: 65,
      desc: 'Boss panics & sneezes every 5s, blasting its own brick shields for heavy damage!',
      sip: 'HOT! HOT! ACHOOO!!' },
    { id: 'sherbet', icon: '🍋', name: 'Fizzy Sherbet', cost: 55,
      desc: 'Boss hiccups every 5.5s, spilling 4 fat coins straight out of its pockets!',
      sip: '*HIC!* My pockets! *HIC!*' },
    { id: 'mystery', icon: '🫖', name: 'Mystery Teabag (Free!)', cost: 0,
      desc: 'Found behind the kettle. Random chaotic effect on the boss!',
      sip: 'What IS in this brew?!' },
  ],

  // The Ball Grows Up (Gerald's Career Arc)
  BALL_RANKS: [
    { hits: 0, title: 'Intern', dmg: 1.0 },
    { hits: 20, title: 'Junior Bouncer', dmg: 1.15, color: '#5ef0ff', icon: '🧢' },
    { hits: 50, title: 'Senior Partner', dmg: 1.35, color: '#ffe680', icon: '🧐' },
    { hits: 90, title: 'Chairman', dmg: 1.6, color: '#ff9a3d', icon: '👑' },
  ],

  // Relic Tier Visual Metadata
  RELIC_TIERS: {
    common: { label: 'COMMON', color: '#9aa3d6', border: '#ffffff33', bg: 'linear-gradient(160deg, #21264a, #141833)' },
    rare:   { label: 'RARE',   color: '#5ef0ff', border: '#5ef0ff88', bg: 'linear-gradient(160deg, #163052, #121a38)' },
    mythic: { label: 'MYTHIC', color: '#ffd84a', border: '#ffd84acc', bg: 'linear-gradient(160deg, #422b16, #211636)' },
    cursed: { label: 'CURSED', color: '#ff6b9d', border: '#ff4f8baa', bg: 'linear-gradient(160deg, #3f1632, #1a122e)' },
  },
};
