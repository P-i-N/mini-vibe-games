'use strict';
/* Brick Bazaar - a one-handed brick breaker with a coin shop.
   Controls: drag / move the mouse to steer, tap / click to launch. Everything else is automatic.
   Sound is in audio.js, the campaign maps are in levels.js. */
(() => {
  const W = 480, H = 800;
  const HUD_H = 64;
  const PADDLE_Y = H - 115, PADDLE_H = 14;
  const GOALIE_Y = H - 62, NET_Y = H - 26;
  const COLS = 10, BW = 44, BH = 20, GAP = 2;
  const LEFT = (W - (COLS * (BW + GAP) - GAP)) / 2, TOP = 82;
  const SAVE_KEY = 'brickbazaar.save.v1', BEST_KEY = 'brickbazaar.best.v1', MUTE_KEY = 'brickbazaar.mute', MUSIC_KEY = 'brickbazaar.musicoff', META_KEY = 'brickbazaar.meta.v1';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const wrap = document.getElementById('wrap');
  const ov = document.getElementById('overlay');
  const pauseBtn = document.getElementById('pauseBtn');

  // ---------- storage helpers ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };

  // ---------- sizing ----------
  // The canvas covers the whole window. The field of W x H is in its centre, at the largest scale that fits, and the
  // menus (#wrap) have the size of the field. The rest of the window is margin: it shows the background and it takes
  // touches. offX, offY = the corner of the field in CSS px; padX, padY = the margins in field units.
  const CANVAS_PX = 8e6;
  let scale = 1, dpr = 1, offX = 0, offY = 0, padX = 0, padY = 0;
  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    scale = Math.min(vw / W, vh / H);
    dpr = Math.min(window.devicePixelRatio || 1, 2.5, Math.sqrt(CANVAS_PX / (vw * vh)));
    const cw = Math.floor(W * scale), ch = Math.floor(H * scale);
    canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    wrap.style.width = cw + 'px'; wrap.style.height = ch + 'px';
    wrap.style.fontSize = Math.max(11, 16 * scale) + 'px';
    const r = wrap.getBoundingClientRect();
    offX = Math.max(0, r.left); offY = Math.max(0, r.top); padX = offX / scale; padY = offY / scale;
  }
  // The bottom of the window in field units. What falls is gone below it.
  const bottom = () => H + padY;
  function fillView() { ctx.fillRect(-padX, -padY, W + 2 * padX, H + 2 * padY); }
  window.addEventListener('resize', resize);
  resize();

  // ---------- audio (synthesis lives in audio.js) ----------
  const A = window.BBAudio, sfx = A.sfx;
  let muted = store.get(MUTE_KEY, false), musicOff = store.get(MUSIC_KEY, false);
  A.setSfx(!muted); A.setMusic(!musicOff);
  const audio = () => A.init();
  function buzz(pattern) { if (!muted && navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* ignore */ } } }

  // ---------- utils ----------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rr(x, y, w, h, r, c = ctx) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  // ---------- shop catalogue ----------
  // Guns fire by themselves from a clip and reload when the clip is empty. There is no ammo to buy.
  // rate = seconds between shots, clip = shots per clip, reload = seconds, dmg = base damage.
  const GUNS = {
    blaster: { name: 'Pea Blaster', icon: '🔫', rate: 0.42, clip: 16, reload: 5, dmg: 1, color: '#7cf2ff' },
    scatter: { name: 'Fan Cannon', icon: '🎆', rate: 1.5, clip: 5, reload: 6, dmg: 1, color: '#b9ff6b' },
    laser: { name: 'Prism Lance', icon: '🔆', rate: 1.4, clip: 6, reload: 5.5, dmg: 2, color: '#ff7cf0' },
    rocket: { name: 'Pop Rockets', icon: '🚀', rate: 2.2, clip: 3, reload: 7, dmg: 2, color: '#ffb14a' },
    arc: { name: 'Arc Coil', icon: '⚡', rate: 1.6, clip: 5, reload: 6, dmg: 2, color: '#9ab8ff' },
    saw: { name: 'Buzz Saw', icon: '🪚', rate: 3.5, clip: 2, reload: 8, dmg: 1, color: '#ffd6a0' },
    duck: { name: 'Duck Mortar', icon: '🦆', rate: 3.2, clip: 2, reload: 8, dmg: 2, color: '#ffe94a' },
    yoyo: { name: 'Yo-Yo', icon: '🪀', rate: 4.2, clip: 2, reload: 8, dmg: 1, color: '#ff8fd0' },
  };
  // What each gun does at each of its seven levels. Levels 6 and 7 come from the Gun Workshop: level 6 is the
  // SUPER shot at the end of every clip, level 7 makes it ULTRA. Every level adds a rule that shows on screen.
  const GUN_TEXT = {
    blaster: ['Twin shots from the paddle tips.',
      'Tracer: every fourth volley is fat peas that hit twice as hard.',
      'A third shot from the centre.',
      'Ricochet: a pea that reaches the ceiling comes back down at an angle.',
      'Popcorn: a shot that breaks a brick splits in two.',
      'LAST PEA: every clip ends with a fat pea that bounces from brick to brick.',
      'PEA-POCALYPSE: three Last Peas, and every brick that they hit fires a pea straight up.'],
    scatter: ['Sprays a fan of pellets.',
      'Pellets bounce off the walls.',
      'Double tap: a second fan follows each shot.',
      'Flak: a pellet that burns out pops into three small ones.',
      'Pellets pierce one brick and knock coins off the bricks.',
      'SNEEZE: every clip ends with your ball spraying pellets all around.',
      'HAY FEVER: every ball sneezes twice, and the paddle sneezes on each fifth bounce.'],
    laser: ['A beam that cuts through bricks.',
      'Mirror: a beam that reaches the ceiling comes back as two rays.',
      'Two beams.',
      'Sweep: two slanted beams join each shot and bounce off the walls.',
      'Three beams. A beam that stops splits into two rays.',
      'PRISM: every clip ends with a beam into your ball, and the ball throws eight rays.',
      'DISCO BALL: sixteen rays. Then your ball throws a ray at every brick that it hits, for six seconds.'],
    rocket: ['Rockets blast everything near the impact.',
      'Double barrel: two rockets per shot.',
      'Rockets steer to a target.',
      'Reusable: the empty rocket falls back down. Catch it, and it flies again.',
      'Firework: each blast throws five sparks.',
      'BIG BERTHA: every clip ends with one huge, slow rocket.',
      'GRAND FINALE: Big Bertha, and then eight rockets rise from the whole floor.'],
    arc: ['Chain lightning that never misses.',
      'Fork: the end of a chain splits in two.',
      'Two chains.',
      'Static: a struck brick stays charged. Your ball sets it off, and it zaps its neighbours.',
      'Three chains. Each second shot starts at your ball.',
      'COIN CIRCUIT: every clip ends with lightning through every coin that lies on a brick.',
      'THUNDERHEAD: a storm cloud moves in. Each paddle bounce calls three bolts from it.'],
    saw: ['A saw disc bounces around and cuts bricks.',
      'Sparks: a disc throws sparks from every wall that it hits.',
      'A bigger disc that lasts longer.',
      'Splinter: a disc that runs out breaks into two small ones.',
      'Two discs. Catch a disc with the paddle to rev it up.',
      'MEGA SAW: every clip ends with a giant disc that cuts through everything but stone.',
      'TIMBER: two Mega Saws, and each one bursts into six discs at the end.'],
    duck: ['Lobs a rubber duck that explodes on every bounce.',
      'One more bounce, and each blast knocks the coins off the bricks.',
      'Each bounce drops a duckling.',
      'Bounce Pad: a duck that falls on your paddle boings back up for one more blast.',
      'Bigger blasts, one more bounce, and the ducklings bounce too.',
      'DUCK RIDER: every clip ends with a duck on your ball. Each brick that the ball hits goes QUACK.',
      'MIGRATION: seven ducks fly across in a V and drop eggs on the bricks.'],
    yoyo: ['A yo-yo on a string. It follows your paddle, grinds the first brick that it meets and brings coins back down.',
      'A bigger yo-yo that grinds faster.',
      'Around the World: at its first brick it swings a loop and hits every brick near it.',
      'Sleeper: it grinds longer and carries more coins.',
      'Walk the Dog: when its brick breaks, it rolls on to the next column. Twice.',
      "CAT'S CRADLE: every clip ends with two more yo-yos.",
      'SPIDER WEB: four more yo-yos, and the strings between them cut the bricks that they cross.'],
  };
  const SUPER_LV = 6, ULTRA_LV = 7;
  function gunDesc(g, l) {
    const t = GUN_TEXT[g];
    if (!l) return t[0] + ' Fires by itself. Paddle bounces reload it.';
    const next = l < ULTRA_LV ? ` Level ${l + 1}: ${t[l]}` : ` ${t[ULTRA_LV - 1]}`;
    return `${l < ULTRA_LV ? t[0] + ' Each level: faster and stronger.' : 'ULTRA.'}${next}${l >= 5 && l >= gunMax() && gunMax() < ULTRA_LV ? ' The Gun Workshop allows a higher level.' : ''}`;
  }
  // Two guns at level COMBO_LV work together.
  const COMBO_LV = 5;
  const COMBOS = [
    { id: 'tesla', a: 'saw', b: 'arc', icon: '🌩️', name: 'Tesla Saw', text: 'Arc lightning goes through a saw disc first, and jumps two bricks farther.' },
    { id: 'jetduck', a: 'duck', b: 'rocket', icon: '🛩️', name: 'Jet Duck', text: 'Every QUACK launches a small rocket that steers to a target.' },
    { id: 'glitter', a: 'laser', b: 'scatter', icon: '🌈', name: 'Glitter Storm', text: 'Each shot of the Prism Lance comes with three rainbow pellets.' },
    { id: 'eelduck', a: 'arc', b: 'duck', icon: '🐟', name: 'Eel Duck', text: 'Every QUACK sends a chain of lightning out of the blast.' },
    { id: 'discosaw', a: 'laser', b: 'saw', icon: '🪩', name: 'Disco Saw', text: 'A beam that hits a saw disc is split into four rays by the teeth.' },
    { id: 'splinters', a: 'scatter', b: 'saw', icon: '🪵', name: 'Splinters', text: 'A disc that breaks a brick sprays three pellets out the back.' },
    { id: 'rod', a: 'laser', b: 'arc', icon: '🔌', name: 'Lightning Rod', text: 'Each lightning chain ends in a beam that shoots up from its last brick.' },
    { id: 'duckdown', a: 'scatter', b: 'duck', icon: '🪶', name: 'Duck Down', text: 'Every QUACK sheds four feather pellets that drift down on the bricks.' },
    { id: 'peaspark', a: 'blaster', b: 'arc', icon: '✨', name: 'Pea Spark', text: 'A fat pea carries a spark: its hit chains on to two more targets.' },
    { id: 'spintop', a: 'saw', b: 'yoyo', icon: '🌀', name: 'Spinning Top', text: 'The yo-yo has teeth: when it breaks a brick, it climbs on to the next.' },
    { id: 'pulltoy', a: 'duck', b: 'yoyo', icon: '🧸', name: 'Pull Toy', text: 'The yo-yo drags a rubber duck. It quacks at every brick that the yo-yo grinds.' },
    { id: 'rocketsaw', a: 'rocket', b: 'saw', icon: '🛞', name: 'Rocket Saw', text: 'A rocket that touches a disc straps on: double speed, and a blast at the end.' },
    { id: 'peamill', a: 'blaster', b: 'saw', icon: '🌪️', name: 'Pea Mill', text: 'A pea that hits a saw disc is shredded into three fast pellets.' },
    { id: 'livestring', a: 'arc', b: 'yoyo', icon: '🎸', name: 'Live String', text: 'Lightning runs up the yo-yo string and chains on from the yo-yo.' },
  ];
  const TECH = window.BB_TECH || { BRANCHES: [], NODES: [], CHASSIS: [], SLOTS: [], ATTACHMENTS: [], FEVERS: [], TEAS: [], BALL_RANKS: [], RELIC_TIERS: {} };
  const techLv = (id) => (run && run.tech ? run.tech[id] || 0 : 0);
  const comboReq = () => (techLv('t_combo') ? COMBO_LV - 1 : COMBO_LV);
  const comboOn = (c) => lv('gun_' + c.a) >= comboReq() && lv('gun_' + c.b) >= comboReq();
  const combo = (id) => comboOn(COMBOS.find((c) => c.id === id));
  const CATS = [
    { id: 'weap', name: '🔫 Guns' }, { id: 'drone', name: '🛰️ Drones' }, { id: 'gear', name: '🧲 Gear' },
    { id: 'ball', name: '⚪ Ball' }, { id: 'eco', name: '🪙 Coins' }, { id: 'blimp', name: '🎈 Blimps' },
    { id: 'wild', name: '🎲 Wild' }, { id: 'arcade', name: '🎪 Arcade' }, { id: 'dark', name: '🌶️ Spicy' }, { id: 'up', name: '⬆️ Upstairs' },
  ];
  // The late game: seals now open at level 10 so the Upstairs Relic Forge shines throughout the run.
  const SEAL_FROM = 10, SET_FROM = 20, FLARE_FROM = 20, BOY_FROM = 22;
  // Pip and his pins; the rules are at "Pip and his pins".
  // Coins are objects in the field: the bricks stop them. See coinVsBricks.
  const COIN_R = 7, COIN_BOUNCE = 0.3, COIN_REST_V = 40; // radius, share of the speed that a bounce keeps, the speed below which a coin comes to rest
  const COIN_HOP = 150; // speed of the hop of a coin when its brick is hit
  const FAT_N = 5, FAT_K = 1.4, FAT_CRACK_S = 2, FAT_CRACK_K = 0.2, FAT_FALL = 500; // fat coin: coins that merge, value factor, seconds between cracks, share of the brick health per crack, fall speed
  const RATTLE_W = 30, RATTLE_K = 0.35; // Rattle Smash: half width of the cone at the paddle, and its growth per px of height
  const QUAKE_S = 6, QUAKE_FROM = 20; // the capsule Quake
  const AUCTION_S = 12, AUCTION_BID = 3, AUCTION_STEP = 2, AUCTION_MAX = 20; // Going Once: length, first price, rise per second, top price (in coins)
  const STAMPEDE_S = 8, STAMPEDE_V = 70, STAMPEDE_MIN = 3; // Penny Stampede: length, walk speed, coins on bricks that it needs
  const HAPPY_EVERY = 15, HAPPY_S = 3; // HAPPY HOUR: seconds between bells, seconds of triple coins
  // Soap Suds: a coin that drops floats up in a bubble for SUDS_LIFE seconds. A ball that pops the bubble doubles the coin.
  const SUDS_S = 10, SUDS_LIFE = 5, SUDS_V = 45, SUDS_R = 13, SUDS_ARM = 0.5; // SUDS_ARM = seconds before a ball can pop a new bubble
  // Barnacle Ball: a ball takes the coins that it touches, up to BARN_MAX. Each one adds BARN_K to its damage. A
  // paddle bounce banks them; a sweet-spot hit banks them double. A ball that is lost takes them with it.
  const BARN_S = 14, BARN_MAX = 8, BARN_K = 0.15, BARN_REACH = 4;
  // Low-Gravity Lunch: the share of the gravity that is left, and the share of the ball speed
  const MOON_S = 12, MOON_G = 0.25, MOON_BALL = 0.75;
  // Bricks with manners of their own: [type, first level]. A level gets one or two of a type with the chance ODD_CHANCE.
  const ODD_BRICKS = [['pillow', 14], ['jelly', 18], ['gobble', 22]], ODD_CHANCE = 0.4;
  const JELLY_V = 260, GOBBLE_K = 1.5, GOBBLE_COINS = 12, PILLOW_CELLS = 2, PILLOW_PUSH = 80, PILLOW_GAP = 0.25;
  // Old Lumpy: one brick in each level. He gets a plaster for each level in which he broke; from LUMPY_PENSION he pays.
  const LUMPY_FROM = 4, LUMPY_PENSION = 45, LUMPY_PAY = 2;
  const LUMPY_OW = ['Ow.', 'Again?', 'Every level. Every level.', 'I have a family. They are also bricks.', 'Mind the plaster.', 'Why always me?'];
  // Penny Toss: a tap just before a fat coin lands on the paddle throws it back up and doubles it, TOSS_MAX times.
  const TOSS_MAX = 3, TOSS_TAP = 0.25, TOSS_V = 430, TOSS_HINT = 170;
  // Wall Thump: the paddle hits a side wall faster than THUMP_V px/s. The bricks in the THUMP_COLS columns at that
  // wall crack and drop their coins. THUMP_S = seconds until the next one.
  const THUMP_FROM = 10, THUMP_V = 650, THUMP_S = 3, THUMP_COLS = 2;
  // A served ball has a name. A ball with GRAVE_HITS hits or more gets a gravestone when it is lost.
  const GRAVE_HITS = 30, GRAVE_S = 5;
  const BALL_NAMES = ['Gerald', 'Doris', 'Kevin', 'Mildred', 'Stanley', 'Brenda', 'Nigel', 'Agnes', 'Trevor', 'Maureen', 'Clive', 'Edna'];
  const PIN_S = 12, PIN_GAP = 6, COFFEE_K = 0.25, JITTER_K = 1 / 3; // pins: life, seconds until the next one, cut of that time per coffee, both times on Too Much Coffee
  const BULL_K = 3, BULL_CAPSULE = 5, DARE_BULLS = 3; // bullseye: damage factor, each n-th one drops a capsule, count for the dare
  const TACK_RAD = 46; // radius of the blast of a Blasting Tack
  const BOUNCE_K = 1.08; // bounce angle in rad for each unit of hit offset on the paddle
  const AIM_MAX = 1.0, AIM_OFF = 0.8, AIM_SPREAD = 0.05; // Pip at the wheel: flattest shot in rad, farthest hit offset, random spread in rad
  const AUTO_SPEED = 620, LAZY = 0.7, PIP_WAIT = 0.5, PIP_S = 10; // Pip at the wheel: px/s, the offset that he accepts with no pin, seconds with no input until he steers, seconds of the capsule
  const SPILL_HECKLE = 12; // coins that fall past the paddle in one level before the shopkeeper speaks
  const PIP_GAP = 9; // seconds between two lines of Pip
  const CALL_FROM = 24, CALL_CHANCE = 0.3; // a called pin: "off the wall first" pays double
  const BLIMP_PIN = 0.5; // chance that Pip pins a loot blimp when one comes
  const JAR_PINS = 4, JAR_GAP = 0.4, JAR_S = 10; // Tack Jar: extra pins, seconds between them, length
  const RAKE_K = 0.2; // Brick Rake: extra value of a coin that lay on a brick, per level
  const WHIP_V = 900; // Whip Bounce: paddle speed in px/s that gives the ball double damage
  const HOLSTER_FROM = 21; // first level of the dare that switches guns and drones off
  const EVENT_CHANCE = 0.3, FILM_S = 9, BINGO_S = 15, BINGO_PAY = 12, COFFEE_S = 8; // mid-level events
  const PARCEL_FROM = 5, PARCEL_AT = 40; // the slow parcel: ordered at, arrives at
  const magnetR = (l) => (l ? 60 + 22 * l : 0); // reach of the coin magnet in px, from the centre of the paddle
  // The capstones; see CAPS.
  const TIP_OFF = 0.8, TIP_S = 2; // Spring Tips: the tip starts at this share of the half width; seconds of the fireball
  const LODE_S = 2, LODE_V = 520; // Lodestone: seconds, speed of the coins in px/s
  const LUCK_EVERY = 25, LUCK_FAT = 6; // Lucky Brick: each n-th brick, value of the fat coin in coins
  const CRIT_JUMP = 80, COMET_AT = 20, DOSE_EVERY = 4, KICK_S = 2.5;
  const CHILL_K = 0.12, CHILL_H = 130; // Chill Field: cut of the ball speed per level, height of the field above the paddle
  // Ball and Chain: distance between links, reach of a link, share of the ball damage, seconds between two hits on one brick
  const TAIL_LINK = 9, TAIL_R = 5, TAIL_K = 0.25, TAIL_CD = 0.3;
  const BOY_S = 1.5, BOY_SAVES = 2, BOY_WAGE = 0.06; // ball boy: the tap window, saves per level, wage share of the clear bonus
  // at = the level from which the shop stocks the item. A new player sees three items; two or three more arrive per level.
  // Normal items are upgrades: level lv(id), cost base * grow^level, up to max.
  // Wild items have their own price() and use(); full() says when they are not for sale.
  const ITEMS = [
    { id: 'gun_blaster', at: 3, cat: 'weap', gun: 'blaster', max: 5, base: 40, grow: 1.9 },
    { id: 'gun_scatter', at: 7, cat: 'weap', gun: 'scatter', max: 5, base: 120, grow: 1.9 },
    { id: 'gun_laser', at: 10, cat: 'weap', gun: 'laser', max: 5, base: 130, grow: 1.9 },
    { id: 'gun_rocket', at: 13, cat: 'weap', gun: 'rocket', max: 5, base: 170, grow: 1.9 },
    { id: 'gun_arc', at: 16, cat: 'weap', gun: 'arc', max: 5, base: 230, grow: 1.9 },
    { id: 'gun_saw', at: 21, cat: 'weap', gun: 'saw', max: 5, base: 260, grow: 1.9 },
    { id: 'gun_duck', at: 26, cat: 'weap', gun: 'duck', max: 5, base: 300, grow: 1.9 },
    { id: 'gun_yoyo', at: 30, cat: 'weap', gun: 'yoyo', max: 5, base: 380, grow: 1.9 },
    { id: 'rounds', at: 12, cat: 'weap', icon: '🎯', name: 'Hardened Rounds', max: 4, base: 150, grow: 2.2,
      desc: (l) => `All guns and drone shots deal +${(l + 1) * 35}% damage.`, req: () => ownsAnyGun() || lv('d_orbit') > 0, reqText: 'Needs a gun' },
    { id: 'belt', at: 7, cat: 'weap', icon: '🎒', name: 'Ammo Belt', max: 4, base: 70, grow: 1.8,
      desc: (l) => `Clips hold ${(l + 1) * 25}% more shots, and reloads are ${Math.round((1 - Math.pow(RELOAD_CUT, l + 1)) * 100)}% shorter.`, req: () => ownsAnyGun(), reqText: 'Needs a gun' },
    { id: 'echo', at: 22, cat: 'weap', icon: '📣', name: 'Echo Chamber', max: 4, base: 320, grow: 1.9,
      desc: (l) => { const n = ECHO_BASE - Math.min(l + 1, 4); return `Every ${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'} shot fires twice.`; }, req: () => ownsAnyGun(), reqText: 'Needs a gun' },
    { id: 'workshop', at: 26, cat: 'weap', icon: '🛠️', name: 'Gun Workshop', max: 2, base: 900, grow: 3,
      desc: (l) => `Every gun can go one level higher. Level ${SUPER_LV} ends every clip with a SUPER shot. Level ${ULTRA_LV} makes it ULTRA. Now: up to level ${5 + l}.`, req: () => ownsAnyGun(), reqText: 'Needs a gun' },

    { id: 'd_orbit', at: 6, cat: 'drone', icon: '🛰️', name: 'Orbiter', max: 3, base: 100, grow: 1.8,
      desc: (l) => `Circles your paddle and fires free shots. Owned: ${l}/3.` },
    { id: 'd_hunter', at: 15, cat: 'drone', icon: '🐝', name: 'Hunter Bee', max: 3, base: 160, grow: 1.9,
      desc: (l) => `Flies off and rams bricks on its own. Owned: ${l}/3.` },
    { id: 'd_collect', at: 9, cat: 'drone', icon: '🤖', name: 'Collector', max: 2, base: 90, grow: 2.2,
      desc: (l) => `Zips around grabbing falling coins and capsules. Owned: ${l}/2.` },
    { id: 'd_goalie', at: 12, cat: 'drone', icon: '🧤', name: 'Goalie', max: 3, base: 140, grow: 1.8,
      desc: (l) => l ? `Saves a missed ball. Recharge: ${goalieRecharge(l)}s → ${goalieRecharge(l + 1)}s.` : `Patrols below the paddle and saves a missed ball every ${goalieRecharge(1)}s.` },
    { id: 'd_over', at: 18, cat: 'drone', icon: '⚙️', name: 'Overclock', max: 3, base: 120, grow: 1.8,
      desc: (l) => `All drones work ${(l + 1) * 25}% faster.`, req: () => DRONE_IDS.some((d) => lv(d) > 0), reqText: 'Needs a drone' },
    { id: 'd_ufo', at: 34, cat: 'drone', icon: '🛸', name: 'Abductor', max: 2, base: 900, grow: 2.5,
      desc: (l) => `A saucer that beams away half of the brick that your ball hit last. Owned: ${l}/2.` },
    { id: 'd_parrot', at: 15, cat: 'drone', icon: '🦜', name: 'Polly', max: 1, base: 600, grow: 1,
      desc: () => `Rides on your paddle. Every ${PARROT_EVERY}th paddle bounce she pecks the lowest brick. She repeats what bosses say, and it hurts them.` },

    // The new bots. Each one wants something from the player: a bounce, a catch, a DING or a hit of the ball.
    { id: 'd_pogo', at: 8, cat: 'drone', icon: '🦘', name: 'Hopscotch', max: 3, base: 110, grow: 1.9,
      desc: (l) => `A bot on a pogo stick. Each paddle bounce it hops to a brick and shakes its coins off. Each ${5 - Math.min(l, 2)}th landing hurts the brick.` },
    { id: 'd_windup', at: 10, cat: 'drone', icon: '🔑', name: 'Tin Toddler', max: 3, base: 140, grow: 1.9,
      desc: (l) => `A tin toy on your paddle. Each bounce winds its key. After ${windNeed(l || 1)} bounces it stomps along a row of bricks. Catch it when it falls.` },
    { id: 'd_crab', at: 11, cat: 'drone', icon: '🦀', name: 'Sidewall Crab', max: 3, base: 130, grow: 1.9,
      desc: (l) => (l >= 2 ? 'A crab on each side wall grabs a passing ball and throws it at the best brick. Level 3: the throw pierces.' : 'Lives on the side wall. Grabs a passing ball and throws it at the best brick. Level 2: a second crab.') },
    { id: 'd_hoover', at: 13, cat: 'drone', icon: '🧹', name: 'Hoovy', max: 3, base: 150, grow: 2,
      desc: (l) => `A robot vacuum that drives on the brick tops and sucks up coins. Bin: ${hooverBin(l || 1)}. Catch it when it drives off the edge.` },
    { id: 'd_dozer', at: 18, cat: 'drone', icon: '😴', name: 'Old Hammer', max: 3, base: 190, grow: 1.9,
      desc: (l) => `A hammer bot that sleeps. Hit him with the ball, and for ${dozerAwake(l || 1)} seconds he hammers every brick that the ball hits.` },
    { id: 'd_gus', at: 20, cat: 'drone', icon: '🤑', name: 'Greedy Gus', max: 3, base: 200, grow: 1.9,
      desc: (l) => `Pulls coins off the bricks for you. Keeps every ${gusKeep(l || 1)}${gusKeep(l || 1) === 3 ? 'rd' : 'th'}. A DING on the sweet spot makes him pay up.` },
    { id: 'd_tea', at: 20, cat: 'drone', icon: '🫖', name: 'Tea Trolley', max: 3, base: 180, grow: 1.9,
      desc: (l) => `Every ${teaEvery(l || 1)} paddle bounces she serves tea to a drone. A drone with tea works 50% faster for 8 seconds.`, req: () => DRONE_IDS.some((d) => d !== 'd_tea' && lv(d) > 0), reqText: 'Needs a drone' },
    { id: 'd_coinop', at: 23, cat: 'drone', icon: '🎰', name: 'Mr Slot', max: 3, base: 240, grow: 2,
      desc: () => 'An old arcade robot. Every fifth coin that you catch feeds it, and it punches the brick above it for four seconds.' },
    { id: 'd_hen', at: 25, cat: 'drone', icon: '🐔', name: 'Mother Hen', max: 3, base: 400, grow: 2.2,
      desc: (l) => `Every ${henEvery(l || 1)} bounces she lays an egg. Catch it and carry it gently for 3 seconds: it hatches a drone for the level.` },

    { id: 'width', at: 2, cat: 'gear', icon: '↔️', name: 'Long Paddle', max: 6, base: 40, grow: 1.5,
      desc: () => 'Paddle +12% wider.' },
    { id: 'magnet', at: 3, cat: 'gear', icon: '🧲', name: 'Coin Magnet', max: 5, base: 45, grow: 1.6,
      desc: (l) => (l ? 'Bigger, stronger pull.' : 'Pulls falling coins toward the paddle.') + (l >= 2 ? ' Now pulls capsules too.' : ' Level 3 also pulls capsules.') },
    { id: 'net', at: 4, cat: 'gear', icon: '🥅', name: 'Safety Net', max: 4, base: 70, grow: 1.8,
      desc: (l) => `A barrier that bounces back ${l + 1} missed ball${l ? 's' : ''} each level.` },
    { id: 'aim', at: 5, cat: 'gear', icon: '🔭', name: 'Trick Sight', max: 1, base: 25, grow: 1,
      desc: () => 'Shows the launch path before you tap, and where the ball goes after its first bounce.' },
    { id: 'glasses', at: 15, cat: 'gear', icon: '👓', name: "Pip's Glasses", max: 3, base: 160, grow: 1.9,
      desc: (l) => `A bullseye on Pip's pin hits ${BULL_K + l + 1} times as hard. Now: ${BULL_K + l} times.` },
    { id: 'tack', at: 17, cat: 'gear', icon: '📌', name: 'Blasting Tack', max: 1, base: 420, grow: 1,
      desc: () => 'A bullseye sets off a blast around the pinned brick.' },
    { id: 'coffee', at: 19, cat: 'gear', icon: '☕', name: 'Strong Coffee', max: 3, base: 180, grow: 1.8,
      desc: (l) => `Pip pins the next brick sooner: after ${(PIN_GAP * Math.pow(1 - COFFEE_K, l + 1)).toFixed(1)} s. Now: ${(PIN_GAP * Math.pow(1 - COFFEE_K, l)).toFixed(1)} s.` },
    { id: 'tack2', at: 22, cat: 'gear', icon: '📍', name: 'Second Tack', max: 1, base: 700, grow: 1,
      desc: () => 'Pip keeps two bricks pinned at a time.' },
    { id: 'shield', at: 10, cat: 'gear', icon: '🛡️', name: 'Deflector', max: 3, base: 70, grow: 1.7,
      desc: (l) => `Blocks ${l + 1} enemy hit${l ? 's' : ''} each level, so your paddle never gets stunned. A blocked shot flies back up and hits what it meets.` },
    { id: 'flare', at: FLARE_FROM, cat: 'gear', icon: '🚨', name: "Spotter's Flare", max: 1, base: 1200, grow: 1,
      desc: () => 'Rockets, ducks, Arc Coil and Hunter Bees go for the brick that Pip pinned.' },
    { id: 'ballboy', at: BOY_FROM, cat: 'gear', icon: '🧢', name: 'Ball Boy', max: 1, base: 800, grow: 1,
      desc: () => `When your last ball is lost, tap within ${BOY_S} s and he throws it back, ${BOY_SAVES} times per level. Wage: ${BOY_WAGE * 100}% of each clear bonus. If you cannot pay, he quits.` },
    { id: 'second', at: 15, cat: 'gear', icon: '🌬️', name: 'Second Wind', max: 2, base: 150, grow: 2,
      desc: (l) => `Losing your last ball costs no life, ${l + 1} time${l ? 's' : ''} per level.` },
    { id: 'starter', at: 11, cat: 'gear', icon: '🚦', name: 'Head Start', max: 2, base: 80, grow: 1.9,
      desc: (l) => `Start every level with ${l + 1} random power-up${l ? 's' : ''} active.` },
    { id: 'demo', at: 8, cat: 'gear', icon: '🧨', name: 'Demolition', max: 3, base: 65, grow: 1.7,
      desc: (l) => `Bomb bricks blast a wider area and deal ${l + 3} damage.` },
    { id: 'puluck', at: 6, cat: 'gear', icon: '🎁', name: 'Lucky Capsules', max: 4, base: 50, grow: 1.6,
      desc: () => 'More power-up capsules, and they last 15% longer.' },
    { id: 'sand', at: 13, cat: 'gear', icon: '⏳', name: 'Sand Timer', max: 3, base: 90, grow: 1.9,
      desc: (l) => `The clock runs ${(l + 1) * SAND_S} seconds longer on every level.` },

    { id: 'dmg', at: 2, cat: 'ball', icon: '🔩', name: 'Heavy Core', max: 6, base: 90, grow: 1.9,
      desc: (l) => `Ball deals ${l + 2} damage per hit.` },
    { id: 'crit', at: 5, cat: 'ball', icon: '✨', name: 'Crit Spark', max: 6, base: 60, grow: 1.5,
      desc: (l) => `${(l + 1) * 8}% chance for a triple-damage hit.` },
    { id: 'pierce', at: 14, cat: 'ball', icon: '🔥', name: 'Ember Core', max: 4, base: 110, grow: 1.9,
      desc: (l) => `After each paddle bounce the ball smashes through ${l + 1} brick${l ? 's' : ''} without bouncing.` },
    { id: 'twin', at: 8, cat: 'ball', icon: '⚪', name: 'Twin Serve', max: 3, base: 100, grow: 2.2,
      desc: (l) => `Every serve launches ${l + 2} balls.` },
    { id: 'momentum', at: 17, cat: 'ball', icon: '☄️', name: 'Momentum', max: 4, base: 140, grow: 1.9,
      desc: (l) => `Each brick in a streak adds ${(l + 1) * 4}% ball damage, up to +${(l + 1) * 100}%. A paddle bounce resets it.` },
    { id: 'splash', at: 11, cat: 'ball', icon: '💥', name: 'Shatter Core', max: 4, base: 95, grow: 1.7,
      desc: (l) => `${(l + 1) * 15}% chance a ball hit also chips every brick around it.` },
    { id: 'chill', at: 13, cat: 'ball', icon: '❄️', name: 'Chill Field', max: 3, base: 60, grow: 1.7,
      desc: (l) => `A ball that comes down slows by ${(l + 1) * Math.round(CHILL_K * 100)}% just above the paddle. Easier to catch.` },
    { id: 'tail', at: 20, cat: 'ball', icon: '⛓️', name: 'Ball and Chain', max: 3, base: 240, grow: 2,
      desc: (l) => `Each ball drags a chain of ${2 * (l + 1)} links. A link that sweeps a brick or a monster hits it.` },

    { id: 'luck', at: 2, cat: 'eco', icon: '🍀', name: 'Lucky Bricks', max: 6, base: 45, grow: 1.7,
      desc: (l) => `Coin drop chance ${Math.round(coinChance(l) * 100)}% → ${Math.round(coinChance(l + 1) * 100)}%.` },
    { id: 'value', at: 5, cat: 'eco', icon: '🪙', name: 'Gold Plating', max: 5, base: 90, grow: 2.3,
      desc: (l) => `Every coin is worth ${(l + 1) * 10}% more. The coins show it: bronze, silver, gold.` },
    { id: 'piggy', at: 7, cat: 'eco', icon: '🐷', name: 'Piggy Bank', max: 4, base: 80, grow: 1.7,
      desc: (l) => `Earn ${(l + 1) * 5}% interest on savings after each level (max ${(l + 1) * piggyCap()}).` },
    { id: 'streak', at: 8, cat: 'eco', icon: '🔗', name: 'Streak Bonus', max: 3, base: 70, grow: 2,
      desc: (l) => `Streak payouts are ${(l + 1) * 25}% bigger. Every 5 bricks without touching the paddle pays out, more the longer it runs.` },
    { id: 'foebounty', at: 9, cat: 'eco', icon: '🏆', name: 'Trophy Hunter', max: 3, base: 70, grow: 1.7,
      desc: (l) => `The first ${l ? l + 1 + ' monsters' : 'monster'} of each kind that you pop in a level drop${l ? '' : 's'} a capsule.` },
    { id: 'rake', at: 22, cat: 'eco', icon: '🧹', name: 'Brick Rake', max: 3, base: 260, grow: 2,
      desc: (l) => `A coin that lay on a brick is worth ${Math.round((l + 1) * RAKE_K * 100)}% more when you catch it.` },
    { id: 'bounty', at: 4, cat: 'eco', icon: '💰', name: 'Bounty Board', max: 4, base: 55, grow: 1.6,
      desc: (l) => `Level clear bonus +${(l + 1) * 15}%.` },
    { id: 'bonds', at: 20, cat: 'eco', icon: '📜', name: 'Bazaar Bonds', max: 8, base: 220, grow: 1.45,
      desc: (l) => `Pays ${bondPay(l + 1)} coins after every level, for the rest of the run.${l ? ` Now: ${bondPay(l)}.` : ''}` },
    { id: 'goldage', at: 28, cat: 'eco', icon: '🏺', name: 'Golden Age', max: 99, base: 500, grow: 1.7,
      desc: (l) => `Every coin is worth 10% more. Now +${l * 10}%. No limit.` },

    { id: 'bait', at: 9, cat: 'blimp', icon: '🪱', name: 'Blimp Bait', max: 2, base: 90, grow: 2.5,
      desc: (l) => `${l + 2} blimps visit every level.` },
    { id: 'cargo', at: 12, cat: 'blimp', icon: '📦', name: 'Fat Cargo', max: 3, base: 110, grow: 2.2,
      desc: (l) => `Each hit on a loot blimp shakes out ${l + 3} coins. A mother ship gives 2 more.` },
    { id: 'safari', at: 14, cat: 'blimp', icon: '🎪', name: 'Bonus Ticket', price: () => safariPrice(), full: () => run.safariAt === run.level,
      desc: () => `A random bonus round, right now: ${SAFARI_S} seconds of blimps, a piñata or bumpers. The price follows your best haul. One ticket per visit.`,
      use: () => { run.safariAt = run.level; run.pendingSafari = pick(BONUS_ORDER); } },
    { id: 'hull', at: 15, cat: 'blimp', icon: '🧵', name: 'Patched Hulls', max: 2, base: 160, grow: 2.4,
      desc: (l) => `In a level, blimps survive ${l + 1} more hit${l ? 's' : ''}. More hits, more loot. Not golden blimps.` },
    { id: 'goldtix', at: 19, cat: 'blimp', icon: '🎫', name: 'Golden Ticket', max: 3, base: 200, grow: 2.2,
      desc: (l) => `Golden blimps come ${l + 2} times as often. They are fast and full of coins.` },
    { id: 'd_blimp', at: 24, cat: 'blimp', icon: '🎈', name: 'War Blimp', max: 3, base: 420, grow: 2.1,
      desc: (l) => `Your own blimp. It floats over the bricks and drops bombs. Owned: ${l}/3.` },

    { id: 'power', at: 11, cat: 'wild', icon: '🔥', name: 'Overcharge', max: 99, base: 150, grow: 1.35,
      desc: (l) => `All damage +10%. Now +${l * 10}%. No limit.` },
    { id: 'box', at: 10, cat: 'wild', icon: '🎁', name: 'Mystery Box', flat: true, price: () => boxPrice(), full: () => upgradePool().length === 0,
      desc: () => 'One level of a random upgrade. Often worth more than it costs.',
      use: () => { const it = pick(upgradePool()); run.up[it.id] = lv(it.id) + 1; lastBox = lv(it.id) < maxOf(it) ? it.id : null; return `🎁 ${it.icon} ${it.name} level ${lv(it.id)}!`; } },
    { id: 'reroll', at: 12, cat: 'wild', icon: '🏷️', name: 'New Sales', price: () => 20 * (1 + shopRerolls),
      desc: () => 'Two new upgrades go on sale for 30% off.',
      use: () => { shopRerolls++; rollDeals(); return '🏷️ New sales are up!'; } },
    { id: 'relicbuy', at: 16, cat: 'wild', icon: '🗿', name: 'Relic Dealer', price: () => 400 * Math.pow(2, run.relicsBought), full: () => relicChoices().length === 0,
      desc: () => 'Pick one of three relics, right now.',
      use: () => { run.relicsBought++; run.pendingRelic = true; } },
    { id: 'life', at: 4, cat: 'wild', icon: '❤️', name: 'Extra Life', price: () => lifePrice(), full: () => run.lives >= maxLives(),
      desc: () => `+1 life (max ${maxLives()}). You have ${run ? run.lives : 0}.`,
      use: () => { run.lives++; run.lifeBought++; } },
    { id: 'parbet', at: 10, cat: 'wild', icon: '🎟️', name: 'Speed Bet', flat: true, price: () => betStake(), full: () => run.bet > 0,
      desc: () => (run.bet ? `You bet ${run.bet} coins on the next level.` : `Bet that you clear the next level in the first half of the clock. Win: ${BET_PAYS} times your stake.`),
      use: () => { run.bet = betStake(); return '🎟️ The bet is on!'; } },
    { id: 'order', at: 17, cat: 'wild', icon: '📅', name: 'Special Order', price: () => 40 + 8 * run.level, full: () => pact('night') || !run.offer || !!run.nextSpecial || !!levelDef(run.level).boss,
      desc: () => (run.nextSpecial ? `Booked for the next level: ${specialById(run.nextSpecial).name}.` : levelDef(run.level).boss || !run.offer ? 'Book a special for the next level. Not for boss levels.'
        : `Book ${specialById(run.offer).name} for the next level: ${specialById(run.offer).text.toLowerCase()}.`),
      use: () => { run.nextSpecial = run.offer; return `📅 ${specialById(run.offer).name} is booked!`; } },
    { id: 'odd', at: 9, cat: 'wild', icon: '🧿', name: 'Oddity', price: () => 30 + 5 * run.level, full: () => !!run.odd || !run.oddOffer,
      desc: () => { const o = ODDS[run.odd || run.oddOffer]; return o ? `${run.odd ? 'Yours' : 'Today'}: ${o.icon} ${o.name}. ${o.text} For the next level only.` : 'Nothing odd today.'; },
      use: () => { run.odd = run.oddOffer; return `🧿 ${ODDS[run.odd].icon} ${ODDS[run.odd].name}. No refunds.`; } },
    { id: 'dare', at: 13, cat: 'wild', icon: '🤞', name: 'Dare', price: () => 0, verb: 'Take the dare', full: () => !!run.dare || !run.dareOffer,
      desc: () => (run.dare ? `You took the dare: ${DARES[run.dare].text.toLowerCase()}.` : run.dareOffer ? `In the next level: ${DARES[run.dareOffer].text.toLowerCase()}. Do it for ${betStake()} coins. A failed dare costs nothing.` : 'No dare today.'),
      use: () => { run.dare = run.dareOffer; return '🤞 Dare taken!'; } },
    { id: 'wanted', at: 27, cat: 'wild', icon: '🤠', name: 'Wanted Poster', price: () => Math.round(120 * levelVal() * Math.pow(1.6, run.wantedWon || 0)),
      full: () => !!run.wanted || !!levelDef(run.level).boss || run.level % 5 === 0 || relicChoices().length === 0,
      desc: () => (run.wanted ? 'A brick in the next level is WANTED.' : `One brick in the next level is WANTED. Break it with a ball in the first ${WANTED_S} seconds and you pick a relic. Not for levels that give a relic anyway.`),
      use: () => { run.wanted = true; return '🤠 The hunt is on!'; } },

    { id: 'chili', at: 23, cat: 'dark', icon: '🌶️', name: 'Ghost Pepper', price: () => 150 + 30 * run.level,
      desc: () => `Heat +1, right now: tougher bricks${run.heat >= 0 ? ', bigger bonuses' : ''}. Heat is ${run.heat}.`,
      use: () => { run.heat++; if (run.heat >= 8) sticker('hot'); return '🌶️ It burns!'; } },
    { id: 'icecream', at: 23, cat: 'dark', icon: '🍦', name: 'Ice Cream', price: () => Math.round((40 + 10 * run.level) * Math.pow(HEAT_HP, Math.max(0, run.heat))), full: () => run.heat <= HEAT_MIN || run.iceAt === run.level,
      desc: () => `Heat −1, right now: softer bricks${run.heat > 0 ? ', smaller bonuses' : ''}. Heat is ${run.heat}.`,
      use: () => { run.heat--; run.iceAt = run.level; return '🍦 Ahh. Cooler. One per visit.'; } },
    { id: 'devil', at: 25, cat: 'dark', icon: '😈', name: "Devil's Bargain", price: () => 0, full: () => run.lives <= 1 || relicChoices().length === 0,
      desc: () => 'Give one life. Pick a relic.', verb: 'Trade a life',
      use: () => { run.lives--; run.pendingRelic = true; } },
    { id: 'edge', at: 30, cat: 'dark', icon: '🗡️', name: 'Double Edge', max: 3, base: 500, grow: 2.2,
      desc: (l) => `All damage +25%, but the clock is ${EDGE_S} seconds shorter.${l ? ` Now +${l * 25}%, −${l * EDGE_S} s.` : ''}` },

    // Upstairs: paid in seals (seals = the price). It opens with the first seal.
    { id: 'u_reroll', at: SEAL_FROM, cat: 'up', icon: '🔄', name: 'Relic Reroll', seals: 1, full: () => !!run.reroll,
      desc: () => (run.reroll ? 'Ready: your next relic choice can show three other relics.' : 'Your next relic choice can show three other relics.'),
      use: () => { run.reroll = true; return '🔄 Your next relic choice has a reroll.'; } },
    { id: 'u_lock', at: SEAL_FROM, cat: 'up', icon: '🔒', name: 'Price Lock', seals: 1,
      full: () => (!!run.lock && run.lock.at === run.level) || !ITEMS.some((i) => i.base && itemState(i) !== 'locked' && itemState(i) !== 'max'),
      desc: () => 'Pick one upgrade: for this visit it costs its base price, with no price index.',
      use: () => { run.lock = { id: null, at: run.level }; return '🔒 Pick an upgrade to lock its price.'; } },
    { id: 'u_fish', at: SEAL_FROM, cat: 'up', icon: '🐟', name: 'Bucket of Fish', seals: () => FISH_SEALS * (1 + (run.fish || 0)), full: () => relicChoices().length === 0,
      desc: () => 'The seals fetch you a relic gift, right now. Each bucket costs three seals more than the last.',
      use: () => { run.fish = (run.fish || 0) + 1; run.pendingRelic = true; } },
    { id: 'u_mythic', at: SEAL_FROM, cat: 'up', icon: '🏛️', name: 'Gilded Pedestal', seals: 4, full: () => relicChoices([], 'mythic').length === 0,
      desc: () => 'Draft 1 of 3 guaranteed MYTHIC or RARE build-defining relics!',
      use: () => { run.pendingRelic = 'mythic'; } },
    { id: 'u_transmute', at: SEAL_FROM, cat: 'up', icon: '🧪', name: "Alchemist's Vat", seals: 2,
      full: () => !Object.keys(run.relics).some((id) => relicById(id) && !relicById(id).fused && relicById(id).tier !== 'mythic') || relicChoices().length === 0,
      desc: () => 'Dissolve a random Common/Rare relic and draft a fresh replacement (boosted rarity)!',
      use: () => {
        const pool = Object.keys(run.relics).filter((id) => relicById(id) && !relicById(id).fused && relicById(id).tier !== 'mythic');
        if (!pool.length) return '';
        const drop = pick(pool), r = relicById(drop);
        delete run.relics[drop]; run.pendingRelic = 'rare';
        return `🧪 Dissolved ${r.icon} ${r.name}! Pick a fresh relic.`;
      } },
    { id: 'u_overclock', at: SEAL_FROM, cat: 'up', icon: '💠', name: 'Seal Stamp', seals: 3,
      full: () => !Object.keys(run.relics).some((id) => !(run.relicUp && run.relicUp[id])),
      desc: () => 'Overclock a random owned relic to ★ OVERCLOCKED (+50% potency & bonus glow!).',
      use: () => {
        run.relicUp = run.relicUp || {};
        const pool = Object.keys(run.relics).filter((id) => !run.relicUp[id] && relicById(id));
        if (!pool.length) return '';
        const id = pick(pool), r = relicById(id);
        run.relicUp[id] = true; sfx.relic();
        return `💠 ★ OVERCLOCKED ${r.icon} ${r.name}! Its effects hit harder!`;
      } },
  ];
  const FISH_SEALS = 3;
  // Relic fusion (Upstairs): two owned relics become one. keep = the fused relic also does what its two parts did.
  const FUSE_SEALS = 3;
  const FUSIONS = [
    { id: 'tectonic', a: 'aftershock', b: 'seismic', keep: true, icon: '🗻', name: 'Tectonic', desc: 'Aftershock + Seismic. Every 4th paddle bounce also cracks a cone above the paddle.' },
    { id: 'brood', a: 'hydra', b: 'twinfever', keep: true, icon: '🪺', name: 'Brood', desc: 'Hydra Ball and Fever Twins. A ball from a split is a fireball for 2 seconds.' },
    { id: 'motherlode', a: 'chain', b: 'bombardier', keep: true, icon: '⛏️', name: 'Mother Lode', desc: 'Chain Reaction and Bombardier. A gold brick that breaks blasts the gold and bomb bricks next to it.' },
    { id: 'payday', a: 'coinshot', b: 'overload', keep: true, icon: '💵', name: 'Payday', desc: 'Coin Cannon and Coin Storm. The free shots fly to the nearest gold brick or chest.' },
    { id: 'mirrorspin', a: 'mirror', b: 'spin', keep: true, icon: '🪩', name: 'Mirror Spin', desc: 'Mirror Paddle and Curveball. The ghost paddle gives spin too, the other way.' },
    { id: 'rebound', a: 'bank', b: 'popcorn', keep: true, icon: '🏓', name: 'Rebound', desc: 'Bank Shot and Popcorn. A banked hit also pops a neighbour with the FULL banked damage.' },
    { id: 'liein', a: 'snooze', b: 'stopwatch', keep: true, icon: '🛌', name: 'Lie-In', desc: 'Snooze + Stopwatch. The clock only runs while a ball is going up.' },
    { id: 'dejavu', a: 'rewind', b: 'boomerang', keep: true, icon: '🔁', name: 'Déjà Vu', desc: 'Ctrl-Z + Boomerang. Every lost ball rewinds as often as you like (−4s clock).' },
    { id: 'daycare', a: 'jr', b: 'hydra', keep: true, icon: '🍼', name: 'Daycare', desc: "Pip Jr. and Hydra Ball. A split ball is a baby: half size, and it can't fall out for 4 seconds." },
    { id: 'yeti', a: 'snowball', b: 'frost', keep: true, icon: '🦍', name: 'Yeti', desc: 'Snowball and Frostbite. At a streak of 15 the ball ices the bricks. The next hit on ice does double.' },
    { id: 'shatter', a: 'frost', b: 'chain', keep: true, icon: '🧊', name: 'Shatter', desc: 'Frostbite and Chain Reaction. A monster that dies frozen shatters in a blast.' },
    { id: 'kungfu', a: 'pacifist', b: 'whip', keep: true, icon: '🥋', name: 'Kung Fu', desc: 'Pacifist and Whip Bounce. Whips in a row stack: +50% each, up to four times the damage.' },
    { id: 'sumo', a: 'accordion', b: 'snowball', keep: true, icon: '🍙', name: 'Sumo', desc: 'Accordion and Snowball. From DING ×3 the ball shakes the coins off every brick near its hit.' },
    { id: 'captain', a: 'hats', b: 'pirate', keep: true, icon: '⚓', name: "Captain's Hat", desc: 'Hat Rack and Sky Pirates. A popped blimp makes each hat fire a cannonball straight up.' },
    { id: 'graveyard', a: 'nightshift', b: 'engine', keep: true, icon: '🦉', name: 'Graveyard Shift', desc: 'Eclipse Lens and Fever Engine. During an Eclipse, Fever lasts until your streak breaks!' },
    { id: 'ambulance', a: 'insurance', b: 'lawyer', keep: true, icon: '🚨', name: 'Ambulance Chaser', desc: 'Insurance Fraud and Crow Lawyer. Quill takes no fee, and a ball he misses pays double.' },
    { id: 'therapy', a: 'feelings', b: 'popcorn', keep: true, icon: '🛋️', name: 'Group Therapy', desc: 'Sensitive Bricks and Popcorn. The crying spreads two bricks far and lasts twice as long.' },
    { id: 'lobster', a: 'hermit', b: 'leech', keep: true, icon: '🦞', name: 'Lobster', desc: "Hermit + Brick Leech! Moves into TWO unowned relics each level AND still leeches lives." },
    { id: 'blackstar', a: 'singularity', b: 'wormhole', keep: true, icon: '🌌', name: 'Event Horizon', desc: 'Singularity Core + Wormhole Rails. Every wall-warp also pulls nearby coins & sparks a mini gravity pulse!' },
    { id: 'sawchain', a: 'sawblade', b: 'tether', keep: true, icon: '⚡', name: 'Plasma Chainsaw', desc: 'Buzzsaw Ball + Arc Tether. The tether arc burns twice as fast and spawns bonus coins on every slice!' },
  ];
  for (const f of FUSIONS) {
    ITEMS.push({ id: 'fuse_' + f.id, at: SEAL_FROM, cat: 'up', icon: '⚗️', name: 'Fuse: ' + f.name, seals: FUSE_SEALS, show: () => !!run.relics[f.a] && !!run.relics[f.b],
      desc: () => `${relicById(f.a).icon} + ${relicById(f.b).icon} = ${f.icon} ${f.desc}`, use: () => fuseRelics(f) });
  }
  // The arcade: the mini-games of minigames.js (window.BBMini) as shop items. The price is the stake, the game pays a
  // multiple of it, and each game can be played once per shop visit.
  const ARCADE_FROM = { shell: 12, race: 15, whack: 18 };
  const arcadeDone = (id) => !!(run.arcade && run.arcade.at === run.level && run.arcade[id]);
  for (const g of window.BBMini ? window.BBMini.list : []) {
    ITEMS.push({ id: 'mg_' + g.id, at: ARCADE_FROM[g.id] || Math.max(20, g.at || 0), cat: 'arcade', icon: g.icon, name: g.name, verb: 'Play', flat: true, price: () => arcadeStake(), full: () => arcadeDone(g.id),
      desc: () => `${g.blurb} The price is your stake. One game per visit.${arcadeBonus() > 1 ? ` Your coin upgrades pay ×${arcadeBonus().toFixed(1)}.` : ''}`, use: () => { run.pendingMini = g.id; } });
  }
  const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
  // A capstone: the rule that an upgrade gains at its top level. [name, text].
  const CAPS = {
    dmg: ['Wrecking Ball', 'A ball that breaks a brick with one hit flies on through it.'],
    width: ['Spring Tips', `A ball that hits a tip of the paddle is a fireball for ${TIP_S} seconds.`],
    magnet: ['Lodestone', `A sweet-spot hit pulls every coin to the paddle for ${LODE_S} seconds, also the coins that lie on bricks.`],
    luck: ['Lucky Brick', `Every ${LUCK_EVERY}th brick that you break drops a fat coin.`],
    crit: ['Chain Crit', 'A critical hit jumps to the nearest brick.'],
    momentum: ['Comet', `At a streak of ${COMET_AT} bricks the ball is a fireball until the streak ends.`],
    puluck: ['Double Dose', `Every ${DOSE_EVERY}th capsule that you catch gives a second, random effect.`],
    rounds: ['Tungsten', 'Straight shots go through one more brick.'],
    d_goalie: ["Keeper's Kick", 'A ball that the goalie saves comes back as a fireball.'],
    glasses: ['Dead Centre', 'A bullseye breaks a plain brick with one hit.'],
  };
  for (const it of ITEMS) if (CAPS[it.id]) it.cap = { name: CAPS[it.id][0], text: CAPS[it.id][1] };
  const capped = (id) => lv(id) >= ITEM_BY_ID[id].max;
  const comet = () => capped('momentum') && G.combo >= COMET_AT;
  // items that left the shop: [id, base, grow]. A saved run gets their price back.
  const GONE = [['factory', 90, 1.7], ['recycler', 80, 1.7]];
  for (const it of ITEMS) {
    if (!it.gun) continue;
    it.icon = GUNS[it.gun].icon; it.name = GUNS[it.gun].name; it.gunItem = true; it.desc = (l) => gunDesc(it.gun, l);
  }

  const coinChance = (l) => 0.16 + 0.04 * l;
  const lifePrice = () => Math.round(60 * Math.pow(1.45, run.lifeBought));
  const piggyCap = () => 20 + 2 * run.level;
  // The value of a coin rises with the level, so that the income follows the prices. Upgrades add to it.
  const levelVal = () => 1 + run.level / 20;
  const coinVal = () => levelVal() * (1 + 0.1 * lv('value')) * (1 + 0.1 * lv('goldage')) * (pact('arf') ? ARF_K : pact('notake') ? NOTAKE_K : 1);
  // A ticket costs 70% of the best safari haul of the run, so that it stays a gamble.
  const safariPrice = () => Math.max(Math.round(80 * coinVal()), Math.round(0.7 * (run.safariBest || 0)));
  const betStake = () => Math.round((15 + 4 * run.level) * COIN_MULT);
  // Bonus rounds and the arcade pay more as the run goes on. The level counts, and so does every level of an
  // economy upgrade. miniMult() multiplies the value of each coin of a bonus round. In the arcade the stake follows
  // the level (arcadeStake) and the prize follows the economy upgrades (arcadeBonus).
  const ECO_IDS = ['luck', 'value', 'piggy', 'streak', 'foebounty', 'rake', 'bounty', 'bonds', 'goldage'];
  const ecoLevels = () => ECO_IDS.reduce((a, id) => a + lv(id), 0);
  const miniMult = () => (1 + run.level / 25) * (1 + 0.05 * ecoLevels());
  const arcadeStake = () => Math.round(betStake() * levelVal() * priceIndex());
  const arcadeBonus = () => Math.min(3, (1 + 0.1 * lv('value')) * (1 + 0.04 * ecoLevels()));
  // The Mystery Box costs three quarters of the average price in its pool.
  function boxPrice() { const pool = upgradePool(); return pool.length ? Math.round(0.75 * pool.reduce((a, it) => a + itemCost(it), 0) / pool.length) : 0; }
  const goalieRecharge = (l) => [0, 12, 9, 6, 6][Math.min(l, 4)];
  const lv = (id) => (run && run.up[id]) || 0;
  const ownsAnyGun = () => Object.keys(GUNS).some((g) => lv('gun_' + g) > 0);
  const RELOAD_CUT = 0.82; // reload time factor per Ammo Belt level
  // A reload runs at RELOAD_IDLE of its speed by itself, and each paddle bounce takes RELOAD_HIT seconds off it.
  // So a player who keeps the balls in play reloads fast, and guns do little for a player who does not play.
  const RELOAD_IDLE = 0.5, RELOAD_HIT = 1.6;
  const DRONE_IDS = ['d_orbit', 'd_hunter', 'd_collect', 'd_goalie', 'd_blimp', 'd_ufo', 'd_pogo', 'd_windup', 'd_crab', 'd_hoover', 'd_dozer', 'd_gus', 'd_tea', 'd_coinop', 'd_hen'];
  const windNeed = (l) => [8, 6, 5][l - 1], hooverBin = (l) => [10, 16, 24][l - 1], dozerAwake = (l) => [8, 11, 14][l - 1], gusKeep = (l) => 2 + l, teaEvery = (l) => [6, 5, 3][l - 1], henEvery = (l) => [20, 16, 12][l - 1];
  const gunMax = () => 5 + lv('workshop');
  const maxOf = (it) => (it.gunItem ? gunMax() : it.max);
  const bondPay = (l) => 10 * l + 4 * l * (l - 1);
  const odd = (k) => (run.odd === k || run.curse === k) && !(G && G.safari);
  const ODDS = {
    flip: { icon: '🙃', name: 'Upside-Down Map', text: 'The map is upside down: the soft rows are on top.' },
    grease: { icon: '🧈', name: 'Greasy Paddle', text: 'The paddle is 50% wider, but it slides slowly.' },
    bouncy: { icon: '🏀', name: 'Bouncy Castle', text: 'The ball is 25% faster and hits 50% harder.' },
    tiny: { icon: '🔬', name: 'Shrink Ray', text: 'The balls are half the size. They fit through any gap.' },
    jitter: { icon: '☕', name: 'Too Much Coffee', text: 'Pip pins a new brick every 2 seconds, but a pin lasts only 4.' },
  };
  // A dare is a free bet on the next level. ok() says if the level allows it, done() if the player did it.
  const DARES = {
    clean: { text: 'Lose no ball', ok: () => true, done: () => G.flawless },
    holster: { text: 'Clear the level in time with guns and drones switched off', ok: () => run.level >= HOLSTER_FROM && (ownsAnyGun() || DRONE_IDS.some((d) => lv(d) > 0)), done: () => !G.timeUp },
    sharp: { text: `Score ${DARE_BULLS} bullseyes`, ok: () => run.level >= FROM.pin && !levelDef(run.level).boss, done: () => G.bulls >= DARE_BULLS },
    streak: { text: 'Break 30 bricks in one streak', ok: () => !levelDef(run.level).boss, done: () => G.comboBest >= 30 },
    blimps: { text: 'Pop 2 blimps', ok: () => !levelDef(run.level).boss && run.level >= FROM.blimp, done: () => G.popped >= 2 },
    dings: { text: 'Hit the sweet spot 3 times in a row', ok: () => run.level >= FROM.sweet, done: () => G.dingBest >= 3 },
    smash: { text: 'Land 5 smashes', ok: () => run.level >= FROM.smash, done: () => G.smashes >= 5 },
  };
  const SAND_S = 8, EDGE_S = 8, BET_PAYS = 2.5, SAFARI_S = 20;
  // Heat: the game adapts to the player. A fast clear adds heat, a slow clear removes heat.
  // Rebalanced: gentler 15% HP curve per Heat point, and up to +60% bonus payout so high Heat feels rewarding!
  const HEAT_MIN = -6, HEAT_HP = 1.15, HEAT_PAY = 0.06, HEAT_PAY_MAX = 0.6;
  const heatMult = () => Math.pow(HEAT_HP, run.heat);
  const HEAT_TARGET = 0.5, HEAT_GAIN = 0.45, HEAT_BRICKS = 50;
  const heatStep = (share, late) => (late ? -3 : clamp(Math.round((HEAT_GAIN * Math.log(HEAT_TARGET / Math.max(share, 0.04))) / Math.log(HEAT_HP)), -3, 2));
  const heatPay = () => 1 + Math.min(pact('sauce') ? 0.9 : HEAT_PAY_MAX, HEAT_PAY * Math.max(0, run.heat));
  // The game holds these features back until the given level, so that a new player meets one thing at a time.
  const FROM = { capsules: 2, fever: 5, sales: 6, streak: 7, blimp: 8, clock: 9, sweet: 11, heat: 12, specials: 13, pin: 14, smash: 16 };
  // The first level on which each capsule can drop.
  const PU_FROM = { wide: 2, multi: 2, slow: 2, cash: 3, life: 4, glue: 5, fire: 6, ammo: 6, net: 7, mega: 8, freeze: 9, blimp: 10, x2: 11, pip: 12, storm: 14, gold: 17, nuke: 20, quake: QUAKE_FROM, suds: 15, barn: 18, jar: 25, potato: 28 };
  const unlocked = (it) => (run.level >= (it.seals ? Math.min(it.at, sealFrom()) : it.at) || lv(it.id) > 0) && (!it.seals || run.sealsEver > 0) && (!it.show || it.show());
  // upgrades that can still go up: the pool for sales and the Mystery Box
  const upgradePool = () => ITEMS.filter((it) => it.base && it.max < 99 && it.cat !== 'dark' && unlocked(it) && !(it.req && !it.req()) && lv(it.id) < maxOf(it));
  // Item sets: from SET_FROM, all items of a set at their maximum add one rule.
  const SETS = [
    { id: 'gunsmith', icon: '🔫', name: 'Gunsmith', items: ['belt', 'echo', 'rounds'], text: 'The last shot of each clip fires three times.' },
    { id: 'baron', icon: '🎩', name: 'Blimp Baron', items: ['bait', 'cargo', 'hull', 'goldtix'], text: 'Every fifth blimp that you pop calls a convoy.' },
    { id: 'juggler', icon: '🤹', name: 'Juggler', items: ['twin', 'dmg', 'crit'], text: 'A sweet-spot hit gives that ball +1 pierce until its next bounce.' },
  ];
  const setHave = (s) => s.items.filter((id) => lv(id) >= maxOf(ITEM_BY_ID[id])).length;
  const setOn = (s) => run.level >= SET_FROM && setHave(s) === s.items.length;
  const setById = (id) => setOn(SETS.find((s) => s.id === id));

  // Prices follow the player's wealth, as Heat follows the player's speed. refCoins(level) is the money that an
  // average run has earned when it reaches that level; earned() is what this run has earned. A richer run pays more
  // and a poorer run pays less, so that the shop cannot be bought empty early, whatever new coin source the game gets.
  // flat = an item whose price is a stake or is already made from other prices.
  const PRICE_FROM = 12, PRICE_K = 0.4;
  const earned = () => run.coins + (run.spent || 0);
  const refCoins = (n) => 3.1 * Math.pow(n, 2.75);
  const priceIndex = () => (run.level < PRICE_FROM ? 1 : clamp(Math.pow(earned() / refCoins(run.level), PRICE_K), 0.7, 2.4));
  // SUNDRY MINDS THE SHOP: from SUNDRY_FROM, on one visit in every ten levels (never before a boss), the small snail
  // from the parcel keeps the till. He moves every price tag of the open upgrades to another upgrade, so some are
  // very cheap and some very dear. A tag is gone after one purchase. Sundry does not talk.
  const SUNDRY_FROM = 41;
  const SUNDRY_LINES = ['...', '...?', '(waves)', '(polishes a shelf)', '(points at the till)', '(looks at you for a long time)', '(holds a price tag upside down)'];
  function sundryShift() {
    run.sundry = null;
    if (run.daily || run.level < SUNDRY_FROM || levelDef(run.level).boss) return;
    const d = Math.floor(run.level / 10);
    if (!run.sundryDays) run.sundryDays = {};
    if (run.sundryDays[d] == null) run.sundryDays[d] = 1 + Math.floor(Math.random() * 8);
    if (run.level % 10 !== run.sundryDays[d]) return;
    const pool = upgradePool();
    if (pool.length < 3) return;
    const costs = pool.map(itemCost), k = 1 + Math.floor(Math.random() * (pool.length - 1)), tags = {};
    pool.forEach((it, i) => { tags[it.id] = costs[(i + k) % costs.length]; });
    run.sundry = tags;
  }
  function itemCost(it) {
    if (it.seals) return typeof it.seals === 'function' ? it.seals() : it.seals;
    if (it.price) return Math.round(it.price() * (it.flat ? 1 : priceIndex()));
    const base = it.base * Math.pow(it.grow, lv(it.id) + due(it.id));
    if (run.sundry && run.sundry[it.id] != null) {
      const sc = Math.round(run.sundry[it.id] * haggleF(it));
      return priceLocked(it) ? Math.min(sc, Math.round(base)) : sc;
    }
    const saleF = onSale(it) ? (techLv('t_deals') ? 0.6 : SALE) : 1;
    const cost = Math.round(base * saleF * haggleF(it) * priceIndex() * pactK(it));
    // a lock never makes the price higher
    return priceLocked(it) ? Math.min(cost, Math.round(base)) : cost;
  }
  // Two random upgrades are discounted on every shop visit.
  const SALE = 0.7;
  const onSale = (it) => run.deals.includes(it.id);
  function itemState(it) {
    if (!unlocked(it) || (it.req && !it.req()) || pactLock(it)) return 'locked';
    if (it.use ? it.full && it.full() : lv(it.id) + due(it.id) >= maxOf(it)) return 'max';
    return (it.seals ? run.seals : run.coins) >= itemCost(it) ? 'ok' : 'poor';
  }
  const priceLocked = (it) => !!run.lock && run.lock.at === run.level && run.lock.id === it.id;
  // The Price Lock waits for the player to pick an upgrade.
  const lockArmed = () => !!run.lock && run.lock.at === run.level && !run.lock.id;
  function lockPick(it) {
    if (!it.base || itemState(it) === 'locked' || itemState(it) === 'max') { quip('haggleNo'); sfx.nope(); return; }
    run.lock.id = it.id; saveRun();
    shopMsg = `🔒 ${it.icon} ${it.name} costs its base price for this visit.`; sfx.jackpot();
  }
  let shopMsg = '', shopRerolls = 0, shopLevel = 0;
  // Mortimer Mortar keeps the Bazaar. He is a snail. His lines change nothing in the game.
  const QUIPS = {
    open: ['Welcome back. Wipe your feet. Not on the bricks.', 'Fresh stock! Well. Stock.', 'Take your time. I always do.', 'Everything here fell off a blimp.', 'You break it, you bought it. That is the business model.'],
    boss: ['A boss is next door. Do not tell him my prices.', 'Big one coming. Buy something sharp.', 'If you see the Auditor, I was never here.'],
    buy: ['Pleasure.', 'No refunds. I am a snail. I cannot chase you.', 'A fine choice. Probably.', 'Sold! Slowly.', 'That one was my favourite. They all are.'],
    poor: ['That is a lot of zeros you do not have.', 'Window shopping is free. For now.', 'Come back when your purse is heavier than me.'],
    sale: ['You are robbing me. Please continue.', 'Thirty percent off. My shell weeps.'],
    chili: ['Smells like a bad decision. Enjoy.'],
    icecream: ['Sensible. Boring, but sensible.'],
    devil: ['Oh no. Not HIM again. He never wipes his feet.'],
    box: ['I do not know what is in it. Nobody does.'],
    haggleArm: ['Go on. Point at something.'],
    haggleWin: ['Fine. FINE. My children will eat gravel.', 'You drive a hard bargain. I drive a shell.'],
    haggleLose: ['Haggling? In THIS economy? The price went up.', 'Now it costs more. That is how insults work.'],
    haggleNo: ['Not that one. I have principles. Two of them.'],
    donWin: ["Beginner's luck. Every time."],
    donLose: ['The box ate it. Boxes do that.'],
    tip: ['Oh! Thank you.', 'Most kind.', 'For the shell fund.', 'You are my favourite customer. Today.'],
  };
  const TIP_LINES = { 1: 'Oh! A tip! Thank you.', 5: 'I will name a brick after you.', 9: 'One more and you get a surprise.', 10: 'Here. A Mystery Box, on the house.',
    24: 'One more. Trust me.', 25: 'My favourite brick will visit your next level. Be gentle. Or not.', 49: 'One more and I open the back room.', 50: 'Take a relic. I am retiring. Kidding.',
    75: 'Halfway down the back room. Mind the damp.', 99: 'One more. She has waited 300 years. No rush.' };
  let keeper = '', haggleArm = false, lastBox = null, lastPaid = 0;
  // Mortimer's lines are in snail.js. A key that is not there falls back to the short list in QUIPS.
  // {n} in a line is replaced by a number.
  function snailSay(key, n) {
    const all = (window.BB_SNAIL && window.BB_SNAIL.lines) || {};
    const list = all[key] && all[key].length ? all[key] : QUIPS[key] || [];
    return list.length ? pick(list).replace('{n}', n) : '';
  }
  const quip = (ev, n) => { keeper = snailSay(ev, n) || snailSay('open'); };
  const snailBubble = (key, n) => { const t = snailSay(key, n); return t ? `<div class="keeper"><span class="snail">🐌</span><span class="bubble">${t}</span></div>` : ''; };
  // What he says when the player comes in: the most special thing first.
  function greet() {
    if (run.sundry) { keeper = pick(SUNDRY_LINES); return; }
    const idx = priceIndex(), last = lastSummary, pct = Math.round(Math.abs(idx - 1) * 100);
    if (levelDef(run.level).boss) quip('boss');
    else if (run.level === 2 && Math.random() < 0.7) quip('firstShop');
    else if (last && last.boss) quip('afterBoss');
    else if (last && last.late) quip('lateVisit');
    else if (run.lives <= 1) quip('lives1');
    else if (idx >= 1.15 && Math.random() < 0.6) quip('inflation', pct);
    else if (idx <= 0.9 && Math.random() < 0.6) quip('discount', pct);
    else if (!ITEMS.some((it) => unlocked(it) && itemState(it) === 'ok')) quip('broke');
    else if (run.coins > 6 * betStake() && Math.random() < 0.4) quip('rich');
    else if (run.level >= PARCEL_FROM && run.level < PARCEL_AT && !run.daily && Math.random() < 0.1) quip('parcelWait');
    else if (Math.random() < 0.12) quip('pipShop');
    else quip('open');
  }
  // One haggle per shop visit: the price of one upgrade goes 25% down or 25% up, until you leave.
  const haggleF = (it) => (run.haggle && run.haggle.id === it.id && run.haggle.at === run.level ? run.haggle.f : 1);
  function haggle(it) {
    haggleArm = false;
    const st = itemState(it);
    if (!it.base || (st !== 'ok' && st !== 'poor')) { quip('haggleNo'); sfx.nope(); return; }
    const win = Math.random() < 0.5;
    run.haggle = { id: it.id, at: run.level, f: win ? 0.75 : 1.25 }; saveRun();
    quip(win ? 'haggleWin' : 'haggleLose'); if (win) sfx.jackpot(); else sfx.nope();
  }
  const tipCost = () => Math.max(1, Math.round(coinVal() * (1 + run.tips / 4)));
  function tip() {
    if (run.coins < tipCost()) { quip('poor'); sfx.nope(); return; }
    run.coins -= tipCost(); run.tips++; shopMsg = '';
    keeper = TIP_LINES[run.tips] || snailSay('tip'); sfx.coin(run.tips % 8);
    if (run.tips === 10) { sticker('tipper'); if (upgradePool().length) shopMsg = ITEM_BY_ID.box.use(); }
    if (run.tips === 25) run.favourite = true;
    if (run.tips === 50 && relicChoices().length) run.pendingRelic = true;
    saveRun();
  }
  // After a Mystery Box: a coin flip for one more level of the same upgrade, or the loss of the level from the box.
  function doubleOrNothing() {
    const it = ITEM_BY_ID[lastBox]; lastBox = null;
    if (!it || lv(it.id) < 1) return;
    const win = Math.random() < 0.5;
    run.up[it.id] = lv(it.id) + (win ? 1 : -1);
    shopMsg = win ? `🎲 ${it.icon} ${it.name} level ${lv(it.id)}!` : `🎲 ${it.icon} ${it.name} is back at level ${lv(it.id)}.`;
    quip(win ? 'donWin' : 'donLose'); if (win) sfx.jackpot(); else sfx.nope();
    saveRun();
  }
  function buy(it) {
    if (itemState(it) !== 'ok') { sfx.nope(); quip('poor'); return false; }
    const sale = onSale(it), cost = itemCost(it), setsBefore = SETS.filter(setOn), combosBefore = COMBOS.filter(comboOn);
    if (it.seals) run.seals -= cost;
    else { run.coins -= cost; if (it.base && !it.use) run.spent = (run.spent || 0) + cost; lastPaid = cost; }
    shopMsg = ''; lastBox = null;
    if (it.use) shopMsg = it.use() || '';
    else {
      const posted = pact('mail') && !!run.post;
      if (posted) { run.post[it.id] = due(it.id) + 1; shopMsg = `📦 ${it.icon} ${it.name} is in the post. It arrives after the next level.`; } else run.up[it.id] = lv(it.id) + 1;
      if (priceLocked(it)) run.lock.id = '-'; if (run.sundry) delete run.sundry[it.id];
    }
    const set = SETS.find((s) => setOn(s) && !setsBefore.includes(s));
    if (set) shopMsg = `🧩 Set complete: ${set.icon} ${set.name}! ${set.text}`;
    if (it.cap && lv(it.id) >= it.max) shopMsg = `★ ${it.icon} ${it.cap.name}! ${it.cap.text}`;
    const cb = COMBOS.find((c) => comboOn(c) && !combosBefore.includes(c));
    if (cb) shopMsg = `🧩 Gun combo: ${cb.icon} ${cb.name}! ${cb.text}`;
    quip(cb ? 'combo' : it.cap && lv(it.id) >= it.max ? 'capstone' : QUIPS[it.id] ? it.id : !it.use && lv(it.id) >= maxOf(it) ? 'maxed' : sale ? 'sale' : it.gunItem ? 'gunBuy' : it.cat === 'drone' ? 'droneBuy'
      : it.cat === 'blimp' ? 'blimpBuy' : it.id === 'relicbuy' ? 'relicBuy' : 'buy');
    sfx.buy(); buzz(12); saveRun(); return true;
  }

  // ---------- run / save ----------
  const newPaddleState = () => ({ chassis: 'mk1', clv: { mk1: 1 }, slots: { left: null, right: null, core: null, tips: null }, att: {} });
  let run = null;
  function newRun() {
    return { level: 1, coins: 0, lives: 3, up: {}, lifeBought: 0, relicsBought: 0, score: 0,
      relics: {}, relicUp: {}, vetHits: 0, fever: 0, deals: [], pendingRelic: false, champion: false, bonusStart: 0, stats: newStats(),
      heat: 0, bet: 0, offer: null, nextSpecial: null, safariAt: 0, pendingSafari: false,
      spent: 0, kit: 'none', pv: 1, tips: 0, dare: null, dareOffer: null, banked: {}, star3: 0, seals: 0, sealsEver: 0, quill: newQuill(),
      tp: 0, tpEver: 0, tech: {}, paddle: newPaddleState(), bossTea: null, bootleg: false };
  }
  const newStats = () => ({ bricks: 0, coins: 0, streak: 0, foes: 0, stars: 0, blimps: 0 });
  // bands = the QUILL_BANDS that Quill Cheapwing has visited, beaten = the visits that ended with him driven off
  const newQuill = () => ({ bands: [], beaten: 0 });
  function saveRun() { if (run && !run.daily) store.set(SAVE_KEY, run); }
  function loadRun() {
    const r = store.get(SAVE_KEY, null);
    if (!r || typeof r.level !== 'number') return null;
    r.up = r.up || {};
    // older saves do not have these fields
    r.relics = r.relics || {}; r.relicUp = r.relicUp || {}; r.vetHits = r.vetHits || 0;
    r.fever = r.fever || 0; r.deals = r.deals || [];
    r.lifeBought = r.lifeBought || 0; r.relicsBought = r.relicsBought || 0; r.bonusStart = r.bonusStart || 0;
    r.stats = Object.assign(newStats(), r.stats || {});
    if (r.spent == null) {
      r.spent = 0;
      for (const it of ITEMS) for (let i = 0; it.base && i < (r.up[it.id] || 0); i++) r.spent += Math.round(it.base * Math.pow(it.grow, i));
    }
    for (const [id, base, grow] of GONE) {
      for (let i = 0; i < (r.up[id] || 0); i++) { const c = Math.round(base * Math.pow(grow, i)); r.coins += c; r.spent = Math.max(0, r.spent - c); }
      delete r.up[id];
    }
    if (!DARES[r.dare]) r.dare = null;
    if (!DARES[r.dareOffer]) r.dareOffer = null;
    r.heat = r.heat || 0; r.bet = r.bet || 0; r.tips = r.tips || 0; r.banked = r.banked || {}; r.star3 = r.star3 || 0;
    r.seals = r.seals || 0; r.sealsEver = r.sealsEver || 0; r.quill = r.quill || newQuill();
    r.tp = r.tp || 0; r.tpEver = r.tpEver || 0; r.tech = r.tech || {};
    r.paddle = Object.assign(newPaddleState(), r.paddle || {});
    r.paddle.clv = Object.assign({ mk1: 1 }, r.paddle.clv || {});
    r.paddle.slots = Object.assign({ left: null, right: null, core: null, tips: null }, r.paddle.slots || {});
    r.paddle.att = r.paddle.att || {};
    r.bossTea = r.bossTea || null; r.bootleg = !!r.bootleg;
    if (r.hermit) r.hermit = r.hermit.filter(relicById);
    // a save from before the pacts has a kit that no longer exists
    if (!r.pv) { r.kit = 'none'; r.pv = 1; }
    // The Big Ball upgrade is gone. A save that has it gets the coins back.
    for (let i = 0; i < (r.up.bigball || 0); i++) r.coins += Math.round(85 * Math.pow(1.8, i));
    delete r.up.bigball;
    return r;
  }

  // ---------- Tech Tree, Paddle Chassis & Modular Attachments helpers ----------
  const techById = (id) => TECH.NODES.find((n) => n.id === id);
  const chassisById = (id) => TECH.CHASSIS.find((c) => c.id === id) || TECH.CHASSIS[0];
  const attById = (id) => TECH.ATTACHMENTS.find((a) => a.id === id);
  const myChassis = () => chassisById(run && run.paddle ? run.paddle.chassis : 'mk1');
  const chassisLv = (id) => (run && run.paddle && run.paddle.clv ? run.paddle.clv[id] || 0 : id === 'mk1' ? 1 : 0);
  const attSlot = (slot) => (run && run.paddle && run.paddle.slots ? run.paddle.slots[slot] : null);
  const hasAtt = (id) => !!(run && run.paddle && run.paddle.slots && Object.values(run.paddle.slots).includes(id));
  const attPower = () => (myChassis().id === 'mk5' ? 1.3 : 1) * (1 + 0.1 * Math.max(0, chassisLv(myChassis().id) - 1));
  const relicUp = (id) => !!(run && run.relicUp && run.relicUp[id]);
  const techCost = (n) => Math.round(n.cost * Math.pow(1.75, techLv(n.id)));
  const techTpCost = (n) => n.tp;
  function techReqMet(n) {
    if (!n.req || !n.req.length) return true;
    return n.anyReq ? n.req.some((r) => techLv(r) > 0) : n.req.every((r) => techLv(r) > 0);
  }
  function techCanBuy(n) {
    return !!run && techLv(n.id) < n.max && techReqMet(n) && run.tp >= techTpCost(n) && run.coins >= techCost(n);
  }
  function buyTech(id) {
    const n = techById(id);
    if (!n || !techCanBuy(n)) { sfx.nope(); quip('poor'); return false; }
    run.tp -= techTpCost(n); run.coins -= techCost(n);
    run.tech[id] = techLv(id) + 1;
    shopMsg = `${n.icon} ${n.name} Lv ${run.tech[id]} unlocked!`;
    quip('techBuy'); sfx.techBuy(); buzz(18); saveRun(); return true;
  }
  function buyOrEquipChassis(id) {
    const c = chassisById(id); if (!c || !run) return false;
    const cl = chassisLv(id);
    if (cl > 0) {
      if (run.paddle.chassis === id && cl < 3) {
        const cost = Math.round(c.upCost * Math.pow(1.6, cl - 1)), tp = c.upTp || 1;
        if (run.coins < cost || run.tp < tp) { sfx.nope(); quip('poor'); return false; }
        run.coins -= cost; run.tp -= tp; run.paddle.clv[id] = cl + 1;
        shopMsg = `${c.icon} ${c.name} upgraded to Lv ${cl + 1}!`;
        quip('chassisBuy'); sfx.techBuy(); buzz(18); saveRun(); return true;
      }
      run.paddle.chassis = id; shopMsg = `${c.icon} Equipped ${c.name}!`; sfx.tab(); saveRun(); return true;
    }
    if (run.level < c.at || run.coins < c.cost || run.tp < (c.tp || 0)) { sfx.nope(); quip('poor'); return false; }
    run.coins -= c.cost; run.tp -= (c.tp || 0); run.paddle.clv[id] = 1; run.paddle.chassis = id;
    shopMsg = `${c.icon} Built & equipped ${c.name}!`;
    quip('chassisBuy'); sfx.techBuy(); buzz(24); saveRun(); return true;
  }
  function buyOrEquipAtt(id) {
    const a = attById(id); if (!a || !run) return false;
    if (run.paddle.att[id]) {
      const cur = run.paddle.slots[a.slot];
      run.paddle.slots[a.slot] = cur === id ? null : id;
      shopMsg = cur === id ? `🔧 Unmounted ${a.icon} ${a.name}.` : `🔧 Mounted ${a.icon} ${a.name} on ${a.slot}!`;
      sfx.tab(); saveRun(); return true;
    }
    if (run.level < a.at || run.coins < a.cost || run.tp < (a.tp || 0)) { sfx.nope(); quip('poor'); return false; }
    run.coins -= a.cost; run.tp -= (a.tp || 0); run.paddle.att[id] = true; run.paddle.slots[a.slot] = id;
    shopMsg = `🔧 Built & mounted ${a.icon} ${a.name}!`;
    quip('attBuy'); sfx.techBuy(); buzz(20); saveRun(); return true;
  }
  function earnTP(stars, boss) {
    let n = 1 + (stars === 3 ? 1 : 0) + (boss ? 2 : 0);
    if (G && G.timeUp) n = Math.max(1, n - 1);
    run.tp = (run.tp || 0) + n; run.tpEver = (run.tpEver || 0) + n;
    return n;
  }
  function canAffordAnyTech() { return TECH.NODES.some(techCanBuy); }
  function canAffordAnyLab() {
    if (!run) return false;
    return TECH.CHASSIS.some((c) => {
      const cl = chassisLv(c.id);
      if (cl === 0) return run.level >= c.at && run.coins >= c.cost && run.tp >= (c.tp || 0);
      if (run.paddle.chassis === c.id && cl < 3) return run.coins >= Math.round(c.upCost * Math.pow(1.6, cl - 1)) && run.tp >= (c.upTp || 1);
      return false;
    }) || TECH.ATTACHMENTS.some((a) => !run.paddle.att[a.id] && run.level >= a.at && run.coins >= a.cost && run.tp >= (a.tp || 0));
  }
  let best = store.get(BEST_KEY, { level: 0, score: 0 });

  // ---------- album, kits and lifetime totals ----------
  // meta outlives the run: the stickers, and totals over all runs.
  const meta = Object.assign({ stickers: {}, bricks: 0, blimps: 0, foes: 0, coins: 0, wins: 0, runs: 0, stars: 0, dailyBest: 0, dailyDays: 0, dailyDay: '' }, store.get(META_KEY, {}));
  const saveMeta = () => store.set(META_KEY, meta);
  const STICKERS = [
    { id: 'first', icon: '🧱', name: 'First Brick', hint: 'Clear level 1.' },
    { id: 'nemesis', icon: '🧐', name: 'Nemesis Defeated', hint: 'Break the brick that ended your last run. With a ball.' },
    { id: 'shuffle', icon: '🕺', name: 'The Bazaar Shuffle', hint: 'Wiggle the paddle before a serve.' },
    { id: 'runner', icon: '🏃', name: 'Tag, You Are It', hint: 'Catch a runaway brick.' },
    { id: 'perfect', icon: '🔔', name: 'Ding Dong', hint: 'Hit the sweet spot 5 times in a row.' },
    { id: 'boss1', icon: '👑', name: 'Regicide', hint: 'Beat the Crate King.' },
    { id: 'late', icon: '⏰', name: 'Fashionably Late', hint: 'Let the clock run out.' },
    { id: 'broke', icon: '🕳️', name: 'Tax Evasion', hint: 'Start a level with 0 coins.' },
    { id: 'streak', icon: '🧻', name: 'Toilet Paper Trail', hint: 'Break 50 bricks in one streak.' },
    { id: 'plumber', icon: '⭐', name: 'Three-Star Plumber', hint: 'Get 3 stars on 5 levels in a row.' },
    { id: 'butter', icon: '🧈', name: 'Butterfingers', hint: 'Lose 3 balls in one level and still clear it.' },
    { id: 'chicken', icon: '🐔', name: 'Poultry in Motion', hint: 'Clear a level with the rubber chicken in play.' },
    { id: 'convoy', icon: '🚂', name: 'Convoy Robbery', hint: 'Pop all five blimps of a convoy.' },
    { id: 'tilt', icon: '🎯', name: 'Tilt', hint: 'Light all seven bumpers twice in one round.' },
    { id: 'bubble', icon: '🎈', name: 'Bubble Wrap Enthusiast', hint: 'Pop 25 blimps in one run.' },
    { id: 'spin', icon: '🐚', name: 'Shell Shocked', hint: 'Find the pearl in the shell game.' },
    { id: 'tipper', icon: '🫙', name: 'Big Tipper', hint: 'Tip the shopkeeper 10 times in one run.' },
    { id: 'bounty', icon: '🤠', name: 'Bounty Hunter', hint: 'Win a Wanted Poster.' },
    { id: 'hoard', icon: '🗿', name: 'Relic Hoarder', hint: 'Own 8 relics.' },
    { id: 'hot', icon: '🌶️', name: 'Too Hot To Handle', hint: 'Reach Heat 8.' },
    { id: 'windbag', icon: '💨', name: 'Gone With The Windbag', hint: 'Pop the Windbag.' },
    { id: 'mash', icon: '👾', name: 'Monster Mash', hint: 'Pop 200 monsters in one run.' },
    { id: 'landlord', icon: '🏠', name: 'Landlord', hint: 'Clear level 50.' },
    { id: 'firstbrick', icon: '🧱', name: 'The Next Small One', hint: 'Clear level 100.' },
    { id: 'belly', icon: '🐢', name: 'Belly Rub Denied', hint: 'Bounce off 10 turtle bellies in one level.' },
    { id: 'lifeguard', icon: '🛟', name: 'Lifeguard on Duty', hint: 'Catch 5 falling walkers in one run.' },
    { id: 'seal', icon: '🦭', name: 'Arf Arf', hint: 'Earn 5 Bazaar Seals in one run.' },
    { id: 'fusion', icon: '⚗️', name: 'Frankenrelic', hint: 'Fuse two relics.' },
    { id: 'loose', icon: '🔩', name: 'Loose Change', hint: 'Hit the loose coin counter 10 times.' },
    { id: 'crow', icon: '🐦‍⬛', name: 'Scarecrow', hint: 'Drive off Quill Cheapwing three times in one run.' },
    { id: 'crash', icon: '💾', name: 'Error 0xSNAIL', hint: 'Break the game. It gets better.' },
  ];
  const stickerCount = () => STICKERS.filter((k) => meta.stickers[k.id]).length;
  let newStickers = []; // earned since the last results screen
  function sticker(id) {
    if (meta.stickers[id]) return;
    meta.stickers[id] = true; saveMeta();
    const k = STICKERS.find((x) => x.id === id);
    newStickers.push(k);
    if (G && mode === 'play') { say(W / 2, H * 0.32, `📒 STICKER: ${k.name}`, '#7cf2ff', 2.6, true); sfx.relic(); }
  }
  function stickerNote() {
    if (!newStickers.length) return '';
    const html = `<div class="unlock">📒 New sticker${newStickers.length > 1 ? 's' : ''}: ${newStickers.map((k) => `<b>${k.icon} ${k.name}</b>`).join(' · ')}</div>`;
    newStickers = [];
    return html;
  }
  // Adds what this run did since the last call to the lifetime totals.
  function bankStats() {
    for (const k of ['bricks', 'blimps', 'foes', 'coins']) { meta[k] += run.stats[k] - (run.banked[k] || 0); run.banked[k] = run.stats[k]; }
    saveMeta();
  }
  // ---------- starting pacts ----------
  // A run starts in the Shed of Junk: the player signs for one heirloom (a pact). Each has a boon that shapes the
  // whole run and a grudge that the player feels on every level. run.kit holds its id; pact(id) asks for it.
  // need = the stickers that open it. tag() = a short counter for the chip in the corner of the field.
  // Rules for a new pact: the boon must be felt on level 50 as well as on level 5, the grudge must be a rule and
  // not only a number (Heat takes back plain damage), and both must show on the screen.
  const MORTGAGE_COINS = 250, MORTGAGE_DEBT = 400, MORTGAGE_FROM = 6, MORTGAGE_SHARE = 0.5;
  const SALARY_K = 1.4, SUNDAY_K = 1.4, ARF_K = 0.8, ONLY_K = 2.5, SPEEDRUN_K = 2.5, SPEEDRUN_CLOCK = 0.7, NOTAKE_K = 1.4, DRAWER_UNTIL = 25, PENNY_MAX = 10, PENNY_K = 0.1, HOARD_STEP = 40, HOARD_MAX = 1, SNEEZE = 0.08, CAT_SPILL = 0.1, MAIL_OFF = 0.75;
  const PACTS = [
    { id: 'none', icon: '🧺', name: 'Nothing To Declare', need: 0, boon: 'Relic gifts show four cards. Every boss pays a Bazaar Seal.', curse: 'No heirloom, no grudge. Nan Woodworm looks a bit hurt.', apply: () => {} },
    { id: 'mortgage', icon: '🏚️', name: "Mortimer's Mortgage", need: 0, boon: 'Start with 250 coins.', curse: 'You owe 400. From level 6, half of each level bonus pays it back.',
      apply: (r) => { r.coins = MORTGAGE_COINS; r.debt = MORTGAGE_DEBT; }, tag: () => (run.debt > 0 ? '-' + run.debt : 'paid') },
    { id: 'glass', icon: '🥂', name: 'Glass Cannon', need: 0, boon: 'The ball and the guns hit 50% harder.', curse: 'Two lives at most, forever.', apply: (r) => { r.lives = 2; } },
    { id: 'cat', icon: '🐈', name: 'Nine Lives', need: 0, boon: 'Start with nine lives.', curse: 'With each lost ball, the cat knocks 10% of your coins onto the field.', apply: (r) => { r.lives = 9; } },
    { id: 'bouncy', icon: '🏰', name: 'Bouncy Castle', need: 0, boon: 'The ball hits 50% harder, all run long.', curse: 'The ball is 25% faster, all run long.', apply: (r) => { r.curse = 'bouncy'; } },
    { id: 'sunday', icon: '🛋️', name: 'Lazy Sunday', need: 0, boon: 'No clock. Take all day. The clear bonus is 40% bigger.', curse: 'No speed bonus, and two stars a level at most.', apply: () => {} },
    { id: 'grandpa', icon: '🔫', name: "Grandpa's Pea Shooter", need: 1, boon: 'Start with a Pea Blaster at level 3. Its upgrades are cheap.', curse: 'Grandpa forbids every other gun.', apply: (r) => { r.up.gun_blaster = 3; } },
    { id: 'speedrun', icon: '⏱️', name: "Speedrunner's Sponsor", need: 1, boon: 'The speed bonus pays two and a half times as much, from level 1.', curse: 'Every clock is 30% shorter.', apply: () => {} },
    { id: 'notake', icon: '🚫', name: 'No Take-Backs', need: 2, boon: 'Coins are worth 40% more. Every beaten boss gives a life.', curse: 'No "Try again": when the balls are gone, the run is over.', apply: () => {} },
    { id: 'heirloom', icon: '🗿', name: 'Cursed Heirloom', need: 2, boon: 'Pick one of three relics now.', curse: 'Each comes with a twist that lasts the whole run.', apply: (r) => { r.pendingRelic = true; r.heirloom = true; },
      tag: () => (ODDS[run.curse] ? ODDS[run.curse].icon : '') },
    { id: 'coinop', icon: '🕹️', name: 'Coin-Op Paddle', need: 3, boon: 'No lives. Start with 60 coins. Pay and you keep playing.', curse: 'A lost ball costs coins, more each time in a level. Broke means over.',
      apply: (r) => { r.lives = 1; r.coins = 60; }, tag: () => '' },
    { id: 'hoard', icon: '🐉', name: "Dragon's Hoard", need: 4, boon: 'The coins you hold make the ball hit harder, up to twice as hard.', curse: 'A lost ball makes the dragon sneeze 8% of your coins onto the field.',
      apply: () => {}, tag: () => '+' + Math.round(hoardBonus() * 100) + '%' },
    { id: 'espresso', icon: '☕', name: 'Espresso Holster', need: 5, boon: 'Start with a Pea Blaster. Paddle bounces reload guns twice as fast.', curse: 'Guns never reload by themselves.', apply: (r) => { r.up.gun_blaster = 1; } },
    { id: 'only', icon: '👶', name: 'Only Child', need: 6, boon: 'Your one ball hits two and a half times as hard and is 30% bigger.', curse: 'No second ball, ever.', apply: () => {} },
    { id: 'salary', icon: '💼', name: 'Nine-to-Five', need: 7, boon: `You are on salary: every level bonus pays ×${SALARY_K}.`, curse: 'Bricks drop no coins.', apply: () => {} },
    { id: 'hermitlife', icon: '🦀', name: 'Hermit Life', need: 8, boon: 'Two random relics move in for every level, free.', curse: 'You can never own a relic.', apply: () => {},
      tag: () => (run.hermit || []).map((id) => relicById(id).icon).join('') },
    { id: 'penny', icon: '🧿', name: 'The Cursed Penny', need: 9, boon: 'A haunted penny falls on every level. Catch it: it pays more each time.', curse: 'Drop it and you lose a life (never the last one).',
      apply: (r) => { r.pennies = 0; }, tag: () => '×' + Math.min(PENNY_MAX, (run.pennies || 0) + 1) },
    { id: 'fever', icon: '🔥', name: 'Fever Pitch', need: 10, boon: 'Fever from level 1. It fills twice as fast and lasts 3 seconds longer.', curse: 'Outside a fever, the ball hits 30% softer.', apply: () => {} },
    { id: 'mail', icon: '📦', name: 'Snail Mail Order', need: 11, boon: 'Every upgrade is 25% off.', curse: 'It arrives one level later. There are no sales.', apply: (r) => { r.post = {}; },
      tag: () => { const n = Object.values(run.post || {}).reduce((a, x) => a + x, 0); return n ? n + ' due' : ''; } },
    { id: 'shell', icon: '🐚', name: "Mortimer's Old Shell", need: 12, boon: 'One more Safety Net on every level: it saves a ball.', curse: 'Your paddle moves at snail pace.', apply: () => {} },
    { id: 'sauce', icon: '🌶️', name: 'Ghost Pepper', need: 13, boon: 'Start with a Pea Blaster and an Ammo Belt. Heat pays up to 60% more.', curse: 'Start at Heat 4. Heat never drops below 3.', apply: (r) => { r.heat = 4; r.up.gun_blaster = 1; r.up.belt = 1; } },
    { id: 'ice', icon: '🧊', name: 'Ice Bath', need: 14, boon: 'Heat is frozen: the bricks never get tougher for a fast player.', curse: 'No speed bonus is ever paid.', apply: () => {} },
    { id: 'robots', icon: '🤖', name: 'Robot Custody', need: 15, boon: 'Start with an Orbiter. Bots cost 35% less.', curse: 'Guns cost twice as much.', apply: (r) => { r.up.d_orbit = 1; } },
    { id: 'drawer', icon: '🎰', name: 'The Junk Drawer', need: 16, boon: 'Three random relics tumble out, right now.', curse: `No relic gifts until level ${DRAWER_UNTIL}.`,
      apply: (r) => { for (const x of relicChoices()) r.relics[x.id] = true; } },
    { id: 'blimps', icon: '🎈', name: 'Blimp Magnet', need: 17, boon: 'Blimps from level 2, one more on every level, 50% more cargo.', curse: 'Bricks drop coins half as often.', apply: () => {} },
    { id: 'arf', icon: '🦭', name: 'Arf Arf Contract', need: 18, boon: 'Bazaar Seals from level 1, and twice as many. Seals buy relics Upstairs.', curse: 'Coins and level bonuses are worth 20% less.', apply: (r) => { r.sealsEver = 1; } },
    { id: 'night', icon: '🌙', name: 'Blackout Bazaar', need: 19, boon: 'Every level is a Night Market: coins are worth 50% more.', curse: 'It is dark all run, and there is no other special.', apply: () => {} },
    { id: 'under', icon: '🙃', name: 'Down Under', need: 20, boon: 'Every level cleared in time pays a Bazaar Seal. Seals buy relics Upstairs.', curse: 'Every map that can be turned is upside down.', apply: (r) => { r.sealsEver = 1; } },
  ];
  const PACT_BY_ID = Object.fromEntries(PACTS.map((p) => [p.id, p]));
  const pact = (id) => !!run && run.kit === id;
  const myPact = () => (run && PACT_BY_ID[run.kit]) || PACTS[0];
  // The most lives a run can hold.
  const maxLives = () => (pact('glass') ? 2 : pact('cat') ? 9 : pact('coinop') ? 1 : 6);
  // Coin-Op Paddle: the price of the next ball. It grows with each ball lost in the level.
  const ballFee = (n = G ? G.lost : 0) => Math.round(15 * levelVal() * priceIndex() * Math.pow(1.5, n));
  // The first level that pays Bazaar Seals, and that opens the seal shop.
  const sealFrom = () => (pact('arf') || pact('under') ? 1 : pact('none') ? 10 : SEAL_FROM);
  // Snail Mail Order: the levels of an upgrade that are in the post
  const due = (id) => (run && run.post && run.post[id]) || 0;
  function deliverPost() {
    const ids = Object.keys(run.post || {}).filter((id) => run.post[id] > 0);
    for (const id of ids) run.up[id] = lv(id) + run.post[id];
    if (run.post) run.post = {};
    return ids.map((id) => ITEM_BY_ID[id].icon).join(' ');
  }
  // What a pact does to the price of an upgrade.
  const pactK = (it) => (pact('grandpa') && it.id === 'gun_blaster' ? 0.6 : pact('robots') && it.cat === 'drone' ? 0.65 : pact('robots') && it.gunItem ? 2 : pact('mail') ? MAIL_OFF : 1);
  // A pact can forbid an item: the text for the lock on its card, or ''.
  const pactLock = (it) => (pact('only') && it.id === 'twin' ? 'Only Child' : pact('grandpa') && it.gunItem && it.id !== 'gun_blaster' ? 'Grandpa says no' : '');
  // The Cursed Penny: it falls once on each level, through the bricks. It pays PENNY_K of the clear bonus for each
  // penny caught in a row (up to PENNY_MAX). A penny that falls past the paddle takes a life and ends the row.
  const pennyPay = () => Math.max(3, Math.round(PENNY_K * (15 + run.level * 4) * COIN_MULT * levelVal() * Math.min(PENNY_MAX, (run.pennies || 0) + 1)));
  function pennyDrop() {
    if (!pact('penny') || G.penny || G.clock < G.pennyAt) return;
    G.penny = true;
    G.coins.push({ x: rand(50, W - 50), y: HUD_H + 12, vx: 0, vy: 0, spin: Math.random() * 6, val: pennyPay(), bub: 0, cursed: true });
    say(W / 2, HUD_H + 64, '🧿 THE PENNY DROPS!', '#d9a8ff', 1.5, true); sfx.teleport();
  }
  function pennyCaught(c) {
    run.pennies = (run.pennies || 0) + 1;
    say(clamp(c.x, 90, W - 90), c.y - 34, `🧿 PENNY ×${Math.min(PENNY_MAX, run.pennies)}!`, '#d9a8ff', 1.2, true); sfx.jackpot();
  }
  function pennyLost() {
    run.pennies = 0; shake(10); flashScreen('#7a2aff', 0.3); sfx.lose(); buzz(60);
    if (run.lives > 1) { run.lives--; say(W / 2, H * 0.5, '🧿 The penny got away! −1 life', '#ff6b8b', 1.8, true); }
    else say(W / 2, H * 0.5, '🧿 The penny got away!', '#ff6b8b', 1.8, true);
  }
  // Dragon's Hoard: +10% ball damage for each pile of HOARD_STEP coins (times the coin value and the price index).
  const hoardBonus = () => (pact('hoard') ? Math.min(HOARD_MAX, 0.1 * Math.floor(run.coins / (HOARD_STEP * levelVal()))) : 0);
  // share of the player's coins falls from the top of the field as real coins: they can be caught again
  function spillCoins(share, word) {
    const total = Math.floor(run.coins * share);
    if (total < 1) return;
    run.coins -= total;
    const n = Math.min(12, total);
    for (let i = 0; i < n; i++) G.coins.push({ x: rand(30, W - 30), y: HUD_H + 14 + rand(0, 40), vx: rand(-30, 30), vy: rand(-60, 20), spin: Math.random() * 6, val: Math.floor(total / n) + (i < total % n ? 1 : 0), bub: 0, spilt: true });
    say(W / 2, HUD_H + 70, word, '#ffd23f', 1.2, true);
  }
  // The pact pick is dealt from the pacts that the stickers have opened: PACT_DEAL cards and Nothing To Declare.
  // A pact that the player has never been dealt comes first. One rummage is free; each one after it costs a life.
  const PACT_DEAL = 3;
  let pactDeal = [], pactPick = null, pactRummage = 0, pactKeep, pactLine = '';
  function dealPacts() {
    const have = stickerCount(), seen = meta.pactSeen || (meta.pactSeen = {});
    const pool = PACTS.filter((p) => p.id !== 'none' && have >= p.need && !pactDeal.includes(p.id));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    pool.sort((a, b) => (seen[a.id] ? 1 : 0) - (seen[b.id] ? 1 : 0));
    const next = pool.slice(0, PACT_DEAL).map((p) => p.id);
    // a small pool deals the old cards again
    pactDeal = next.length >= PACT_DEAL ? next : next.concat(pactDeal).slice(0, PACT_DEAL);
    for (const id of pactDeal) seen[id] = true;
    saveMeta(); pactPick = null;
  }
  const blimpFrom = () => (run.kit === 'blimps' ? 2 : FROM.blimp);
  const feverFrom = () => (pact('fever') ? 1 : FROM.fever);
  // keep = a relic that a star run takes along (a star run is one that showKeepRelic starts)
  function beginRun(kitId, keep) {
    const kit = PACT_BY_ID[kitId] || PACTS[0], star = keep !== undefined;
    run = newRun(); lastSummary = null; store.del(SAVE_KEY); shopLevel = 0;
    run.kit = kit.id; kit.apply(run);
    if (star) { run.stars = meta.stars; run.heat += STAR_HEAT * meta.stars; if (keep) run.relics[keep] = true; }
    meta.runs++; saveMeta(); saveRun();
    if (run.pendingRelic) showRelics(); else startLevel();
  }
  const brickFact = (n) => (n < 500 ? 'a garden wall' : n < 5000 ? 'a garage' : n < 20000 ? 'a small house' : n < 100000 ? 'a block of flats' : 'a small town');
  function recordBest() {
    if (run.daily) return;
    const reached = run.level;
    if (reached > best.level || run.score > best.score) {
      best = { level: Math.max(best.level, reached), score: Math.max(best.score, run.score) };
      store.set(BEST_KEY, best);
    }
  }

  // ---------- levels ----------
  // The campaign maps are in levels.js.
  const LEVELS = window.BB_LEVELS, LORE = window.BB_LORE;
  // The campaign has two acts: the Bazaar (levels 1 to ACT1) and the back room (to LEVELS.length). Endless mode follows.
  const ACT1 = 50, ENDLESS_BOSSES = 6;
  const BRICK_COLORS = ['#5ef0ff', '#7cf2a8', '#ffe066', '#ffa94d', '#ff6b8b', '#c08cff', '#7c8cff'];

  function makeBrick(r, c, type, hp) {
    return { x: LEFT + c * (BW + GAP), y: TOP + r * (BH + GAP), w: BW, h: BH, hp, maxhp: hp, type, alive: true, flash: 0, col: c, row: r, spawnT: 6 + Math.random() * 4,
      punch: 0, delay: r * 0.045 + c * 0.022, loot: 8 };
  }
  // Brick toughness by level: [level, factor], linear between the points. It follows the arsenal that a player
  // can afford at that level, with average play. Heat corrects it for each player. The first five levels have soft
  // bricks. After level 50 it grows 5% per level.
  const HP_CURVE = [[1, 0.6], [5, 0.6], [6, 1], [8, 1], [12, 1.6], [16, 3.5], [20, 8], [24, 16], [30, 45], [35, 100], [40, 180], [45, 300], [50, 420]];
  function hpMult(n) {
    if (n >= 50) return 420 * Math.pow(1.05, n - 50);
    const i = HP_CURVE.findIndex(([l]) => l > n), [l0, h0] = HP_CURVE[i - 1], [l1, h1] = HP_CURVE[i];
    return h0 + ((h1 - h0) * (n - l0)) / (l1 - l0);
  }
  function brickFor(ch, r, c, n) {
    const m = hpMult(n) * heatMult() * (relic('nightshift') && night() ? 0.75 : 1);
    if (ch >= '1' && ch <= '9') return makeBrick(r, c, 'normal', Math.round(+ch * m));
    if (ch === 'S') return makeBrick(r, c, 'steel', Math.round((4 + Math.floor(Math.min(n, 50) / 6)) * m));
    if (ch === 'B') return makeBrick(r, c, 'bomb', 1);
    if (ch === 'T') return makeBrick(r, c, 'tnt', 1);
    if (ch === 'G') return makeBrick(r, c, 'gold', Math.round((2 + Math.floor(Math.min(n, 50) / 8)) * m));
    if (ch === 'X') return makeBrick(r, c, 'stone', 999);
    if (ch === 'H') return makeBrick(r, c, 'hive', Math.round((6 + Math.floor(Math.min(n, 50) / 5)) * m));
    if (ch === 'Z') return makeBrick(r, c, 'volt', Math.round(2 * m));
    if (ch === 'P') return makeBrick(r, c, 'prism', Math.round(2 * m));
    if (ch === 'D') return makeBrick(r, c, 'dice', Math.round(2 * m));
    if (ch === 'C') return makeBrick(r, c, 'chest', Math.round(6 * m));
    if (ch === '?') return makeBrick(r, c, 'mystery', Math.round(m));
    if (ch === 'J') return makeBrick(r, c, 'pinata', PINATA_HITS);
    if (ch === 'U') return makeBrick(r, c, 'turtle', Math.round(4 * m));
    if (ch === 'K') return Object.assign(makeBrick(r, c, 'key', Math.round(3 * m)), { key: true });
    if (ch === 'L') return Object.assign(makeBrick(r, c, 'stone', 999), { lock: Math.round(4 * m) });
    if (ch === 'F') return makeBrick(r, c, 'fuse', 1);
    if (ch === 'I') return makeBrick(r, c, 'domino', Math.round(3 * m));
    if (ch === '$') return makeBrick(r, c, 'tag', Math.round(2 * m));
    return null;
  }
  // Endless mode after the campaign: seeded symmetric maps, more enemies, a boss every 10 levels.
  const PINATA_HITS = 5;
  const SPECIAL_BRICKS = [[0.08, 'S'], [0.1, 'B'], [0.13, 'G'], [0.145, 'H'], [0.165, 'Z'], [0.185, 'P'], [0.2, '?'], [0.212, 'T'], [0.226, 'C'], [0.24, 'D'], [0.25, 'J'], [0.262, 'U']];
  function endlessLevel(n) {
    const rnd = mulberry32(n * 7919 + 13), over = n - LEVELS.length;
    const R = 7 + Math.floor(rnd() * 3);
    const top = Math.min(9, 7 + Math.floor(over / 5));
    const boss = n % 10 === 0 ? 1 + ((n / 10 - 1) % ENDLESS_BOSSES) : 0;
    const map = [];
    if (boss) for (let r = 0; r < 5; r++) map.push('..........');
    const rows = boss ? 3 : R;
    for (let r = 0; r < rows; r++) {
      const half = [];
      for (let c = 0; c < 5; c++) {
        const roll = rnd();
        let ch = roll < 0.78 ? String(Math.max(1, Math.min(9, top - Math.floor(r / 2) - Math.floor(rnd() * 2)))) : '.';
        const sp = SPECIAL_BRICKS.find(([p]) => roll < p);
        // a turtle in the top rows has no room above it
        if (sp && !(boss && sp[1] === 'H') && !(r < 3 && sp[1] === 'U')) ch = sp[1];
        half.push(ch);
      }
      map.push(half.join('') + half.slice().reverse().join(''));
    }
    if (!boss) {
      map.push('..........', '..........');
      for (let r = 0; r < 2; r++) {
        const half = [];
        for (let c = 0; c < 5; c++) {
          const roll = rnd();
          half.push(r === 1 && roll < 0.1 ? 'X' : roll < 0.45 ? String(Math.max(1, top - 3 - Math.floor(rnd() * 2))) : '.');
        }
        map.push(half.join('') + half.slice().reverse().join(''));
      }
    }
    const kinds = ['drifter', 'shooter', 'mender', 'thief', 'splitter', 'bomber', 'spook', 'jester', 'bulwark', 'zapper'];
    const foes = {};
    const count = Math.min(7, 4 + Math.floor(over / 4));
    for (let i = 0; i < count; i++) { const k = kinds[Math.floor(rnd() * kinds.length)]; foes[k] = (foes[k] || 0) + 1; }
    return { name: boss ? BOSSES[boss].name + (n > 10 * boss ? ' returns' : '') : 'Endless ' + over, map, foes: boss ? {} : foes, boss };
  }
  function levelDef(n) { return n <= LEVELS.length ? LEVELS[n - 1] : endlessLevel(n); }
  // The Upside-Down Map oddity turns the map over. Boss maps stay as they are.
  const flipped = (def) => (run.odd === 'flip' || (pact('under') && !def.wheel && !def.map.some((row) => /[XL()]/.test(row)))) && !def.boss;
  const levelMap = (def) => (flipped(def) ? def.map.slice().reverse() : def.map);
  // def.slide = { row: px per second }: the row is a conveyor that wraps around.
  // def.wheel = { x, y, r, n, speed, hp }: n bricks that turn around a hub.
  function genLevel(n) {
    const def = levelDef(n), bricks = [];
    levelMap(def).forEach((row, r) => {
      const slide = def.slide && !flipped(def) ? def.slide[r] : 0;
      for (let c = 0; c < COLS; c++) {
        const b = brickFor(row[c] || '.', r, c, n);
        if (!b) continue;
        if (slide) { b.slide = slide; b.x0 = b.x; }
        bricks.push(b);
      }
    });
    for (let i = 0; def.wheel && i < def.wheel.n; i++) {
      const b = makeBrick(99, -9, 'normal', Math.round(def.wheel.hp * hpMult(n) * heatMult()));
      b.wheel = (i / def.wheel.n) * Math.PI * 2; b.delay = 0.3; bricks.push(b);
    }
    if (n >= LISTED_FROM && !def.boss && run && !run.daily && Math.random() < LISTED_CHANCE) {
      const k = pick(bricks.filter((b) => b.type === 'normal' && b.row >= 3 && b.row < 90 && !b.slide));
      if (k) Object.assign(k, { type: 'stone', listed: true, hp: 999, maxhp: 999, hits: 0 });
    }
    return bricks;
  }
  // Bumpers ('O') and the two portals ('(' and ')') of a map.
  function setupField() {
    levelMap(G.def).forEach((row, r) => {
      for (let c = 0; c < COLS; c++) {
        const x = LEFT + c * (BW + GAP) + BW / 2, y = TOP + r * (BH + GAP) + BH / 2;
        if (row[c] === 'O') spawnFoe('bumper', x, y).r = 16;
        if (row[c] === '(' || row[c] === ')') G.portals.push({ x, y });
      }
    });
  }
  // The wheel of the last boss turns around her: wh.ry makes it an oval.
  const wheelHub = (wh) => (G.boss && G.boss.kind === 7 ? { x: G.boss.x, y: G.boss.y + G.boss.h / 2 } : wh);
  const BELT_W = W + BW; // a conveyor is as long as the field plus one brick
  function updateField(dt) {
    const wh = G.def.wheel;
    for (const b of G.bricks) {
      if (!b.alive) continue;
      if (b.slide) b.x = -BW + ((((b.x0 + BW + b.slide * G.time) % BELT_W) + BELT_W) % BELT_W);
      else if (b.wheel != null && wh) { const a = b.wheel + G.time * wh.speed, hub = wheelHub(wh); b.x = hub.x + Math.cos(a) * wh.r - BW / 2; b.y = hub.y + Math.sin(a) * (wh.ry || wh.r) - BH / 2; }
      if (b.ty != null) slideDown(b, dt);
    }
    G.wind = special('wind') ? Math.sin(G.time * 0.5) * 130 : 0;
    openLocks();
  }
  // LANDSLIDE: the stack of bricks right above a broken brick slides one row down. Stone and conveyor bricks stay
  // and hold up what is above them; wheel bricks and runners are not in the grid (row 99).
  const SLIDE_V = 160;
  function landslide(b) {
    if (b.row >= 90 || b.slide) return;
    for (let r = b.row - 1; r >= 0; r--) {
      const o = G.bricks.find((k) => k.alive && k.col === b.col && k.row === r);
      if (!o || o.type === 'stone' || o.slide) break;
      o.row++; o.ty = TOP + o.row * (BH + GAP);
    }
  }
  // Moves a sliding brick toward its new row. The creatures that sit on it move with it.
  function slideDown(b, dt) {
    const dy = Math.min(b.ty - b.y, SLIDE_V * dt);
    b.y += dy;
    if (b.y >= b.ty) { b.y = b.ty; b.ty = null; }
    for (const o of G.birds) if (o.on === b && !o.fly) o.y += dy;
    for (const o of G.frogs) if (o.on === b && !o.hop) o.y += dy;
  }
  // Today's special: about one level in three has a twist, and always the level that introduces them. Never on boss levels.
  const SPECIALS = [
    { id: 'gold', name: 'GOLD RUSH', text: 'Extra gold bricks' },
    { id: 'tnt', name: 'DEMOLITION DAY', text: 'Extra bomb bricks' },
    { id: 'capsules', name: 'CAPSULE RAIN', text: 'Three times the capsules' },
    { id: 'big', name: 'BIG BALL DAY', text: 'Giant balls all level', open: true },
    { id: 'storm', name: 'THUNDERSTORM', text: 'Lightning helps all level' },
    { id: 'blimps', name: 'BLIMP PARADE', text: 'Loot blimps keep coming' },
    { id: 'party', name: 'FEVER PARTY', text: 'Fever fills twice as fast' },
    { id: 'twins', name: 'DOUBLE TROUBLE', text: 'Two more balls on every serve' },
    { id: 'wind', name: 'WINDY DAY', text: 'Gusts push the ball and the coins' },
    { id: 'night', name: 'NIGHT MARKET', text: 'Lights out. Coins are worth 50% more' },
    { id: 'cheese', name: 'CHEESE DAY', text: 'Every hit takes a bite: a hurt brick gets narrower', open: true, fixed: true },
    { id: 'bill', name: 'YOU BREAK IT, YOU BUY IT', text: 'Every brick goes on your bill' },
    { id: 'happy', name: 'HAPPY HOUR', text: 'A bell rings now and then. For 3 seconds coins are worth triple' },
    { id: 'wrap', name: 'ROUND THE WORLD', text: 'The side walls are open. The ball comes back in on the other side' },
    { id: 'dayoff', name: "PIP'S SHIFT", text: 'Let go, and Pip steers. Your own bullseyes pay double', from: 14 },
    { id: 'slide', name: 'LANDSLIDE', text: 'Bricks slide down into every gap', from: 26, fixed: true },
    { id: 'insomnia', name: 'INSOMNIA MARKET', text: 'The bricks are asleep. Coins are worth 50% more', from: 26, clock: true },
    { id: 'cuckoo', name: 'CUCKOO', text: 'Fever now, and the fever fills twice as fast', from: 26, clock: true },
  ];
  // The specials that a level can roll or book. open = not on stone maps (giant balls do not fit through the gaps),
  // fixed = not on maps with portals or a wheel, clock = only by the wall clock (clockSpecial).
  function specialPool(def, n) {
    const stone = def.map.some((row) => /[XL]/.test(row)), fixed = !!def.wheel || def.map.some((row) => /[()]/.test(row));
    return SPECIALS.filter((x) => !x.clock && !(x.open && stone) && !(x.fixed && fixed) && (x.from || 0) <= n);
  }
  // INSOMNIA MARKET from midnight to 5 am, CUCKOO in the first two minutes of every hour.
  function clockSpecial(n) {
    const now = new Date(), id = now.getHours() < 5 ? 'insomnia' : now.getMinutes() < 2 ? 'cuckoo' : null;
    return id && n >= specialById(id).from ? specialById(id) : null;
  }
  function rollSpecial(def, bricks) {
    if (def.boss) return null;
    const booked = run.daily ? run.daily.special : pact('night') ? 'night' : run.nextSpecial;
    if (!booked && (run.level < FROM.specials || (run.level > FROM.specials && Math.random() > 0.35))) return null;
    const sp = booked ? specialById(booked) : clockSpecial(run.level) || pick(specialPool(def, run.level));
    const swap = (type, share) => { for (const b of bricks) if (b.type === 'normal' && Math.random() < share) { b.type = type; if (type === 'bomb') b.hp = b.maxhp = 1; } };
    if (sp.id === 'gold') swap('gold', 0.14);
    if (sp.id === 'tnt') swap('bomb', 0.1);
    return sp;
  }
  const special = (id) => !!G.special && G.special.id === id;
  const specialById = (id) => SPECIALS.find((x) => x.id === id);

  // ---------- game state ----------
  let mode = 'menu'; // menu | play | pause | shop | over
  let G = null;
  const paddle = { x: W / 2, tx: W / 2, w: 90, y: PADDLE_Y, squish: 0 };
  let lastSummary = null;
  const sessionT0 = performance.now();
  let said10 = false;

  // Generous on the first levels (more so on the first three), then it grows slowly: late levels must not drag.
  const parTime = (n) => Math.min(100, Math.round((n <= 3 ? 15 : 0) + 45 + 6 * Math.min(n, 8) + 2.5 * clamp(n - 8, 0, 8) + 1.5 * Math.max(0, n - 16)));
  function basePaddleW() {
    const ch = myChassis(), cl = chassisLv(ch.id);
    return (84 * (1 + 0.12 * lv('width')) * ch.wMul * (1 + 0.08 * Math.max(0, cl - 1)) + (hasAtt('att_blades') ? 24 : 0)) * (odd('grease') ? 1.5 : 1);
  }
  function puDur(base) { return base * (1 + 0.15 * lv('puluck')); }

  const MIMIC_FROM = 12, PANIC_FROM = 10, BIRD_FROM = 6;
  // The first level of each creature of the critters section, and of the boss cameo.
  const CAMEO_FROM = 12, PEEK_FROM = 14, WALKER_FROM = 18, FROG_FROM = 22;
  // Bricks with a free cell above them, where a creature can stand. taken = bricks that already have one.
  // The row of the cell of brick o. A brick that dances in the conga keeps its cell.
  const cellRow = (o) => (o.conga ? o.row - CONGA_ROW : o.row);
  const ledges = (taken) => G.bricks.filter((b) => b.alive && b.row < 90 && !b.slide && !taken.has(b) && !G.bricks.some((o) => o.alive && o.col === b.col && cellRow(o) === b.row - 1));
  // ---------- pigeons ----------
  // Birds sit on bricks and watch the ball. A ball that comes close scares a bird away; it drops a coin, three times at most.
  function perch(p) {
    const spots = ledges(new Set(G.birds.map((o) => o.on)));
    p.on = spots.length ? pick(spots) : null;
    p.tx = p.on ? p.on.x + p.on.w / 2 + rand(-10, 10) : p.x < W / 2 ? -30 : W + 30;
    p.ty = p.on ? p.on.y - 6 : rand(110, 300);
    p.fly = true;
  }
  function updateBirds(dt) {
    for (const p of G.birds) {
      if (p.gone) continue;
      if (p.fly) {
        const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy) || 1, sp = 260 * dt;
        if (d <= sp) { p.x = p.tx; p.y = p.ty; p.fly = false; p.gone = !p.on; } else { p.x += (dx / d) * sp; p.y += (dy / d) * sp; }
        continue;
      }
      if (!p.on.alive || p.on.row >= 90) { perch(p); continue; }
      if (!G.balls.some((b) => !b.stuck && Math.hypot(b.x - p.x, b.y - p.y) < 46)) continue;
      if (p.paid++ < 3) dropCoin(p.x, p.y, 1, true);
      burst(p.x, p.y, '#e8ecff', 4, 90); sfx.eek(); perch(p);
    }
  }
  function drawBirds(t) {
    const ball = G.balls[0];
    for (const p of G.birds) {
      if (p.gone) continue;
      const look = ball ? clamp((ball.x - p.x) / 50, -2, 2) : 0, flap = p.fly ? Math.sin(t * 30) * 5 : 0;
      ctx.fillStyle = '#b8c0d8'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 7, 5, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x + look * 1.5, p.y - 6, 4, 0, TAU); ctx.fill();
      if (p.fly) {
        ctx.beginPath(); ctx.moveTo(p.x - 3, p.y - 2); ctx.lineTo(p.x - 13, p.y - 6 - flap); ctx.lineTo(p.x - 2, p.y + 2);
        ctx.moveTo(p.x + 3, p.y - 2); ctx.lineTo(p.x + 13, p.y - 6 - flap); ctx.lineTo(p.x + 2, p.y + 2); ctx.fill();
      }
      ctx.fillStyle = '#ff9a3d'; ctx.fillRect(p.x + look * 1.5 + (look >= 0 ? 3 : -6), p.y - 6, 3, 2);
      ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(p.x + look * 2.2, p.y - 7, 1.2, 0, TAU); ctx.fill();
    }
  }
  // ---------- critters ----------
  // Small creatures that live on the bricks. They never hurt the player. Guns do not see them; only a ball touches
  // them, and each pays a few coins at most. Not in bonus rounds or boss levels.
  // n = how many come to a level: none in (1 - share) of the levels, else 1 to max.
  const crowd = (from, share, max) => (run.level >= from && Math.random() < share ? 1 + ((Math.random() * max) | 0) : 0);
  // Moves o toward (o.tx, o.ty). Returns true on arrival.
  function walkTo(o, speed, dt) {
    const dx = o.tx - o.x, dy = o.ty - o.y, d = Math.hypot(dx, dy) || 1, sp = speed * dt;
    if (d <= sp) { o.x = o.tx; o.y = o.ty; return true; }
    o.x += (dx / d) * sp; o.y += (dy / d) * sp;
    return false;
  }
  const exit = (x) => (x < W / 2 ? -30 : W + 30);

  // Ball Frog: sits on a ledge. Its tongue takes a ball that comes down near it, holds it while the frog puffs up, and
  // spits it straight up as a fireball. Then the frog sleeps. A ball that hits it from below while it is awake stuns
  // it and shakes out coins, FROG_PAYS times at most.
  const FROG_REACH = 55, FROG_HOLD = 0.5, FROG_FIRE = 2, FROG_SLEEP = 6, FROG_STUN = 3, FROG_COINS = 3, FROG_PAYS = 3;
  function seatFrog(f) {
    const spots = ledges(new Set(G.frogs.map((o) => o.on)));
    f.on = spots.length ? pick(spots) : null;
    f.tx = f.on ? f.on.x + f.on.w / 2 : exit(f.x); f.ty = f.on ? f.on.y - 7 : f.y;
    f.hop = true;
  }
  function addFrog() {
    const f = { x: 0, y: 0, ball: null, holdT: 0, sleepT: 0, stunT: 0, paid: 0 };
    G.frogs.push(f); seatFrog(f);
    f.x = f.tx; f.y = f.ty; f.hop = false; f.gone = !f.on;
  }
  function letGo(f) {
    const b = f.ball;
    if (!b) return;
    f.ball = null; b.frog = null; b.vx = rand(-40, 40); b.vy = -ballSpeed(); b.x = f.x; b.y = f.y - 14; b.inside = new Set();
  }
  function updateFrogs(dt) {
    for (const f of G.frogs) {
      if (f.gone) continue;
      if (f.hop) { if (walkTo(f, 220, dt)) { f.hop = false; f.gone = !f.on; } continue; }
      if (!f.on.alive) { letGo(f); seatFrog(f); continue; }
      if (f.stunT > 0) { f.stunT -= dt; continue; }
      if (f.ball) {
        const b = f.ball, k = Math.min(1, dt * 20);
        b.x += (f.x - b.x) * k; b.y += (f.y - 4 - b.y) * k;
        if ((f.holdT -= dt) > 0 && G.clearT < 0) continue;
        letGo(f); b.fireT = FROG_FIRE; f.sleepT = FROG_SLEEP;
        sfx.launch(); burst(f.x, f.y - 10, '#ff8a3d', 10, 160); say(f.x, f.y - 22, 'PTOO!', '#ff8a3d', 0.8);
        continue;
      }
      if (f.sleepT > 0) { f.sleepT -= dt; continue; }
      for (const b of G.balls) {
        if (b.stuck || b.frog) continue;
        const d = Math.hypot(b.x - f.x, b.y - f.y);
        if (b.vy < 0 && d < 10 + b.r) {
          f.stunT = FROG_STUN; say(f.x, f.y - 18, 'ribbit?', '#c8ffb0', 1.2); sfx.eek(); burst(f.x, f.y, '#5ec24a', 8, 120);
          if (f.paid++ < FROG_PAYS) dropCoin(f.x, f.y, FROG_COINS, true);
          break;
        }
        if (b.vy > 0 && d < FROG_REACH && G.clearT < 0) {
          f.ball = b; b.frog = f; f.holdT = FROG_HOLD; b.trail = [];
          sfx.steal(); say(f.x, f.y - 22, 'SLURP!', '#ff7ad9', 0.8); heckle('frog', 'That frog has your ball. Rude.');
          break;
        }
      }
    }
  }
  function drawFrogs(t) {
    for (const f of G.frogs) {
      if (f.gone) continue;
      const puff = f.ball ? 1 + 0.5 * clamp(1 - f.holdT / FROG_HOLD, 0, 1) : 1, x = f.x, y = f.y - (f.hop ? Math.abs(Math.sin(t * 10)) * 10 : 0);
      if (f.ball) { ctx.strokeStyle = '#ff7ad9'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y - 2); ctx.lineTo(f.ball.x, f.ball.y); ctx.stroke(); }
      ctx.fillStyle = '#5ec24a'; ctx.beginPath(); ctx.ellipse(x, y, 10 * puff, 7 * puff, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#d8f5b0'; ctx.beginPath(); ctx.ellipse(x, y + 2 * puff, 6 * puff, 4 * puff, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#5ec24a'; ctx.beginPath(); ctx.arc(x - 5, y - 6, 3.5, 0, TAU); ctx.arc(x + 5, y - 6, 3.5, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#1b1f33'; ctx.fillStyle = '#1b1f33'; ctx.lineWidth = 1.2;
      if (f.sleepT > 0 || f.stunT > 0) {
        ctx.beginPath(); ctx.moveTo(x - 7, y - 6); ctx.lineTo(x - 3, y - 6); ctx.moveTo(x + 3, y - 6); ctx.lineTo(x + 7, y - 6); ctx.stroke();
        ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = f.stunT > 0 ? '#ffe066' : '#c9d0ff'; ctx.fillText(f.stunT > 0 ? '★' : 'z', x + 10 + Math.sin(t * 3) * 2, y - 14 - (t * 8) % 6);
      } else { ctx.beginPath(); ctx.arc(x - 5, y - 6, 1.5, 0, TAU); ctx.arc(x + 5, y - 6, 1.5, 0, TAU); ctx.fill(); }
    }
  }

  // Ledge Walker: walks on top of a row of bricks and turns at its end. When the brick under it breaks it runs in
  // the air for a moment and falls. The paddle can catch it; a miss costs nothing.
  const WALKER_SPEED = 32, WALKER_OOPS = 0.4, WALKER_PAY = 6;
  // The brick of the given row under x that has a free cell above it, or undefined.
  const floorAt = (row, x) => G.bricks.find((b) => b.alive && b.row === row && !b.slide && x >= b.x - GAP && x <= b.x + b.w + GAP && !G.bricks.some((o) => o.alive && o.col === b.col && cellRow(o) === row - 1));
  function addWalker() {
    const spots = ledges(new Set());
    if (!spots.length) return;
    const b = pick(spots);
    G.walkers.push({ x: b.x + b.w / 2, y: b.y, row: b.row, dir: Math.random() < 0.5 ? -1 : 1, state: 'walk', t: Math.random() * 6, vy: 0, oopsT: 0 });
  }
  function updateWalkers(dt) {
    for (const w of G.walkers) {
      if (w.gone) continue;
      w.t += dt;
      if (w.state === 'walk') {
        if (!floorAt(w.row, w.x)) { w.state = 'oops'; w.oopsT = WALKER_OOPS; say(w.x, w.y - 26, 'uh-oh', '#ffffff', 1); sfx.eek(); continue; }
        const nx = w.x + w.dir * WALKER_SPEED * dt;
        if (floorAt(w.row, nx + w.dir * 5)) w.x = nx; else w.dir = -w.dir;
      } else if (w.state === 'oops') {
        if ((w.oopsT -= dt) <= 0) { w.state = 'fall'; heckle('walker', 'Man overboard!'); }
      } else {
        w.vy = Math.min(w.vy + 700 * dt, 420); w.y += w.vy * dt;
        if (onPaddle(w.x, w.y, 8)) {
          w.gone = true; dropCoin(w.x, PADDLE_Y - 20, WALKER_PAY, true); say(w.x, PADDLE_Y - 34, 'thanks!', '#7cf2a8', 1.2); sfx.pu();
          run.caught = (run.caught || 0) + 1;
          if (run.caught >= 5) sticker('lifeguard');
        } else if (w.y > bottom() + 20) w.gone = true;
      }
    }
  }
  function drawWalkers() {
    for (const w of G.walkers) {
      if (w.gone) continue;
      const k = Math.sin(w.t * (w.state === 'walk' ? 9 : 40)) * 4, x = w.x, y = w.y;
      ctx.strokeStyle = '#1b1f33'; ctx.lineWidth = 2; ctx.beginPath();
      ctx.moveTo(x - 3, y - 7); ctx.lineTo(x - 3 + k, y); ctx.moveTo(x + 3, y - 7); ctx.lineTo(x + 3 - k, y); ctx.stroke();
      ctx.fillStyle = '#ffd27a'; ctx.beginPath(); ctx.arc(x, y - 13, 7, 0, TAU); ctx.fill();
      const big = w.state === 'walk' ? 1.8 : 2.8, look = w.state === 'walk' ? w.dir * 1.5 : 0;
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x - 2.5 + look, y - 14, big, 0, TAU); ctx.arc(x + 2.5 + look, y - 14, big, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(x - 2.5 + look * 1.3, y - 14, 1, 0, TAU); ctx.arc(x + 2.5 + look * 1.3, y - 14, 1, 0, TAU); ctx.fill();
    }
  }

  // Peekaboo: hides behind a brick and leans out to one side while no ball is near. A ball can hit it only while it
  // leans out: it pays, shouts and hides behind another brick. After PEEK_HITS hits it leaves.
  const PEEK_NEAR = 90, PEEK_PAY = 5, PEEK_HITS = 3;
  function hidePeek(p) {
    const taken = new Set(G.peeks.map((o) => o.on));
    const open = (b, s) => b.col + s >= 0 && b.col + s < COLS && !G.bricks.some((o) => o.alive && cellRow(o) === b.row && o.col === b.col + s);
    const spots = G.bricks.filter((b) => b.alive && b.row < 90 && !b.slide && !taken.has(b) && (open(b, -1) || open(b, 1)));
    p.on = spots.length ? pick(spots) : null;
    if (p.on) p.side = open(p.on, -1) && open(p.on, 1) ? pick([-1, 1]) : open(p.on, -1) ? -1 : 1;
    p.tx = p.on ? p.on.x + p.on.w / 2 : exit(p.x); p.ty = p.on ? p.on.y + p.on.h / 2 : p.y;
    p.run = true; p.lean = 0;
  }
  function addPeek() {
    const p = { x: 0, y: 0, hits: 0, lean: 0, side: 1, t: 0 };
    G.peeks.push(p); hidePeek(p);
    p.x = p.tx; p.y = p.ty; p.run = false; p.gone = !p.on;
  }
  // The head of a peekaboo: behind its brick at lean 0, beside it at lean 1.
  const peekHead = (p) => [p.on.x + p.on.w / 2 + p.side * (p.on.w / 2 - 8 + 18 * p.lean), p.on.y + p.on.h / 2];
  function updatePeeks(dt) {
    for (const p of G.peeks) {
      if (p.gone) continue;
      p.t += dt;
      if (p.run) { if (walkTo(p, 240, dt)) { p.run = false; p.gone = !p.on; } continue; }
      if (!p.on.alive) { hidePeek(p); continue; }
      const [hx, hy] = peekHead(p);
      p.x = hx; p.y = hy;
      const near = G.balls.some((b) => !b.stuck && Math.hypot(b.x - hx, b.y - hy) < PEEK_NEAR);
      // it ducks a little slower than a fast ball comes in, so that a direct shot can still catch it
      p.lean = clamp(p.lean + (near ? -2.2 : 1.5) * dt, 0, 1);
      if (p.lean < 0.5 || G.clearT >= 0 || !G.balls.some((b) => !b.stuck && !b.frog && ballVsCircle(b, hx, hy, 9))) continue;
      p.hits++; dropCoin(hx, hy, PEEK_PAY, true); burst(hx, hy, '#c08cff', 10, 160); sfx.eek();
      say(clamp(hx, 40, W - 40), hy - 20, 'BOO!', '#c08cff', 1, true);
      if (p.hits < PEEK_HITS) { hidePeek(p); continue; }
      p.on = null; p.tx = exit(hx); p.ty = hy; p.run = true;
    }
  }
  // Drawn before the bricks, so that a brick hides it.
  function drawPeeks() {
    for (const p of G.peeks) {
      if (p.gone) continue;
      const big = p.run ? 2 : 2 + 2.5 * p.lean, look = p.run ? Math.sign(p.tx - p.x) : p.side;
      ctx.fillStyle = '#9d7bff'; ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, TAU); ctx.fill();
      if (p.run) { ctx.strokeStyle = '#9d7bff'; ctx.lineWidth = 2; const k = Math.sin(p.t * 30) * 4; ctx.beginPath(); ctx.moveTo(p.x - 3, p.y + 7); ctx.lineTo(p.x - 3 + k, p.y + 13); ctx.moveTo(p.x + 3, p.y + 7); ctx.lineTo(p.x + 3 - k, p.y + 13); ctx.stroke(); }
      eyes(p.x + look * 2, p.y - 1, 3.5, big, look * big * 0.3);
    }
  }

  // ---------- boss cameos ----------
  // A boss that the player has beaten in this run peeks in from a side, says a line, throws three slime shots (they
  // only stun) and leaves. A ball hit sends it away at once and shakes out a few coins. It is not G.boss: the goal of
  // the level and the guns ignore it.
  const CAMEO_CHANCE = 0.12, CAMEO_S = 6, CAMEO_PAY = 5, CAMEO_EDGE = 20;
  function startCameo() {
    if (G.clearT >= 0 || G.cameo) return;
    const beaten = [1, 2, 3, 4, 5, 6].filter((k) => run.level > 10 * k);
    if (!beaten.length) return;
    const kind = pick(beaten), d = BOSSES[kind], side = Math.random() < 0.5 ? -1 : 1;
    G.cameo = { kind, side, w: d.w, h: d.h, x: side < 0 ? -d.w / 2 - 10 : W + d.w / 2 + 10, y: clamp(brickBottom() + 30, 180, PADDLE_Y - 280),
      t: 0, phase: 1, flash: 0, state: 'idle', talk: null, said: false, shot: false, out: false, alt: bossAlt() };
    sfx.teleport();
  }
  function updateCameo(dt) {
    const C = G.cameo;
    if (!C) return;
    C.t += dt;
    if (C.flash > 0) C.flash -= dt;
    if (C.talk && (C.talk.t -= dt) <= 0) C.talk = null;
    const away = C.side < 0 ? -C.w / 2 - 10 : W + C.w / 2 + 10, peek = C.side < 0 ? CAMEO_EDGE : W - CAMEO_EDGE;
    const leave = C.out || C.t > CAMEO_S - 0.8 || G.clearT >= 0;
    C.x += ((leave ? away : peek) - C.x) * Math.min(1, dt * (C.out ? 8 : 4));
    if (leave) { if (Math.abs(C.x - away) < 3) G.cameo = null; return; }
    if (C.t > 1 && !C.said) { C.said = true; C.talk = { s: pick(BOSSES[C.kind].says), t: 2.2 }; sfx.taunt(); }
    if (C.t < 2.6 || C.shot) return;
    C.shot = true; sfx.bossFire();
    const x = C.side < 0 ? 30 : W - 30, y = C.y + C.h / 2;
    for (const a of [-0.2, 0, 0.2]) enemyShot(x, y, aimAtPaddle(x, y) + a, 150);
  }
  function cameoHit(C) {
    C.out = true; C.flash = 0.15; C.talk = { s: 'Not the face!', t: 1.6 };
    sfx.bossHit(); shake(4); dropCoin(clamp(C.x, 30, W - 30), C.y + C.h, CAMEO_PAY, true);
  }

  // ---------- Quill Cheapwing ----------
  // A crow trader, Mortimer's rival. He visits once in each band of QUILL_BAND_N levels that starts at a QUILL_BANDS
  // level; the last level of a band always has him if he did not come before. He flies between ledges and to the coins
  // that lie on bricks, and keeps the coins that he reaches. A ball hurts him only while he sits: he spills his sack
  // and flies on. After QUILL_HITS hits he drops a purse and leaves; after QUILL_S seconds he leaves with the sack.
  // He never costs a ball or a life. He is not a foe: guns, drones, lightning and the goal of the level ignore him.
  const QUILL_BANDS = [21, 31, 41], QUILL_BAND_N = 9, QUILL_AT = 8, QUILL_S = 25, QUILL_HITS = 3, QUILL_PURSE = 12;
  const QUILL_FLY = 300, QUILL_SIT = 2.5, QUILL_PECK = 1, QUILL_R = 12, QUILL_FOOT = 8, QUILL_REACH = 18, QUILL_TALK = 5, QUILL_EDGE = 110;
  // The band whose visit is due at level n: the first band that has started and has had no visit. -1 = none.
  // A visit that did not happen in its band (a level that was skipped or cleared too fast) comes on the next level.
  const quillBand = (n) => QUILL_BANDS.findIndex((a, k) => n >= a && !run.quill.bands.includes(k));
  function quillDue() {
    const k = quillBand(run.level);
    return k >= 0 && !run.daily && Math.random() * Math.max(1, QUILL_BANDS[k] + QUILL_BAND_N - run.level) < 1;
  }
  function startQuill() {
    if (G.safari || G.clearT >= 0 || G.quill) return;
    const k = quillBand(run.level);
    if (k >= 0) run.quill.bands.push(k);
    G.quill = { x: exit(Math.random() < 0.5 ? 0 : W), y: TOP, t: 0, hits: 0, sack: [], talkT: QUILL_TALK, sitT: 0, out: false };
    quillPerch(G.quill);
    G.heckled.quill = G.heckled.quillFlee = G.heckled.quillWin = false;
    heckle('quill', 'Quill Cheapwing! He takes the coins that lie on bricks.'); sfx.squawk();
  }
  // A coin that lies on a brick comes first; else a free ledge. With no brick to sit on he leaves.
  function quillPerch(Q) {
    const coins = G.coins.filter((c) => !c.dead && c.on);
    const spots = coins.length ? [] : ledges(new Set([...G.birds.map((o) => o.on), Q.on]));
    Q.coin = coins.length ? pick(coins) : null;
    Q.on = Q.coin ? Q.coin.on : spots.length ? pick(spots) : null;
    if (!Q.on) { quillLeave(Q); return; }
    Q.tx = Q.coin ? Q.coin.x : Q.on.x + Q.on.w / 2;
    Q.ty = Q.on.y - QUILL_FOOT;
    Q.fly = true;
  }
  // What Quill carries away is a debt. The next level has a brick with his IOU on it; the player who breaks it
  // gets the coins back, and one more.
  function quillOwes(Q) {
    run.quill.debt = (run.quill.debt || 0) + Q.sack.reduce((a, v) => a + v, 0); Q.sack = [];
  }
  function pinIou() {
    const all = G.bricks.filter((k) => hurtable(k) && !k.mimic);
    if (run.daily || !run.quill.debt || !all.length) return;
    pick(all).iou = true;
    after(3, () => heckle('iou', 'Cheapwing left an IOU on a brick. Break it. Collect.'));
  }
  function payIou(x, y) {
    const total = run.quill.debt + 1, n = Math.min(8, total), each = Math.floor(total / n);
    dropCoin(x, y, n, true); G.coins.slice(-n).forEach((c, i) => { c.val = i ? each : total - each * (n - 1); });
    run.quill.debt = 0; sfx.jackpot();
    say(clamp(x, 110, W - 110), y - 18, snailSay('iouPaid') || 'Fine. Paid. With interest.', '#c9b6ff', 1.8);
  }
  function quillLeave(Q) {
    quillOwes(Q);
    Q.out = true; Q.fly = true; Q.on = Q.coin = null;
    Q.tx = exit(Q.x); Q.ty = TOP;
  }
  function updateQuill(dt) {
    const Q = G.quill;
    if (!Q) return;
    Q.t += dt;
    if (!Q.out && G.clearT >= 0) quillLeave(Q);
    if (!Q.out && Q.t >= QUILL_S) { quillLeave(Q); heckle('quillWin', 'He got away with the coins.'); }
    if (!Q.out) {
      if (Q.coin && !Q.coin.dead) Q.tx = Q.coin.x;
      for (const c of G.coins) {
        if (c.dead || !c.on || Math.hypot(c.x - Q.x, c.y - Q.y) > QUILL_REACH) continue;
        c.dead = true; Q.sack.push(c.val); sfx.steal();
      }
      if ((Q.talkT -= dt) <= 0) { Q.talkT = QUILL_TALK; say(clamp(Q.x, QUILL_EDGE, W - QUILL_EDGE), Q.y - 24, snailSay('quillSay'), '#c9b6ff', 1.6); }
    }
    if (Q.fly) {
      if (!walkTo(Q, QUILL_FLY, dt)) return;
      if (Q.out) { G.quill = null; return; }
      Q.fly = false; Q.sitT = Q.coin ? QUILL_PECK : QUILL_SIT;
      return;
    }
    if (Q.on && (!Q.on.alive || Q.on.row >= 90)) { quillPerch(Q); return; }
    if (Q.on) Q.y = Q.on.y - QUILL_FOOT;
    if ((Q.sitT -= dt) <= 0) quillPerch(Q);
  }
  function quillHit(Q) {
    Q.hits++; burst(Q.x, Q.y, '#3a3f55', 10, 160); sfx.squawk(Q.hits);
    say(clamp(Q.x, QUILL_EDGE, W - QUILL_EDGE), Q.y - 22, 'SQUAWK!', '#ffffff', 0.8);
    // dropCoin makes coins of the current value; the coins from the sack keep the value that they had
    const n = Q.sack.length;
    if (n) { dropCoin(Q.x, Q.y, n, true); G.coins.slice(-n).forEach((c, i) => { c.val = Q.sack[i]; }); Q.sack = []; }
    if (Q.hits < QUILL_HITS) { quillPerch(Q); return; }
    dropCoin(Q.x, Q.y, QUILL_PURSE, true); quillLeave(Q);
    heckle('quillFlee', 'Off you go, Cheapwing!');
    if (++run.quill.beaten !== QUILL_BANDS.length) return;
    if (relicChoices().length) run.pendingRelic = true;
    sticker('crow');
  }
  function drawQuill(t) {
    const Q = G.quill;
    if (!Q) return;
    const ball = G.balls[0], dir = Q.fly ? Math.sign(Q.tx - Q.x) || 1 : ball && ball.x < Q.x ? -1 : 1, x = Q.x, y = Q.y;
    // the coin bag on his back grows with the sack
    const bag = 4 + Math.min(Q.sack.length, 6);
    ctx.fillStyle = '#c8a060'; ctx.beginPath(); ctx.arc(x - dir * 8, y - 2, bag, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(x - dir * 8, y - 2, bag * 0.4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#23263a'; ctx.beginPath(); ctx.ellipse(x, y, 11, 7, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(x + dir * 7, y - 7, 5.5, 0, TAU); ctx.fill();
    if (Q.fly) {
      const flap = Math.sin(t * 24) * 7;
      ctx.beginPath(); ctx.moveTo(x - 4, y - 2); ctx.lineTo(x - 18, y - 8 - flap); ctx.lineTo(x - 2, y + 3);
      ctx.moveTo(x + 4, y - 2); ctx.lineTo(x + 18, y - 8 - flap); ctx.lineTo(x + 2, y + 3); ctx.fill();
    }
    ctx.fillStyle = '#d8b04a'; ctx.beginPath(); ctx.moveTo(x + dir * 11, y - 8); ctx.lineTo(x + dir * 18, y - 6); ctx.lineTo(x + dir * 11, y - 5); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x + dir * 8.5, y - 8.5, 1.8, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(x + dir * 9, y - 8.5, 0.9, 0, TAU); ctx.fill();
    // top hat
    ctx.fillStyle = '#111320'; ctx.fillRect(x + dir * 7 - 6, y - 13, 12, 2); ctx.fillRect(x + dir * 7 - 4, y - 21, 8, 8);
    ctx.fillStyle = '#b04a6a'; ctx.fillRect(x + dir * 7 - 4, y - 15, 8, 2);
    for (let i = 0; i < QUILL_HITS; i++) {
      ctx.fillStyle = i < Q.hits ? '#ff5c5c' : '#5a5f78'; ctx.beginPath(); ctx.arc(x + (i - (QUILL_HITS - 1) / 2) * 7, y - 28, 2.5, 0, TAU); ctx.fill();
    }
  }

  // ---------- Sackbelly Mole ----------
  // A mini-boss on the MOLE_LEVELS of a normal run. He tunnels from brick to brick and puts the coins that he reaches
  // in a sack that hangs below him; each coin makes him slower. A ball hit on the sack spills it, MOLE_SPILL times the
  // value. MOLE_HITS ball hits on his body drive him off with a purse and a capsule. After MOLE_S seconds he digs away
  // with the sack. He never costs a ball or a life. He is not a foe: guns, drones, lightning and the goal of the level
  // ignore him.
  const MOLE_LEVELS = [25, 35], MOLE_AT = 10, MOLE_S = 30, MOLE_HITS = 3, MOLE_PURSE = 15, MOLE_SPILL = 1.5;
  const MOLE_SPEED = 60, MOLE_SLOW = 0.04, MOLE_MIN = 0.4, MOLE_JUMP_V = 320, MOLE_REACH = 20, MOLE_R = 11, MOLE_SACK_R = 7, MOLE_SACK_MAX = 15;
  // MOLE_GRAB_WAIT = seconds after a spill in which he takes no coins, so that he does not take back what fell out
  const MOLE_HIT_CD = 0.3, MOLE_GRAB_WAIT = 1.5, MOLE_DIG = 0.6, MOLE_TALK = 6, MOLE_EDGE = 110, MOLE_DIRT = '#8a5a3a';
  // The next brick is one cell away at most, also on a diagonal.
  const MOLE_STEP_X = BW + GAP + 1, MOLE_STEP_Y = BH + GAP + 1;
  const moleSpot = (k) => k.alive && k.row < 90 && !k.slide;
  const moleSpeed = (M) => (M.jump ? MOLE_JUMP_V : MOLE_SPEED * Math.max(MOLE_MIN, 1 - MOLE_SLOW * M.sack.length));
  const moleSackR = (M) => Math.min(MOLE_SACK_MAX, MOLE_SACK_R + M.sack.length);
  const moleSackY = (M) => M.y + MOLE_R + moleSackR(M);
  function startMole() {
    if (G.safari || G.boss || G.clearT >= 0 || G.mole) return;
    const all = G.bricks.filter(moleSpot);
    if (!all.length) return;
    const k = pick(all);
    G.mole = { x: k.x + k.w / 2, y: k.y + k.h / 2, t: 0, hits: 0, sack: [], to: null, cd: 0, grabT: 0, talkT: MOLE_TALK, dig: 0, out: false, jump: false, pop: false };
    burst(G.mole.x, G.mole.y, MOLE_DIRT, 12, 140);
    G.heckled.mole = G.heckled.moleFlee = G.heckled.moleWin = false;
    heckle('mole', 'Sackbelly Mole! He digs between the bricks and bags every coin.'); sfx.eek();
  }
  // A neighbour brick with coins comes first, else a random neighbour. With no neighbour he pops out and goes to the
  // nearest brick. With no brick he leaves.
  function moleNext(M) {
    const all = G.bricks.filter(moleSpot);
    if (!all.length) { moleLeave(M); return; }
    const dist = (k) => Math.hypot(k.x + k.w / 2 - M.x, k.y + k.h / 2 - M.y);
    const other = all.filter((k) => dist(k) > 1);
    const near = other.filter((k) => Math.abs(k.x + k.w / 2 - M.x) <= MOLE_STEP_X && Math.abs(k.y + k.h / 2 - M.y) <= MOLE_STEP_Y);
    const rich = near.filter((k) => G.coins.some((c) => !c.dead && c.on === k));
    M.pop = !near.length;
    M.to = rich.length ? pick(rich) : near.length ? pick(near) : (other.length ? other : all).reduce((a, k) => (dist(k) < dist(a) ? k : a));
  }
  function moleLeave(M) {
    M.out = true; M.dig = MOLE_DIG; M.to = null; M.jump = false;
    burst(M.x, M.y, MOLE_DIRT, 10, 120);
  }
  // The sack falls open: k times the value of each coin, the fraction rounds up at random.
  function moleSpill(M, k) {
    const n = M.sack.length;
    if (!n) return;
    dropCoin(M.x, moleSackY(M), n, true);
    G.coins.slice(-n).forEach((c, i) => { const raw = M.sack[i] * k; c.val = Math.floor(raw) + (Math.random() < raw % 1 ? 1 : 0); c.spilt = true; });
    M.sack = []; M.grabT = MOLE_GRAB_WAIT;
  }
  function updateMole(dt) {
    const M = G.mole;
    if (!M) return;
    M.t += dt;
    if (M.cd > 0) M.cd -= dt;
    if (M.out) { if ((M.dig -= dt) <= 0) G.mole = null; return; }
    if (G.clearT >= 0) { moleSpill(M, 1); moleLeave(M); return; }
    if (M.t >= MOLE_S) { moleLeave(M); heckle('moleWin', 'The mole dug away with the coins.'); return; }
    if (M.grabT > 0) M.grabT -= dt;
    else {
      const at = G.bricks.find((k) => moleSpot(k) && M.x >= k.x && M.x <= k.x + k.w && M.y >= k.y && M.y <= k.y + k.h);
      for (const c of G.coins) {
        if (c.dead || c.spilt || (!(at && c.on === at) && Math.hypot(c.x - M.x, c.y - M.y) > MOLE_REACH)) continue;
        c.dead = true; M.sack.push(c.val); sfx.steal();
      }
    }
    if ((M.talkT -= dt) <= 0) { M.talkT = MOLE_TALK; say(clamp(M.x, MOLE_EDGE, W - MOLE_EDGE), M.y - 30, snailSay('moleSay'), '#e0b87a', 1.6); }
    if (!M.to || !moleSpot(M.to)) moleNext(M);
    if (M.out) return;
    M.tx = M.to.x + M.to.w / 2; M.ty = M.to.y + M.to.h / 2;
    if (!walkTo(M, moleSpeed(M), dt)) return;
    M.jump = false;
    moleNext(M);
  }
  function moleSackHit(M) {
    if (M.cd > 0 || !M.sack.length) return;
    M.cd = MOLE_HIT_CD;
    burst(M.x, moleSackY(M), '#ffd84a', 12, 180); sfx.jackpot();
    say(clamp(M.x, MOLE_EDGE, W - MOLE_EDGE), M.y - 24, 'RIIIP!', '#ffd84a', 0.9);
    moleSpill(M, MOLE_SPILL);
  }
  function moleHit(M) {
    if (M.cd > 0) return;
    M.cd = MOLE_HIT_CD; M.hits++;
    burst(M.x, M.y, MOLE_DIRT, 12, 160); sfx.eek();
    say(clamp(M.x, MOLE_EDGE, W - MOLE_EDGE), M.y - 24, 'EEK!', '#ffffff', 0.8);
    if (M.hits < MOLE_HITS) {
      const far = G.bricks.filter((k) => moleSpot(k) && Math.hypot(k.x + k.w / 2 - M.x, k.y + k.h / 2 - M.y) > MOLE_STEP_X);
      if (far.length) { M.to = pick(far); M.jump = true; }
      return;
    }
    moleSpill(M, 1);
    dropCoin(M.x, M.y, MOLE_PURSE, true); G.pus.push({ x: M.x, y: M.y, vy: 110, k: rollPU() });
    moleLeave(M);
    heckle('moleFlee', 'Off you go, mole!');
  }
  function drawMole(t) {
    const M = G.mole;
    if (!M) return;
    const s = M.out ? M.dig / MOLE_DIG : 1, up = M.pop || M.jump;
    ctx.save(); ctx.translate(M.x, M.y); ctx.scale(s, s);
    // the sack on a string below him
    const r = moleSackR(M), sy = MOLE_R + r;
    ctx.strokeStyle = '#5a3a24'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, MOLE_R - 3); ctx.lineTo(0, sy - r); ctx.stroke();
    ctx.fillStyle = '#c8a060'; ctx.beginPath(); ctx.arc(0, sy, r, 0, TAU); ctx.fill();
    if (M.sack.length) { ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(0, sy + 1, r * 0.4, 0, TAU); ctx.fill(); }
    if (!up) { ctx.fillStyle = MOLE_DIRT; ctx.beginPath(); ctx.ellipse(0, 6, 17, 6, 0, 0, TAU); ctx.fill(); }
    const bob = up ? 0 : Math.sin(t * 10) * 1.2;
    ctx.fillStyle = '#5b4034'; ctx.beginPath(); ctx.arc(0, bob - 2, MOLE_R, Math.PI, 0); ctx.lineTo(MOLE_R, 4); ctx.lineTo(-MOLE_R, 4); ctx.fill();
    ctx.fillStyle = '#ff9ab0'; ctx.beginPath(); ctx.arc(0, bob + 1, 3, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#1b1f33'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(-4, bob - 4, 2.6, 0, TAU); ctx.moveTo(6.6, bob - 4); ctx.arc(4, bob - 4, 2.6, 0, TAU); ctx.stroke();
    // miner's helmet and lamp
    ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(0, bob - 8, 8, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#fff6b0'; ctx.beginPath(); ctx.arc(0, bob - 13, 2.5, 0, TAU); ctx.fill();
    ctx.restore();
    if (M.out) return;
    for (let i = 0; i < MOLE_HITS; i++) {
      ctx.fillStyle = i < M.hits ? '#ff5c5c' : '#5a5f78'; ctx.beginPath(); ctx.arc(M.x + (i - (MOLE_HITS - 1) / 2) * 7, M.y - 24, 2.5, 0, TAU); ctx.fill();
    }
  }

  // ---------- Rummage Raccoon ----------
  // A mini-boss on the RACCOON_LEVELS of a normal run. He walks on the tops of the bricks to the capsules that fall
  // and stacks each capsule that comes within his reach on his head. When no capsule comes for RACCOON_PULL seconds he
  // takes one from his apron, so the stack grows to RACCOON_MAX. A ball hit knocks the stack over: the capsules fall
  // side by side. RACCOON_HITS ball hits drive him off with a purse. After RACCOON_S seconds, or when the level ends,
  // he leaves with the stack. He never costs a ball or a life. He is not a foe: guns, drones, lightning and the goal
  // of the level ignore him.
  const RACCOON_LEVELS = [16, 32, 44], RACCOON_AT = 4, RACCOON_S = 35, RACCOON_HITS = 3, RACCOON_PURSE = 12, RACCOON_MAX = 6, RACCOON_PULL = 5;
  const RACCOON_SPEED = 90, RACCOON_RUN = 220, RACCOON_HOP = 16, RACCOON_REACH = 24, RACCOON_W = 26, RACCOON_H = 40, RACCOON_FOOT = 8;
  // RACCOON_CAP = scale of a capsule in the stack; RACCOON_SPREAD = px between two capsules of a knocked-over stack
  const RACCOON_CAP = 0.55, RACCOON_CAP_H = 20 * RACCOON_CAP, RACCOON_SPREAD = 44;
  const RACCOON_HIT_CD = 0.3, RACCOON_FLINCH = 0.5, RACCOON_PULL_S = 0.5, RACCOON_IDLE = 2.5, RACCOON_TALK = 6, RACCOON_EDGE = 110;
  const RACCOON_LINES = ['Ooh, shiny!', 'Mine. All mine.', 'Free samples!', 'Nobody saw that.', 'One more for the hat!'];
  const raccoonTop = (R) => R.y - RACCOON_H - R.stack.length * RACCOON_CAP_H;
  // The height of a hop between two bricks; drawing only.
  function raccoonLift(R) {
    if (!R.hop) return 0;
    const all = Math.hypot(R.tx - R.fx, R.ty - R.fy), left = Math.hypot(R.tx - R.x, R.ty - R.y);
    return all > 1 ? Math.sin(Math.PI * clamp(1 - left / all, 0, 1)) * RACCOON_HOP : 0;
  }
  // The ledges with room for him and a full stack below the HUD. If there is none, any ledge.
  function raccoonLedges() {
    const all = ledges(new Set()), low = all.filter((k) => k.y - RACCOON_H - RACCOON_MAX * RACCOON_CAP_H >= HUD_H + 10);
    return low.length ? low : all;
  }
  function startRaccoon() {
    if (G.safari || G.boss || G.clearT >= 0 || G.raccoon) return;
    const spots = raccoonLedges();
    if (!spots.length) return;
    const k = pick(spots);
    G.raccoon = { x: exit(k.x), y: k.y, t: 0, hits: 0, stack: [], on: null, cd: 0, flinch: 0, wob: 0, pull: 0, pullT: RACCOON_PULL, idleT: RACCOON_IDLE, talkT: RACCOON_TALK, out: false, hop: false, dir: 1 };
    raccoonGo(G.raccoon, k);
    G.heckled.raccoon = G.heckled.raccoonFlee = G.heckled.raccoonWin = false;
    heckle('raccoon', 'Rummage Raccoon! He stacks every capsule that falls near him.'); sfx.eek();
  }
  // He goes to x on top of brick k. A move to another brick is a hop.
  function raccoonGo(R, k, x = k.x + k.w / 2) {
    R.hop = k !== R.on; R.on = k; R.fx = R.x; R.fy = R.y;
    R.tx = clamp(x, k.x + RACCOON_FOOT, k.x + k.w - RACCOON_FOOT); R.ty = k.y;
  }
  // A ledge near him, else any ledge. Returns false when he has no brick to stand on.
  function raccoonRoam(R) {
    const all = raccoonLedges().filter((k) => k !== R.on);
    if (!all.length) return moleSpot(R.on);
    const near = all.filter((k) => Math.abs(k.x - R.x) <= 2 * (BW + GAP) && Math.abs(k.y - R.y) <= 2 * (BH + GAP));
    raccoonGo(R, pick(near.length ? near : all));
    return true;
  }
  // The falling capsule nearest to him that is still above his knees. He does not take back what he knocked over.
  function raccoonWant(R) {
    let best = null;
    for (const p of G.pus) {
      if (p.dead || p.spilt || p.y > R.y - RACCOON_REACH) continue;
      if (!best || Math.abs(p.x - R.x) < Math.abs(best.x - R.x)) best = p;
    }
    return best;
  }
  // He goes below capsule p, on the ledge nearest to it. His own brick wins a tie.
  function raccoonChase(R, p) {
    const spots = raccoonLedges().filter((k) => k.y > p.y);
    if (!spots.length) return;
    const cost = (k) => Math.abs(clamp(p.x, k.x, k.x + k.w) - p.x) + Math.abs(k.y - R.y) * 0.5 - (k === R.on ? 1 : 0);
    raccoonGo(R, spots.reduce((a, k) => (cost(k) < cost(a) ? k : a)), p.x);
  }
  function raccoonGrab(R) {
    const top = raccoonTop(R) - RACCOON_REACH;
    for (const p of G.pus) {
      if (R.stack.length >= RACCOON_MAX) return;
      if (p.dead || p.spilt || Math.abs(p.x - R.x) > RACCOON_REACH || p.y < top || p.y > R.y) continue;
      p.dead = true; R.stack.push(p.k); R.pullT = RACCOON_PULL; R.wob = 1; sfx.steal();
      say(clamp(R.x, RACCOON_EDGE, W - RACCOON_EDGE), raccoonTop(R) - 10, 'MINE!', '#e0d4b8', 0.8);
    }
  }
  function raccoonPull(R) {
    R.pullT = RACCOON_PULL;
    if (R.stack.length >= RACCOON_MAX) return;
    R.stack.push(rollPU()); R.pull = RACCOON_PULL_S; R.wob = 1; sfx.pu();
  }
  // The stack falls side by side, so that the paddle can catch more than one.
  function raccoonKnock(R) {
    const n = R.stack.length;
    R.stack.forEach((k, i) => G.pus.push({ x: clamp(R.x + (i - (n - 1) / 2) * RACCOON_SPREAD, 16, W - 16), y: R.y - RACCOON_H - i * RACCOON_CAP_H, vy: 20 + i * 12, k, spilt: true }));
    R.stack = []; R.pull = 0;
  }
  function raccoonLeave(R) {
    R.out = true; R.on = null; R.hop = false;
    R.tx = exit(R.x); R.ty = R.y; R.dir = Math.sign(R.tx - R.x);
  }
  function raccoonKeeps(R) {
    if (R.stack.length) say(clamp(R.x, RACCOON_EDGE, W - RACCOON_EDGE), raccoonTop(R) - 12, 'Finders keepers!', '#e0d4b8', 1.6);
    if (G.clearT < 0) heckle('raccoonWin', 'The raccoon kept the capsules.');
    raccoonLeave(R);
  }
  function updateRaccoon(dt) {
    const R = G.raccoon;
    if (!R) return;
    R.t += dt; R.wob = Math.max(0, R.wob - dt * 1.5); R.pull = Math.max(0, R.pull - dt);
    if (R.cd > 0) R.cd -= dt;
    if (R.flinch > 0) R.flinch -= dt;
    if (R.out) { if (walkTo(R, RACCOON_RUN, dt)) G.raccoon = null; return; }
    if (G.clearT >= 0 || R.t >= RACCOON_S) { raccoonKeeps(R); return; }
    raccoonGrab(R);
    if ((R.pullT -= dt) <= 0) raccoonPull(R);
    if ((R.talkT -= dt) <= 0) { R.talkT = RACCOON_TALK; say(clamp(R.x, RACCOON_EDGE, W - RACCOON_EDGE), raccoonTop(R) - 12, snailSay('raccoonSay') || pick(RACCOON_LINES), '#e0d4b8', 1.6); }
    if (!moleSpot(R.on) && !raccoonRoam(R)) { raccoonKeeps(R); return; }
    if (!R.hop && R.flinch <= 0 && R.stack.length < RACCOON_MAX) { const p = raccoonWant(R); if (p) raccoonChase(R, p); }
    R.ty = R.on.y;
    if (Math.abs(R.tx - R.x) > 0.5) R.dir = Math.sign(R.tx - R.x);
    if (!walkTo(R, RACCOON_SPEED * (R.hop ? 1.6 : 1), dt)) return;
    R.hop = false;
    if ((R.idleT -= dt) > 0) return;
    R.idleT = RACCOON_IDLE;
    raccoonRoam(R);
  }
  function raccoonHit(R) {
    if (R.cd > 0) return;
    R.cd = RACCOON_HIT_CD; R.hits++; R.flinch = RACCOON_FLINCH;
    burst(R.x, R.y - RACCOON_H / 2, '#a0a0b0', 12, 160); sfx.eek();
    say(clamp(R.x, RACCOON_EDGE, W - RACCOON_EDGE), raccoonTop(R) - 10, R.stack.length ? 'MY HAT!' : 'HEY!', '#ffffff', 0.9);
    raccoonKnock(R);
    if (R.hits < RACCOON_HITS) {
      const far = raccoonLedges().filter((k) => Math.abs(k.x + k.w / 2 - R.x) > 2 * (BW + GAP));
      if (far.length) raccoonGo(R, pick(far));
      return;
    }
    dropCoin(R.x, R.y - RACCOON_H / 2, RACCOON_PURSE, true);
    raccoonLeave(R);
    heckle('raccoonFlee', 'Off you go, raccoon! The capsules stay here.');
  }
  function drawRaccoon(t) {
    const R = G.raccoon;
    if (!R) return;
    const ball = G.balls[0], moving = Math.hypot(R.tx - R.x, R.ty - R.y) > 0.5;
    const step = moving ? Math.sin(t * 16) : 0, flinch = R.flinch > 0 ? R.flinch / RACCOON_FLINCH : 0;
    const dir = moving ? R.dir : ball && ball.x < R.x ? -1 : 1;
    const ex = ball ? clamp((ball.x - R.x) / 60, -1, 1) : 0, ey = ball ? clamp((ball.y - R.y + 29) / 90, -1, 1) : 0;
    ctx.save();
    ctx.translate(R.x, R.y - raccoonLift(R) - Math.abs(step) * 1.5);
    ctx.rotate(-dir * flinch * 0.25);
    // striped tail, from the tip to the root
    for (let i = 5; i >= 0; i--) {
      const k = i / 5, sway = Math.sin(t * 3 + k * 2) * 3 * k;
      ctx.fillStyle = i % 2 ? '#3a3a48' : '#8e8e9c';
      ctx.beginPath(); ctx.arc(-dir * (8 + k * 13 + sway), -5 - k * 15 - k * k * 4, 4.6 - k * 1.2, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#3a3a48'; ctx.beginPath();
    ctx.ellipse(-5 + step * 2, -2, 3.5, 2.5, 0, 0, TAU); ctx.ellipse(5 - step * 2, -2, 3.5, 2.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8e8e9c'; ctx.beginPath(); ctx.ellipse(0, -13, 11, 10, 0, 0, TAU); ctx.fill();
    // market apron: striped canvas with a pocket
    ctx.fillStyle = '#f2e6c8'; ctx.beginPath(); ctx.moveTo(-8, -21); ctx.lineTo(8, -21); ctx.lineTo(9, -6); ctx.quadraticCurveTo(0, -3, -9, -6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d0603a'; for (const sx of [-4.5, 0, 4.5]) ctx.fillRect(sx - 0.8, -20, 1.6, 14);
    ctx.fillStyle = '#e0cfa4'; rr(-5, -13, 10, 6, 2); ctx.fill();
    ctx.strokeStyle = '#b89a68'; ctx.lineWidth = 1; rr(-5, -13, 10, 6, 2); ctx.stroke();
    // ears, head, mask
    ctx.fillStyle = '#8e8e9c'; ctx.beginPath(); ctx.arc(-7.5, -36, 4, 0, TAU); ctx.arc(7.5, -36, 4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3a3a48'; ctx.beginPath(); ctx.arc(-7.5, -35.5, 2, 0, TAU); ctx.arc(7.5, -35.5, 2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#9a9aa8'; ctx.beginPath(); ctx.arc(0, -28, 10, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ececf2'; ctx.beginPath(); ctx.ellipse(0, -33, 7, 2.6, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(dir * 1.5, -23.5, 6.5, 4.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#2a2a36'; ctx.beginPath(); ctx.ellipse(-4.5, -28.5, 5, 3.6, 0.25, 0, TAU); ctx.ellipse(4.5, -28.5, 5, 3.6, -0.25, 0, TAU); ctx.fill();
    if (flinch) {
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.3; ctx.beginPath();
      ctx.moveTo(-6.5, -30); ctx.lineTo(-3.5, -28.5); ctx.lineTo(-6.5, -27); ctx.moveTo(6.5, -30); ctx.lineTo(3.5, -28.5); ctx.lineTo(6.5, -27); ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(-4.5 + ex * 0.5, -28.8, 2.2, 0, TAU); ctx.arc(4.5 + ex * 0.5, -28.8, 2.2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(-4.5 + ex * 1.1, -28.8 + ey * 0.9, 1.2, 0, TAU); ctx.arc(4.5 + ex * 1.1, -28.8 + ey * 0.9, 1.2, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#f4b8c4'; ctx.beginPath(); ctx.arc(-6.5, -23.5, 1.4, 0, TAU); ctx.arc(6.5, -23.5, 1.4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.ellipse(dir * 1.5, -25.5, 2, 1.4, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#3a3a48'; ctx.lineWidth = 1; ctx.beginPath();
    ctx.moveTo(dir * 1.5 - 2.5, -22.5); ctx.quadraticCurveTo(dir * 1.5 - 1.2, -21, dir * 1.5, -22.5); ctx.quadraticCurveTo(dir * 1.5 + 1.2, -21, dir * 1.5 + 2.5, -22.5); ctx.stroke();
    // the stack on his head; the top sways most, more so just after a new capsule. A new one from the apron rises from the pocket.
    R.stack.forEach((k, i) => {
      const sway = Math.sin(t * 5 + i * 0.6) * (0.6 + R.wob * 2.5) * i * 0.6;
      let y = -RACCOON_H - RACCOON_CAP_H * (i + 0.5);
      if (R.pull > 0 && i === R.stack.length - 1) y += (-10 - y) * (R.pull / RACCOON_PULL_S);
      ctx.save(); ctx.translate(sway, y); ctx.rotate(sway * 0.03); ctx.scale(RACCOON_CAP, RACCOON_CAP);
      drawPU({ x: 0, y: 0, k }, t);
      ctx.restore();
    });
    // arms: they hold the stack, or rest on the apron
    const up = R.stack.length > 0;
    const paw = (s) => (R.pull > 0 && s === dir ? [s * 3, -10] : up ? [s * 11, -RACCOON_H - 2] : [s * 7, -11]);
    ctx.strokeStyle = '#7a7a88'; ctx.lineWidth = 4.5; ctx.lineCap = 'round'; ctx.beginPath();
    for (const s of [-1, 1]) { const [px, py] = paw(s); ctx.moveTo(s * 9, -19); ctx.lineTo(px, py); }
    ctx.stroke(); ctx.lineCap = 'butt';
    ctx.fillStyle = '#3a3a48'; ctx.beginPath();
    for (const s of [-1, 1]) { const [px, py] = paw(s); ctx.moveTo(px + 2.6, py); ctx.arc(px, py, 2.6, 0, TAU); }
    ctx.fill();
    ctx.restore();
    if (R.out) return;
    const top = raccoonTop(R) - raccoonLift(R) - 6;
    for (let i = 0; i < RACCOON_HITS; i++) {
      ctx.fillStyle = i < R.hits ? '#ff5c5c' : '#5a5f78'; ctx.beginPath(); ctx.arc(R.x + (i - (RACCOON_HITS - 1) / 2) * 7, top, 2.5, 0, TAU); ctx.fill();
    }
  }

  function updateCritters(dt) {
    updateFrogs(dt);
    updateWalkers(dt);
    updatePeeks(dt);
    updateCameo(dt);
    updateQuill(dt);
    updateMole(dt);
    updateRaccoon(dt);
  }
  // ---------- districts ----------
  // The Long Move: after the boss of level DISTRICT_FROM, and after each later boss, the snail moves his stall to a
  // district that the player picks from DISTRICT_OFFER. The district holds for DISTRICT_SPAN levels. It gives them its
  // own sky and backdrop (bgSprite) and one rule that the ball triggers. A rule never takes a life, never breaks a
  // brick by itself and never moves a brick down. It is off on boss levels and in bonus rounds. Not in the daily run.
  // A district is picked once per run. run.districts = the picked ids in order; run.districtAt = the first level of
  // the last one. Each district has start(S), update(S, dt), ball(S, b), draw(S, t) and paint(c, rnd, hue); S is
  // G.dist, the state of the district in this level.
  const DISTRICT_FROM = 30, DISTRICT_SPAN = 9, DISTRICT_OFFER = 3;
  const DISTRICT_PICK_LINE = 'The lease is up. Pick a street. I bring the shelves.';
  const KILN_GAP = 5, KILN_HOT = 7, KILN_FIRE = 3, KILN_EDGE = 2;
  const CLOCK_EVERY = 6, CLOCK_SLIDE = 0.3;
  const GULL_N = 2, GULL_R = 9, GULL_FLY = 230, GULL_SIT = 2.5, GULL_PECK = 0.8, GULL_REACH = 14, GULL_SACK = 6, GULL_K = 2, GULL_FOOT = 7, GULL_HIT_CD = 0.4;
  const BELL_Y = H * 0.54, BELL_X = 14, BELL_R = 20, BELL_PAIR_S = 8, BELL_REST = 8, BELL_GAP = 0.5;
  const PENNANT_PAY = 3, PENNANT_N = 3;
  const DISTRICTS = {
    kiln: { icon: '🏺', name: 'Kiln Row', hue: 340, color: '#ff8a5c', key: 'kilnRow', rule: 'A red-hot brick makes the ball a fireball',
      text: 'Now and then a brick glows red-hot. A ball that touches it turns into a fireball.', line: 'Warm neighbours. Bring your own mittens.',
      intro: 'Kiln Row. Hot brick, hot ball. Not my fingers.', start: startKiln, update: updateKiln, ball: kilnBall, draw: drawKiln, paint: paintKiln },
    clockwork: { icon: '⚙️', name: 'Clockwork Lane', hue: 215, color: '#9fc4ff', key: 'clockLane', rule: `Every ${CLOCK_EVERY} paddle bounces the wall turns one column`,
      text: `The street counts your paddle bounces. Every ${CLOCK_EVERY}th one, each row of bricks moves one column to the right.`, line: 'The landlord winds it on Sundays. Every day is Sunday.',
      intro: 'Clockwork Lane. Count your bounces. The wall does.', start: startClock, update: updateClock, ball: null, draw: drawClock, paint: paintClockwork },
    gulls: { icon: '⚓', name: 'Gull Pier', hue: 188, color: '#bff4ff', key: 'gullPier', rule: `Gulls take coins off bricks. Hit one: ×${GULL_K} back`,
      text: `Gulls take the coins that lie on bricks. Hit a gull with the ball and it drops them at ${GULL_K} times the value.`, line: 'Lovely sea air. Hold on to your coins.',
      intro: 'Gull Pier. They take what lies on a brick. Hit them.', start: startGulls, update: updateGulls, ball: gullBall, draw: drawGulls, paint: paintGulls },
    bells: { icon: '🔔', name: 'Bell Yard', hue: 282, color: '#ffe680', key: 'bellYard', rule: 'Ring both wall bells with the ball for a capsule',
      text: 'A bell hangs on each side wall. Ring both with the ball, one after the other, and a capsule falls.', line: 'A quiet yard. Until somebody plays.',
      intro: 'Bell Yard. Left bell, right bell, capsule. Easy. For a bell.', start: startBells, update: updateBells, ball: bellBall, draw: drawBells, paint: paintBells },
    pennant: { icon: '🚩', name: 'Pennant Row', hue: 165, color: '#ffd23f', key: 'pennantRow', rule: `Bricks under the pennant pay ${PENNANT_PAY} coins more`,
      text: `A pennant marks one column. Each brick that your ball breaks there pays ${PENNANT_PAY} coins more.`, line: 'Festive. The flags are not for sale. Yet.',
      intro: 'Pennant Row. Break under the flag. It pays.', start: startPennant, update: updatePennant, ball: null, draw: drawPennant, paint: paintPennant },
  };
  for (const k in DISTRICTS) DISTRICTS[k].id = k;
  let districtThen = null; // what comes after the pick: afterTally or startLevel
  function districtOf(n) {
    if (!run || run.daily || !run.districts || !run.districts.length || n < run.districtAt || n >= run.districtAt + DISTRICT_SPAN) return null;
    return DISTRICTS[run.districts[run.districts.length - 1]] || null;
  }
  // The district whose rule works in this level, or null.
  const districtLive = () => (G && !G.safari && !G.def.boss ? districtOf(G.level) : null);
  const districtChoices = () => Object.keys(DISTRICTS).filter((k) => !(run.districts || []).includes(k));
  // True on the first level after a boss from DISTRICT_FROM on, until the player picks. One open district is no choice.
  function districtDue() {
    if (!run || run.daily || run.districtAt === run.level) return false;
    const boss = run.level - 1;
    return boss >= DISTRICT_FROM && !!levelDef(boss).boss && districtChoices().length > 1;
  }
  function showDistricts(then) {
    mode = 'district'; pauseBtn.style.display = 'none'; districtThen = then;
    const pool = districtChoices();
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const cards = pool.slice(0, DISTRICT_OFFER).map((k, i) => `<button class="relic kit" data-district="${k}" style="animation-delay:${i * 0.12}s"><span class="ric">${DISTRICTS[k].icon}</span>
      <span class="rnm">${DISTRICTS[k].name}</span><span class="rds">${DISTRICTS[k].text}<br><i>🐌 "${DISTRICTS[k].line}"</i></span></button>`).join('');
    showOverlay(`<div class="center"><div class="tally-sub">THE LONG MOVE</div><h2>Where does the stall go?</h2>
      <div class="keeper"><span class="snail">🐌</span><span class="bubble">${snailSay('districtPick') || DISTRICT_PICK_LINE}</span></div>
      <div class="relics">${cards}</div><div class="hint">The street holds for ${DISTRICT_SPAN} levels. A boss keeps his own rules.</div></div>`, 'see');
    sfx.relic();
  }
  function takeDistrict(id) {
    if (!DISTRICTS[id]) return;
    run.districts = (run.districts || []).concat(id); run.districtAt = run.level;
    saveRun(); sfx.buy(); bgKey = -1;
    const then = districtThen || afterTally;
    districtThen = null; then();
  }
  // Debug: district id holds from the current level on. An unknown id returns the known ids.
  function debugDistrict(id) {
    if (!run || !DISTRICTS[id]) return Object.keys(DISTRICTS);
    run.districts = (run.districts || []).filter((k) => k !== id).concat(id); run.districtAt = run.level;
    bgKey = -1; if (G) G.dist = null;
    return id;
  }
  const districtTag = () => { const d = districtOf(run.level); return d ? ` · ${d.icon} ${d.name}` : ''; };
  const districtHue = (n) => { const d = districtOf(n); return d ? d.hue : 0; };
  function updateDistrict(dt) {
    const d = districtLive();
    if (!d) return;
    if (!G.dist || G.dist.id !== d.id) {
      G.dist = { id: d.id }; d.start(G.dist);
      after(1.5, () => heckle(d.key, d.intro));
    }
    d.update(G.dist, dt);
  }
  function districtBall(b) {
    const d = G.dist && districtLive();
    if (d && d.ball && d.id === G.dist.id) d.ball(G.dist, b);
  }
  function drawDistrict(t) {
    const d = G.dist && districtLive();
    if (d && d.id === G.dist.id) d.draw(G.dist, t);
  }
  // Two lines above the name of the level, over the special of the day when there is one.
  function drawDistrictBanner() {
    const d = districtLive();
    if (!d) return;
    const y = G.special ? -118 : -70;
    ctx.fillStyle = d.color; ctx.font = 'bold 17px system-ui, sans-serif'; ctx.fillText(`${d.icon} ${d.name.toUpperCase()}`, 0, y);
    ctx.fillStyle = '#e8ecff'; ctx.font = '14px system-ui, sans-serif'; ctx.fillText(d.rule, 0, y + 22);
  }
  // The backdrop of the district of level n, on the sky canvas c (half size). It is cached with the sky.
  function paintDistrict(c, n) {
    const d = districtOf(n);
    if (!d) return;
    c.save(); c.globalCompositeOperation = 'source-over'; c.scale(c.canvas.width / W, c.canvas.height / H);
    d.paint(c, mulberry32(n * 31 + 5), d.hue);
    c.restore();
  }

  // Kiln Row: every KILN_GAP seconds one brick glows red-hot for KILN_HOT seconds. A ball that touches it is a
  // fireball for KILN_FIRE seconds (b.fireT), and the brick cools. Guns do not touch it.
  function startKiln(S) { S.hot = null; S.hotT = 0; S.gapT = 2; }
  function updateKiln(S, dt) {
    if (S.hot && (!S.hot.alive || (S.hotT -= dt) <= 0)) { S.hot = null; S.gapT = KILN_GAP; }
    if (S.hot || !G.started || G.clearT >= 0 || (S.gapT -= dt) > 0) return;
    const all = G.bricks.filter((k) => hurtable(k) && !k.mimic && k.row < 90);
    if (all.length) { S.hot = pick(all); S.hotT = KILN_HOT; }
  }
  // Called before the ball meets the bricks, so that a hit that breaks the hot brick still lights the ball.
  function kilnBall(S, b) {
    const k = S.hot, e = b.r + KILN_EDGE;
    if (!k || b.x + e < k.x || b.x - e > k.x + k.w || b.y + e < k.y || b.y - e > k.y + k.h) return;
    b.fireT = Math.max(b.fireT || 0, KILN_FIRE); S.hot = null; S.gapT = KILN_GAP;
    burst(b.x, b.y, '#ff8a3d', 12, 200); say(clamp(b.x, 60, W - 60), k.y - 14, 'SIZZLE!', '#ff8a3d', 0.9, true); sfx.launch();
    heckle('kilnFire', 'Fireball. Mind the awnings.');
  }
  function drawKiln(S, t) {
    const k = S.hot;
    if (!k) return;
    ctx.globalAlpha = Math.min(1, S.hotT * 2);
    ctx.fillStyle = `rgba(255,70,30,${0.35 + 0.15 * Math.sin(t * 10)})`; rr(k.x - 2, k.y - 2, k.w + 4, k.h + 4, 5); ctx.fill();
    ctx.strokeStyle = '#ffb36b'; ctx.lineWidth = 2; rr(k.x - 1, k.y - 1, k.w + 2, k.h + 2, 4); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,170,110,0.6)'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const x = k.x + k.w * (0.25 + 0.25 * i), y = k.y - 2 - ((t * 18 + i * 5) % 12);
      ctx.moveTo(x + Math.sin(t * 9 + i) * 2, y); ctx.quadraticCurveTo(x + Math.sin(t * 7 + i) * 4, y - 6, x + Math.sin(t * 9 + i + 1) * 2, y - 12);
    }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  function paintKiln(c, rnd, h) {
    for (let i = 0; i < 4; i++) {
      const w = 22 + rnd() * 16, x = 20 + i * 120 + rnd() * 50, top = 480 + rnd() * 100;
      c.fillStyle = `hsla(${h},35%,16%,0.9)`; c.fillRect(x, top, w, H - top);
      c.fillStyle = `hsla(${(h + 30) % 360},90%,55%,0.35)`; c.fillRect(x - 3, top - 5, w + 6, 5);
    }
  }

  // Clockwork Lane: every CLOCK_EVERY paddle bounces the bricks of the wall move one column to the right; the last
  // column wraps to the first. A brick keeps its row. Rows that the level moves itself (conveyors) and rows with a
  // bumper or a portal stay. Wheel bricks, runners and conga dancers are not in the grid (row >= 90). What sits on a
  // brick moves with it. A tick waits while the conga dances.
  function startClock(S) { S.n = 0; S.seen = G.paddleHits; S.moves = null; S.k = 0; }
  function updateClock(S, dt) {
    S.n += G.paddleHits - S.seen; S.seen = G.paddleHits;
    if (S.moves) slideClock(S, dt);
    if (S.moves || S.n < CLOCK_EVERY || G.conga || G.clearT >= 0) return;
    S.n = Math.min(S.n - CLOCK_EVERY, CLOCK_EVERY - 1);
    tickClock(S);
  }
  function tickClock(S) {
    const map = levelMap(G.def), step = BW + GAP;
    for (const w of G.walkers) w.ride = w.state === 'walk' ? floorAt(w.row, w.x) : null;
    S.moves = []; S.k = 0;
    for (const b of G.bricks) {
      if (!b.alive || b.row >= 90 || b.slide || /[O()]/.test(map[b.row] || '')) continue;
      const col = (b.col + 1) % COLS, to = LEFT + col * step;
      // the brick that wraps comes in from beyond the left wall
      if (!col) { for (const c of G.coins) if (c.on === b) c.on = null; carry(b, to - step - b.x); b.x = to - step; }
      b.col = col;
      S.moves.push({ b, from: b.x, to });
    }
    sfx.tick(); heckle('clockTick', 'Tick. Everything moved one stall. The rent did not.');
  }
  function slideClock(S, dt) {
    S.k = Math.min(1, S.k + dt / CLOCK_SLIDE);
    const e = S.k * S.k * (3 - 2 * S.k);
    for (const m of S.moves) {
      const b = m.b;
      if (!b.alive) continue;
      // a dancer goes back to its new cell after the conga
      if (b.conga) { b.conga.x = m.to; continue; }
      const x = m.from + (m.to - m.from) * e;
      carry(b, x - b.x); b.x = x;
    }
    if (S.k >= 1) S.moves = null;
  }
  // Moves what sits on brick b by dx: coins, pigeons, frogs, Quill, the raccoon and the walkers on it.
  function carry(b, dx) {
    if (!dx) return;
    for (const c of G.coins) if (c.on === b) c.x += dx;
    for (const p of G.birds) if (p.on === b && !p.fly) p.x += dx;
    for (const f of G.frogs) if (f.on === b && !f.hop) f.x += dx;
    for (const w of G.walkers) if (w.ride === b) w.x += dx;
    const Q = G.quill, R = G.raccoon;
    if (Q && Q.on === b && !Q.fly) { Q.x += dx; Q.tx += dx; }
    if (R && R.on === b) { R.x += dx; R.tx += dx; }
  }
  function drawClock(S, t) {
    const near = S.n === CLOCK_EVERY - 1, gap = 9, x0 = paddle.x - ((CLOCK_EVERY - 1) * gap) / 2, y = PADDLE_Y + PADDLE_H + 9;
    for (let i = 0; i < CLOCK_EVERY; i++) {
      ctx.fillStyle = i < S.n ? (near ? (Math.sin(t * 12) > 0 ? '#ffffff' : '#9fc4ff') : '#9fc4ff') : 'rgba(159,196,255,0.25)';
      ctx.beginPath(); ctx.arc(x0 + i * gap, y, 2.8, 0, TAU); ctx.fill();
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = 'bold 13px system-ui, sans-serif'; ctx.fillStyle = '#9fc4ff';
    ctx.fillText(`⚙️ ${S.n}/${CLOCK_EVERY}`, 8, HUD_H + 12); ctx.textAlign = 'center';
  }
  function paintClockwork(c, rnd, h) {
    c.strokeStyle = `hsla(${h},40%,32%,0.55)`;
    for (const [x, y, r] of [[60, 560, 70], [400, 640, 90], [230, 770, 55]]) {
      const n = Math.round(r / 7), a0 = rnd() * TAU;
      c.lineWidth = 8; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
      c.lineWidth = 4; c.beginPath(); c.arc(x, y, r * 0.3, 0, TAU);
      for (let i = 0; i < 4; i++) { const a = a0 + (i * TAU) / 4; c.moveTo(x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3); c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      c.stroke();
      c.lineWidth = 9; c.beginPath();
      for (let i = 0; i < n; i++) { const a = a0 + (i * TAU) / n; c.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); c.lineTo(x + Math.cos(a) * (r + 10), y + Math.sin(a) * (r + 10)); }
      c.stroke();
    }
  }

  // Gull Pier: one to GULL_N gulls stand on bricks and take the coins that lie on bricks, GULL_SACK at most. A ball
  // that hits a gull makes it drop what it carries, at GULL_K times the value, and fly to another brick. Guns, drones
  // and the goal of the level ignore the gulls. When the level ends they drop what they carry and leave.
  function startGulls(S) {
    S.gulls = [];
    for (let i = 1 + ((Math.random() * GULL_N) | 0); i > 0; i--) {
      const g = { x: Math.random() < 0.5 ? -20 : W + 20, y: rand(TOP, TOP + 120), sack: [], cd: 0, sitT: 0, out: false, on: null, coin: null };
      S.gulls.push(g); gullPerch(S, g);
    }
  }
  // The nearest coin on a brick that no other gull wants comes first; else a free ledge; else off the field.
  function gullPerch(S, g) {
    const taken = new Set(S.gulls.map((o) => o !== g && o.coin));
    const coins = g.sack.length < GULL_SACK ? G.coins.filter((c) => !c.dead && c.on && !c.spilt && !c.fat && !taken.has(c)) : [];
    const dist = (c) => Math.hypot(c.x - g.x, c.y - g.y);
    g.coin = coins.length ? coins.reduce((a, c) => (dist(c) < dist(a) ? c : a)) : null;
    const spots = g.coin ? [] : ledges(new Set([...G.birds.map((o) => o.on), ...S.gulls.map((o) => o.on)]));
    g.on = g.coin ? g.coin.on : spots.length ? pick(spots) : null;
    g.tx = g.coin ? g.coin.x : g.on ? g.on.x + g.on.w / 2 + rand(-8, 8) : exit(g.x);
    g.ty = g.on ? g.on.y - GULL_FOOT : rand(TOP, TOP + 120);
    g.fly = true;
  }
  // The sack falls open: k times the value of each coin. The paddle must catch the coins.
  function gullDrop(g, k) {
    const n = g.sack.length;
    if (!n) return;
    dropCoin(g.x, g.y, n, true); G.coins.slice(-n).forEach((c, i) => { c.val = g.sack[i] * k; c.spilt = true; });
    g.sack = [];
  }
  function updateGulls(S, dt) {
    for (const g of S.gulls) {
      if (g.cd > 0) g.cd -= dt;
      if (!g.out && G.clearT >= 0) { gullDrop(g, 1); g.out = true; g.on = g.coin = null; g.tx = exit(g.x); g.ty = TOP; g.fly = true; }
      if (g.fly) {
        if (g.coin && (g.coin.dead || !g.coin.on)) { gullPerch(S, g); continue; }
        if (g.coin) g.tx = g.coin.x;
        if (!walkTo(g, GULL_FLY, dt)) continue;
        g.fly = false; g.sitT = GULL_SIT;
      }
      if (g.out) continue;
      if (g.on && (!g.on.alive || g.on.row >= 90)) { gullPerch(S, g); continue; }
      if (g.on) g.y = g.on.y - GULL_FOOT;
      gullPeck(g);
      if ((g.sitT -= dt) <= 0) gullPerch(S, g);
    }
  }
  function gullPeck(g) {
    let took = false;
    for (const c of G.coins) {
      if (g.sack.length >= GULL_SACK) break;
      if (c.dead || !c.on || c.spilt || c.fat || Math.hypot(c.x - g.x, c.y - g.y) > GULL_REACH) continue;
      c.dead = true; g.sack.push(c.val); took = true;
    }
    if (!took) return;
    g.coin = null; g.sitT = Math.min(g.sitT, GULL_PECK); sfx.steal();
    heckle('gullSteal', 'A gull took a coin. He did not ask for a receipt.');
  }
  // A ball hit, sitting or in flight.
  function gullBall(S, b) {
    for (const g of S.gulls) {
      if (g.out || g.cd > 0 || !ballVsCircle(b, g.x, g.y - 4, GULL_R)) continue;
      g.cd = GULL_HIT_CD; burst(g.x, g.y, '#f4f6ff', 8, 140); sfx.squawk(1);
      say(clamp(g.x, 60, W - 60), g.y - 20, g.sack.length ? `SKRAA! ×${GULL_K}` : 'SKRAA!', '#ffffff', 0.8);
      if (g.sack.length) heckle('gullHit', 'He dropped it. Gulls are bad with money.');
      gullDrop(g, GULL_K); gullPerch(S, g);
    }
  }
  function drawGulls(S, t) {
    for (const g of S.gulls) {
      const dir = g.fly ? Math.sign(g.tx - g.x) || 1 : g.x < W / 2 ? 1 : -1, x = g.x, y = g.y;
      if (!g.fly) { ctx.strokeStyle = '#ffb36b'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - 2, y); ctx.lineTo(x - 2, y + GULL_FOOT); ctx.moveTo(x + 2, y); ctx.lineTo(x + 2, y + GULL_FOOT); ctx.stroke(); }
      if (g.sack.length) { ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(x - dir * 7, y - 1, 2.5 + g.sack.length * 0.6, 0, TAU); ctx.fill(); }
      ctx.fillStyle = '#f4f6ff'; ctx.beginPath(); ctx.ellipse(x, y - 4, 8, 5, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(x + dir * 6, y - 9, 3.8, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9aa4c0'; ctx.beginPath();
      if (g.fly) { const flap = Math.sin(t * 22) * 6; ctx.moveTo(x - 3, y - 5); ctx.lineTo(x - 13, y - 10 - flap); ctx.lineTo(x + 3, y - 5); ctx.lineTo(x + 13, y - 10 - flap); }
      else ctx.ellipse(x - dir * 2, y - 5, 5.5, 2.6, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffc23a'; ctx.beginPath(); ctx.moveTo(x + dir * 9, y - 10); ctx.lineTo(x + dir * 14, y - 9); ctx.lineTo(x + dir * 9, y - 8); ctx.fill();
      ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(x + dir * 7, y - 10, 1, 0, TAU); ctx.fill();
    }
  }
  function paintGulls(c, rnd, h) {
    c.fillStyle = `hsla(${h},35%,18%,0.9)`; c.fillRect(0, 540, W, 10);
    for (let x = 30 + rnd() * 20; x < W; x += 85) c.fillRect(x, 550, 10, H - 550);
    c.strokeStyle = `hsla(${h},60%,45%,0.35)`; c.lineWidth = 3;
    for (let y = 600; y < H; y += 34) {
      c.beginPath();
      for (let x = 0; x <= W; x += 20) { const yy = y + Math.sin(x / 30 + y) * 4; if (x) c.lineTo(x, yy); else c.moveTo(x, yy); }
      c.stroke();
    }
  }

  // Bell Yard: a bell hangs on each side wall. A ball that rings both bells within BELL_PAIR_S seconds drops a
  // capsule. Then the bells rest for BELL_REST seconds.
  function startBells(S) { S.rung = [-99, -99]; S.rest = 0; S.swing = [0, 0]; }
  function updateBells(S, dt) {
    if (S.rest > 0) S.rest -= dt;
    for (let i = 0; i < 2; i++) S.swing[i] = Math.max(0, S.swing[i] - dt * 1.5);
  }
  function bellBall(S, b) {
    if (S.rest > 0 || G.clearT >= 0) return;
    for (let i = 0; i < 2; i++) {
      const x = i ? W - BELL_X : BELL_X;
      if (Math.hypot(b.x - x, b.y - BELL_Y) > BELL_R + b.r || G.time - S.rung[i] < BELL_GAP) continue;
      S.rung[i] = G.time; S.swing[i] = 1; sfx.ding(i ? 4 : 2); ring(x, BELL_Y, 40, '#ffe680', 0.35);
      if (G.time - S.rung[1 - i] > BELL_PAIR_S) { heckle('bellOne', 'One bell. The other one feels left out.'); continue; }
      S.rung = [-99, -99]; S.rest = BELL_REST;
      G.pus.push({ x: W / 2, y: BELL_Y - 30, vy: 110, k: rollPU() });
      say(W / 2, BELL_Y - 50, 'DING DONG! A capsule', '#ffe680', 1.4, true); sfx.jackpot();
      heckle('bellPeal', 'Both bells. The yard sends a capsule.');
      return;
    }
  }
  function drawBells(S, t) {
    for (let i = 0; i < 2; i++) {
      const x = i ? W - BELL_X : BELL_X, left = BELL_PAIR_S - (G.time - S.rung[i]), lit = left > 0;
      ctx.save(); ctx.translate(x, BELL_Y - BELL_R); ctx.rotate(Math.sin(t * 14) * S.swing[i] * 0.5);
      ctx.globalAlpha = S.rest > 0 ? 0.45 : 1;
      ctx.strokeStyle = '#8a7a5a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(0, 2); ctx.stroke();
      ctx.fillStyle = lit ? '#ffe680' : '#c9a24a'; ctx.beginPath();
      ctx.moveTo(-12, 30); ctx.quadraticCurveTo(-11, 4, 0, 2); ctx.quadraticCurveTo(11, 4, 12, 30); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5a4a2a'; ctx.beginPath(); ctx.arc(0, 31, 3, 0, TAU); ctx.fill();
      ctx.restore(); ctx.globalAlpha = 1;
      if (!lit) continue;
      ctx.strokeStyle = '#ffe680'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, BELL_Y, BELL_R + 6, -Math.PI / 2, -Math.PI / 2 + TAU * (left / BELL_PAIR_S)); ctx.stroke();
    }
  }
  function paintBells(c, rnd, h) {
    c.fillStyle = `hsla(${h},35%,17%,0.9)`;
    for (let i = 0; i < 6; i++) { const w = 50 + rnd() * 30, x = i < 3 ? i * 66 : 290 + (i - 3) * 64, top = 560 + rnd() * 60; c.fillRect(x, top, w, H - top); }
    c.fillRect(200, 470, 80, H - 470);
    c.beginPath(); c.moveTo(192, 470); c.lineTo(240, 405); c.lineTo(288, 470); c.fill();
    c.fillStyle = `hsla(${(h + 40) % 360},70%,60%,0.3)`;
    c.beginPath(); c.arc(240, 505, 14, Math.PI, 0); c.lineTo(254, 530); c.lineTo(226, 530); c.fill();
  }

  // Pennant Row: a pennant marks one column. A brick that a ball breaks in it pays PENNANT_PAY coins more. After
  // PENNANT_N such bricks, or when the column has no brick left, the pennant moves to another column.
  const pennantBricks = (col) => G.bricks.filter((k) => hurtable(k) && k.row < 90 && k.col === col);
  function startPennant(S) { S.col = -1; S.n = 0; S.watch = []; }
  function movePennant(S) {
    const cols = [...new Set(G.bricks.filter((k) => hurtable(k) && k.row < 90).map((k) => k.col))].filter((c) => c !== S.col);
    S.col = cols.length ? pick(cols) : -1; S.n = 0;
  }
  function updatePennant(S) {
    for (const k of S.watch) {
      if (k.alive || !k.byBall) continue;
      dropCoin(k.x + k.w / 2, k.y + k.h / 2, PENNANT_PAY, true);
      say(clamp(k.x + k.w / 2, 40, W - 40), k.y - 10, `🚩 +${PENNANT_PAY}`, '#ffd23f', 0.8);
      if (++S.n < PENNANT_N) continue;
      movePennant(S); heckle('pennantMove', 'The flag moved. Flags do that.');
    }
    if (S.col < 0 || !pennantBricks(S.col).length) movePennant(S);
    S.watch = S.col < 0 ? [] : pennantBricks(S.col);
  }
  function drawPennant(S, t) {
    const all = S.watch.filter((k) => k.alive);
    if (!all.length) return;
    const top = all.reduce((a, k) => (k.y < a.y ? k : a)), low = all.reduce((y, k) => Math.max(y, k.y + k.h), 0);
    ctx.fillStyle = 'rgba(255,210,63,0.1)'; ctx.fillRect(top.x - 1, top.y - 2, BW + 2, low - top.y + 4);
    const px = top.x + top.w / 2, py = top.y, flap = Math.sin(t * 6) * 2;
    ctx.strokeStyle = '#e8ecff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - 18); ctx.stroke();
    ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.moveTo(px, py - 18); ctx.lineTo(px + 14, py - 14 + flap); ctx.lineTo(px, py - 10); ctx.fill();
    for (let i = 0; i < PENNANT_N; i++) {
      ctx.fillStyle = i < S.n ? '#ffd23f' : 'rgba(255,210,63,0.3)'; ctx.beginPath(); ctx.arc(px - 6 - i * 6, py - 14, 2, 0, TAU); ctx.fill();
    }
  }
  function paintPennant(c, rnd, h) {
    for (const [y0, sag] of [[470, 40], [560, 30]]) {
      c.strokeStyle = `hsla(${h},30%,50%,0.4)`; c.lineWidth = 2; c.beginPath(); c.moveTo(0, y0); c.quadraticCurveTo(W / 2, y0 + 2 * sag, W, y0); c.stroke();
      for (let x = 12 + rnd() * 8, i = 0; x < W; x += 28, i++) {
        const k = x / W, y = y0 + 4 * sag * k * (1 - k);
        c.fillStyle = `hsla(${(h + i * 60) % 360},70%,55%,0.35)`; c.beginPath(); c.moveTo(x - 9, y); c.lineTo(x + 9, y); c.lineTo(x, y + 16); c.fill();
      }
    }
  }

  // ---------- the game talks back ----------
  // The shopkeeper comments on how you play. Each line comes at most once per level.
  // text = the line to use when snail.js has no line for the id
  function heckle(id, text) {
    if (!G || G.safari || G.heckled[id]) return;
    const line = snailSay(id) || text;
    if (!line) return;
    G.heckled[id] = true; G.heckle = { s: line, t: 4 }; sfx.taunt();
  }
  function updateHeckle(dt) {
    if (G.heckle && (G.heckle.t -= dt) <= 0) G.heckle = null;
    if (!G.started || G.clearT >= 0 || G.safari) return;
    G.idleT = Math.abs(paddle.vx) < 4 ? G.idleT + dt : 0;
    G.wallT = paddle.x <= paddle.w / 2 + 2 || paddle.x >= W - paddle.w / 2 - 2 ? G.wallT + dt : 0;
    if (G.idleT > 6) heckle('idle', 'Still there? 🧻');
    if (G.wallT > 5) heckle('wall', 'Wall-hugger detected.');
    if (G.dry >= 8 && !G.boss) heckle('dry', 'The ball is bored.');
    if (!said10 && performance.now() - sessionT0 > 600000) { said10 = true; heckle('ten', '10 minutes. Legs still awake?'); dropCoin(paddle.x, PADDLE_Y - 200, 10, true); }
  }
  // Silly achievements: once per run, for things that every player does. Each pays one coin.
  function ach(id, text) {
    if (!G || G.safari || run.level < 4) return;
    run.ach = run.ach || {};
    if (run.ach[id]) return;
    run.ach[id] = 1; run.coins++;
    G.toasts.push({ s: '🏆 ACHIEVEMENT: ' + text, t: 2.6 });
  }
  // A joke that happens once per run: the game "stops working" after a nuke. Nothing is lost.
  function fakeCrash() {
    if (mode !== 'play' || G.clearT >= 0 || run.crashed) return;
    run.crashed = true; mode = 'crash'; A.music(0); sfx.nope();
    showOverlay(`<div class="center"><div class="crash"><div class="ct">brick_bazaar.exe has stopped working</div>
      <div class="cb">The bricks are too broken to continue.<br>Error 0xSNAIL</div>
      <div class="cbtns"><button class="cbtn" data-act="uncrash">Send report</button><button class="cbtn" data-act="uncrash">Cry</button></div></div></div>`, 'see');
  }
  // Bonus rounds: no bricks, three balls, and no ball can be lost. G.safari holds the kind.
  const BONUS = {
    blimps: { name: 'Blimp Safari', title: '🎈 SAFARI 🎈', over: 'SAFARI OVER!', count: 'Blimps popped 🎈', tip: 'BONUS ROUND! Pop the blimps with your ball. You cannot lose a ball here' },
    pinata: { name: 'Piñata Party', title: '🪅 PIÑATA 🪅', over: 'PARTY OVER!', count: 'Piñata hits 🪅', tip: 'BONUS ROUND! Whack the piñata with your ball. Each hit pays more. You cannot lose a ball here' },
    bumper: { name: 'Bumper Bazaar', title: '🎯 BUMPERS 🎯', over: 'LAST CALL!', count: 'Bumper hits 🎯', tip: 'BONUS ROUND! Light all seven bumpers for a jackpot. You cannot lose a ball here' },
    stock: { name: 'Stock Toss', title: '📦 STOCK TOSS 📦', over: 'SHELVES EMPTY!', count: 'Coins caught 📦', tip: 'BONUS ROUND! No ball. Catch what the snail throws. Not the socks' },
  };
  const BONUS_ORDER = ['blimps', 'stock', 'pinata', 'bumper'];
  // ---------- round plug-ins ----------
  // rounds.js can add bonus rounds that are other games: window.BBRounds = { id: round }. A round has the texts of a
  // BONUS entry (name, title, over, count, tip) and: seconds (length), ball (false = no ball is served),
  // hidePaddle (true = the round draws its own player), start(api), tick(api, dt), draw(api, ctx, t), tap(api, x, y).
  // The round talks to the game only through the api object below. Coins go through api.coin, so that the coin value,
  // the catch and the sounds are the same as in the rest of the game. ROUND_COINS limits the coins of one round.
  const ROUNDS = window.BBRounds || {};
  for (const id in ROUNDS) { BONUS[id] = ROUNDS[id]; BONUS_ORDER.push(id); }
  const ROUND_COINS = 160;
  function roundApi() {
    let paid = 0;
    const room = (n) => { const k = Math.max(0, Math.min(n, ROUND_COINS - paid)); paid += k; return k; };
    return {
      W, H, HUD_H, PADDLE_Y, PADDLE_H, paddle, level: run.level, state: {},
      // the bottom of the window: what falls is out of sight below it
      get bottom() { return bottom(); },
      rand, pick, clamp,
      get time() { return G.clock; }, get left() { return timeLeft(); },
      // n coins fall from (x, y); the paddle must catch them
      coin(x, y, n = 1) { const k = room(n); if (k) dropCoin(x, y, k, true); },
      // n coins go straight to the player
      pay(n = 1) { for (let i = room(n); i > 0; i--) collectCoin({ x: paddle.x, y: PADDLE_Y - 30, val: coinWorth() }); },
      // adds to the number that the results screen shows beside the round's 'count' text
      score(n = 1) { G.popped += n; },
      say(x, y, text, color = '#ffffff', big = false) { say(clamp(x, 80, W - 80), y, text, color, big ? 1.6 : 1.2, big); },
      snail: (key) => snailSay(key), drawSnail: (x, y, dir = 1, flash = false) => drawSnail({ x, y, dir, flash: flash ? 1 : 0 }),
      sfx, burst, ring, shake, flash: flashScreen, beat: () => A.beat(),
      // makes the paddle small and slow for a moment; a round has no other penalty
      stun(sec = 1.2) { G.stun = Math.max(G.stun, sec); },
      end() { G.par = Math.min(G.par, G.clock); },
    };
  }
  // Stock Toss: the snail walks on a shelf and throws coins, coin bags and socks. A sock makes the paddle small for a moment.
  const STOCK_LINES = ['Inventory day!', 'That one is fragile!', 'No refunds on socks!', 'Catch! I have no hands.', 'Everything must go. Down.', 'Mind the antiques!'];
  function throwStock(f) {
    const roll = Math.random();
    if (roll < 0.16) enemyShot(f.x, f.y + 14, rand(-0.25, 0.25), 210, 'sock');
    else dropCoin(f.x, f.y + 10, roll < 0.28 ? 4 : 1, true);
    if (Math.random() < 0.07) say(clamp(f.x, 110, W - 110), f.y - 30, pick(STOCK_LINES), '#ffffff', 1.4);
  }
  const BUMPERS = [[120, 180], [240, 150], [360, 180], [75, 300], [240, 280], [405, 300], [240, 400]];
  // each boss gives a different bonus round
  const bossBonus = (lvl) => BONUS_ORDER[(Math.round(lvl / 10) - 1) % BONUS_ORDER.length];
  function startSafari(kind) {
    kind = kind || (BONUS[run.pendingSafari] ? run.pendingSafari : 'blimps');
    run.pendingSafari = false; startLevel(kind);
  }
  function startLevel(safari = false) {
    if (!safari && districtDue()) { showDistricts(startLevel); return; }
    if (!safari) hermitMove();
    G = {
      safari, fever0: run.fever, clock: 0, timeUp: false, noLoot: false, blimpsLeft: 0, popped: 0, lastTick: 99,
      lost: 0, dingBest: 0, smashes: 0, ding3: 0, bulls: 0, bullN: 0, spilled: 0, marks: [], pinT: PIN_GAP, autoBall: null, inputT: -9, down: false, drove: false, pipT: -9, boy: null, boyLeft: BOY_SAVES, loose: null, trophies: {}, cuckooT: -9, cuckooFever: false, cone: null,
      portals: [], wind: 0, lastBounceT: -9, birds: [], frogs: [], walkers: [], peeks: [], cameo: null, quill: null, mole: null, bellies: 0, bribe: false, heckled: {}, heckle: null, idleT: 0, wallT: 0, dry: 0, lazy: 0, lullT: 0, lull: 0, toasts: [], bill: 0,
      sweet: 0, sweetN: 0, tapT: -9, cam: null, eventAt: -1, event: null, bingo: null, card: null, auction: null, happy: false, lastHit: null, wantedWon: false, convoyN: 0, convoys: {}, rounds: 0,
      raccoon: null, conga: null,
      bricks: safari ? [] : genLevel(run.level), balls: [], coins: [], pus: [], shots: [], parts: [], texts: [], drones: [], bolts: [],
      fx: noFx(), fxMax: {}, net: lv('net') + (pact('shell') ? 1 : 0), goalieCd: 0, combo: 0, comboBest: 0, comboPop: 0,
      level: run.level, timers: [], beams: [], feverT: 0, feverMax: 8, feverIdle: 0, stormT: 0, hitstop: 0, slowmo: 0,
      flash: 0, flashC: '#ffffff', flawless: true, paddleHits: 0, coinChain: 0, coinChainT: 0, celebT: 0, blimpT: -1,
      lasers: [], clip: {}, reload: {}, special: null, coinCount: 0,
      levelCoins: 0, streakCoins: 0, time: 0, clearT: -1, gunCd: { blaster: 0.3, laser: 0.5, rocket: 0.8, scatter: 0.6, arc: 0.7, saw: 1, duck: 1.2, yoyo: 1.4 }, clipN: {}, arcN: 0,
      shake: 0, banner: 3.2, started: false,
      foes: [], eshots: [], foeQueue: [], foeQueueT: 1.2, champs: 0, echoN: 0, lumpySaid: false, lode: 0, luckN: 0, puN: 0, thumpT: 0, graves: [], boss: null, stun: 0, shield: lv('shield'), secondWind: lv('second'),
      def: safari ? { map: [], ...BONUS[safari] } : levelDef(run.level), crumbleT: 0, crumbling: false, seekT: 0,
    };
    G.pennyAt = rand(6, 12);
    G.par = safari ? SAFARI_S : Math.max(30, parTime(run.level) + (G.def.boss ? BOSS_CLOCK_S : 0) + SAND_S * lv('sand') - EDGE_S * lv('edge'));
    // Heat reads the clock without the Sand Timer and the Double Edge, so that bought time does not make the bricks tougher
    G.par0 = Math.max(30, G.par - SAND_S * lv('sand') + EDGE_S * lv('edge'));
    if (!safari && pact('speedrun')) G.par = Math.round(G.par * SPEEDRUN_CLOCK);
    G.special = safari ? null : rollSpecial(G.def, G.bricks);
    if (!safari && !G.def.boss) {
      const plain = G.bricks.filter((b) => b.type === 'normal');
      if (run.wanted && plain.length) { const top = Math.min(...plain.map((b) => b.row)); pick(plain.filter((b) => b.row === top)).wanted = true; }
      const rest = plain.filter((b) => !b.wanted);
      nemesisIn(rest);
      if (run.favourite && rest.length) {
        const fav = rest.splice((Math.random() * rest.length) | 0, 1)[0];
        fav.type = 'pinata'; fav.hp = fav.maxhp = PINATA_HITS;
      }
      if (run.level >= MIMIC_FROM && rest.length > 6 && Math.random() < 0.5) pick(rest).mimic = true;
      const free = rest.filter((k) => !k.mimic);
      const take = () => free.splice((Math.random() * free.length) | 0, 1)[0];
      for (const [type, from] of ODD_BRICKS) {
        if (run.level < from || free.length < 12 || Math.random() > ODD_CHANCE) continue;
        for (let i = Math.random() < 0.5 ? 2 : 1; i > 0; i--) { const k = take(); k.type = type; k.ate = 0; }
      }
      if (run.level >= LUMPY_FROM && !run.daily && free.length) { const k = take(); k.lumpy = true; if (relic('helmet')) k.hp = k.maxhp = k.hp * 3; }
      const events = EVENTS.filter((e) => run.level >= e.from);
      if (events.length && Math.random() < EVENT_CHANCE) { G.eventAt = rand(6, 18); G.event = pick(events); }
      if (run.dare === 'holster') after(1.2, () => heckle('holster', 'No guns. No drones. Just you. Brave. Silly, but brave.'));
      if (run.level === PARCEL_AT && !run.daily) after(2, () => heckle('parcel', 'My parcel is here! It is a smaller snail. He sells nothing.'));
      if (run.level >= PANIC_FROM && Math.random() < 0.35) after(rand(12, 30), spawnSnail);
      G.bribe = run.level >= 8 && Math.random() < 0.2;
      for (let i = 0; run.level >= BIRD_FROM && i < 2 + ((Math.random() * 3) | 0); i++) {
        const p = { x: 0, y: 0, paid: 0 };
        G.birds.push(p); perch(p);
        p.x = p.tx; p.y = p.ty; p.fly = false; p.gone = !p.on;
      }
      for (let i = crowd(FROG_FROM, 0.33, 2); i > 0; i--) addFrog();
      for (let i = crowd(WALKER_FROM, 0.33, 3); i > 0; i--) addWalker();
      for (let i = crowd(PEEK_FROM, 0.25, 2); i > 0; i--) addPeek();
      if (run.level >= CAMEO_FROM && Math.random() < CAMEO_CHANCE) after(rand(8, 25), startCameo);
      pinIou();
      if (quillDue()) after(QUILL_AT, startQuill);
      if (MOLE_LEVELS.includes(run.level) && !run.daily) after(MOLE_AT, startMole);
      if (RACCOON_LEVELS.includes(run.level) && !run.daily) after(RACCOON_AT, startRaccoon);
    }
    if (!safari) setupField();
    G.brick0 = destructibleLeft();
    if (safari) {
      G.net = 999; G.blimpT = safari === 'blimps' ? 0.6 : -1;
      if (safari === 'pinata') spawnFoe('pinata', W / 2, 190);
      if (safari === 'bumper') for (const [x, y] of BUMPERS) spawnFoe('bumper', x, y);
      if (safari === 'stock') { const f = spawnFoe('snail', W / 2, 128); f.shelf = true; f.dir = 1; f.cd = 2.2; G.started = true; }
    }
    else if (G.def.boss) G.boss = makeBoss(G.def.boss);
    else if (run.level >= blimpFrom()) { G.blimpsLeft = 1 + lv('bait') + (run.kit === 'blimps' ? 1 : 0); G.blimpT = special('blimps') ? 4 : rand(6, 14); }
    const q = [];
    const late = Object.keys(FOE_FROM).filter((k) => run.level > FOE_FROM[k]);
    for (const [k, n] of Object.entries(G.def.foes || {})) {
      for (let i = 0; i < n; i++) q.push(run.level >= SWAP_FROM && late.length && !FOE_FROM[k] && Math.random() < SWAP_CHANCE ? pick(late) : k);
    }
    for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
    G.foeQueue = q;
    for (const g in GUNS) { G.clip[g] = clipSize(g); G.reload[g] = 0; }
    // Head Start, plus the lucky-spin prize. A bonus round leaves both for the next level.
    for (let i = 0; !safari && i < lv('starter') + run.bonusStart; i++) {
      const k = pick(['wide', 'slow', 'fire', 'mega', 'x2'].filter((p) => run.level >= PU_FROM[p]));
      setFx(k, puDur(k === 'fire' ? 7 : 12));
    }
    if (!safari) run.bonusStart = 0;
    paddle.w = basePaddleW(); paddle.x = paddle.tx = W / 2;
    const plug = ROUNDS[safari];
    if (safari !== 'stock' && !(plug && plug.ball === false)) serve();
    if (plug) {
      G.api = roundApi(); G.par = plug.seconds || SAFARI_S;
      if (plug.ball === false) G.started = true;
      plug.start(G.api);
    }
    // drones. A bonus round has none: there the player earns the coins.
    if (!safari) addDrones();
    // Overclocked systems state for this level
    G.well = null; G.bola = null; G.bolaT = 10; G.orbs = []; G.tesla = 0; G.furnace = 0; G.furnaceHot = false;
    G.jar = { coins: 0, broken: false }; G.dreadShieldT = 0; G.botSurge = 0; G.magZapN = 0; G.midasN = 0;
    G.pinBumpers = !safari && relic('pinball') ? [
      { x: W * 0.24, y: 390, r: 16, flash: 0 }, { x: W * 0.5, y: 345, r: 18, flash: 0 }, { x: W * 0.76, y: 390, r: 16, flash: 0 },
    ] : [];
    G.feverBumpers = []; G.feverFlavour = null;
    G.bootleg = !safari && !!run.bootleg;
    if (G.bootleg) {
      run.bootleg = false;
      // Ambrose's Bootleg Copy: mirror/flip bricks, mangle title, turn some into jelly/pillow, +45% coins!
      for (const b of G.bricks) {
        b.col = COLS - 1 - b.col;
        b.x = LEFT + b.col * (BW + GAP);
        if (b.type === 'normal' && Math.random() < 0.25) b.type = pick(['jelly', 'pillow']);
      }
      G.def = Object.assign({}, G.def, { name: mangleName(G.def.name) + '™' });
      G.blimpsLeft = (G.blimpsLeft || 0) + 2; if (G.blimpT < 0) G.blimpT = 5;
      after(0.6, () => say(W / 2, H * 0.34, '🚪 AMBROSE BOOTLEG! +45% COINS', '#ff7ad9', 2, true));
    }
    if (G.boss && run.bossTea) {
      const teaId = run.bossTea === 'mystery' ? pick(['decaf', 'pepper', 'sherbet']) : run.bossTea;
      G.bossTea = { id: teaId, t: 3.5, yawn: 0 };
      const teaObj = TECH.TEAS.find((x) => x.id === run.bossTea) || TECH.TEAS[0];
      run.bossTea = null; saveRun();
      after(0.8, () => {
        if (!G.boss || G.boss.dead) return;
        sfx.teaSip(); bossSay(teaObj.sip);
        say(W / 2, G.boss.y + G.boss.h + 24, `🍵 ${teaObj.name}!`, '#ff7ad9', 1.8, true);
      });
    }
    if (myChassis().id === 'mk5') G.shield = Math.max(G.shield || 0, 1);
    mode = 'play';
    hideOverlay();
    pauseBtn.style.display = 'block';
    startLevelTail(safari);
  }
  function mangleName(s) {
    const words = String(s || 'Bazaar').split(' ');
    return words.map((w) => (w.length > 4 ? w[0] + w[2] + w[1] + w.slice(3) : w)).join(' ');
  }
  function addDrones() {
    for (let i = 0; i < lv('d_orbit'); i++) G.drones.push({ type: 'orbit', a: (i / Math.max(1, lv('d_orbit'))) * Math.PI * 2, cd: 0.5 + i * 0.3, x: W / 2, y: PADDLE_Y - 40 });
    for (let i = 0; i < lv('d_hunter'); i++) G.drones.push({ type: 'hunter', x: rand(80, 400), y: 420, vx: 0, vy: 0, cd: 0, target: null });
    for (let i = 0; i < lv('d_collect'); i++) G.drones.push({ type: 'collect', x: W / 2 + (i ? 40 : -40), y: PADDLE_Y - 60, target: null });
    if (lv('d_goalie')) G.drones.push({ type: 'goalie', x: W / 2 });
    for (let i = 0; i < lv('d_blimp'); i++) G.drones.push({ type: 'war', x: 80 + i * 150, y: TOP + 30 + i * 34, dir: i % 2 ? -1 : 1, cd: 2 + i, t: i * 2 });
    for (let i = 0; i < lv('d_ufo'); i++) G.drones.push({ type: 'ufo', x: W / 2 + (i ? 90 : -90), y: PADDLE_Y - 150, target: null, beam: 0, cd: 2 + i * 1.5 });
    if (lv('d_pogo')) G.drones.push({ type: 'pogo', x: W / 2 - 60, y: PADDLE_Y - 70, n: 0, hop: 0 });
    if (lv('d_windup')) G.drones.push({ type: 'windup', st: 'ride', wind: 0, x: W / 2, y: PADDLE_Y - 12, dir: 1 });
    for (let i = 0; i < Math.min(2, lv('d_crab')); i++) G.drones.push({ type: 'crab', side: i ? 1 : -1, x: i ? W - 9 : 9, y: 470, cd: 1, hold: 0 });
    if (lv('d_hoover')) G.drones.push({ type: 'hoover', st: 'wait', t: 4, bin: [], x: W / 2, y: TOP, dir: 1 });
    if (lv('d_dozer')) G.drones.push({ type: 'dozer', x: 70, y: 440, awake: 0, swing: 0 });
    if (lv('d_gus')) G.drones.push({ type: 'gus', x: W - 60, y: 380, belly: [], n: 0, cd: 1, target: null });
    if (lv('d_coinop')) G.drones.push({ type: 'coinop', x: W / 2, y: PADDLE_Y - 150, power: 0, cd: 0, n: 0, fist: 0 });
    if (lv('d_hen')) G.drones.push({ type: 'hen', x: 26, y: HUD_H + 18, n: 0, egg: null, chicks: 0 });
    if (lv('d_tea')) G.drones.push({ type: 'tea', x: 30, y: PADDLE_Y - 96, n: 0, cups: 0, target: null });
  }
  function startLevelTail(safari) {
    if (safari) after(1.2, () => say(W / 2, HUD_H + 44, `Bonus pay ×${miniMult().toFixed(1)}`, '#ffd23f', 2.2, true));
    else if (hermitText()) G.toasts.push({ s: hermitText(), t: 2.6 });
    if (!safari && relic('nightshift') && night()) after(1.5, () => say(W / 2, HUD_H + 70, '🌙 Night Shift: soft bricks', '#c9d0ff', 2.2));
    if (!safari && run.coins === 0 && run.level > 3) sticker('broke');
    if (special('dayoff')) after(1.5, () => heckle('dayoff', 'Pip has a shift today. Let go of the paddle. Trust the bug.'));
    else if (!safari && run.level >= 4 && Math.random() < 0.35) after(2.5, () => heckle('levelStart'));
    hud.coins = run.coins;
    A.fever(false); A.rush(99); A.streak(0);
    A.tune(run.level); A.music(G.boss || safari ? 2 : 1);
    if (G.boss) sfx.warn();
  }
  const noFx = () => ({ wide: 0, slow: 0, fire: 0, glue: 0, mega: 0, storm: 0, x2: 0, freeze: 0, gold: 0, over: 0, panic: 0, pip: 0, jar: 0, film: 0, coffee: 0, quake: 0, stampede: 0, suds: 0, barn: 0, moon: 0 });

  const MAX_BALLS = 8;
  const CHICKEN_FROM = 12, WANTED_S = 15;
  function makeBall(x, y, vx, vy) {
    const r0 = odd('tiny') ? 4 : 7;
    return { x, y, vx, vy, r: r0, r0, stuck: false, off: 0, stuckT: 0, pierce: 0, banks: 0, spin: 0, smash: false, inside: new Set(), trail: [], serve: false, bull: false, auto: false, hits: 0 };
  }
  function serve() {
    const b = makeBall(paddle.x, PADDLE_Y - 8, 0, 0);
    b.stuck = true; b.off = 0; b.serve = true; b.hits = 0;
    if (!G.safari) b.name = snailSay('ballNames') || pick(BALL_NAMES);
    if (relic('chicken') && !G.safari) b.chicken = true;
    G.balls.push(b);
    if (run.level >= CHICKEN_FROM && !G.safari && Math.random() < 0.1) {
      b.chicken = true; say(W / 2, PADDLE_Y - 70, 'RUBBER CHICKEN! Double coins', '#ffe94a', 2.2); sfx.squawk(2);
    }
    if (!ROUNDS[G.safari]) pip('pipServe');
  }
  function launchAngle(b) {
    if (b.serve) return clamp(-(paddle.x - W / 2) / (W / 2) * 0.55, -0.55, 0.55) || 0.12;
    return clamp((b.off / (paddle.w / 2)) * 1.0, -1.05, 1.05);
  }
  function launch() {
    let any = false;
    for (const b of G.balls.slice()) {
      if (!b.stuck) continue;
      any = true;
      const a = launchAngle(b), s = ballSpeed();
      b.stuck = false; b.vx = Math.sin(a) * s; b.vy = -Math.cos(a) * s;
      b.pierce = lv('pierce');
      if (b.serve) {
        b.serve = false;
        for (let i = 0; i < (pact('only') && !G.safari ? 0 : lv('twin') + (special('twins') || G.safari ? 2 : 0)); i++) {
          const a2 = a + (i % 2 ? -1 : 1) * (0.32 + 0.15 * Math.floor(i / 2));
          const nb = makeBall(b.x, b.y, Math.sin(a2) * s, -Math.cos(a2) * s); nb.pierce = lv('pierce');
          G.balls.push(nb);
        }
      }
    }
    if (any) { G.started = true; sfx.launch(); ach('launch', 'Launched a ball'); }
    if (any && special('cuckoo') && !G.cuckooFever) { G.cuckooFever = true; startFever(); }
  }
  function ballSpeed() {
    // A slow ball on the first levels. The speed stops rising at level 30, and it rises less during a level than before.
    let s = 343 + Math.min(run.level, 10) * 7 + clamp(run.level - 10, 0, 20) * 3 + Math.min(run.level < 4 ? 15 : 40, G.time * 0.6);
    if (odd('bouncy')) s *= 1.25;
    if (G.fx.slow > 0) s *= 0.68;
    if (G.fx.moon > 0) s *= MOON_BALL;
    if (relic('sawblade')) s *= 1.16;
    if (feverOn() && G.feverFlavour === 'pinball') s *= 1.18;
    return s;
  }

  // ---------- drops ----------
  const PU = {
    wide: { c: '#4fd1ff', l: 'W', w: 3 }, multi: { c: '#c08cff', l: 'M', w: 3 }, slow: { c: '#7cf2a8', l: 'S', w: 2 },
    fire: { c: '#ff8a3d', l: 'F', w: 2 }, glue: { c: '#ffe066', l: 'G', w: 1.6 }, ammo: { c: '#d8dee9', l: 'A', w: 3 },
    life: { c: '#ff5c8a', l: '♥', w: 0.45 }, cash: { c: '#ffd700', l: '$', w: 1.8 }, net: { c: '#6ee7ff', l: 'N', w: 1 },
    mega: { c: '#ff7ad9', l: 'B', w: 1.6 }, storm: { c: '#fff27a', l: '⚡', w: 1.4 }, x2: { c: '#ffb02e', l: '×2', w: 1.4 },
    freeze: { c: '#a8e6ff', l: '❄', w: 1.3 }, gold: { c: '#ffd23f', l: '★', w: 1.1 }, nuke: { c: '#ff5c5c', l: '☢', w: 0.5 },
    blimp: { c: '#ffb0e6', l: '🎈', w: 1 }, potato: { c: '#d9a066', l: '🥔', w: 1 }, pip: { c: '#8fb4ff', l: 'P', w: 1.2 }, jar: { c: '#ff5c8a', l: '📌', w: 0.9 }, quake: { c: '#c8874a', l: '≋', w: 1 },
    suds: { c: '#bfe9ff', l: '🧼', w: 1 }, barn: { c: '#9ad0c2', l: '🪙', w: 1 },
  };
  const PU_TEXT = { suds: 'SOAP SUDS! Pop the bubbles', barn: 'BARNACLE BALL! It takes coins', wide: 'WIDE!', multi: 'MULTI!', slow: 'SLOW', fire: 'FIREBALL!', glue: 'GLUE', ammo: 'OVERDRIVE!', life: '+1 LIFE', cash: 'CASH!', net: '+NET',
    mega: 'BIG BALL!', storm: 'STORM!', x2: 'DOUBLE COINS!', freeze: 'FREEZE!', gold: 'GOLDEN BALL!', nuke: 'KABOOM!', blimp: 'BLIMP AHOY!', potato: 'HOT POTATO!', pip: 'PIP DRIVES! Let go', jar: 'TACK JAR!', quake: 'QUAKE! Bounces shake the coins loose' };
  // Hot Potato: the lowest ball becomes a fuse ball. Each paddle bounce adds a charge; the next brick that it touches
  // explodes, bigger with each charge, and the charge is gone.
  const POTATO_MAX = 6, POTATO_S = 15;
  const potatoRad = (n) => 30 + 20 * n;
  function fuse(b, dmg) {
    if (!b.potato || !b.potato.n) return;
    const n = b.potato.n;
    b.potato.n = 0;
    explode(b.x, b.y, potatoRad(n), dmg, '#ff9a3d');
    say(b.x, b.y - 18, n >= POTATO_MAX ? 'MASHED!' : 'HOT!', '#ff9a3d', 0.8, n >= POTATO_MAX);
  }
  // WISHBONE CAPSULES: from level WISH_FROM, some capsule drops are two different capsules on one string. The paddle
  // takes the one that is nearer to its middle, and the other one pops with no effect.
  const WISH_FROM = 3, WISH_P = 0.25, WISH_GAP = 66;
  function dropCapsule(x, y) {
    const a = { x, y, vy: 110, k: rollPU() };
    G.pus.push(a);
    if (G.level < WISH_FROM || G.safari || Math.random() > WISH_P) return;
    let k2 = rollPU();
    for (let i = 0; i < 5 && k2 === a.k; i++) k2 = rollPU();
    if (k2 === a.k) return;
    a.x = clamp(x - WISH_GAP / 2, 20, W - 20 - WISH_GAP);
    const b = { x: a.x + WISH_GAP, y, vy: 110, k: k2, pair: a };
    a.pair = b; G.pus.push(b);
  }
  function snapWish(o) {
    o.dead = true; burst(o.x, o.y, PU[o.k].c, 6, 120); say(o.x, o.y - 12, 'snap!', '#ffffff', 0.6); sfx.pop(4);
  }
  function drawWish() {
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.5;
    for (const p of G.pus) {
      const o = p.pair;
      if (!o || o.dead || p.dead || p.x > o.x) continue;
      ctx.beginPath(); ctx.moveTo(p.x + 14, p.y); ctx.quadraticCurveTo((p.x + o.x) / 2, p.y + 10 + Math.sin(G.time * 5) * 3, o.x - 14, o.y); ctx.stroke();
    }
  }
  // THE NEMESIS BRICK: when a run ends, a brick is crowned (meta.nemesis = { name, wins }). In the next runs it
  // comes back on the levels in NEMESIS_AT with NEMESIS_HP times the health, a moustache and a monocle. Only a ball
  // can beat it; then it pays its purse (more for every run that it won) and a new one is crowned at the next end.
  const NEMESIS_AT = [3, 7, 12, 17, 23, 29, 36, 44], NEMESIS_HP = 3;
  const NEM_NAMES = [['Sir', 'Lady', 'Baron', 'Dame', 'Count', 'Professor', 'Captain', 'Little'], ['Reginald', 'Mildred', 'Clive', 'Agatha', 'Bartholomew', 'Edna', 'Cuthbert', 'Gertrude'],
    ['Mortar', 'Grout', 'Clinker', 'Rubble', 'Kiln', 'Brickley', 'Cobble', 'Plinth']];
  const nemesisName = () => NEM_NAMES.map(pick).join(' ');
  function nemesisIn(rest) {
    if (!meta.nemesis || run.daily || run.nemesisDone || !NEMESIS_AT.includes(run.level) || rest.length < 4) return;
    const b = rest.splice((Math.random() * rest.length) | 0, 1)[0];
    b.nemesis = true; b.hp = b.maxhp = b.maxhp * NEMESIS_HP;
    G.toasts.push({ s: `🧐 ${meta.nemesis.name} is back. Wins: ${meta.nemesis.wins}`, t: 3.2 });
  }
  function nemesisDown(b, cx, cy) {
    const nm = meta.nemesis;
    if (!nm) return;
    if (!b.byBall) { say(clamp(cx, 120, W - 120), cy - 16, `🧐 ${nm.name} slips away!`, '#ffffff', 1.8); return; }
    dropCoin(cx, cy, clamp(8 + 4 * nm.wins, 8, 40), true);
    say(clamp(cx, 130, W - 130), cy - 16, `🧐 ${nm.name} is DEFEATED!`, '#ffd23f', 2.2, true); sfx.cheer(2); sticker('nemesis');
    meta.nemesis = null; run.nemesisDone = true; saveMeta();
  }
  // a run ends: the old nemesis wins again, or a new brick is crowned
  function nemesisCrown() {
    if (run.daily) return '';
    if (meta.nemesis) meta.nemesis.wins++; else meta.nemesis = { name: nemesisName(), wins: 1 };
    saveMeta();
    return `<div class="stat">🧐 Your nemesis: <b>${meta.nemesis.name}</b>, a brick. Wins: <b>${meta.nemesis.wins}</b>. It will be back.</div>`;
  }
  function rollPU() {
    const foes = G.foes.some((f) => !passive(f)) || (G.boss && !G.boss.dead);
    const opts = Object.entries(PU).filter(([k]) => k !== 'ammo' || ownsAnyGun()).filter(([k]) => k !== 'life' || run.lives < maxLives()).filter(([k]) => k !== 'multi' || !pact('only'))
      .filter(([k]) => k !== 'freeze' || foes).filter(([k]) => G.level >= PU_FROM[k]).filter(([k]) => !G.safari || (k !== 'blimp' && k !== 'nuke' && k !== 'storm' && k !== 'potato' && k !== 'pip' && k !== 'jar' && k !== 'quake' && k !== 'suds' && k !== 'barn'));
    let tot = 0; for (const [, v] of opts) tot += v.w;
    let r = Math.random() * tot;
    for (const [k, v] of opts) { r -= v.w; if (r <= 0) return k; }
    return 'wide';
  }
  // Every coin drop is boosted 1.5x on average (fractions round up at random).
  const COIN_MULT = 1.5;
  function dropCoin(x, y, n = 1, exact = false) {
    if (!exact) { const raw = n * COIN_MULT; n = Math.floor(raw) + (Math.random() < raw % 1 ? 1 : 0); }
    for (let i = 0; i < n; i++) G.coins.push({ x: x + rand(-6, 6), y, vx: rand(-40, 40) * (n > 1 ? 2 : 1), vy: rand(-140, -40), spin: Math.random() * 6, val: coinWorth(), bub: G.fx.suds > 0 ? SUDS_LIFE : 0 });
  }
  // The value of one coin; the fraction rounds up at random.
  function coinWorth() { const raw = coinVal() * coinMult() * (G && G.safari ? miniMult() : 1); return Math.floor(raw) + (Math.random() < raw % 1 ? 1 : 0); }
  function collectCoin(c) {
    if (G.safari === 'stock') G.popped++;
    let val = c.val;
    if (c.hadOn && techLv('t_mint')) val = Math.round(val * (1 + 0.35 * techLv('t_mint')));
    if (G.bootleg) val = Math.round(val * 1.45);
    if (relic('nightshift') && night()) val = Math.round(val * 1.5);
    // Attachment: Mortimer's Tip Jar (left mount) catches coins near the left half of paddle!
    if (hasAtt('att_jar') && G.jar && !G.jar.broken && Math.abs(c.x - (paddle.x - paddle.w / 2 + 12)) < 38 && G.clearT < 0) {
      G.jar.coins += val; sfx.clinkJar(G.jar.coins);
      say(paddle.x - paddle.w / 2 + 12, PADDLE_Y - 22, `🏺 ${G.jar.coins}`, '#ffe680', 0.65);
      burst(c.x, c.y, '#ffe680', 3, 90);
      return;
    }
    run.coins += val; G.levelCoins += val; run.stats.coins += val;
    botCoin();
    // Attachment: Coin Furnace (core)
    if (hasAtt('att_furnace') && !G.furnaceHot && ++G.furnace >= 8) {
      G.furnace = 0; G.furnaceHot = true; sfx.pu();
      say(paddle.x, PADDLE_Y - 34, '🏭 FURNACE CHARGED!', '#ffb02e', 0.9);
    }
    // Tech: Static Pull (magnetized coins zap nearby bricks)
    if (techLv('t_magzap') && G.clearT < 0 && anyTarget() && ++G.magZapN % (techLv('t_magzap') >= 2 ? 3 : 5) === 0) {
      const tgt = nearestTarget(c.x, c.y);
      if (tgt) { const [tx, ty] = centerOf(tgt); G.bolts.push({ pts: [[c.x, c.y], [tx, ty]], t: 0.18, T: 0.18, c: '#7cf2a8' }); hitTarget(tgt, ballDmg()); sfx.zap(); }
    }
    // Tech Capstone: MIDAS CANNON!
    if (techLv('t_midas') && G.clearT < 0 && anyTarget() && ++G.midasN % 6 === 0) {
      const x = clamp(c.x, 12, W - 12);
      G.shots.push({ x, y: PADDLE_Y - 8, vx: 0, vy: -760, dmg: ballDmg() * 2, k: 'orbit', pierce: 3 });
      sfx.shot(); ring(x, PADDLE_Y - 6, 26, '#ffd84a', 0.25);
    }
    if (relic('overload') && ++G.coinCount % (relicUp('overload') ? 18 : 25) === 0) for (let i = 0; i < 3; i++) after(i * 0.15, stormStrike);
    // quick pickups climb the scale
    G.coinChain = G.coinChainT > 0 ? G.coinChain + 1 : 0; G.coinChainT = 0.6;
    sfx.coin(G.coinChain); hud.coinPop = 1;
    // coins grabbed in quick succession add up in one growing number
    const sum = G.coinText;
    if (sum && sum.t > sum.T - 0.45) {
      sum.n += val; sum.s = '+' + sum.n; sum.t = sum.T; sum.x += (c.x - sum.x) * 0.3; sum.y = c.y - 14; sum.sz = 13 + Math.min(11, Math.sqrt(sum.n));
    } else {
      say(c.x, c.y - 14, '+' + val, '#ffd84a', 0.7);
      G.coinText = G.texts[G.texts.length - 1]; G.coinText.n = val;
    }
    burst(c.x, c.y, '#ffd84a', 3, 90);
    if (relic('coinshot') && G.clearT < 0 && Math.random() < (relicUp('coinshot') ? 0.45 : 0.3)) {
      const pay = relic('payday'), x = clamp(c.x, 8, W - 8);
      G.shots.push({ x, y: PADDLE_Y - 6, vx: 0, vy: pay ? -520 : -700, dmg: gunDmg(1), k: 'orbit', homing: pay, target: pay ? paydayTarget(x) : null });
    }
  }
  function collectPU(p) {
    sfx.pu(); buzz(15); ach('pu', 'Caught a capsule. Yum');
    // Tech: Capsule Drone spawns temporary laser striker orbs!
    if (techLv('t_minibot') && G.clearT < 0) {
      for (let i = 0; i < techLv('t_minibot'); i++) G.orbs.push({ a: rand(0, TAU), t: 12, cd: 0.4, x: paddle.x, y: PADDLE_Y - 40 });
    }
    const k = p.k;
    if (capped('puluck') && !p.dose && ++G.puN % DOSE_EVERY === 0) {
      after(0.35, () => { say(paddle.x, PADDLE_Y - 60, 'DOUBLE DOSE!', '#ffffff', 0.9, true); collectPU({ x: paddle.x, y: PADDLE_Y - 30, k: rollPU(), dose: true }); });
    }
    say(p.x, p.y - 14, PU_TEXT[k], PU[k].c, 1.1);
    ring(p.x, p.y, 44, PU[k].c, 0.35);
    if (k === 'wide') setFx('wide', puDur(15));
    else if (k === 'slow') setFx('slow', puDur(10));
    else if (k === 'fire') setFx('fire', puDur(7));
    else if (k === 'glue') setFx('glue', puDur(14));
    else if (k === 'mega') setFx('mega', puDur(10));
    else if (k === 'storm') setFx('storm', puDur(6));
    else if (k === 'x2') setFx('x2', puDur(12));
    else if (k === 'freeze') setFx('freeze', puDur(7));
    else if (k === 'life') { run.lives = Math.min(maxLives(), run.lives + 1); sfx.life(); }
    else if (k === 'net') G.net++;
    else if (k === 'cash') dropCoin(p.x, p.y - 20, 8);
    else if (k === 'ammo') { for (const g in GUNS) { G.clip[g] = clipSize(g); G.reload[g] = 0; } setFx('over', puDur(6)); sfx.overdrive(); }
    else if (k === 'gold') setFx('gold', puDur(8));
    else if (k === 'nuke') nuke();
    else if (k === 'blimp') spawnBlimp();
    else if (k === 'pip') setFx('pip', puDur(PIP_S));
    else if (k === 'jar') { setFx('jar', puDur(JAR_S)); G.pinT = 0; }
    else if (k === 'quake') { setFx('quake', puDur(QUAKE_S)); heckle('quake', 'Shake the shelves. I will count what falls.'); }
    else if (k === 'suds') { setFx('suds', puDur(SUDS_S)); heckle('suds', 'Clean money. For once.'); }
    else if (k === 'barn') { setFx('barn', puDur(BARN_S)); heckle('barn', 'The ball has sticky fingers now.'); }
    else if (k === 'potato') { const b = G.balls.reduce((a, o) => (!a || o.y > a.y ? o : a), null); if (b) b.potato = { n: 0, t: puDur(POTATO_S) }; }
    else if (k === 'multi') {
      if (G.balls.some((b) => b.stuck)) launch();
      const src = pact('only') && !G.safari ? [] : G.balls.slice();
      for (const b of src) {
        if (G.balls.length >= MAX_BALLS) break;
        for (const d of [-0.4, 0.4]) {
          const c = Math.cos(d), s = Math.sin(d);
          const nb = makeBall(b.x, b.y, b.vx * c - b.vy * s, b.vx * s + b.vy * c);
          nb.pierce = b.pierce; G.balls.push(nb);
        }
      }
    }
  }

  // ---------- bricks ----------
  const TYPE_COLOR = { jelly: '#ff9ad0', gobble: '#7ad06a', pillow: '#c9a0ff', steel: '#9fb0c8', gold: '#ffd23f', bomb: '#ff4d5e', stone: '#4a4f6a', key: '#e9b949', fuse: '#7a5234', domino: '#f2ecdc', tag: '#ff5c7a', hive: '#b36bff', volt: '#ffe94a', prism: '#ffffff', mystery: '#ff7ad9', tnt: '#ff8a3d', chest: '#c8874a', dice: '#f4f6ff', pinata: '#ff7ad9', runner: '#9cff57', turtle: '#3a8f3c' };
  // A lock and a listed brick are stone with their own look.
  const spriteType = (b) => (b.listed ? 'listed' : b.lock ? 'lock' : b.type);
  function brickColor(b) {
    if (b.listed) return '#efe6c8';
    if (b.lock) return '#6b6f8c';
    return TYPE_COLOR[b.type] || BRICK_COLORS[(b.maxhp - 1 + b.row) % BRICK_COLORS.length];
  }
  // A coin that lies on a brick hops, so that it can fall off the edge. A fat coin is too heavy to hop.
  function hop(c) {
    if (!c.on || c.fat) return;
    c.vy = -rand(0.7, 1.1) * COIN_HOP; c.vx = rand(-0.6, 0.6) * COIN_HOP; c.on = null;
  }
  const tossOk = (c) => (c.tossN || 0) < TOSS_MAX && G.level >= FROM.smash && !handsOn();
  function toss(c) {
    G.tapT = -9; c.tossN = (c.tossN || 0) + 1; c.val = Math.round(c.val * (techLv('t_fat') ? 3 : 2));
    c.y = PADDLE_Y - COIN_R - 2; c.vy = -TOSS_V; c.vx = rand(-50, 50); paddle.squish = 1;
    say(clamp(c.x, 60, W - 60), PADDLE_Y - 44, `TOSS! ×${(techLv('t_fat') ? 3 : 2) ** c.tossN}`, '#ffd84a', 0.9, true);
    sfx.ding(c.tossN + 2); ring(c.x, PADDLE_Y, 40, '#ffd84a', 0.3, 3);
    heckle('toss', 'Double or nothing, with gravity.');
  }
  // A hit on brick b makes the coins that lie on it hop.
  function shakeCoins(b) {
    for (const c of G.coins) if (c.on === b) hop(c);
  }
  // Rattle Smash: a smash makes the coins hop that lie in a cone above x.
  function rattle(x) {
    for (const c of G.coins) if (Math.abs(c.x - x) <= RATTLE_W + (PADDLE_Y - c.y) * RATTLE_K) hop(c);
  }
  // FAT_N coins on one brick merge into a fat coin. It is worth FAT_K times their sum, it cracks its brick every
  // FAT_CRACK_S seconds, and it falls fast when the brick is gone.
  function mergeCoins() {
    const fatNeed = Math.max(3, FAT_N - techLv('t_fat'));
    const piles = new Map();
    for (const c of G.coins) {
      if (!c.on || c.fat || c.dead) continue;
      if (!piles.has(c.on)) piles.set(c.on, []);
      piles.get(c.on).push(c);
    }
    for (const [k, pile] of piles) {
      if (pile.length < fatNeed || !hurtable(k)) continue;
      const part = pile.slice(0, fatNeed), x = clamp(part.reduce((a, c) => a + c.x, 0) / fatNeed, k.x + COIN_R, k.x + k.w - COIN_R);
      for (const c of part) c.dead = true;
      G.coins.push({ x, y: k.y - COIN_R, vx: 0, vy: 0, spin: 0, val: Math.round(part.reduce((a, c) => a + c.val, 0) * FAT_K), fat: true, on: k, sat: true, crackT: FAT_CRACK_S, spilt: part.some((c) => c.spilt) });
      sfx.jackpot(); ring(x, k.y, 30, '#ffd84a', 0.4); say(clamp(x, 60, W - 60), k.y - 22, 'FAT COIN!', '#ffd84a', 1.1, true);
      heckle('fatcoin', 'That coin ate four others. Respect.');
    }
  }
  // A pillow brick makes a rude sound: the coins that lie on the bricks near it hop away from it.
  function pfft(b) {
    if (G.time - (b.pfftT || -9) < PILLOW_GAP) return;
    b.pfftT = G.time; sfx.raspberry();
    const x = b.x + b.w / 2, y = b.y + b.h / 2;
    for (let i = 0; i < 6; i++) addPart({ k: 'spark', x, y, vx: rand(-90, 90), vy: rand(-70, 20), t: 0.6, T: 0.6, c: '#b9ff6b', s: rand(3, 6) });
    say(x, b.y - 8, 'PFFT', '#b9ff6b', 0.5);
    for (const c of G.coins) {
      const k = c.on;
      if (!k || c.fat || k.row >= 90 || b.row >= 90 || Math.abs(k.col - b.col) > PILLOW_CELLS || Math.abs(k.row - b.row) > PILLOW_CELLS) continue;
      hop(c); c.vx += (c.x < x ? -1 : 1) * PILLOW_PUSH;
    }
  }
  // A gobble brick gives back what it ate, and more.
  function burp(b, x, y) {
    const sum = Math.round(b.ate * GOBBLE_K), n = clamp(Math.ceil(sum / coinWorth()), 1, GOBBLE_COINS);
    for (let i = 0; i < n; i++) G.coins.push({ x: x + rand(-8, 8), y, vx: rand(-110, 110), vy: rand(-260, -120), spin: Math.random() * 6, val: Math.max(1, Math.round(sum / n)) });
    say(clamp(x, 60, W - 60), y - 22, 'BURP!', '#7ad06a', 1, true); sfx.raspberry(); heckle('gobble', 'It ate them. It gave them back with interest. Odd bank.');
  }
  function lumpyBroke(x, y) {
    run.lumpy = (run.lumpy || 0) + 1;
    if (run.level < LUMPY_PENSION || run.lumpyPaid) { say(clamp(x, 80, W - 80), y - 20, pick(['See you next level.', 'Same time tomorrow.', 'I felt that.']), '#ffffff', 1.4); return; }
    run.lumpyPaid = true;
    dropCoin(x, y, run.lumpy * LUMPY_PAY, true); sfx.jackpot(); flashScreen('#ffd23f', 0.2);
    say(W / 2, clamp(y - 30, HUD_H + 60, 400), "LUMPY'S PENSION!", '#ffd23f', 1.8, true);
    heckle('lumpyPension', 'Lumpy retires. He broke for you all run. Tip him.');
  }
  // The eaten coins of a gobble brick, and the face and the plasters of Old Lumpy.
  function drawOdd() {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const b of G.bricks) {
      if (!b.alive || (G.time - b.delay) / INTRO < 1) continue;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      if (b.type === 'gobble' && b.ate) {
        ctx.font = 'bold 9px system-ui, sans-serif'; ctx.fillStyle = '#ffe680'; ctx.fillText(short(b.ate), cx, b.y - 5);
      }
      if (!b.lumpy) continue;
      const n = run.lumpy || 0;
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx - 7, cy - 2, 3.2, 0, TAU); ctx.arc(cx + 7, cy - 2, 3.2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(cx - 7, cy - 1, 1.5, 0, TAU); ctx.arc(cx + 7, cy - 1, 1.5, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#1b1f33'; ctx.lineWidth = 1.4; ctx.beginPath();
      ctx.moveTo(cx - 11, cy - 7); ctx.lineTo(cx - 4, cy - 5); ctx.moveTo(cx + 11, cy - 7); ctx.lineTo(cx + 4, cy - 5);
      ctx.moveTo(cx - 4, cy + 6); ctx.quadraticCurveTo(cx, cy + 3, cx + 4, cy + 6); ctx.stroke();
      for (let i = 0; i < Math.min(n, 5); i++) {
        const px = b.x + 4 + ((i * 17) % (b.w - 12)), py = b.y + (i % 2 ? b.h - 7 : 2);
        ctx.fillStyle = '#f2d2a8'; rr(px, py, 9, 4.5, 1.5); ctx.fill();
        ctx.fillStyle = '#c99a6a'; ctx.fillRect(px + 3.5, py + 1, 2, 2.5);
      }
      if (n >= 6) { ctx.fillStyle = 'rgba(244,246,255,0.9)'; ctx.fillRect(b.x + b.w - 11, b.y, 6, b.h); }
      if (run.level >= LUMPY_PENSION && !run.lumpyPaid) {
        ctx.fillStyle = '#ff7ad9'; ctx.beginPath(); ctx.moveTo(cx - 7, b.y + 1); ctx.lineTo(cx, b.y - 13); ctx.lineTo(cx + 7, b.y + 1); ctx.fill();
        ctx.fillStyle = '#ffe066'; ctx.beginPath(); ctx.arc(cx, b.y - 13, 2.5, 0, TAU); ctx.fill();
      }
    }
  }
  // Chain Crit: the hit on brick b also goes to the nearest brick.
  function critJump(b, dmg) {
    const [x, y] = centerOf(b);
    let best = null, bd = CRIT_JUMP;
    for (const o of G.bricks) {
      if (o === b || !hurtable(o) || o.mimic) continue;
      const [ox, oy] = centerOf(o), d = Math.hypot(ox - x, oy - y);
      if (d < bd) { bd = d; best = o; }
    }
    if (!best) return;
    G.bolts.push({ pts: [[x, y], centerOf(best)], t: 0.2, T: 0.2, c: '#fff27a' });
    hitBrick(best, dmg, false);
  }
  function hitBrick(b, dmg, fromBall) {
    if (!b.alive) return false;
    shakeCoins(b);
    if (b.type === 'stone') { b.flash = 0.12; sfx.stone(); if (b.listed && fromBall) listedHit(b); return false; }
    if (b.type === 'turtle' && !fromBall) { b.flash = 0.06; return false; }
    b.byBall = fromBall;
    if (b.mimic) { runAway(b); return false; }
    // sometimes the last brick tries to buy its life
    if (fromBall && G.bribe && !G.boss && b.type !== 'pinata' && b.type !== 'runner' && destructibleLeft() === 1) {
      G.bribe = false; b.flash = 0.2; b.punch = 1.5; sfx.taunt();
      say(clamp(b.x + b.w / 2, 110, W - 110), b.y - 12, 'WAIT! Take this. Just go!', '#ffffff', 1.8);
      dropCoin(b.x + b.w / 2, b.y + b.h, 8, true);
      after(1.3, () => { if (b.alive) say(clamp(b.x + b.w / 2, 90, W - 90), b.y - 12, '...worth a try', '#c9d0ff', 1.4); });
      return false;
    }
    // only a ball can hurt a pinata or catch a runner
    if (b.type === 'pinata' || b.type === 'runner') {
      if (!fromBall) { b.flash = 0.06; return false; }
      if (b.type === 'runner') { catchRunner(b); return true; }
      b.hp--; b.flash = 0.12; b.punch = 1.6; sfx.whack(); burst(b.x + b.w / 2, b.y + b.h / 2, pick(RAINBOW), 8, 180);
      if (b.hp <= 0) { destroyBrick(b); return true; }
      return false;
    }
    if (G.fx.panic > 0 && Math.random() < 0.12) { say(b.x + b.w / 2, b.y - 4, pick(PANIC_CRIES), '#ffffff', 0.7); sfx.eek(); }
    if (fromBall && Math.random() < lv('crit') * 0.08) {
      dmg *= 3; say(b.x + b.w / 2, b.y, 'CRIT', '#fff27a', 0.6);
      if (capped('crit')) critJump(b, dmg);
    }
    b.hp -= dmg; b.flash = 0.12; b.punch = 1;
    if (special('cheese') && b.type === 'normal' && b.hp > 0) {
      // CHEESE DAY: the brick shrinks around its middle, so gaps open in the wall; a bite can drop a crumb
      const mid = b.x + b.w / 2;
      b.w = BW * (0.35 + 0.65 * b.hp / b.maxhp); b.x = mid - b.w / 2;
      if (fromBall && Math.random() < 0.3) dropCoin(mid, b.y + b.h, 1, true);
    }
    if (b.type === 'pillow') pfft(b);
    if (b.lumpy && fromBall && relic('helmet')) dropCoin(b.x + b.w / 2, b.y + b.h, 1, true);
    if (b.lumpy && !G.lumpySaid) { G.lumpySaid = true; say(clamp(b.x + b.w / 2, 80, W - 80), b.y - 12, pick(LUMPY_OW), '#ffffff', 1.4); sfx.eek(); }
    if (b.type === 'chest' && b.loot > 0 && !pact('salary')) { b.loot--; dropCoin(b.x + b.w / 2, b.y + b.h, 1); }
    if (fromBall && G.fx.gold > 0 && Math.random() < 0.35) dropCoin(b.x + b.w / 2, b.y + b.h, 1);
    if (fromBall && lv('splash') && Math.random() < 0.15 * lv('splash')) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      burst(cx, cy, '#e8f0ff', 6, 140);
      for (const o of G.bricks) if (o !== b && b.row < 90 && o.row < 90 && hurtable(o) && !o.mimic && Math.abs(o.col - b.col) <= 1 && Math.abs(o.row - b.row) <= 1) hitBrick(o, 1, false);
    }
    if (b.hp <= 0) { destroyBrick(b); return true; }
    sfx.brick(G.combo);
    return false;
  }
  // ---------- the bricks of the back room ----------
  // KEY and LOCK: a lock is stone until the last key of the map breaks. Then every lock pays one coin and is a
  // plain brick with the health in b.lock.
  function keyBroke(cx, cy) {
    if (G.bricks.some((k) => k.alive && k.key)) say(clamp(cx, 70, W - 70), cy - 10, 'One more key!', '#ffd23f', 0.9);
  }
  // Runs every frame, so that the locks open however the last key went (a key can also run away as a mimic).
  function openLocks() {
    if (G.locked == null) G.locked = G.bricks.some((k) => k.lock);
    if (!G.locked || G.bricks.some((k) => k.alive && k.key)) return;
    G.locked = false;
    let n = 0, cy = 0;
    for (const k of G.bricks) {
      if (!k.alive || !k.lock) continue;
      k.type = 'normal'; k.hp = k.maxhp = k.lock; k.lock = 0; k.punch = 1.5; k.flash = 0.2; n++; cy = k.y;
      dropCoin(k.x + k.w / 2, k.y + k.h, 1, true);
    }
    if (n) { say(W / 2, clamp(cy + 40, 160, 420), 'UNLOCKED!', '#ffd23f', 1.2, true); sfx.jackpot(); }
  }
  // FUSE: a broken fuse lights the fuses, bombs and TNT next to it. All of them have 1 health.
  const FUSE_S = 0.1;
  function burnFuse(b) {
    after(FUSE_S, () => {
      for (const o of G.bricks) {
        if (!o.alive || o.row >= 90 || b.row >= 90 || Math.abs(o.col - b.col) + Math.abs(o.row - b.row) !== 1) continue;
        if (o.type !== 'fuse' && o.type !== 'bomb' && o.type !== 'tnt') continue;
        burst(o.x + o.w / 2, o.y + o.h / 2, '#ffb02e', 4, 120); o.byBall = false; destroyBrick(o);
      }
    });
  }
  // DOMINO: a broken domino falls away from the nearest ball, onto the next brick of its row, with all its weight
  // (its full health as damage). A domino that it knocks over falls the same way.
  const DOMINO_S = 0.12;
  function tipDomino(b) {
    let dir = b.fall;
    if (!dir) {
      let near = null;
      for (const o of G.balls) if (!near || Math.abs(o.x - b.x) < Math.abs(near.x - b.x)) near = o;
      dir = near ? (near.x > b.x + b.w / 2 ? -1 : 1) : Math.random() < 0.5 ? -1 : 1;
    }
    after(DOMINO_S, () => {
      const o = G.bricks.find((k) => k.alive && k.row < 90 && k.row === b.row && k.col === b.col + dir);
      if (!o) return;
      if (o.type === 'domino') o.fall = dir;
      burst(o.x + o.w / 2 - dir * o.w / 2, o.y + o.h / 2, '#f2ecdc', 4, 120); sfx.stone();
      hitBrick(o, b.maxhp, false);
    });
  }
  // CLEARANCE TAG: pays TAG_PAY coins at the start of the level and one coin less every TAG_S seconds, down to 1.
  const TAG_PAY = 9, TAG_S = 3;
  const tagPrice = () => Math.max(1, TAG_PAY - Math.floor(G.clock / TAG_S));
  // LISTED BUILDING: from LISTED_FROM, some levels have one listed brick. It is stone: nothing but a ball touches it
  // and it does not count for the clear. Untouched at the clear, it pays a grant of LISTED_GRANT coins. Every ball
  // hit costs a fine, and the third hit knocks it down.
  const LISTED_FROM = 52, LISTED_CHANCE = 0.25, LISTED_FINE = 2, LISTED_GRANT = 8, LISTED_HITS = 3;
  function listedHit(b) {
    const cx = b.x + b.w / 2, fine = Math.min(run.coins, Math.round(LISTED_FINE * levelVal()));
    b.hits++; run.coins -= fine;
    say(clamp(cx, 100, W - 100), b.y - 12, b.hits < LISTED_HITS ? `Listed! Fine: ${fine} 🪙` : 'Demolished. No grant', '#9fd0ff', 1.3);
    if (b.hits >= LISTED_HITS) { b.alive = false; shards(b); burst(cx, b.y + b.h / 2, '#efe6c8', 8); }
  }
  function listedGrant() {
    const b = G.bricks.find((k) => k.alive && k.listed);
    if (!b || b.hits) return;
    dropCoin(b.x + b.w / 2, b.y + b.h, LISTED_GRANT, true);
    say(clamp(b.x + b.w / 2, 110, W - 110), b.y - 12, 'Preservation grant!', '#9fd0ff', 1.6, true);
  }
  function destroyBrick(b) {
    if (!b.alive) return;
    b.alive = false;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    if (b.nemesis) nemesisDown(b, cx, cy);
    shards(b); burst(cx, cy, brickColor(b), 5);
    run.score += 10 * b.maxhp * (feverOn() ? 2 : 1);
    G.combo += relic('sheep') && feverOn() ? 2 : 1; G.comboPop = 1; A.streak(G.combo); G.dry = 0;
    if (relic('sheep') && feverOn() && Math.random() < 0.15) say(cx, cy - 10, 'baa', '#ffffff', 0.6);
    if (relic('feelings')) {
      const far = relic('therapy') ? 2 : 1;
      for (const o of G.bricks) if (o.alive && o !== b && Math.abs(o.col - b.col) + Math.abs(o.row - b.row) <= far && b.row < 90 && o.row < 90) o.sadT = G.time + 3 * far;
    }
    ach('brick', 'Touched a brick');
    if (G.combo === 30) heckle('streak'); G.comboBest = Math.max(G.comboBest, G.combo);
    run.stats.bricks++; run.stats.streak = Math.max(run.stats.streak, G.combo);
    sfx.pop(G.combo);
    addFever(special('party') || special('cuckoo') ? 0.08 : 0.04);
    if (special('slide')) landslide(b);
    if (special('cuckoo')) cuckoo(cx, cy);
    if (G.combo === COMET_AT && capped('momentum')) { say(clamp(cx, 60, W - 60), cy - 24, 'COMET!', '#ff8a3d', 1, true); sfx.fever(); }
    if (b.iou) payIou(cx, cy);
    if (b.type === 'gobble' && b.ate) burp(b, cx, cy);
    if (b.lumpy) lumpyBroke(cx, cy);
    if (G.noLoot) return;
    if (capped('luck') && !(G.boss && G.boss.dead) && ++G.luckN % LUCK_EVERY === 0) {
      G.coins.push({ x: cx, y: cy, vx: 0, vy: -160, spin: 0, val: Math.round(coinWorth() * LUCK_FAT), fat: true, crackT: FAT_CRACK_S });
      say(clamp(cx, 70, W - 70), cy - 24, 'LUCKY BRICK!', '#7cf2a8', 1, true); sfx.jackpot();
    }
    if (b.bingo) bingoBrick(b, cx, cy);
    if (G.auction && G.auction.k === b) auctionSold(cx, cy);
    if (b.conga) congaPaid(cx, cy);
    if (G.fx.panic > 0) dropCoin(cx, cy, 1, true);
    if (special('bill')) {
      G.bill += Math.max(1, Math.round(coinVal() * 0.6));
      if (Math.random() < 0.1) say(clamp(cx, 90, W - 90), cy - 12, pick(['That was an antique!', 'You pay for that!', 'My stock!', 'It goes on the bill!']), '#ff9aa8', 0.9);
    }
    if (b.wanted) {
      const won = b.byBall && G.clock < WANTED_S;
      if (won) { G.wantedWon = true; sfx.jackpot(); flashScreen('#ffd23f', 0.25); }
      say(clamp(cx, 90, W - 90), cy + 26, won ? 'BOUNTY CLAIMED! A relic waits' : 'The bandit got away', won ? '#ffd23f' : '#ff9aa8', 1.8, won);
    }
    // Nine-to-Five: bricks drop no coins. Blimp Magnet: plain bricks drop coins half as often.
    const paid = !pact('salary');
    if (b.type === 'gold') {
      if (paid) dropCoin(cx, cy, 5 + Math.floor(Math.random() * 5));
      if (relic('bombardier')) explode(cx, cy, 44, Math.round(2 * power()), '#ffd23f', true);
      if (relic('motherlode')) motherLode(b);
    }
    else if (b.type === 'chest') { if (paid) dropCoin(cx, cy, 6); }
    else if (paid && Math.random() < coinChance(lv('luck')) * (pact('blimps') ? 0.5 : 1)) dropCoin(cx, cy, 1);
    if (G.combo % STREAK_STEP === 0) streakPayout(cx, cy);
    if (b.type === 'mystery' || (G.level >= FROM.capsules && Math.random() < (0.075 + 0.02 * lv('puluck')) * (special('capsules') ? 3 : 1))) dropCapsule(cx, cy);
    if (b.type === 'bomb') explode(cx, cy, 30 + 14 * lv('demo'), Math.round((2 + lv('demo')) * power()), '#ff6b3d');
    else if (b.type === 'tnt') explode(cx, cy, 80 + 14 * lv('demo'), Math.round((4 + lv('demo')) * power()), '#ff8a3d');
    else if (b.type === 'volt') zapRow(b);
    else if (b.type === 'prism') splitBall(cx, cy);
    else if (b.type === 'dice') rollDice(cx, cy);
    else if (b.type === 'pinata') candyRain();
    else if (b.type === 'key') keyBroke(cx, cy);
    else if (b.type === 'fuse') burnFuse(b);
    else if (b.type === 'domino') tipDomino(b);
    else if (b.type === 'tag') { dropCoin(cx, cy, tagPrice()); say(cx, cy - 10, tagPrice() > 1 ? 'SOLD!' : 'Full price...', '#ff9aa8', 0.7); }
    cheer();
    relicBricks(b, cx, cy);
    // the last brick falls in slow motion
    if (!G.boss && G.clearT < 0 && destructibleLeft() === 0) {
      G.slowmo = 0.7; flashScreen('#ffffff', 0.3); ring(cx, cy, 160, '#ffffff', 0.6, 4);
      G.cam = { x: cx, y: cy, t: CAM_S, T: CAM_S }; sfx.roar();
      say(W / 2, clamp(cy + 60, 160, 420), pick(['SMASHED!', 'CLEAN!', 'BOOM!', 'TIDY!', 'LAST ONE!']), '#ffffff', 1.2, true);
    }
  }
  const CAM_S = 0.9; // the camera zooms on the last hit of a level
  // A broken pinata rains coins and capsules across the field.
  function candyRain() {
    say(W / 2, H * 0.4, 'CANDY RAIN!', '#ff7ad9', 1.6, true); sfx.jackpot(); flashScreen('#ff7ad9', 0.25);
    for (let i = 0; i < 14; i++) after(i * 0.12, () => dropCoin(rand(20, W - 20), HUD_H + 10, 1, true));
    for (let i = 0; i < 3; i++) after(0.3 + i * 0.5, () => G.pus.push({ x: rand(40, W - 40), y: HUD_H + 10, vy: 110, k: rollPU() }));
  }
  // A mimic brick: on its first hit it grows legs, leaves the wall and runs below the bricks. A ball can catch it.
  // A runner does not count for the level clear.
  function runAway(b) {
    const lane = clamp(brickBottom() + 18, TOP + 60, PADDLE_Y - 260);
    b.mimic = false; b.slide = 0; b.wheel = null; b.type = 'runner'; b.hp = b.maxhp = 1; b.row = 99; b.col = -9;
    b.baseY = lane; b.y = lane; b.vx = (Math.random() < 0.5 ? -1 : 1) * 130; b.hop = 0; b.flash = 0.2;
    say(b.x + b.w / 2, lane - 14, 'NYEH! Catch me!', '#9cff57', 1.4); sfx.taunt();
  }
  function catchRunner(b) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    b.alive = false; shards(b); burst(cx, cy, '#9cff57', 18, 240); ring(cx, cy, 60, '#9cff57');
    sticker('runner');
    say(cx, cy - 18, 'GOTCHA!', '#9cff57', 1.2, true); sfx.jackpot(); shake(5);
    dropCoin(cx, cy, 12, true); G.pus.push({ x: cx, y: cy, vy: 110, k: rollPU() });
  }
  function updateRunners(dt) {
    for (const b of G.bricks) {
      if (!b.alive || b.type !== 'runner') continue;
      b.hop += dt; b.x += b.vx * dt; b.y = b.baseY - Math.abs(Math.sin(b.hop * 9)) * 8;
      if (b.x < 4) { b.x = 4; b.vx = Math.abs(b.vx); } else if (b.x > W - b.w - 4) { b.x = W - b.w - 4; b.vx = -Math.abs(b.vx); }
    }
  }
  // Googly Panic: a rare event. For some seconds every brick has eyes, cries, and drops a coin when it breaks.
  const PANIC_CRIES = ['EEK!', 'NOT ME!', 'OUCH!', 'MOMMY!', 'HELP!', 'WHY?!'];
  function startPanic() {
    setFx('panic', 10);
    say(W / 2, H * 0.42, 'THE BRICKS CAN SEE YOU!', '#ffffff', 2, true); sfx.taunt(); flashScreen('#ffffff', 0.2);
    say(W / 2, H * 0.42 + 30, 'Every brick drops a coin', '#ffd84a', 2);
  }
  // Mid-level events. A level has one with the chance EVENT_CHANCE, at a random moment. from = the first level.
  const EVENTS = [
    { id: 'panic', from: PANIC_FROM, start: startPanic },
    { id: 'coffee', from: 11, start: startCoffee },
    { id: 'film', from: 12, start: startFilm },
    { id: 'bingo', from: 13, start: startBingo },
    { id: 'auction', from: 11, start: startAuction },
    { id: 'stampede', from: 14, start: startStampede },
    { id: 'moon', from: 16, start: startMoon },
    { id: 'conga', from: 15, start: startConga },
  ];
  // Going Once: one brick gets a price that rises each second. The player who breaks it in AUCTION_S seconds gets the price.
  function startAuction() {
    const all = G.bricks.filter((k) => hurtable(k) && !k.mimic);
    if (!all.length) return;
    G.auction = { k: pick(all), t: 0 };
    say(W / 2, H * 0.42, 'GOING ONCE...', '#ffffff', 2, true); say(W / 2, H * 0.42 + 30, 'Break the brick with the price tag', '#ffd84a', 2);
    sfx.warn(); heckle('auction', 'One brick. Rising price. Do I hear a ball?');
  }
  const auctionBid = () => Math.min(AUCTION_MAX, AUCTION_BID + Math.floor(G.auction.t) * AUCTION_STEP);
  function auctionSold(x, y) {
    const n = auctionBid();
    G.auction = null; dropCoin(x, y, n, true); sfx.jackpot(); say(x, y - 16, 'SOLD! +' + n, '#ffffff', 1.2, true);
    G.heckled.auctionWin = false; heckle('auctionWin', 'Sold. To the one with the ball.');
  }
  // Penny Stampede: for STAMPEDE_S seconds the coins that lie on bricks run along their row and fall off its end.
  // A coin that the player catches in that time counts double. With too few coins on bricks, Googly Panic comes.
  function startStampede() {
    if (G.coins.filter((c) => c.on).length < STAMPEDE_MIN) { startPanic(); return; }
    setFx('stampede', STAMPEDE_S);
    say(W / 2, H * 0.42, 'PENNY STAMPEDE!', '#ffffff', 2, true); say(W / 2, H * 0.42 + 30, 'Coins that you catch count double', '#ffd84a', 2);
    sfx.eek(); heckle('stampede', 'The coins grew legs. I am not insured for legs.');
  }
  // Channel Flip: for FILM_S seconds the game is a silent film with title cards, and coins count double.
  function startFilm() {
    setFx('film', FILM_S); G.card = null;
    say(W / 2, H * 0.42, 'CHANNEL FLIP!', '#ffffff', 2, true); say(W / 2, H * 0.42 + 30, 'Coins count double', '#ffd84a', 2);
    sfx.teleport(); flashScreen('#ffffff', 0.3);
  }
  // Coffee Break: for COFFEE_S seconds a ball hit deals double damage.
  function startMoon() {
    setFx('moon', MOON_S);
    say(W / 2, H * 0.42, 'LOW-GRAVITY LUNCH!', '#ffffff', 2, true); say(W / 2, H * 0.42 + 30, 'Coins and capsules float down', '#bfe9ff', 2);
    sfx.riser(); heckle('moon', 'Lunch on the moon. The coins are in no hurry.');
  }
  function startCoffee() {
    setFx('coffee', COFFEE_S);
    say(W / 2, H * 0.42, 'COFFEE BREAK!', '#ffffff', 2, true); say(W / 2, H * 0.42 + 30, 'The bricks relax. Balls hit them twice as hard', '#ffd84a', 2);
    sfx.taunt(); heckle('coffee', 'Union rules. Eight seconds.');
  }
  // Brick Bingo: three bricks get a number. Break all three in BINGO_S seconds for a jackpot.
  function startBingo() {
    const all = G.bricks.filter(hurtable);
    if (all.length < 6) return;
    for (let i = 0; i < 3; i++) { const k = all.splice(Math.floor(Math.random() * all.length), 1)[0]; k.bingo = 1 + Math.floor(Math.random() * 75); }
    G.bingo = { t: BINGO_S, left: 3 };
    say(W / 2, H * 0.42, 'BRICK BINGO!', '#ffffff', 2, true); say(W / 2, H * 0.42 + 30, 'Break the three numbered bricks', '#ffd84a', 2);
    sfx.warn(); heckle('bingo', 'Eyes down. Three numbers. No cheating.');
  }
  function bingoBrick(b, x, y) {
    b.bingo = 0;
    if (!G.bingo) return;
    sfx.ding(3 - G.bingo.left); say(x, y - 14, --G.bingo.left ? G.bingo.left + ' to go' : 'BINGO!', '#ffffff', 1, !G.bingo.left);
    if (G.bingo.left) return;
    G.bingo = null; dropCoin(x, y, BINGO_PAY, true); sfx.jackpot(); flashScreen('#ffd84a', 0.25); shake(8);
    G.heckled.bingoWin = false; heckle('bingoWin', 'Full card. I pay. I do not smile.');
  }
  function updateEvents(dt) {
    updateConga(dt);
    if (G.fx.film > 0 && (!G.card || (G.card.t -= dt) <= 0)) G.card = { s: snailSay('film') || 'The ball. It approaches.', t: 2.4 };
    const A1 = G.auction;
    if (A1 && G.clearT < 0 && ((A1.t += dt) >= AUCTION_S || !A1.k.alive)) {
      G.auction = null;
      say(W / 2, H * 0.42, 'SOLD to a pigeon', '#c9d0ff', 1.4); heckle('auctionLose', 'Sold to a pigeon. He paid in crumbs.');
    }
    const bell = special('happy') && G.started && G.clearT < 0 && G.time % HAPPY_EVERY < HAPPY_S && G.time > HAPPY_S;
    if (bell && !G.happy) {
      sfx.ding(4); flashScreen('#ffd84a', 0.15); say(W / 2, H * 0.42, 'HAPPY HOUR! Coins ×3', '#ffd84a', 1.6, true);
      heckle('happy', 'Happy hour. Three seconds. I am already sad.');
    }
    G.happy = bell;
    if (!G.bingo || G.clearT >= 0 || (G.bingo.t -= dt) > 0) return;
    G.bingo = null;
    for (const k of G.bricks) k.bingo = 0;
    say(W / 2, H * 0.42, 'No bingo', '#c9d0ff', 1.4); heckle('bingoLose', 'So close. Bingo is a cruel sport.');
  }
  // The numbers of Brick Bingo and the cups of the Coffee Break, on top of the bricks.
  function drawEvents(t) {
    drawConga(t);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const k of G.bricks) {
      if (!k.alive || !k.iou) continue;
      ctx.save(); ctx.translate(k.x + k.w / 2, k.y + k.h / 2); ctx.rotate(-0.12);
      ctx.fillStyle = '#fff6d8'; ctx.fillRect(-15, -8, 30, 16);
      ctx.fillStyle = '#3a2f55'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.fillText('IOU', 0, 0.5);
      ctx.restore();
    }
    if (G.auction) {
      const k = G.auction.k, x = clamp(k.x + k.w / 2, 30, W - 30), y = k.y - 12 + Math.sin(t * 5) * 1.5;
      ctx.fillStyle = '#ffffff'; rr(x - 24, y - 10, 48, 20, 5); ctx.fill();
      ctx.strokeStyle = '#ffb02e'; ctx.lineWidth = 2; rr(x - 24, y - 10, 48, 20, 5); ctx.stroke();
      ctx.fillStyle = '#1b1f33'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillText('🪙 ' + auctionBid(), x, y + 0.5);
      ctx.fillStyle = '#ffb02e'; ctx.fillRect(x - 22, y + 12, 44 * (1 - G.auction.t / AUCTION_S), 3);
    }
    if (G.fx.coffee > 0) {
      ctx.font = '13px system-ui, sans-serif';
      G.bricks.forEach((k, i) => { if (k.alive && i % 3 === 0) ctx.fillText('☕', k.x + k.w / 2, k.y - 3 + Math.sin(t * 3 + i) * 2); });
    }
    if (!G.bingo) return;
    for (const k of G.bricks) {
      if (!k.alive || !k.bingo) continue;
      const x = k.x + k.w / 2, y = k.y + k.h / 2;
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, 11 + Math.sin(t * 6) * 1.5, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ff2a4d'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#1b1f33'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillText(k.bingo, x, y + 0.5);
    }
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('BINGO  ' + Math.ceil(G.bingo.t) + ' s', W / 2, HUD_H + 14);
  }
  // ---------- Brick Conga ----------
  // A mid-level event: one row of plain bricks leaves the wall and dances in a line below the formation for CONGA_S
  // seconds, with a bob on each beat of the music. They stay bricks: the ball and the guns hit them where they are, and
  // one that breaks in the dance drops CONGA_PAY coins more. Then the others go back to their cells. Not with a boss and
  // not on levels where bricks move by themselves (wheel, conveyor rows, LANDSLIDE); there Googly Panic comes.
  // A dancer is out of the grid (row >= 90, as runners and wheel bricks are), so that critters, splash damage and
  // neighbour lookups leave it alone. CONGA_ROW is a multiple of the colour count, so that a dancer keeps its colour.
  const CONGA_S = 12, CONGA_MIN = 4, CONGA_PAY = 2, CONGA_GO = 1.2, CONGA_V = 70, CONGA_R = 26, CONGA_WAVE = 10, CONGA_BOB = 6, CONGA_HOP = 22;
  // CONGA_BPS = beats per second when the music is off
  const CONGA_BPS = 2, CONGA_ROW = BRICK_COLORS.length * Math.ceil(90 / BRICK_COLORS.length);
  // The dance floor is a loop: two straight lanes of CONGA_LEN px and two half circles of radius CONGA_R.
  const CONGA_LEN = W - 2 * (CONGA_R + BW / 2 + 10), CONGA_LOOP = 2 * CONGA_LEN + 2 * Math.PI * CONGA_R;
  function startConga() {
    const moving = G.boss || special('slide') || G.bricks.some((k) => k.alive && (k.slide || k.wheel != null));
    const plain = moving || G.conga ? [] : G.bricks.filter((k) => k.alive && k.type === 'normal' && !k.mimic && k.row < 90 && k.ty == null);
    const rows = [...new Set(plain.map((k) => k.row))].filter((r) => plain.filter((k) => k.row === r).length >= CONGA_MIN);
    if (!rows.length) { startPanic(); return; }
    const row = pick(rows), dancers = plain.filter((k) => k.row === row).sort((a, b) => b.col - a.col);
    const floor = G.bricks.reduce((y, k) => (k.alive && !dancers.includes(k) ? Math.max(y, k.y + k.h) : y), TOP);
    G.conga = { t: 0, bricks: dancers, y: clamp(floor + 40, TOP + 80, PADDLE_Y - 290) };
    for (const k of dancers) { k.conga = { x: k.x, y: k.y }; k.row += CONGA_ROW; shakeCoins(k); }
    const gone = new Set(dancers);
    for (const f of G.frogs) if (!f.gone && gone.has(f.on)) { letGo(f); seatFrog(f); }
    for (const p of G.peeks) if (!p.gone && gone.has(p.on)) hidePeek(p);
    say(W / 2, H * 0.42, 'BRICK CONGA!', '#ffffff', 2, true); say(W / 2, H * 0.42 + 30, 'A dancer that breaks pays extra coins', '#ffd84a', 2);
    sfx.taunt(); heckle('conga', 'Conga line! My bricks have rhythm. You have a paddle.');
  }
  // The centre of dancer i on the dance floor, with a wave and a bob on the beat (pulse 0..1).
  function congaSpot(C, i, pulse) {
    const gap = Math.min(BW + 8, CONGA_LOOP / C.bricks.length), x0 = (W - CONGA_LEN) / 2, half = Math.PI * CONGA_R;
    let s = (((CONGA_LEN / 2 + ((C.bricks.length - 1) / 2 - i) * gap + C.t * CONGA_V) % CONGA_LOOP) + CONGA_LOOP) % CONGA_LOOP, x, y;
    if (s < CONGA_LEN) { x = x0 + s; y = C.y; }
    else if ((s -= CONGA_LEN) < half) { x = x0 + CONGA_LEN + Math.sin(s / CONGA_R) * CONGA_R; y = C.y + CONGA_R - Math.cos(s / CONGA_R) * CONGA_R; }
    else if ((s -= half) < CONGA_LEN) { x = x0 + CONGA_LEN - s; y = C.y + 2 * CONGA_R; }
    else { s -= CONGA_LEN; x = x0 - Math.sin(s / CONGA_R) * CONGA_R; y = C.y + CONGA_R + Math.cos(s / CONGA_R) * CONGA_R; }
    return [x, y + Math.sin(x / 40 + C.t * 2) * CONGA_WAVE - pulse * CONGA_BOB];
  }
  // In the first and the last CONGA_GO seconds the dancers hop between their cells and the dance floor.
  function updateConga(dt) {
    const C = G.conga;
    if (!C) return;
    C.t += dt;
    const back = C.t >= CONGA_S, k = clamp((back ? C.t - CONGA_S : C.t) / CONGA_GO, 0, 1), e = k * k * (3 - 2 * k);
    const lift = k < 1 ? Math.sin(Math.PI * k) * CONGA_HOP : 0, f = (C.t * CONGA_BPS) % 1, pulse = A.beat() || (1 - f) * (1 - f);
    C.bricks.forEach((b, i) => {
      if (!b.alive) return;
      const home = b.conga;
      if (back) {
        if (home.ex == null) { home.ex = b.x; home.ey = b.y; }
        b.x = home.ex + (home.x - home.ex) * e; b.y = home.ey + (home.y - home.ey) * e - lift;
        return;
      }
      const [cx, cy] = congaSpot(C, i, pulse);
      b.x = home.x + (cx - b.w / 2 - home.x) * e; b.y = home.y + (cy - b.h / 2 - home.y) * e - lift;
    });
    if (C.t < CONGA_S + CONGA_GO) return;
    for (const b of C.bricks) {
      b.row -= CONGA_ROW; b.x = b.conga.x; b.y = b.conga.y; b.conga = null;
      if (!b.alive) continue;
      // a coin that came to rest in the cell of the brick now lies on the brick
      for (const c of G.coins) if (c.x > b.x - COIN_R && c.x < b.x + b.w + COIN_R && c.y > b.y - COIN_R && c.y < b.y + b.h + COIN_R) { c.y = b.y - COIN_R; c.vy = 0; c.on = b; }
    }
    G.conga = null;
  }
  function congaPaid(x, y) {
    dropCoin(x, y, CONGA_PAY);
    say(clamp(x, 60, W - 60), y - 16, 'CHA-CHA!', '#ffd84a', 0.8);
  }
  // Legs under the dancers, and a note over the first one in the line.
  function drawConga(t) {
    const C = G.conga;
    if (!C) return;
    ctx.strokeStyle = '#1b1f33'; ctx.lineWidth = 2.5; ctx.beginPath();
    C.bricks.forEach((b, i) => {
      if (!b.alive) return;
      const kick = Math.sin(C.t * 12 + i * 1.3) * 5, cx = b.x + b.w / 2, y = b.y + b.h - 1;
      ctx.moveTo(cx - 9, y); ctx.lineTo(cx - 9 + kick, y + 9); ctx.moveTo(cx + 9, y); ctx.lineTo(cx + 9 + kick, y + 9);
    });
    ctx.stroke();
    const lead = C.bricks.find((b) => b.alive);
    if (!lead || C.t >= CONGA_S) return;
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 16px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('♪', lead.x + lead.w / 2 + Math.sin(t * 4) * 4, lead.y - 12 - ((t * 20) % 8));
  }
  // Channel Flip: grey picture, sepia tint, scratches, and a title card.
  function drawFilm(t) {
    if (!G || G.fx.film <= 0 || mode !== 'play') return;
    ctx.globalCompositeOperation = 'saturation'; ctx.fillStyle = '#808080'; fillView();
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = '#e9cf9f'; fillView();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(0,0,0,${0.05 + 0.05 * Math.sin(t * 37)})`; fillView();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    for (let i = 0; i < 3; i++) ctx.fillRect((Math.sin(t * (3 + i) + i * 9) * 0.5 + 0.5) * W, 0, 1, H);
    if (!G.card) return;
    ctx.fillStyle = 'rgba(8,8,8,0.88)'; rr(W / 2 - 170, H * 0.6, 340, 58, 4); ctx.fill();
    ctx.strokeStyle = '#e9dcc0'; ctx.lineWidth = 2; rr(W / 2 - 164, H * 0.6 + 6, 328, 46, 2); ctx.stroke();
    ctx.fillStyle = '#f3e9d2'; ctx.font = 'italic 17px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(G.card.s, W / 2, H * 0.6 + 29);
  }
  // Streaks pay out every STREAK_STEP bricks; each payout is bigger than the last.
  const STREAK_STEP = 5;
  function streakCoins(combo) {
    const tier = Math.floor(combo / STREAK_STEP); // 5 -> 1, 10 -> 2, 15 -> 3 ...
    return Math.round(Math.min(tier, 5) * (1 + 0.25 * lv('streak')));
  }
  function streakPayout(x, y) {
    const n = streakCoins(G.combo);
    if (n <= 0 || G.level < FROM.streak) return;
    dropCoin(x, y, n, true);
    G.streakCoins += Math.round(n * coinVal() * coinMult());
    say(clamp(x, 80, W - 80), y + 24, `${G.combo} STREAK! +${n} coins`, '#ffe680', 1.1);
    sfx.streak(G.combo / STREAK_STEP);
  }
  // small = an echo from the Chain Reaction relic: quieter, with no hit-stop; depth prevents infinite lag loops
  function explode(x, y, rad, dmg, color, small = false, depth = 0) {
    shake(small ? 3 : 8); sfx.boom(small);
    if (!small) { G.hitstop = Math.max(G.hitstop, 0.045); flashScreen(color, 0.12); buzz(20); }
    burst(x, y, color, small ? 8 : 18, 260);
    ring(x, y, rad, color);
    for (const o of G.bricks) {
      if (!o.alive) continue;
      const dx = clamp(x, o.x, o.x + o.w) - x, dy = clamp(y, o.y, o.y + o.h) - y;
      if (dx * dx + dy * dy > rad * rad) continue;
      const chain = relic('chain') && depth < 3 && o.type !== 'bomb' && o.type !== 'tnt' && o.type !== 'stone';
      if (hitBrick(o, dmg, false) && chain) {
        const echoDmg = Math.max(1, Math.round(dmg * (relicUp('chain') ? 0.75 : 0.5)));
        after(0.09, () => explode(o.x + o.w / 2, o.y + o.h / 2, 32, echoDmg, '#ffd23f', true, depth + 1));
      }
    }
    for (const f of G.foes) if (Math.hypot(f.x - x, f.y - y) <= rad + f.r) damageFoe(f, dmg);
    if (bossAt(x, y, rad)) damageBoss(dmg);
  }
  // A brick that guns, drones and lightning can damage.
  const hurtable = (k) => k.alive && k.type !== 'stone' && k.type !== 'pinata' && k.type !== 'runner' && k.type !== 'turtle';
  // A turtle brick: only a ball hurts it. A ball on its belly bounces off and does no damage; a ball on its shell
  // deals SHELL_K times the damage.
  const SHELL_K = 3;
  function shellHit(b, k, dmg) {
    const kx = k.x + k.w / 2, ky = k.y + k.h / 2;
    const belly = k.w / 2 + b.r - Math.abs(b.x - kx) >= k.h / 2 + b.r - Math.abs(b.y - ky) && b.y > ky;
    ballVsRect(b, k.x, k.y, k.w, k.h);
    if (!belly) { hitBrick(k, ballHit(b, dmg, k) * SHELL_K, true); return; }
    k.flash = 0.06; sfx.stone(); burst(b.x, k.y + k.h, '#fff6c0', 4, 90); say(b.x, k.y + k.h + 10, 'tink', '#e8ffd0', 0.5);
    if (++G.bellies === 10) sticker('belly');
  }
  function destructibleLeft() { let n = 0; for (const b of G.bricks) if (b.alive && (b.lock || (b.type !== 'stone' && b.type !== 'runner'))) n++; return n; }

  // ---------- input ----------
  function toGame(e) { return { x: (e.clientX - offX) / scale, y: (e.clientY - offY) / scale }; }
  canvas.addEventListener('pointerdown', (e) => {
    audio();
    if (mode !== 'play' || e.button === 2) return;
    const p = toGame(e); paddle.tx = p.x;
    G.tapT = G.inputT = G.time; G.down = true; G.lullT = 0; G.touch = e.pointerType === 'touch';
    if (G.api && ROUNDS[G.safari].tap) ROUNDS[G.safari].tap(G.api, p.x, p.y);
    if (G.boy) boyThrow();
    launch();
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (mode !== 'play') return;
    paddle.tx = toGame(e).x; G.inputT = G.time; G.lullT = 0;
  });
  // Pip must know when the finger leaves the screen: he steers only while nobody holds the paddle
  function pointerGone() { if (G) G.down = false; }
  window.addEventListener('pointerup', pointerGone);
  window.addEventListener('pointercancel', pointerGone);
  pauseBtn.addEventListener('click', (e) => { e.stopPropagation(); audio(); if (mode === 'play') showPause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') showPause(); });
  // Right click or Escape pauses (Escape again resumes)
  // Pause straight from the right button press (works even where the browser never fires 'contextmenu'),
  // and also from 'contextmenu' itself (Mac ctrl+click, keyboard menu key). Pausing twice is harmless.
  function rightPause(e) {
    if (e.type === 'contextmenu' || e.button === 2) {
      e.preventDefault();
      if (mode === 'play') showPause();
    }
  }
  window.addEventListener('pointerdown', rightPause, true);
  window.addEventListener('mousedown', rightPause, true);
  window.addEventListener('contextmenu', rightPause, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (mode === 'play') showPause();
    else if (mode === 'pause') { mode = 'play'; hideOverlay(); playMusic(); }
  });

  // ---------- update ----------
  // LULLABY: when nobody touches the game for LULL_WAIT seconds (LULL_TOUCH after a finger left the screen; no
  // finger down, no pointer move, paddle at rest, a ball in flight),
  // game time eases down to LULL_K of its speed, and the level clock with it. Any touch wakes it at once. It is a
  // soft pause for a busy hand. Off in the daily run, in bonus rounds and while Pip can drive; the pause menu has
  // a switch (meta.lull).
  const LULL_WAIT = 4.5, LULL_TOUCH = 1.0, LULL_K = 0.3;
  function lullaby(dt) {
    const idle = meta.lull !== false && G.started && G.clearT < 0 && !G.down && !G.safari && !run.daily && !pipOn() && Math.abs(paddle.vx) < 4 && G.balls.some((b) => !b.stuck);
    G.lullT = idle ? G.lullT + dt : 0;
    const on = G.lullT > (G.touch ? LULL_TOUCH : LULL_WAIT);
    G.lull = clamp(G.lull + (on ? dt * 2 : -dt * 6), 0, 1);
    return 1 - (1 - LULL_K) * G.lull;
  }
  // The heirloom of the run: a small chip in the corner of the field, with its counter.
  function drawPact() {
    if (!G || G.safari || run.daily || run.kit === 'none') return;
    const p = myPact(), tag = p.tag ? String(p.tag()) : '';
    ctx.globalAlpha = 0.85; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = 'bold 13px system-ui, sans-serif';
    const w = 28 + (tag ? ctx.measureText(tag).width + 7 : 0);
    ctx.fillStyle = 'rgba(16,18,40,0.75)'; rr(4, H - 28, w, 24, 12); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillText(p.icon, 9, H - 15); if (tag) { ctx.fillStyle = '#ffe680'; ctx.fillText(tag, 30, H - 15); }
    ctx.globalAlpha = 1;
  }
  function drawLull() {
    if (mode !== 'play' || !G || G.lull < 0.05) return;
    const s = G.touch ? '🌙 Lullaby · touch to wake' : '🌙 Lullaby · move to wake', y = PADDLE_Y + 38;
    ctx.globalAlpha = G.lull; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 14px system-ui, sans-serif';
    const tw = ctx.measureText(s).width + 26;
    ctx.fillStyle = 'rgba(16,18,40,0.88)'; rr(W / 2 - tw / 2, y - 14, tw, 28, 14); ctx.fill();
    ctx.fillStyle = '#cfd6ff'; ctx.fillText(s, W / 2, y + 1); ctx.globalAlpha = 1;
  }
  function update(dt) {
    if (mode !== 'play') return;
    // screen effects run on real time, also during hit-stop and slow motion
    G.shake = Math.max(0, G.shake - dt * 30);
    if (G.cam) G.cam.t -= dt;
    if (G.toasts.length && (G.toasts[0].t -= dt) <= 0) G.toasts.shift();
    G.flash = Math.max(0, G.flash - dt * 2.5);
    G.comboPop = Math.max(0, G.comboPop - dt * 6);
    paddle.squish = Math.max(0, paddle.squish - dt * 8);
    const lull = lullaby(dt);
    if (G.hitstop > 0) { G.hitstop -= dt; return; }
    if (G.slowmo > 0) { G.slowmo -= dt; dt *= 0.3; }
    dt *= lull;

    G.time += dt;
    if (G.started && G.clearT < 0 && !(relic('stopwatch') && feverOn()) && !(relic('liein') && !G.balls.some((b) => !b.stuck && b.vy < 0))) G.clock += dt * (relic('bloodclock') ? 1.25 : 1);
    if (G.banner > 0 && (G.started || G.banner > 1.2)) G.banner -= dt;
    for (const k in G.fx) if (G.fx[k] > 0) G.fx[k] = Math.max(0, G.fx[k] - dt);
    if (G.coinChainT > 0) G.coinChainT -= dt;
    runTimers(dt);
    updateFever(dt);
    if ((G.fx.storm > 0 || (special('storm') && G.started)) && G.clearT < 0 && (G.stormT -= dt) <= 0) { G.stormT = G.fx.storm > 0 ? 0.28 : 2; stormStrike(); }
    if (G.blimpT > 0 && G.started && G.clearT < 0 && (G.blimpT -= dt) <= 0) {
      if (G.level >= CONVOY_FROM && Math.random() < 0.2) spawnConvoy(); else spawnBlimp();
      G.blimpT = G.safari ? rand(0.6, 1) : special('blimps') ? 6 : --G.blimpsLeft > 0 ? rand(8, 13) : -1;
    }

    // paddle (slime stun shrinks and slows it; chassis speed & kick!)
    if (G.stun > 0) G.stun -= dt;
    if (paddle.kick > 0) paddle.kick = Math.max(0, paddle.kick - dt * 6);
    const ch = myChassis();
    const targetW = basePaddleW() * relicW() * (G.fx.wide > 0 ? 1.5 : 1) * (G.stun > 0 ? 0.75 : 1);
    paddle.w += (targetW - paddle.w) * Math.min(1, dt * 8);
    autopilot(dt);
    shuffleStep(dt);
    const moveK = (G.stun > 0 ? 12 : odd('grease') ? 7 : pact('shell') ? 8 : 30) * ch.speed;
    paddle.x += (paddle.tx - paddle.x) * Math.min(1, dt * moveK);
    paddle.x = clamp(paddle.x, paddle.w / 2, W - paddle.w / 2);
    paddle.vx = dt > 1e-6 ? (paddle.x - (paddle.px == null ? paddle.x : paddle.px)) / dt : 0; paddle.px = paddle.x;
    if (G && relic('latepaddle')) { (G.padHist = G.padHist || []).push([G.time, paddle.x]); if (G.padHist.length > 60) G.padHist.shift(); }
    if (G.thumpT > 0) G.thumpT -= dt;
    const thumpReq = ch.id === 'mk2' ? THUMP_V * 0.72 : THUMP_V;
    const wall = paddle.x <= paddle.w / 2 + 0.5 ? -1 : paddle.x >= W - paddle.w / 2 - 0.5 ? 1 : 0;
    if (wall && wall * paddle.vx > thumpReq && G.thumpT <= 0 && G.started && G.clearT < 0 && (G.level >= THUMP_FROM || hasAtt('att_jar') || hasAtt('att_burn')) && !handsOn()) thump(wall);
    updateOverclocked(dt);

    updateBalls(dt);
    updatePins(dt);
    updateBoy(dt);
    updateGraves(dt);
    updateLoose(dt);
    updateFoes(dt);
    updateGuns(dt);
    updateDrones(dt);
    updateShots(dt);
    updateDrops(dt);
    updateParticles(dt);
    for (const b of G.bricks) { if (b.flash > 0) b.flash -= dt; if (b.punch > 0) b.punch = Math.max(0, b.punch - dt * 7); }
    updateRunners(dt);
    updateField(dt);
    updateBirds(dt);
    updateCritters(dt);
    updateDistrict(dt);
    updateHeckle(dt);
    if (G.api && G.clearT < 0) ROUNDS[G.safari].tick(G.api, dt);
    if (G.eventAt > 0 && G.clock >= G.eventAt && G.clearT < 0) { G.eventAt = -1; G.event.start(); }
    updateEvents(dt);
    if (special('insomnia') && Math.random() < dt * 4) snore();

    updateOvertime(dt);
    if (G.clearT < 0 && levelDone()) {
      G.clearT = 1.4; sfx.clear(); buzz([20, 30, 60]); A.rush(99);
      if (!G.safari) listedGrant();
      if (special('bill') && !G.timeUp) say(W / 2, H * 0.52, 'INSURANCE PAYS THE BILL!', '#7cf2a8', 1.4, true);
      for (const f of G.foes) damageFoe(f, 999);
      G.eshots = [];
    }
    if (G.clearT >= 0) { G.clearT -= dt; if (G.clearT <= 0) finishLevel(); }
  }

  function takeStuds(b) {
    if (G.clearT >= 0) return;
    b.studs = b.studs || [];
    for (const c of G.coins) {
      if (b.studs.length >= BARN_MAX) return;
      if (c.dead || c.fat || c.bub > 0 || Math.hypot(c.x - b.x, c.y - b.y) > b.r + COIN_R + BARN_REACH) continue;
      c.dead = true; b.studs.push(c.val); sfx.coin(b.studs.length);
    }
  }
  // The paddle takes the coins off ball b.
  function bankStuds(b, sweet) {
    const sum = b.studs.reduce((a, v) => a + v, 0) * (sweet ? 2 : 1);
    b.studs = [];
    collectCoin({ x: b.x, y: PADDLE_Y - 10, val: sum });
    if (sweet) say(b.x, PADDLE_Y - 78, 'CLEAN CATCH! ×2', '#9ad0c2', 0.9, true);
  }
  // Ball and Chain: each link follows the one before it, so the chain cuts the corners of the path of ball b.
  function updateTail(b) {
    const n = 2 * lv('tail'), dmg = Math.max(1, Math.round(ballDmg() * TAIL_K));
    if (!b.tail || b.tail.length !== n) b.tail = Array.from({ length: n }, () => ({ x: b.x, y: b.y }));
    let px = b.x, py = b.y;
    for (const q of b.tail) {
      const dx = q.x - px, dy = q.y - py, d = Math.hypot(dx, dy) || 1;
      if (d > TAIL_LINK) { q.x = px + (dx / d) * TAIL_LINK; q.y = py + (dy / d) * TAIL_LINK; }
      px = q.x; py = q.y;
      for (const k of G.bricks) {
        if (!hurtable(k) || q.x < k.x - TAIL_R || q.x > k.x + k.w + TAIL_R || q.y < k.y - TAIL_R || q.y > k.y + k.h + TAIL_R || G.time - (k.tailT || -9) < TAIL_CD) continue;
        k.tailT = G.time; hitBrick(k, dmg, false); burst(q.x, q.y, '#c9d0ff', 2, 80);
      }
      for (const f of G.foes) {
        if (f.dead || gunProof(f) || Math.hypot(f.x - q.x, f.y - q.y) > f.r + TAIL_R || G.time - (f.tailT || -9) < TAIL_CD) continue;
        f.tailT = G.time; damageFoe(f, dmg);
      }
    }
  }
  function updateBalls(dt) {
    const sp0 = ballSpeed(), chill = 1 - CHILL_K * lv('chill');
    const fire = G.fx.fire > 0;
    const dmg = ballDmg();
    for (const b of G.balls) {
      // Pip Jr. fears the floor: a ball that falls far from the paddle slows down
      const scared = relic('jr') && b.vy > 0 && b.y > PADDLE_Y - 170 && b.y < PADDLE_Y && !b.stuck && Math.abs(b.x - paddle.x) > paddle.w * 0.8;
      if (scared && !b.eep) { b.eep = true; say(clamp(b.x, 40, W - 40), b.y - 16, 'eep!', '#c9d0ff', 0.6); }
      const sp = sp0 * (b.vy > 0 && b.y > PADDLE_Y - CHILL_H && !b.stuck ? chill : 1) * (scared ? 0.7 : 1);
      b.r += (b.r0 * (mega() ? 1.7 : 1) * relicR(b) - b.r) * Math.min(1, dt * 10);
      if (b.frog || b.held) continue;
      if (b.baby > 0) { b.baby -= dt; if (b.baby <= 0) b.baby = null; }
      if (b.fireT > 0) b.fireT -= dt;
      if (b.slingshot > 0) b.slingshot -= dt;
      if (b.bumperBoost > 0) b.bumperBoost -= dt;
      if (b.duckT > 0) b.duckT -= dt;
      if (b.discoT > 0) b.discoT -= dt;
      if (G.fx.barn > 0 && !b.stuck) takeStuds(b);
      if (b.potato && (b.potato.t -= dt) <= 0) b.potato = null;
      if (b.stuck) {
        b.x = clamp(paddle.x + b.off, b.r, W - b.r); b.y = PADDLE_Y - b.r - 1;
        b.stuckT += dt;
        if (!b.serve && b.stuckT > 2.2) { b.stuckT = 0; launchOne(b); }
        continue;
      }
      // Falling Apple: the path bends down. Ctrl-Z: the ball keeps where it was, ten times a second
      const apple = relic('apple');
      if (apple) b.vy += APPLE_G * dt;
      b.down = b.vy > 0;
      if ((relic('rewind') || relic('dejavu')) && G.time - (b.histT || 0) > 0.1) { b.histT = G.time; (b.hist = b.hist || []).push([b.x, b.y, b.vx, b.vy]); if (b.hist.length > 15) b.hist.shift(); }
      // normalise speed, keep it from going too flat
      let v = Math.hypot(b.vx, b.vy) || 1;
      b.vx = (b.vx / v) * sp; b.vy = (b.vy / v) * sp;
      if (Math.abs(b.vy) < sp * 0.28) { b.vy = (apple ? 1 : Math.sign(b.vy || -1)) * sp * 0.28; b.vx = Math.sign(b.vx || 1) * Math.sqrt(sp * sp - b.vy * b.vy); }

      steerBall(b, dt);
      // Gravity Well Core attachment gently curves falling balls toward the paddle center
      if (hasAtt('att_grav') && b.vy > 0 && b.y > PADDLE_Y - 220 && b.y < PADDLE_Y) {
        b.vx += clamp(paddle.x - b.x, -120, 120) * 1.4 * attPower() * dt;
      }
      // Antigravity Tea Fever: balls subtly curve toward floating coins
      if (feverOn() && G.feverFlavour === 'tea' && G.coins.length) {
        const nc = G.coins[0];
        if (nc && !nc.dead) { const dx = nc.x - b.x, dy = nc.y - b.y, d = Math.hypot(dx, dy) || 1; if (d < 160) { b.vx += (dx / d) * 260 * dt; b.vy += (dy / d) * 260 * dt; } }
      }
      // the wind does not reach the paddle zone, so the aim stays fair
      if (G.wind && b.y < PADDLE_Y - 150) b.vx += G.wind * dt;
      // the lower portal pulls a ball that comes near, so that the way in is not a matter of luck
      if (G.portals.length === 2 && G.time - (b.warpT || -9) > 0.5) {
        const p = G.portals[1], d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d < 80 && d > 1) { b.vx += ((p.x - b.x) / d) * 1100 * dt; b.vy += ((p.y - b.y) / d) * 1100 * dt; }
      }
      if (b.spin) { b.spin *= Math.max(0, 1 - dt * 1.2); if (Math.abs(b.spin) < 0.05) b.spin = 0; }
      // a ball that a frog spat is a fireball by itself; ballDmg() already holds the triple damage of a global one
      const hot = fire || b.fireT > 0 || comet(), dmgB = hot && !fire ? dmg * 3 : dmg;
      const steps = Math.max(1, Math.ceil((sp * dt) / (b.r * 0.7)));
      const sdt = dt / steps;
      for (let s = 0; s < steps && !b.dead; s++) {
        if (b.spin) { const c = Math.cos(b.spin * sdt), sn = Math.sin(b.spin * sdt), vx = b.vx; b.vx = vx * c - b.vy * sn; b.vy = vx * sn + b.vy * c; }
        b.x += b.vx * sdt; b.y += b.vy * sdt;
        // walls (Wormhole Rails relic makes side walls permanent glowing portals with phantom row lasers!)
        if (special('wrap') || relic('wormhole')) {
          if (b.x < -b.r) { b.x = W + b.r; b.trail = []; if (relic('wormhole')) wormholeLaser(b.y); }
          else if (b.x > W + b.r) { b.x = -b.r; b.trail = []; if (relic('wormhole')) wormholeLaser(b.y); }
        } else {
          if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); sfx.wall(); b.banks++; if (feverOn() && G.feverFlavour === 'pinball') dropCoin(b.x + 8, b.y, 1, true); }
          if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx); sfx.wall(); b.banks++; if (feverOn() && G.feverFlavour === 'pinball') dropCoin(b.x - 8, b.y, 1, true); }
        }
        if (b.y < HUD_H + b.r) { b.y = HUD_H + b.r; b.vy = Math.abs(b.vy); sfx.wall(); b.banks++; }
        // Pinball Bumpers (relic or Pinball Fever)
        const bumpers = G.pinBumpers.concat(G.feverBumpers || []);
        for (const bp of bumpers) {
          const dx = b.x - bp.x, dy = b.y - bp.y, d = Math.hypot(dx, dy);
          if (d < bp.r + b.r && d > 0.01) {
            const nx = dx / d, ny = dy / d;
            b.x = bp.x + nx * (bp.r + b.r + 1); b.y = bp.y + ny * (bp.r + b.r + 1);
            b.vx = nx * sp; b.vy = ny * sp; b.bumperBoost = 2.5; bp.flash = 0.25;
            ring(bp.x, bp.y, 38, '#ff5ea8', 0.3, 3); sfx.ding(2); dropCoin(bp.x, bp.y, 1, true);
          }
        }
        // paddle (and its mirror image, with the Mirror Paddle relic)
        const P = b.vy > 0 && b.y + b.r >= PADDLE_Y && b.y - b.r <= PADDLE_Y + PADDLE_H ? paddles().find((p) => Math.abs(b.x - p.x) <= p.w / 2 + b.r) : null;
        if (P) {
          let off = clamp((b.x - P.x) / (P.w / 2), -1, 1);
          // MK-III Parabolic Dish bends outer-edge bounces safely inward!
          if (P === paddle && myChassis().id === 'mk3' && Math.abs(off) > 0.65) off *= 0.78;
          const a = off * BOUNCE_K + rand(-1, 1) * (G.autoBall === b ? AIM_SPREAD : 0.07);
          b.vx = Math.sin(a) * sp; b.vy = -Math.cos(a) * sp; b.y = PADDLE_Y - b.r;
          b.pierce = lv('pierce'); b.banks = 0; b.smash = b.whip = false;
          // a hit on the sweet spot keeps the streak, and ghost paddles (mirror/latepaddle) NEVER break your streak!
          b.auto = G.autoBall === b;
          const sweetW = (10 + 3.5 * techLv('t_sweet')) * (myChassis().id === 'mk3' ? 1.25 : 1);
          const sweet = P === paddle && !b.auto && G.level >= FROM.sweet && Math.abs(b.x - sweetX()) <= sweetW;
          if (P === paddle) {
            if (!sweet) G.sweetN = 0;
            if (!sweet && !b.bull) { G.combo = 0; A.streak(0); }
          }
          b.bull = false;
          sfx.paddle(); burst(b.x, PADDLE_Y, '#bff8ff', 4, 110);
          if (P === paddle) { paddle.squish = 1; paddleSkill(b, sweet, off); } else if (relic('mirrorspin')) b.spin = clamp(-paddle.vx / 300, -2, 2);
          paddleBounce(b);
          if (G.fx.glue > 0 && P === paddle) { b.stuck = true; b.off = b.x - paddle.x; b.stuckT = 0; break; }
          continue;
        }
        // goalie
        const goalie = G.drones.find((d) => d.type === 'goalie');
        if (goalie && !holstered() && G.goalieCd <= 0 && b.vy > 0 && b.y + b.r >= GOALIE_Y && b.y < GOALIE_Y + 10 && Math.abs(b.x - goalie.x) < 38) {
          b.vy = -Math.abs(b.vy); b.y = GOALIE_Y - b.r; G.goalieCd = goalieRecharge(lv('d_goalie')) / overclock();
          sfx.net(); burst(b.x, GOALIE_Y, '#7cf2a8', 10);
          if (capped('d_goalie')) { b.fireT = Math.max(b.fireT || 0, KICK_S); say(b.x, GOALIE_Y - 18, 'KICK!', '#7cf2a8', 0.7); }
        }
        // net
        if (G.net > 0 && b.vy > 0 && b.y + b.r >= NET_Y) {
          b.vy = -Math.abs(b.vy); b.y = NET_Y - b.r; G.net--; sfx.net(); burst(b.x, NET_Y, '#6ee7ff', 14);
        }
        if (b.y - b.r > bottom() && !relicSave(b)) {
          if (!relic('boomerang') || Math.random() > 0.35) { relicLoss(b); b.dead = true; grave(b); break; }
          b.y = HUD_H + b.r + 2; b.vy = Math.abs(b.vy); sfx.net(); say(b.x, HUD_H + 30, 'BOOMERANG!', '#6ee7ff', 0.9);
        }
        // enemies, boss, slime (freeze BEFORE damageFoe so Shatter triggers on 1-hit kills!)
        const dmgE = dmg;
        for (const f of G.foes) {
          if (f.dead || ghost(f) || !ballVsCircle(b, f.x, f.y, f.r + (f.type === 'blimp' ? BLIMP_PAD : 0))) continue;
          if (f.shell > 2 && b.smash) f.shell = 2;
          if (f.hitCd <= 0) { G.lazy = 0; if (relic('frost')) f.frozenT = 2; damageFoe(f, dmgE * pinTouch(b, f), true); f.hitCd = 0.15; }
        }
        botVsBall(b);
        if (b.held) break;
        const C = G.cameo;
        if (C && !C.out && ballVsRect(b, C.x - C.w / 2, C.y, C.w, C.h)) cameoHit(C);
        const Q = G.quill;
        if (Q && !Q.fly && !Q.out && ballVsCircle(b, Q.x, Q.y, QUILL_R)) quillHit(Q);
        const M = G.mole;
        if (M && !M.out) { if (ballVsCircle(b, M.x, moleSackY(M), moleSackR(M))) moleSackHit(M); else if (ballVsCircle(b, M.x, M.y, MOLE_R)) moleHit(M); }
        const R = G.raccoon;
        if (R && !R.out && ballVsRect(b, R.x - RACCOON_W / 2, raccoonTop(R) - raccoonLift(R), RACCOON_W, R.y - raccoonTop(R))) raccoonHit(R);
        districtBall(b);
        if (G.boss && !G.boss.dead) {
          const B = G.boss;
          if (bossXs(B).some((x) => ballVsRect(b, x - B.w / 2, B.y, B.w, B.h)) && (G.time - (b.bossT || -1)) > 0.12) { b.bossT = G.time; ballHitBoss(b, dmgE); }
          if (B.hat && ballVsRect(b, B.hat.x - HAT_W / 2, B.hat.y - 24, HAT_W, 26)) hatHit(B);
          // a ball in the Auditor's tractor beam turns the beam around
          if (B.state === 'tractor' && Math.abs(b.x - B.x) < 40 && b.y > B.y + B.h && b.y < PADDLE_Y - 60) {
            B.state = 'idle'; B.atkT = 2; bossSay('That is MY money!');
            say(B.x, B.y + B.h + 60, 'REFUND!', '#7cf2a8', 1.4, true); dropCoin(B.x, B.y + B.h + 10, 8); sfx.jackpot(); ring(B.x, B.y + B.h, 90, '#7cf2a8', 0.4, 4);
          }
        }
        for (const e of G.eshots) if (!e.dead && Math.hypot(e.x - b.x, e.y - b.y) < e.r + b.r) { e.dead = true; burst(e.x, e.y, '#9cff57', 6, 100); }
        if (G.portals.length === 2 && G.time - (b.warpT || -9) > 0.5) {
          const pi = G.portals.findIndex((p) => Math.hypot(p.x - b.x, p.y - b.y) < 15);
          if (pi >= 0) {
            const out = G.portals[1 - pi];
            ring(b.x, b.y, 30, '#c08cff', 0.3); ring(out.x, out.y, 40, '#7cf2ff', 0.3); sfx.teleport();
            b.x = out.x; b.y = out.y; b.warpT = G.time; b.trail = [];
          }
        }
        // bricks
        const nowInside = new Set();
        for (const k of G.bricks) {
          if (!k.alive) continue;
          if (b.x + b.r < k.x || b.x - b.r > k.x + k.w || b.y + b.r < k.y || b.y - b.r > k.y + k.h) continue;
          const cx = clamp(b.x, k.x, k.x + k.w), cy = clamp(b.y, k.y, k.y + k.h);
          const dx = b.x - cx, dy = b.y - cy;
          if (dx * dx + dy * dy > b.r * b.r) continue;
          if (b.inside.has(k)) { nowInside.add(k); continue; }
          if (k.type === 'turtle') { shellHit(b, k, dmgB); fuse(b, dmg); break; }
          const wreck = capped('dmg') && hurtable(k) && !k.mimic && (dmgB * (b.smash ? 2 : 1) * (b.whip ? 2 : 1) * (G.fx.coffee > 0 ? 2 : 1) >= k.hp
            || (capped('glasses') && !b.auto && k.type === 'normal' && G.marks.some((q) => q.ref === k)));
          const sawOrBoulder = relic('sawblade') || (feverOn() && G.feverFlavour === 'boulder' && k.hp <= dmgB * 1.6);
          const passes = k.type !== 'stone' && (hot || b.pierce > 0 || wreck || sawOrBoulder);
          if (passes) {
            nowInside.add(k);
            if (!hot && !wreck && !sawOrBoulder) b.pierce--;
            hitBrick(k, ballHit(b, dmgB, k), true);
            fuse(b, dmg);
            continue;
          }
          // bounce
          const kx = k.x + k.w / 2, ky = k.y + k.h / 2;
          const ox = k.w / 2 + b.r - Math.abs(b.x - kx), oy = k.h / 2 + b.r - Math.abs(b.y - ky);
          if (ox < oy) { const sg = Math.sign(b.x - kx) || 1; b.vx = sg * Math.abs(b.vx); b.x += sg * ox; }
          else { const sg = Math.sign(b.y - ky) || 1; b.vy = sg * Math.abs(b.vy); b.y += sg * oy; }
          hitBrick(k, ballHit(b, dmgB, k), true);
          fuse(b, dmg);
          break;
        }
        b.inside = nowInside;
      }
      b.trail.push(b.x, b.y); if (b.trail.length > 22) b.trail.splice(0, 2);
      if (lv('tail')) updateTail(b);
    }
    const before = G.balls.length, gone = G.balls.find((b) => b.dead);
    G.balls = G.balls.filter((b) => !b.dead);
    if (!before || G.balls.length || G.clearT >= 0) return;
    if (lv('ballboy') && G.boyLeft > 0 && !G.safari) { G.boy = { t: BOY_S, x: clamp(gone ? gone.x : paddle.x, 30, W - 30) }; sfx.warn(); }
    else loseLife();
  }
  function grave(b) {
    if (!b.name || !(b.hits >= GRAVE_HITS)) return;
    G.graves.push({ x: clamp(b.x, 60, W - 60), s: b.name, n: b.hits, t: GRAVE_S });
    heckle('grave', 'A moment of silence for the ball. That was the moment.');
  }
  function drawGraves() {
    for (const g of G.graves) {
      const a = clamp(g.t, 0, 1) * clamp((GRAVE_S - g.t) * 4, 0, 1), y = H - 44 + (1 - clamp((GRAVE_S - g.t) * 3, 0, 1)) * 40;
      ctx.globalAlpha = a;
      ctx.fillStyle = '#8b93b8'; rr(g.x - 44, y - 22, 88, 44, 14); ctx.fill(); ctx.fillRect(g.x - 44, y + 4, 88, 22);
      ctx.fillStyle = '#5d6b80'; ctx.fillRect(g.x - 52, y + 22, 104, 6);
      ctx.fillStyle = '#10142c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillText(g.s, g.x, y - 8);
      ctx.font = '10px system-ui, sans-serif'; ctx.fillText(`${g.n} hits. Gone.`, g.x, y + 8);
      ctx.globalAlpha = 1;
    }
  }
  // The ball boy: after the last ball is lost the player has BOY_S seconds to tap, and he throws a ball back.
  function updateGraves(dt) {
    for (const g of G.graves) g.t -= dt;
    G.graves = G.graves.filter((g) => g.t > 0);
  }
  function updateBoy(dt) {
    if (!G.boy) return;
    if (G.clearT >= 0 || G.balls.length) { G.boy = null; return; }
    if ((G.boy.t -= dt) <= 0) { G.boy = null; loseLife(); }
  }
  function boyThrow() {
    const x = G.boy.x, a = clamp((W / 2 - x) / W, -0.4, 0.4), s = ballSpeed();
    G.boy = null; G.boyLeft--;
    const b = makeBall(x, PADDLE_Y + 40, Math.sin(a) * s, -Math.cos(a) * s);
    b.pierce = lv('pierce'); G.balls.push(b);
    sfx.launch(); say(clamp(x, 60, W - 60), H - 80, pick(['Got it!', 'Heads up!', 'Here you go!']), '#7cf2a8', 1);
  }
  const mega = () => G.fx.mega > 0 || special('big');
  const momentum = () => 1 + Math.min(G.combo * 0.04, 1) * lv('momentum');
  const ballDmg = () => Math.round(((1 + lv('dmg')) * (G.fx.fire > 0 ? 3 : 1) * (feverOn() ? 2 : 1) + (mega() ? 2 : 0)) * power() * momentum() * (odd('bouncy') ? 1.5 : 1));
  // Late Paddle: where the paddle was half a second ago
  function lateX() {
    const h = G.padHist || [];
    for (const [t, x] of h) if (t >= G.time - 0.5) return x;
    return paddle.x;
  }
  function paddles() {
    const ps = [paddle];
    if (relic('mirror')) ps.push({ x: W - paddle.x, w: paddle.w * 0.7 });
    if (relic('latepaddle')) ps.push({ x: lateX(), w: paddle.w * 0.6 });
    return ps;
  }
  // Skill shots on the player's own paddle.
  // Sweet spot: a bright mark that moves after each bounce. A hit on it rings, pays, and keeps the streak. Five in a row give a fireball.
  // Smash: a tap just before the bounce doubles the damage and adds pierce until the next bounce.
  const sweetX = () => paddle.x + G.sweet * paddle.w / 2;
  function paddleSkill(b, sweet, off = 0) {
    if (b.studs && b.studs.length) bankStuds(b, sweet);
    const ap = attPower();
    const isTip = Math.abs(b.x - paddle.x) > (paddle.w / 2) * TIP_OFF;
    if ((capped('width') || hasAtt('att_spring')) && isTip) {
      b.fireT = Math.max(b.fireT || 0, TIP_S * ap); say(b.x, PADDLE_Y - 30, 'BOING!', '#ff9a3d', 0.7); sfx.pop(8);
    }
    if (hasAtt('att_bumper') && isTip) {
      b.bumperBoost = 3; ring(b.x, PADDLE_Y, 48, '#ff5ea8', 0.35, 4); dropCoin(b.x, PADDLE_Y - 16, 3, true);
      say(b.x, PADDLE_Y - 36, 'BUMPER ×2!', '#ff5ea8', 0.8); sfx.ding(3);
    }
    if (hasAtt('att_prism') && off > 0.05 && anyTarget()) {
      const bx = clamp(b.x, 12, W - 12);
      G.lasers.push({ x: bx, y: PADDLE_Y - 4, w: 6, dmg: Math.max(2, Math.round(ballDmg() * 0.9 * ap)), t: 0.25, T: 0.25, c: '#ff7cf0', hit: new Set() });
      sfx.laser();
    }
    if (hasAtt('att_furnace') && G.furnaceHot) {
      G.furnaceHot = false; b.fireT = Math.max(b.fireT || 0, 4 * ap);
      say(b.x, PADDLE_Y - 44, '🔥 FURNACE FIREBALL!', '#ffb02e', 0.9); sfx.boom(true);
    }
    if (sweet && capped('magnet') && G.coins.length) { G.lode = LODE_S; say(paddle.x, PADDLE_Y - 62, 'LODESTONE!', '#ffd84a', 0.9); }
    if (sweet) {
      botDing();
      const n = ++G.sweetN;
      G.dingBest = Math.max(G.dingBest, n);
      if (n === 3) {
        G.ding3++;
        // Tech Capstone: ARSENAL BARRAGE!
        if (techLv('t_barrage') && !holstered() && anyTarget()) {
          say(W / 2, PADDLE_Y - 76, '🎆 ARSENAL BARRAGE!', '#ff9a3d', 1.2, true); sfx.overdrive();
          for (const g in GUNS) if (lv('gun_' + g) > 0) fireGun(g, lv('gun_' + g), paddle.x, PADDLE_Y - 6);
        }
      }
      // Tech Capstone: HIVE MIND!
      if (techLv('t_hive') && (G.drones.length || G.orbs.length) && anyTarget()) {
        for (const d of G.drones.concat(G.orbs || [])) {
          const tgt = nearestTarget(d.x || paddle.x, d.y || PADDLE_Y - 40);
          if (tgt) {
            const [tx, ty] = centerOf(tgt);
            G.bolts.push({ pts: [[d.x || paddle.x, d.y || PADDLE_Y - 40], [tx, ty]], t: 0.22, T: 0.22, c: '#7cf2a8' });
            hitTarget(tgt, Math.max(2, Math.round(ballDmg() * 0.8)));
          }
        }
        sfx.laser();
      }
      // Attachment: Pip's Mortar!
      if (hasAtt('att_mortar') && anyTarget()) {
        const pin = G.marks && G.marks[0] && G.marks[0].ref && G.marks[0].ref.alive ? G.marks[0].ref : null;
        const tgt = pin || pick(allTargets());
        if (tgt) {
          const [tx, ty] = centerOf(tgt);
          after(0.18, () => explode(tx, ty, 44, Math.max(2, Math.round(ballDmg() * 1.1 * ap)), '#ff9a3d', true));
          say(paddle.x + paddle.w / 2 - 10, PADDLE_Y - 24, '💣 MORTAR!', '#ff9a3d', 0.65); sfx.rocket();
        }
      }
      // Ball Career Arc: Chairman spawns a Memo mini-ball on sweet-spot!
      if ((b.career || 0) >= 3 && G.balls.length < MAX_BALLS && !pact('only')) {
        const nb = makeBall(b.x, PADDLE_Y - b.r - 4, rand(-160, 160), -ballSpeed());
        nb.baby = 5; nb.fireT = 2; G.balls.push(nb);
        say(b.x, PADDLE_Y - 54, '📄 MEMO SENT!', '#ffe680', 0.8);
      }
      // Relic: Chaos Dice!
      if (relic('chaosdice')) {
        const roll = (Math.random() * 4) | 0;
        if (roll === 0) { stormStrike(); stormStrike(); say(b.x, PADDLE_Y - 58, '🎲 CHAOS ZAP!', '#fff27a', 0.8); }
        else if (roll === 1) { dropCoin(b.x, PADDLE_Y - 26, 5, true); say(b.x, PADDLE_Y - 58, '🎲 COIN SHOWER!', '#ffd84a', 0.8); }
        else if (roll === 2) { b.fireT = Math.max(b.fireT || 0, 3); say(b.x, PADDLE_Y - 58, '🎲 FIRE PULSE!', '#ff6b3d', 0.8); }
        else { setFx('mega', 3); say(b.x, PADDLE_Y - 58, '🎲 MEGA PULSE!', '#ff7ad9', 0.8); }
      }
      if (setById('juggler')) b.pierce++;
      buzz(n >= 5 ? [15, 30, 40] : 6 + n * 4);
      sfx.ding(n); ring(b.x, PADDLE_Y, 30 + n * 8, '#fff27a', 0.35); dropCoin(b.x, PADDLE_Y - 24, n, true);
      say(b.x, PADDLE_Y - 30, n >= 5 ? 'PERFECT!' : 'DING ×' + n, '#fff27a', 0.9, n >= 5);
      if (n >= 5) { G.sweetN = 0; sticker('perfect'); setFx('fire', 3); flashScreen('#fff27a', 0.2); sfx.cheer(3); }
    }
    G.sweet = rand(-0.7, 0.7);
    const smashWin = myChassis().id === 'mk4' ? 0.34 : 0.2;
    if ((G.level >= FROM.smash || myChassis().id === 'mk4') && G.time - G.tapT < smashWin) {
      G.tapT = -9; b.smash = true; b.pierce += myChassis().id === 'mk4' ? 5 : 3; G.smashes++; rattle(b.x);
      if (myChassis().id === 'mk4') { paddle.kick = 1; b.vy *= 1.25; sfx.flip(); }
      // Tech: Shockwave Smash!
      if (techLv('t_smash')) {
        const sdmg = Math.max(2, Math.round(ballDmg() * (techLv('t_smash') >= 2 ? 1.8 : 1.0)));
        ring(b.x, PADDLE_Y - 20, 140, '#5ef0ff', 0.4, 4);
        for (const k of G.bricks) if (hurtable(k) && Math.abs(k.x + k.w / 2 - b.x) < 60 + (PADDLE_Y - k.y) * 0.22) hitBrick(k, sdmg, false);
      }
      buzz(35); G.hitstop = Math.max(G.hitstop, 0.05);
      say(b.x, PADDLE_Y - 46, myChassis().id === 'mk4' ? 'SUPER FLIP!' : 'SMASH!', '#ff9a3d', 0.8, true); ring(b.x, PADDLE_Y, 70, '#ff9a3d', 0.3, 4); sfx.whack(); shake(5);
    }
    if (relic('spin')) b.spin = clamp(paddle.vx / 300, -2, 2);
    b.eep = false;
    // Tech: Kinetic Ignite!
    if (techLv('t_whip') && !G.drove && Math.abs(paddle.vx) > WHIP_V * 0.75) {
      b.fireT = Math.max(b.fireT || 0, 2.5 + techLv('t_whip') * 0.8);
      say(b.x, PADDLE_Y - 56, '💨 IGNITE!', '#ff9a3d', 0.7);
    }
    if (!(relic('whip') && !G.drove && Math.abs(paddle.vx) > WHIP_V)) G.whipN = 0;
    else {
      G.whipN = Math.min(5, (G.whipN || 0) + 1);
      b.whip = true; say(b.x, PADDLE_Y - 62, 'WHIP!', '#7cf2ff', 0.7); sfx.whack();
    }
  }
  // The damage of one ball hit on brick k. The smash, the Bank Shot relic and a bullseye multiply it.
  // THE BAZAAR SHUFFLE: a serve ritual. Wiggle the paddle under the ball before the serve (SHUFFLE_TURNS turns of
  // SHUFFLE_PX or more inside SHUFFLE_S) and the ball goes out charged: its first brick takes SHUFFLE_K times the
  // damage and drops two coins.
  const SHUFFLE_FROM = 2, SHUFFLE_TURNS = 3, SHUFFLE_PX = 36, SHUFFLE_S = 1.6, SHUFFLE_K = 3;
  function shuffleStep(dt) {
    const b = G.balls.find((x) => x.stuck && x.serve);
    if (!b || b.charged || G.safari || G.level < SHUFFLE_FROM) { G.shuf = null; return; }
    const s = G.shuf || (G.shuf = { x0: paddle.x, ext: paddle.x, dir: 0, n: 0, t: 0 });
    if (s.dir === 0) {
      if (Math.abs(paddle.x - s.x0) >= SHUFFLE_PX) { s.dir = Math.sign(paddle.x - s.x0); s.ext = paddle.x; s.t = 0; s.n = 0; }
      return;
    }
    s.t += dt;
    if ((paddle.x - s.ext) * s.dir > 0) s.ext = paddle.x;
    else if ((s.ext - paddle.x) * s.dir >= SHUFFLE_PX) { s.dir = -s.dir; s.ext = paddle.x; s.n++; sfx.tick(); }
    if (s.n >= SHUFFLE_TURNS) {
      b.charged = true; G.shuf = null; sticker('shuffle');
      say(clamp(paddle.x, 110, W - 110), PADDLE_Y - 56, `SHUFFLE! First hit ×${SHUFFLE_K}`, '#ffd23f', 1.4, true); sfx.jackpot(); buzz(20);
    } else if (s.t > SHUFFLE_S) G.shuf = null;
  }
  function ballHit(b, dmg, k) {
    G.lastHit = k; b.hits++;
    // The Ball Grows Up (Gerald's Career Arc)
    const nextRank = TECH.BALL_RANKS.reduce((acc, r, idx) => (b.hits >= r.hits ? idx : acc), 0);
    if (nextRank > (b.career || 0)) {
      b.career = nextRank;
      const rk = TECH.BALL_RANKS[nextRank];
      say(clamp(b.x, 90, W - 90), b.y - 26, `${rk.icon} ${b.name || 'Ball'}: ${rk.title}!`, rk.color, 1.4, true);
      sfx.promote(); ring(b.x, b.y, 46, rk.color, 0.4, 3);
      heckle('ballPromote');
    }
    if ((b.career || 0) >= 2 && b.hits % 5 === 0 && k) dropCoin(k.x + k.w / 2, k.y + k.h / 2, 1, true);
    if (b.charged && k) {
      b.charged = false; dmg *= SHUFFLE_K;
      dropCoin(k.x + k.w / 2, k.y + k.h, 2, true); say(clamp(b.x, 60, W - 60), b.y - 18, `×${SHUFFLE_K}!`, '#ffd23f', 0.8, true);
    }
    if (b.duckT > 0) riderBlast(b);
    if (b.discoT > 0) discoRay(b);
    botBallHit(k);
    if (k) { G.lazy = 0; b.slips = 0; }
    if (k && k.static > G.time) staticPop(k);
    // Disco Fever: hitting a brick near the downbeat triggers a 2.5x shatter wave!
    let discoMul = 1;
    if (k && feverOn() && G.feverFlavour === 'disco' && A.beat() > 0.55) {
      discoMul = 2.2; ring(k.x + k.w / 2, k.y + k.h / 2, 54, '#c48bff', 0.3, 3);
      say(k.x + k.w / 2, k.y - 8, '🪩 ON BEAT!', '#c48bff', 0.65);
    }
    const bankMul = 1 + (relic('bank') ? Math.min(b.banks, 3) : 0) + (techLv('t_ricochet') ? Math.min(b.banks, 3) * 0.3 * techLv('t_ricochet') : 0);
    const m = relicHit(b, k) * (k ? keen(b) : 1) * (1 + BARN_K * (b.studs ? b.studs.length : 0)) * (b.smash ? 2 : 1) * (b.whip ? 2 : 1) * (G.fx.coffee > 0 ? 2 : 1) * bankMul * discoMul * pinTouch(b, k);
    if (k && b.banks > 0 && relic('rebound')) popNeighbour(k, Math.round(dmg * m));
    b.banks = 0;
    if (b.chicken) { sfx.squawk((G.combo / 5) | 0); burst(b.x, b.y, '#ffffff', 2, 90); }
    return dmg * m;
  }
  const HYDRA_MAX = 5, APPLE_G = 170;
  // WRITTEN WARNING: G.lazy counts the paddle bounces since a ball last touched a brick.
  const WARN_AT = [4, 6], FIRE_AT = 8, KEEN_HITS = 6;
  function warnBall(b) {
    if (G.boss || G.safari || run.level < 6 || G.balls.length !== 1 || G.fx.glue > 0 || destructibleLeft() === 0) return;
    G.lazy++;
    const who = (b.name || 'Ball').replace(/^(Pvt\.|Sgt\.|Sir|Lord) /, '');
    if (WARN_AT.includes(G.lazy)) {
      b.slips = (b.slips || 0) + 1; sfx.taunt();
      say(clamp(b.x, 110, W - 110), PADDLE_Y - 42, b.slips === 1 ? `${who}, a word.` : 'Second written warning!', '#ffffff', 1.3);
    } else if (G.lazy >= FIRE_AT) {
      say(W / 2, PADDLE_Y - 70, `${who} was let go. Meet The New One!`, '#ffd23f', 1.8, true);
      poof(b.x, b.y, '#ffffff'); sfx.teleport();
      const s = Math.hypot(b.vx, b.vy), a = rand(-0.35, 0.35);
      b.x = paddle.x; b.y = PADDLE_Y - b.r - 4; b.vx = Math.sin(a) * s; b.vy = -Math.cos(a) * s;
      b.name = 'The New One'; b.slips = 0; b.keen = KEEN_HITS; G.lazy = 0;
    }
  }
  const keen = (b) => (b.keen > 0 ? (b.keen--, 2) : 1);
  function drawSlips(b) {
    for (let i = 0; i < (b.slips || 0); i++) {
      ctx.save(); ctx.translate(b.x + 6 + i * 5, b.y - b.r - 3); ctx.rotate(0.3 + i * 0.3);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(-3, -4, 6, 8); ctx.fillStyle = '#ff5c7a'; ctx.fillRect(-2, -2.5, 4, 1); ctx.fillRect(-2, 0, 4, 1);
      ctx.restore();
    }
  }
  // relics, tech & attachments that trigger on a paddle bounce
  function paddleBounce(b) {
    G.paddleHits++; G.dry++; G.lastBounceT = G.time;
    warnBall(b);
    if (G.fx.quake > 0) { for (const c of G.coins) hop(c); shake(4); sfx.stone(); }
    if (b.potato) b.potato.n = Math.min(POTATO_MAX, b.potato.n + 1);
    if (lv('d_parrot') && !holstered() && G.paddleHits % PARROT_EVERY === 0) parrotPeck();
    const relMul = (pact('espresso') ? 2 : 1) * (1 + 0.45 * techLv('t_reload'));
    for (const g in GUNS) if (G.reload[g] > 0) G.reload[g] = Math.max(0.01, G.reload[g] - RELOAD_HIT * relMul);
    if (techLv('t_botbuff')) G.botSurge = 2.5;
    botBounce(b);
    if (thunderhead()) for (let i = 0; i < 3; i++) after(0.05 + i * 0.12, cloudStrike);
    if (lv('gun_scatter') >= ULTRA_LV && !holstered() && !G.safari && G.paddleHits % 5 === 0 && anyTarget()) paddleSneeze();
    // Attachment: Saw-Launcher Clamp (left mount)
    if (hasAtt('att_saw') && G.paddleHits % 3 === 0 && anyTarget()) {
      const sx = clamp(paddle.x - paddle.w / 2 + 8, 12, W - 12);
      G.shots.push({ x: sx, y: PADDLE_Y - 8, vx: rand(-35, 35), vy: -420, dmg: Math.max(2, Math.round(ballDmg() * 0.9 * attPower())), k: 'saw', r: 9, spin: 0, pierce: 3 });
      sfx.saw();
    }
    // Tech Capstone: HYPER PADDLE!
    if (techLv('t_hyper') && G.paddleHits % 5 === 0) {
      ring(paddle.x, PADDLE_Y, 160, '#ffe680', 0.45, 4); sfx.overdrive();
      say(paddle.x, PADDLE_Y - 52, '🌟 HYPER PADDLE!', '#ffe680', 1, true);
      if (G.balls.length < MAX_BALLS && !pact('only')) {
        const nb = makeBall(paddle.x, PADDLE_Y - 12, rand(-180, 180), -ballSpeed());
        nb.baby = 6; nb.fireT = 4; G.balls.push(nb);
      }
    }
    // Relic: Singularity Core!
    if (relic('singularity') && G.paddleHits % (relicUp('singularity') ? 4 : 5) === 0) {
      G.well = { x: W / 2 + rand(-70, 70), y: 310 + rand(-40, 40), t: 4.5, T: 4.5 };
      ring(G.well.x, G.well.y, 90, '#c08cff', 0.5, 4); sfx.teleport();
      say(G.well.x, G.well.y - 36, '🕳️ SINGULARITY!', '#c08cff', 1.1, true);
    }
    if (relic('hydra') && G.balls.length < HYDRA_MAX && Math.random() < (relicUp('hydra') ? 0.25 : 0.15)) splitBall(b.x, b.y, b.vx, b.vy);
    if (relic('tectonic') && G.paddleHits % 4 === 0) tectonic(b.x);
    if (relic('aftershock') && G.paddleHits % 4 === 0 && anyTarget()) {
      G.shots.push({ x: b.x, y: PADDLE_Y - 4, vx: 0, vy: -380, dmg: gunDmg(3), k: 'rocket', rad: 52 }); sfx.rocket();
    }
    if (relic('seismic') && G.paddleHits % 6 === 0) {
      shake(6); ring(paddle.x, PADDLE_Y, 300, '#ffd6a0', 0.5, 4); sfx.boom(true);
      for (const k of G.bricks) if (k.alive && k.type !== 'stone') hitBrick(k, Math.round(power()), false);
    }
  }
  // Wall Thump at the left (-1) or right (1) wall.
  function thump(side) {
    G.thumpT = THUMP_S;
    const x = side < 0 ? 0 : W, hit = G.bricks.filter((k) => k.alive && k.row < 90 && (side < 0 ? k.col < THUMP_COLS : k.col >= COLS - THUMP_COLS));
    shake(7); sfx.boom(true); buzz(25); ring(x, PADDLE_Y, 90, '#ffd6a0', 0.35, 4);
    say(side < 0 ? 50 : W - 50, PADDLE_Y - 40, 'THUMP!', '#ffd6a0', 0.8, true);
    for (let i = 0; i < 10; i++) addPart({ k: 'spark', x: x - side * rand(2, 10), y: rand(HUD_H + 20, PADDLE_Y), vx: -side * rand(30, 120), vy: rand(40, 160), t: 0.5, T: 0.5, c: '#ffd6a0', s: rand(2, 4) });
    for (const k of hit) { if (hurtable(k)) hitBrick(k, Math.max(1, Math.round(power())), false); else shakeCoins(k); }
    // Attachment: Bank Mortimer's Tip Jar safely on Wall Thump!
    if (hasAtt('att_jar') && G.jar && G.jar.coins > 0) bankTipJar();
    // Attachment: Afterburner Thruster launches 2 scorching fireballs up the walls!
    if (hasAtt('att_burn')) {
      const dmg = Math.max(2, Math.round(ballDmg() * 1.4 * attPower()));
      for (const bx of [26, W - 26]) G.shots.push({ x: bx, y: PADDLE_Y - 6, vx: 0, vy: -520, dmg, k: 'rocket', rad: 44 });
      say(W / 2, PADDLE_Y - 58, '🔥 AFTERBURNER!', '#ff6b3d', 0.9, true); sfx.rocket();
    }
    if (hit.length) heckle('thump', 'Hit the wall again. The coins liked it.');
  }
  function bankTipJar() {
    if (!G || !G.jar || G.jar.coins <= 0) return;
    const mult = G.jar.coins >= 12 ? 3 : G.jar.coins >= 6 ? 2 : 1.5;
    const pay = Math.round(G.jar.coins * mult * attPower());
    run.coins += pay; G.levelCoins += pay; run.stats.coins += pay;
    G.jar.coins = 0; sfx.jackpot();
    say(clamp(paddle.x - paddle.w / 2, 70, W - 70), PADDLE_Y - 46, `🏺 JAR BANKED +${pay} (×${mult})!`, '#ffe680', 1.3, true);
    heckle('jarBank');
  }
  function shatterTipJar() {
    if (!G || !G.jar || G.jar.coins <= 0) return;
    const keep = Math.floor(G.jar.coins * 0.5);
    if (keep > 0) { run.coins += keep; G.levelCoins += keep; }
    G.jar.coins = 0; G.jar.broken = true; sfx.glassBreak(); shake(6);
    burst(paddle.x - paddle.w / 2 + 8, PADDLE_Y, '#d6fbff', 14, 180);
    say(clamp(paddle.x, 80, W - 80), PADDLE_Y - 46, '🏺 JAR SHATTERED!', '#ff6b8b', 1.2, true);
    heckle('jarBreak');
  }
  function wormholeLaser(y) {
    G.beams.push({ y, t: 0.28 }); sfx.laser();
    const dmg = Math.max(1, Math.round(ballDmg() * (relicUp('wormhole') ? 1.0 : 0.65)));
    for (const o of G.bricks) if (hurtable(o) && y >= o.y - 8 && y <= o.y + o.h + 8) hitBrick(o, dmg, false);
    for (const f of G.foes) if (!f.dead && !gunProof(f) && Math.abs(f.y - y) < f.r + 10) damageFoe(f, dmg);
    if (relic('blackstar')) {
      for (const c of G.coins) if (!c.dead && Math.abs(c.y - y) < 80) { c.vx += (W / 2 - c.x) * 3; c.vy -= 120; }
    }
  }
  function startBola() {
    if (pact('only') || G.balls.length === 0) return;
    if (G.balls.length === 1) {
      const a = G.balls[0];
      const nb = makeBall(clamp(a.x + 40, 20, W - 20), Math.min(a.y, PADDLE_Y - 60), -a.vx || 180, -Math.abs(a.vy || ballSpeed()));
      nb.pierce = lv('pierce'); G.balls.push(nb);
    }
    const live = G.balls.filter((b) => !b.dead && !b.stuck);
    if (live.length < 2) return;
    G.bola = { a: live[0], b: live[1], t: 10, len: 105, saved: false, cd: 0 };
    sfx.bolaWhip(); say(W / 2, H * 0.42, '🪢 THE BOLA!', '#5ef0ff', 1.3, true);
  }
  function updateOverclocked(dt) {
    if (G.botSurge > 0) G.botSurge -= dt;
    // MK-V Dreadnought regenerating shield every 18s
    if (myChassis().id === 'mk5' && G.started && G.clearT < 0 && !(G.shield > 0)) {
      if ((G.dreadShieldT += dt) >= 18) { G.dreadShieldT = 0; G.shield = 1; ring(paddle.x, PADDLE_Y, 64, '#7cf2a8', 0.4, 3); say(paddle.x, PADDLE_Y - 30, '🛡️ SHIELD READY', '#7cf2a8', 0.9); sfx.pu(); }
    }
    // Tesla Pylon (right mount): fast paddle motion charges it -> zaps 2 targets!
    if (hasAtt('att_tesla') && G.started && G.clearT < 0 && anyTarget()) {
      if (Math.abs(paddle.vx) > 360) G.tesla = Math.min(1, G.tesla + dt * 0.7 * attPower());
      if (G.tesla >= 1) {
        G.tesla = 0; sfx.tesla();
        const px = paddle.x + paddle.w / 2 - 6, py = PADDLE_Y - 6;
        const tgts = allTargets().sort((a, b) => Math.hypot(centerOf(a)[0] - px, centerOf(a)[1] - py) - Math.hypot(centerOf(b)[0] - px, centerOf(b)[1] - py)).slice(0, 2);
        for (const o of tgts) {
          const [tx, ty] = centerOf(o);
          G.bolts.push({ pts: [[px, py], [(px + tx) / 2 + rand(-18, 18), (py + ty) / 2], [tx, ty]], t: 0.25, T: 0.25, c: '#9ab8ff' });
          hitTarget(o, Math.max(2, Math.round(ballDmg() * 1.1 * attPower())));
        }
      }
    }
    // Cryo Emitter (left mount) & Plasma Blades (tips) vs enemy shots
    if (G.eshots && G.eshots.length) {
      for (const e of G.eshots) {
        if (e.dead) continue;
        if (hasAtt('att_cryo') && e.x < paddle.x && e.y > PADDLE_Y - 190 && e.y < PADDLE_Y) { e.vy *= Math.max(0.92, 1 - 1.5 * dt); }
        if (hasAtt('att_blades') && Math.abs(e.y - PADDLE_Y) < 16 && Math.abs(e.x - paddle.x) <= paddle.w / 2 + 12 && Math.abs(e.x - paddle.x) >= paddle.w / 2 - 22) {
          e.dead = true; burst(e.x, e.y, '#5ef0ff', 8, 150); sfx.saw(); say(e.x, e.y - 12, 'SLICED!', '#5ef0ff', 0.6);
        }
      }
    }
    // Singularity Well (Mythic relic)
    if (G.well) {
      G.well.t -= dt;
      if (G.well.t <= 0) { G.well = null; }
      else {
        const wx = G.well.x, wy = G.well.y;
        for (const b of G.balls) {
          if (b.dead || b.stuck) continue;
          const dx = wx - b.x, dy = wy - b.y, d = Math.hypot(dx, dy);
          if (d < 150 && d > 12) { b.vx += (dx / d) * 650 * dt; b.vy += (dy / d) * 650 * dt; b.slingshot = 1.6; }
        }
        for (const c of G.coins) {
          if (c.dead) continue;
          const dx = wx - c.x, dy = wy - c.y, d = Math.hypot(dx, dy);
          if (d < 160 && d > 8) { c.vx += (dx / d) * 420 * dt; c.vy += (dy / d) * 420 * dt; c.on = null; }
        }
      }
    }
    // Pinball bumpers flash decay
    for (const bp of (G.pinBumpers || []).concat(G.feverBumpers || [])) if (bp.flash > 0) bp.flash -= dt;
    // Arc Tether (Mythic relic) & Bola Rig
    if (relic('bola_rel') && G.started && G.clearT < 0 && !G.bola && (G.bolaT -= dt) <= 0) { G.bolaT = 14; startBola(); }
    if (G.bola) {
      const bo = G.bola; bo.t -= dt; bo.cd -= dt;
      if (bo.t <= 0 || bo.a.dead || bo.b.dead) { G.bola = null; }
      else {
        const dx = bo.b.x - bo.a.x, dy = bo.b.y - bo.a.y, d = Math.hypot(dx, dy) || 1;
        if (d > bo.len) {
          const pull = (d - bo.len) * 6 * dt, nx = dx / d, ny = dy / d;
          bo.a.vx += nx * pull * 30; bo.a.vy += ny * pull * 30;
          bo.b.vx -= nx * pull * 30; bo.b.vy -= ny * pull * 30;
        }
        if (bo.cd <= 0) {
          bo.cd = 0.14;
          sliceSegment(bo.a.x, bo.a.y, bo.b.x, bo.b.y, Math.max(1, Math.round(ballDmg() * 0.7)), true);
        }
      }
    }
    if (relic('tether') && G.balls.length >= 2) {
      G.tetherCd = (G.tetherCd || 0) - dt;
      if (G.tetherCd <= 0) {
        G.tetherCd = relic('sawchain') ? 0.11 : 0.2;
        const live = G.balls.filter((b) => !b.dead && !b.stuck);
        if (live.length >= 2) {
          let bestA = live[0], bestB = live[1], bd = Infinity;
          for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
            const d = Math.hypot(live[i].x - live[j].x, live[i].y - live[j].y);
            if (d < bd) { bd = d; bestA = live[i]; bestB = live[j]; }
          }
          if (bd < 260) {
            G.tetherPair = [bestA, bestB];
            sliceSegment(bestA.x, bestA.y, bestB.x, bestB.y, Math.max(1, Math.round(ballDmg() * (relic('sawchain') ? 1.1 : 0.75))), false, relic('sawchain'));
          } else G.tetherPair = null;
        }
      }
    } else G.tetherPair = null;
    // Tech: Capsule Mini-Drone Orbs
    if (G.orbs && G.orbs.length) {
      for (const o of G.orbs) {
        o.t -= dt; o.a += dt * 3.2; o.cd -= dt;
        o.x = paddle.x + Math.cos(o.a) * 58; o.y = PADDLE_Y - 38 + Math.sin(o.a) * 18;
        if (o.cd <= 0 && anyTarget()) {
          o.cd = 0.65 / overclock();
          const tgt = nearestTarget(o.x, o.y);
          if (tgt) { const [tx, ty] = centerOf(tgt); G.bolts.push({ pts: [[o.x, o.y], [tx, ty]], t: 0.16, T: 0.16, c: '#7cf2a8' }); hitTarget(tgt, gunDmg(1)); }
        }
      }
      G.orbs = G.orbs.filter((o) => o.t > 0);
    }
    // Antigravity Tea Fever: coins float upward & bounce gently
    if (feverOn() && G.feverFlavour === 'tea') {
      for (const c of G.coins) {
        if (c.dead) continue;
        c.on = null; c.vy -= 420 * dt;
        if (c.y < HUD_H + 18) { c.y = HUD_H + 18; c.vy = Math.abs(c.vy) * 0.6 + 60; }
      }
    }
  }
  function sliceSegment(x1, y1, x2, y2, dmg, scoopCoins = false, dropBonus = false) {
    const segDist = (px, py) => {
      const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
      const t = clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1);
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    };
    for (const k of G.bricks) if (hurtable(k) && segDist(k.x + k.w / 2, k.y + k.h / 2) < 18) {
      hitBrick(k, dmg, false);
      if (dropBonus && Math.random() < 0.25) dropCoin(k.x + k.w / 2, k.y + k.h / 2, 1, true);
    }
    for (const f of G.foes) if (!f.dead && !gunProof(f) && segDist(f.x, f.y) < f.r + 8) damageFoe(f, dmg);
    if (scoopCoins) for (const c of G.coins) if (!c.dead && segDist(c.x, c.y) < 18) { c.dead = true; collectCoin(c); }
  }
  // Tectonic: the bricks in a cone above x crack with half the ball damage.
  const CONE_W = 22, CONE_K = 0.2;
  function tectonic(x) {
    const dmg = Math.max(1, Math.round(ballDmg() / 2));
    shake(6); sfx.boom(true); G.cone = { x, t: 0.35 };
    for (const k of G.bricks) {
      const dy = PADDLE_Y - (k.y + k.h / 2);
      if (hurtable(k) && dy > 0 && Math.abs(k.x + k.w / 2 - x) <= CONE_W + dy * CONE_K) hitBrick(k, dmg, false);
    }
  }
  function launchOne(b) {
    const a = launchAngle(b), s = ballSpeed();
    b.stuck = false; b.vx = Math.sin(a) * s; b.vy = -Math.cos(a) * s; b.pierce = lv('pierce');
    if (b.serve && b.name && run.level >= 4) say(clamp(b.x, 60, W - 60), PADDLE_Y - 34, `Go, ${b.name}!`, '#c9d0ff', 0.9);
  }
  function loseLife() {
    G.combo = 0; G.flawless = false; G.lost++; A.streak(0); pip('pipLost', true);
    if (G.lastHit && G.lastHit.nemesis && G.lastHit.alive) say(clamp(G.lastHit.x + G.lastHit.w / 2, 60, W - 60), G.lastHit.y + G.lastHit.h + 14, 'Ha! Mine.', '#ffffff', 1.6);
    ach('lose', 'Lost a ball. It happens');
    heckle('lose');
    if (G.secondWind > 0) {
      G.secondWind--; sfx.net();
      say(W / 2, H / 2, 'Second Wind!', '#6ee7ff', 1.4, true);
      serve(); return;
    }
    if (pact('coinop')) {
      // Coin-Op Paddle: the next ball is bought. The fee counts as spent, so that the price index does not fall.
      const fee = ballFee(G.lost - 1);
      sfx.lose(); shake(10); flashScreen('#ff2a4d', 0.3); buzz(90); G.fx = noFx();
      if (run.coins < fee) { run.lives = 0; gameOver(); return; }
      run.coins -= fee; run.spent += fee;
      say(W / 2, H / 2, `🕹️ INSERT COIN: −${fee}`, '#ffd23f', 1.4, true);
      serve(); return;
    }
    run.lives--; sfx.lose();
    if (run.lives === 1) { G.heckled.lastLife = false; G.heckle = null; heckle('lastLife'); } shake(12); flashScreen('#ff2a4d', 0.35); buzz(90);
    G.fx = noFx();
    if (run.lives <= 0) { gameOver(); return; }
    say(W / 2, H / 2, 'Ball lost!', '#ff6b8b', 1.2, true);
    if (pact('cat')) spillCoins(CAT_SPILL, '🐈 The cat knocks your coins off!');
    if (pact('hoard')) spillCoins(SNEEZE, '🐉 ACHOO!');
    serve();
  }

  // ---------- the clock ----------
  // From level FROM.clock each level has a clock. A level that is not clear when the clock runs out pays no bonus,
  // and the bricks crumble fast, without loot. Before that level the bricks crumble slowly, as a quiet helping hand.
  // When few bricks are left, balls home in on them. On the first three levels they home in sooner.
  const clockOn = () => G.safari || (G.level >= FROM.clock && !pact('sunday'));
  const timeLeft = () => Math.max(0, G.par - G.clock);
  function updateOvertime(dt) {
    if (G.clearT >= 0 || !G.started || G.safari) return;
    pennyDrop();
    const left = timeLeft();
    if (clockOn() && left > 0 && left <= 10 && Math.ceil(left) < G.lastTick) { G.lastTick = Math.ceil(left); sfx.tick(); A.rush(left); heckle('timeLow'); }
    if (left <= 0 && relic('snooze') && !G.snoozed && clockOn()) {
      G.snoozed = true; G.par += 20;
      for (const k of G.bricks) if (hurtable(k)) { k.hp = Math.ceil(k.hp * 1.5); k.maxhp = Math.max(k.maxhp, k.hp); }
      say(W / 2, H * 0.5, 'ZZZ... +20 s. Grumpy bricks', '#c9d0ff', 2.2, true); sfx.teleport();
      return;
    }
    if (left <= 0) {
      if (!G.crumbling) {
        G.crumbling = true; G.timeUp = clockOn();
        if (G.timeUp) { say(W / 2, H * 0.5, "TIME'S UP! No bonus pay", '#ff6b3d', 2.4, true); sfx.warn(); flashScreen('#ff2a4d', 0.3); shake(8); buzz([60, 40, 60]); }
        else say(W / 2, H * 0.5, 'The bricks start to crumble', '#ffd6a0', 2.2);
      }
      G.crumbleT -= dt;
      if (G.crumbleT <= 0) {
        G.crumbleT = G.timeUp ? 0.8 : 2;
        const share = G.timeUp ? 0.25 : 0.12;
        G.noLoot = G.timeUp;
        for (const b of G.bricks) if (b.alive && b.type !== 'stone') { b.hp -= Math.max(1, Math.ceil(b.maxhp * share)); b.flash = 0.1; if (b.hp <= 0) { b.byBall = false; destroyBrick(b); } }
        G.noLoot = false;
        if (G.boss && !G.boss.dead) damageBoss(Math.ceil(G.boss.maxhp * (G.timeUp ? 0.1 : 0.05)), true);
        G.shake = Math.max(G.shake, 3);
      }
    }
    G.seekT = !G.boss && destructibleLeft() <= seekFrom() ? G.seekT + dt : 0;
  }
  // The last fifth of a level's bricks (at least 5) pulls the balls, so that the end of a level does not drag.
  const seekFrom = () => (G.level <= 3 ? 8 : Math.max(5, Math.ceil(G.brick0 * 0.2)));
  function steerBall(b, dt) {
    if (G.seekT < (G.level <= 3 ? 0.5 : 1.5) || b.y > PADDLE_Y - 120) return;
    // a turtle takes no damage from below: the balls go for other bricks first, and for the air above a turtle last
    const all = G.bricks.filter((k) => k.alive && k.type !== 'stone'), plain = all.filter((k) => k.type !== 'turtle');
    let best = null, bd = Infinity;
    for (const k of plain.length ? plain : all) { const d = Math.hypot(k.x + k.w / 2 - b.x, k.y + k.h / 2 - b.y); if (d < bd) { bd = d; best = k; } }
    if (!best) return;
    // The pull works on a ball that goes up, so that a ball on its way down is easy to read. A turtle, and a brick
    // that has stone below it, take a hit from above only: a ball that is above such a brick keeps the pull.
    const roofed = best.type === 'turtle' || G.bricks.some((o) => o.alive && o.type === 'stone' && o.row < 90 && o.col === best.col && o.row === best.row + 1);
    if (b.vy > 0 && !(roofed && b.y < best.y)) return;
    let tx = best.x + best.w / 2, ty = best.y + best.h / 2;
    // to a turtle: past its side while below it, then down onto its shell
    if (best.type === 'turtle') { ty = best.y - BH; if (b.y > best.y + best.h) tx = best.col === 0 ? best.x + best.w + BW / 2 : best.col === COLS - 1 ? best.x - BW / 2 : b.x < tx ? best.x - BW / 2 : best.x + best.w + BW / 2; }
    const want = Math.atan2(ty - b.y, tx - b.x), cur = Math.atan2(b.vy, b.vx);
    let diff = want - cur; while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
    const a = cur + clamp(diff, -1.4 * dt, 1.4 * dt), sp = Math.hypot(b.vx, b.vy);
    b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp;
  }

  // ---------- guns ----------
  function overclock() { return (1 + 0.25 * lv('d_over') + 0.25 * techLv('t_dock')) * (G && G.botSurge > 0 ? (techLv('t_botbuff') >= 2 ? 3 : 2) : 1); }
  function brickAbove(x, slack = 0) {
    for (const k of G.bricks) if (hurtable(k) && x >= k.x - slack && x <= k.x + k.w + slack) return true;
    for (const f of G.foes) if (!gunProof(f) && Math.abs(f.x - x) <= f.r + slack) return true;
    if (G.boss && !G.boss.dead && bossXs(G.boss).some((bx) => Math.abs(bx - x) <= G.boss.w / 2 + slack)) return true;
    return false;
  }
  function anyTarget() { return G.bricks.some(hurtable) || G.foes.some((f) => !gunProof(f)) || (G.boss && !G.boss.dead); }
  // Targets are bricks (x, y = top left), foes (x, y = centre, r) or the boss (x = centre, y = top, kind).
  const centerOf = (o) => (o.r ? [o.x, o.y] : o.kind ? [o.x, o.y + o.h / 2] : [o.x + o.w / 2, o.y + o.h / 2]);
  const targetLive = (o) => (o.r || o.kind ? !o.dead : o.alive);
  function allTargets() {
    const out = G.bricks.filter(hurtable);
    for (const f of G.foes) if (!f.dead && !gunProof(f)) out.push(f);
    if (G.boss && !G.boss.dead) out.push(G.boss);
    return out;
  }
  function nearestTarget(x, y) {
    let best = null, bd = Infinity;
    for (const o of allTargets()) { const [cx, cy] = centerOf(o), d = Math.hypot(cx - x, cy - y); if (d < bd) { bd = d; best = o; } }
    return best;
  }
  function hitTarget(o, dmg) { if (o.r) damageFoe(o, dmg); else if (o.kind) damageBoss(dmg); else hitBrick(o, dmg, false); }

  const power = () => (1 + 0.1 * lv('power')) * (1 + 0.25 * lv('edge'));
  // Base damage, scaled by the gun level (30% per level), Hardened Rounds (35% per level) and Overcharge.
  const gunDmg = (d, gl = 1) => Math.max(1, Math.round(d * (1 + 0.3 * (gl - 1)) * (1 + 0.35 * lv('rounds')) * power() * (pact('glass') ? 1.5 : 1) * (techLv('t_combo') ? 1.25 : 1)));
  const clipSize = (g) => Math.max(1, Math.round(GUNS[g].clip * (1 + 0.25 * lv('belt'))));
  const reloadTime = (g) => GUNS[g].reload * Math.pow(RELOAD_CUT, lv('belt'));
  const overdrive = () => G.fx.over > 0;
  const ECHO_BASE = 6;
  // how far a shot pushes the paddle down, as a share of the squish of a ball bounce
  const RECOIL = { blaster: 0.2, scatter: 0.5, laser: 0.3, rocket: 0.8, arc: 0.3, saw: 0.7, duck: 0.8, yoyo: 0.4 };
  const liveBall = () => G.balls.find((b) => !b.stuck && !b.frog);
  // Hardened Rounds at the top level: Tungsten. A straight shot goes through one more brick.
  const tungsten = () => (lv('rounds') >= ITEM_BY_ID.rounds.max ? 1 : 0);
  const RAY_V = 700, SNEEZE_N = 20, DISCO_N = 8, BERTHA_K = 2, CIRCUIT_MAX = 10, MEGA_R = 26, MEGA_S = 3.5, RIDER_S = 5, RIDER_RAD = 38, RIDER_GAP = 0.15;
  // A ray: a short rainbow shot that goes through two bricks.
  function ray(x, y, a, dmg) {
    G.shots.push({ x, y, vx: Math.cos(a) * RAY_V, vy: Math.sin(a) * RAY_V, dmg, k: 'ray', life: 0.6, bounce: 1, pierce: 2, hit: new Set(), hue: Math.random() });
  }
  // The super shot of gun g at level l. See GUN_TEXT.
  function superShot(g, l) {
    const dmg = gunDmg(GUNS[g].dmg, l), px = paddle.x, py = PADDLE_Y - 4, b = liveBall();
    heckle('super', 'I sold you that. I regret nothing.');
    const call = (s2, x = px, y = PADDLE_Y - 40) => say(clamp(x, 80, W - 80), y, s2, GUNS[g].color, 1, true);
    if (g === 'blaster') {
      if (!anyTarget()) return;
      const ultra = l >= ULTRA_LV;
      for (const vx of ultra ? [-200, 0, 200] : [rand(-140, 140)]) {
        G.shots.push({ x: px, y: py - 8, vx: vx + rand(-30, 30), vy: -520, dmg: dmg * 2, k: 'pea', r: 9, life: 5, left: ultra ? 10 : 8, n: 0, cd: new Map(), spin: 0, apoc: ultra });
      }
      call(ultra ? 'PEA-POCALYPSE!' : 'LAST PEA!'); sfx.launch();
    } else if (g === 'scatter') {
      const x = b ? b.x : px, y = b ? b.y : py;
      if (l >= ULTRA_LV) {
        // Hay Fever: every ball sneezes, and then sneezes again
        const live = G.balls.filter((o) => !o.stuck && !o.frog).slice(0, 4);
        if (!live.length) sneeze(px, py, dmg);
        for (const o of live) { sneeze(o.x, o.y, dmg); after(0.3, () => { if (!o.dead && G.clearT < 0) sneeze(o.x, o.y, dmg, 0.16); }); }
        call('HAY FEVER!', x, y - 24);
      } else { sneeze(x, y, dmg); call('ACHOO!', x, y - 24); }
    } else if (g === 'laser') {
      if (!b) return;
      G.bolts.push({ pts: [[px, py], [b.x, b.y]], t: 0.25, T: 0.25, c: GUNS[g].color, straight: true });
      const n = l >= ULTRA_LV ? 2 * DISCO_N : DISCO_N;
      for (let i = 0; i < n; i++) ray(b.x, b.y, (i / n) * TAU + 0.2, dmg);
      if (l >= ULTRA_LV) { b.discoT = DISCO_S; b.discoDmg = dmg; b.discoAt = 0; }
      call(l >= ULTRA_LV ? 'DISCO BALL!' : 'PRISM!', b.x, b.y - 24); ring(b.x, b.y, 60, '#ffffff', 0.3, 4); sfx.laser(); flashScreen(GUNS[g].color, 0.12);
    } else if (g === 'rocket') {
      if (!anyTarget()) return;
      G.shots.push({ x: px, y: py, vx: 0, vy: -200, dmg: dmg * 3, k: 'rocket', rad: (52 + 8 * (l - 1)) * BERTHA_K, homing: true, cluster: true, big: true });
      if (l >= ULTRA_LV) {
        // Grand Finale: eight rockets from the floor, from left to right
        for (let i = 0; i < FINALE_N; i++) after(0.5 + i * 0.13, () => {
          if (G.clearT >= 0 || !anyTarget()) return;
          G.shots.push({ x: (W * (i + 0.5)) / FINALE_N, y: PADDLE_Y + 6, vx: 0, vy: -420, dmg, k: 'rocket', rad: 52, homing: true, cluster: true, safeT: 0.15 }); sfx.rocket();
        });
      }
      call(l >= ULTRA_LV ? 'GRAND FINALE!' : 'BIG BERTHA!'); sfx.riser(); shake(5);
    } else if (g === 'arc') {
      coinCircuit(px, py, b, dmg * 2);
    } else if (g === 'saw') {
      if (!anyTarget()) return;
      for (const a of l >= ULTRA_LV ? [-0.45, 0.45] : [rand(-0.4, 0.4)]) {
        G.shots.push({ x: px, y: py - 10, vx: Math.sin(a) * 380, vy: -Math.cos(a) * 380, dmg, k: 'saw', life: MEGA_S, r: MEGA_R, cd: new Map(), spin: 0, mega: true, timber: l >= ULTRA_LV });
      }
      call(l >= ULTRA_LV ? 'TIMBER!' : 'MEGA SAW!'); sfx.saw(); shake(5);
    } else if (g === 'duck') {
      if (l >= ULTRA_LV && anyTarget()) migration(dmg);
      if (!b) return;
      b.duckT = RIDER_S; b.duckDmg = dmg; b.duckAt = 0;
      call(l >= ULTRA_LV ? 'MIGRATION!' : 'DUCK RIDER!', b.x, b.y - 24); sfx.quack(); ring(b.x, b.y, 40, GUNS[g].color, 0.3, 3);
    } else if (g === 'yoyo') {
      const hw = paddle.w / 2, offs = l >= ULTRA_LV ? [-hw - 36, -hw + 8, hw - 8, hw + 36] : [-hw + 8, hw - 8];
      let any = false;
      for (const o of offs) any = throwYoyo(l, o, l >= ULTRA_LV) || any;
      if (any) call(l >= ULTRA_LV ? 'SPIDER WEB!' : "CAT'S CRADLE!");
    }
  }
  const DISCO_S = 6, DISCO_GAP = 0.08, FINALE_N = 8, STATIC_S = 10, GOOSE_V = 150, GOOSE_GAP = 0.5, WEB_GAP = 0.22;
  // A ring of pellets from (x, y). turn = a turn of the ring, in parts of a full circle.
  function sneeze(x, y, dmg, turn = 0) {
    for (let i = 0; i < SNEEZE_N; i++) {
      const a = (i / SNEEZE_N + turn) * TAU;
      G.shots.push({ x, y, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560, dmg, k: 'scatter', life: 0.8, bounce: 1, pierce: 2, hit: new Set(), knock: true });
    }
    ring(x, y, 50, GUNS.scatter.color, 0.3, 4); sfx.raspberry(); shake(4);
  }
  // Hay Fever: the paddle sneezes a half ring upwards.
  function paddleSneeze() {
    const dmg = gunDmg(GUNS.scatter.dmg, lv('gun_scatter'));
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI + (i / 10) * Math.PI;
      G.shots.push({ x: paddle.x, y: PADDLE_Y - 6, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560, dmg, k: 'scatter', life: 1, bounce: 2, pierce: 2, hit: new Set(), knock: true });
    }
    say(paddle.x, PADDLE_Y - 40, 'ACHOO!', GUNS.scatter.color, 0.7); sfx.raspberry();
  }
  // Flak: a pellet that burns out pops into three small ones.
  function flak(s) {
    for (let i = 0; i < 3; i++) {
      const a = rand(0, TAU);
      G.shots.push({ x: s.x, y: s.y, vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, dmg: s.dmg, k: 'scatter', life: 0.28, pierce: 1, hit: new Set(), kid: true });
    }
    burst(s.x, s.y, GUNS.scatter.color, 3, 90);
  }
  // Disco Ball: the ball throws a ray at each brick that it hits.
  function discoRay(b) {
    if (G.time - b.discoAt < DISCO_GAP) return;
    b.discoAt = G.time; ray(b.x, b.y, rand(0, TAU), b.discoDmg); ray(b.x, b.y, rand(0, TAU), b.discoDmg);
  }
  // Static: the ball sets off a charged brick, and the brick zaps the bricks around it.
  function staticPop(k) {
    k.static = 0;
    const cx = k.x + k.w / 2, cy = k.y + k.h / 2, dmg = gunDmg(GUNS.arc.dmg, lv('gun_arc'));
    for (const o of G.bricks) {
      if (o === k || !hurtable(o) || Math.abs(o.x - k.x) > BW + GAP + 1 || Math.abs(o.y - k.y) > BH + GAP + 1) continue;
      G.bolts.push({ pts: [[cx, cy], centerOf(o)], t: 0.18, T: 0.18 });
      hitBrick(o, dmg, false);
    }
    sfx.zap(); say(cx, cy - 12, 'ZAP!', GUNS.arc.color, 0.5);
  }
  // Thunderhead: the cloud at the top of the field. Each paddle bounce calls three bolts from it.
  const cloudX = () => W / 2 + Math.sin(G.time * 0.45) * 150;
  const thunderhead = () => lv('gun_arc') >= ULTRA_LV && !holstered() && !G.safari;
  function cloudStrike() {
    const all = allTargets();
    if (!all.length || G.clearT >= 0) return;
    const x = cloudX(), o = flared() || all.reduce((p, q) => (Math.abs(centerOf(q)[0] - x) + rand(0, 120) < Math.abs(centerOf(p)[0] - x) + rand(0, 120) ? q : p));
    const [ox, oy] = centerOf(o);
    G.bolts.push({ pts: [[x, HUD_H + 34], [(x + ox) / 2 + rand(-18, 18), (HUD_H + 34 + oy) / 2], [ox, oy]], t: 0.22, T: 0.22, c: '#fff6a0' });
    hitTarget(o, gunDmg(GUNS.arc.dmg, lv('gun_arc')) * 2); sfx.zap();
  }
  // Migration: seven ducks cross the field in a V, high above the bricks, and drop eggs.
  function migration(dmg) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    for (let i = -3; i <= 3; i++) {
      G.shots.push({ k: 'goose', x: (dir > 0 ? -20 : W + 20) - dir * Math.abs(i) * 24, y: HUD_H + 14 + (i + 3) * 2, vx: dir * GOOSE_V, vy: 0, dmg, cd: 0.2 + Math.abs(i) * 0.08, t: i });
    }
    sfx.quack(); after(0.3, () => sfx.quack());
  }
  function updateGoose(s, dt) {
    s.x += s.vx * dt; s.t += dt; s.cd -= dt;
    if ((s.vx > 0 && s.x > W + 30) || (s.vx < 0 && s.x < -30)) { s.dead = true; return; }
    if (s.cd > 0 || s.x < 12 || s.x > W - 12 || G.clearT >= 0 || !brickAbove(s.x, 2)) return;
    s.cd = GOOSE_GAP;
    G.shots.push({ x: s.x, y: s.y + 8, vx: 0, vy: 40, dmg: s.dmg, k: 'duck', rad: 34, bounces: 0, first: false, spin: 0, small: true, egg: true });
  }
  // Spider Web: the strings between the web yo-yos cut the bricks and the monsters that they cross.
  function webCut(dt) {
    G.webT = (G.webT || 0) - dt;
    if (G.webT > 0) return;
    const ys = G.shots.filter((s) => s.k === 'yoyo' && s.web && !s.dead && s.y < PADDLE_Y - 40).sort((p, q) => p.x - q.x);
    if (ys.length < 2) return;
    G.webT = WEB_GAP;
    const cut = new Set();
    for (let i = 0; i + 1 < ys.length; i++) {
      const p = ys[i], q = ys[i + 1], n = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 8);
      for (let j = 0; j <= n; j++) {
        const x = p.x + ((q.x - p.x) * j) / n, y = p.y - p.r - 3 + ((q.y - q.r - p.y + p.r) * j) / n;
        for (const k of G.bricks) if (hurtable(k) && x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h) cut.add(k);
        const f = foeAt(x, y, 2); if (f && !gunProof(f)) cut.add(f);
      }
    }
    for (const o of cut) hitTarget(o, ys[0].dmg);
  }
  // Coin Circuit: one bolt from the paddle through the ball and then through the coins that lie on bricks. Each of
  // these bricks takes the damage. With no coin on a brick the bolt takes the bricks that are nearest to the ball.
  function coinCircuit(px, py, b, dmg) {
    const pts = [[px, py]], coins = G.coins.filter((c) => c.on && !c.dead && hurtable(c.on)).slice(0, CIRCUIT_MAX);
    if (b) pts.push([b.x, b.y]);
    let [cx, cy] = pts[pts.length - 1];
    const bricks = coins.length ? coins.map((c) => c.on) : G.bricks.filter(hurtable).sort((p, q) => Math.hypot(...centerOf(p).map((v, i) => v - [cx, cy][i])) - Math.hypot(...centerOf(q).map((v, i) => v - [cx, cy][i]))).slice(0, 6);
    if (!bricks.length) return;
    for (const c of coins) pts.push([c.x, c.y]);
    if (!coins.length) for (const k of bricks) pts.push(centerOf(k));
    for (const k of new Set(bricks)) hitBrick(k, dmg, false);
    G.bolts.push({ pts, t: 0.5, T: 0.5, c: '#ffe94a' });
    say(W / 2, PADDLE_Y - 40, coins.length ? 'COIN CIRCUIT!' : 'OVERLOAD!', '#ffe94a', 1, true); sfx.zap(); shake(5); flashScreen('#ffe94a', 0.12);
  }
  // The duck that rides ball b blasts at each brick that the ball hits.
  function riderBlast(b) {
    if (G.time - b.duckAt < RIDER_GAP) return;
    b.duckAt = G.time;
    explode(b.x, b.y, RIDER_RAD, b.duckDmg, '#ffe94a', true); sfx.quack(); say(b.x, b.y - 18, 'QUACK!', '#ffe94a', 0.5);
  }
  // The Yo-Yo. off = its place on the paddle, from the centre.
  const YOYO_UP = 440, YOYO_DOWN = 560, YOYO_OUT = 1.3, YOYO_SLEEP = 1.5, YOYO_REACH = 10, YOYO_LOOP = 52;
  function throwYoyo(l, off, web = false) {
    if (!anyTarget() && !G.coins.some((c) => c.on)) return false;
    G.shots.push({ k: 'yoyo', x: paddle.x + off, y: PADDLE_Y - 12, off, out: YOYO_OUT + (l >= 4 ? YOYO_SLEEP : 0), r: l >= 2 ? 12 : 9, dmg: gunDmg(GUNS.yoyo.dmg, l),
      gap: l >= 2 ? 0.1 : 0.16, cap: 3 + l + (l >= 4 ? 4 : 0), coins: [], cd: new Map(), spin: 0, atw: l >= 3, walks: l >= 5 ? 2 : 0, web });
    sfx.launch();
    return true;
  }
  function updateYoyo(y, dt) {
    y.spin += dt * 26;
    y.x += (clamp(paddle.x + y.off, y.r, W - y.r) - y.x) * Math.min(1, dt * 7);
    for (const c of G.coins) {
      if (c.dead || c.fat || y.coins.length >= y.cap || Math.hypot(c.x - y.x, c.y - y.y) > y.r + YOYO_REACH) continue;
      c.dead = true; c.on = null; y.coins.push(c); sfx.steal();
    }
    const fresh = (o) => { const t = y.cd.get(o); if (t != null && G.time - t < y.gap) return false; y.cd.set(o, G.time); return true; };
    if (y.out <= 0 || G.clearT >= 0) {
      y.y += YOYO_DOWN * dt;
      if (y.y < PADDLE_Y - 12) return;
      y.dead = true; paddle.squish = Math.max(paddle.squish, 0.4);
      for (const c of y.coins) { c.x = y.x; c.y = PADDLE_Y - 10; collectCoin(c); }
      return;
    }
    y.out -= dt;
    let stop = y.y <= HUD_H + y.r;
    for (const k of G.bricks) {
      if (!k.alive || y.x + y.r < k.x || y.x - y.r > k.x + k.w || y.y - y.r > k.y + k.h || y.y + y.r < k.y) continue;
      stop = true;
      if (!hurtable(k)) { y.out = Math.min(y.out, 0.15); continue; }
      // Around the World: one loop at the first brick
      if (y.atw) {
        y.atw = false; y.loopT = 0.35; sfx.saw();
        for (const o of G.bricks) if (o !== k && hurtable(o) && Math.hypot(o.x + o.w / 2 - y.x, o.y + o.h / 2 - y.y) < YOYO_LOOP) hitBrick(o, y.dmg * 2, false);
      }
      if (!fresh(k)) continue;
      const broke = hitBrick(k, y.dmg, false); burst(y.x, y.y - y.r, GUNS.yoyo.color, 2, 110);
      if (combo('pulltoy') && G.time - (y.quackT || 0) > 0.4) { y.quackT = G.time; explode(y.x, y.y - y.r, 26, y.dmg, '#ffe94a', true); sfx.quack(); }
      if (broke && combo('spintop') && (y.climbs = (y.climbs || 0) + 1) <= 2) stop = false;
      // Walk the Dog: on to the next column that has a brick
      if (broke && y.walks > 0) {
        const side = (d) => G.bricks.some((o) => hurtable(o) && Math.abs(o.x + o.w / 2 - (y.x + d * (BW + GAP))) < BW / 2);
        const d = side(1) && side(-1) ? (Math.random() < 0.5 ? 1 : -1) : side(1) ? 1 : side(-1) ? -1 : 0;
        if (d) { y.walks--; y.off += d * (BW + GAP); say(y.x, y.y - 16, 'WALK!', GUNS.yoyo.color, 0.5); }
      }
    }
    if (y.loopT > 0) y.loopT -= dt;
    for (const f of G.foes) if (!f.dead && !gunProof(f) && Math.hypot(f.x - y.x, f.y - y.y) < f.r + y.r && fresh(f)) damageFoe(f, y.dmg);
    if (bossAt(y.x, y.y, y.r)) { stop = true; if (fresh(G.boss)) damageBoss(y.dmg); }
    if (!stop) y.y -= YOYO_UP * dt;
  }
  // The holster dare: guns and drones stay off for the level.
  const holstered = () => (run.dare === 'holster' || relic('pacifist')) && !G.safari;
  function updateGuns(dt) {
    const active = G.balls.some((b) => !b.stuck) && G.clearT < 0 && !holstered();
    const px = paddle.x, py = PADDLE_Y - 4;
    for (const g in GUNS) {
      const l = lv('gun_' + g); if (!l) continue;
      if (G.reload[g] > 0) {
        G.reload[g] -= dt * (overdrive() ? 4 : pact('espresso') ? 0 : RELOAD_IDLE);
        if (G.reload[g] <= 0) { G.clip[g] = clipSize(g); if (active) sfx.reload(); }
        continue;
      }
      G.gunCd[g] -= dt;
      if (!active || G.gunCd[g] > 0 || !fireGun(g, l, px, py)) continue;
      if (!overdrive() && --G.clip[g] <= 0) {
        G.reload[g] = reloadTime(g);
        if (setById('gunsmith')) for (const t of [0.1, 0.2]) after(t, () => { if (G.clearT < 0) fireGun(g, l, paddle.x, PADDLE_Y - 4); });
        G.clipN[g] = (G.clipN[g] || 0) + 1;
        if (l >= SUPER_LV) after(0.25, () => { if (G.clearT < 0) superShot(g, l); });
      }
      G.gunCd[g] = GUNS[g].rate * Math.pow(0.9, l - 1) * (overdrive() ? 0.5 : 1);
      // Echo Chamber: each ECHO_BASE - level shots, the gun fires twice
      if (lv('echo') && ++G.echoN % (ECHO_BASE - lv('echo')) === 0) {
        after(0.14, () => { if (G.clearT < 0 && fireGun(g, l, paddle.x, PADDLE_Y - 4)) ring(paddle.x, PADDLE_Y, 26, GUNS[g].color, 0.25, 2); });
      }
      // Tech: Overbarrel — chance to fire a bonus double-barrel round
      if (techLv('t_twin') && Math.random() < techLv('t_twin') * 0.2) {
        after(0.08, () => { if (G.clearT < 0) fireGun(g, l, paddle.x, PADDLE_Y - 4); });
      }
      paddle.squish = Math.max(paddle.squish, RECOIL[g]);
      burst(px, py, GUNS[g].color, 3, 90); ring(px, py - 2, 10, GUNS[g].color, 0.12, 2);
    }
  }
  // Fires gun g at level l. Returns false when there is nothing to shoot at.
  function fireGun(g, l, px, py) {
    const smart = techLv('t_homing') && G.clip[g] <= techLv('t_homing') + 1;
    const dmg = Math.round(gunDmg(GUNS[g].dmg, l) * (smart ? 1 + 0.4 * techLv('t_homing') : 1));
    if (smart) burst(px, py - 6, '#ffe680', 4, 120);
    if (g === 'blaster') {
      const xl = px - paddle.w / 2 + 6, xr = px + paddle.w / 2 - 6;
      if (!(brickAbove(xl) || brickAbove(xr) || (l >= 3 && brickAbove(px)))) return false;
      // Tracer: each fourth volley is fat peas
      const fat = l >= 2 && (G.peaN = (G.peaN || 0) + 1) % 4 === 0;
      for (const x of l >= 3 ? [xl, px, xr] : [xl, xr]) {
        G.shots.push({ x, y: py, vx: 0, vy: -720, dmg: fat ? dmg * 2 : dmg, k: g, pierce: 1 + tungsten() + (fat ? 1 : 0), hit: new Set(), pop: l >= 5, fat, rico: l >= 4 });
        burst(x, py, GUNS[g].color, 2, 80);
      }
      sfx.shot();
    } else if (g === 'laser') {
      const xs = l >= 5 ? [-16, 0, 16] : l >= 3 ? [-10, 10] : [0];
      if (!xs.some((o) => brickAbove(px + o))) return false;
      for (const o of xs) G.shots.push({ x: px + o, y: py, vx: 0, vy: -900, dmg, k: g, pierce: 3 + (l - 1) + tungsten(), hit: new Set(), refract: l >= 5, mirror: l >= 2 });
      // Sweep: two slanted beams that bounce off the walls
      if (l >= 4) for (const d of [-1, 1]) G.shots.push({ x: px + d * 6, y: py, vx: d * 330, vy: -840, dmg, k: g, pierce: 3 + (l - 1) + tungsten(), hit: new Set(), bounce: 2, life: 1.6 });
      if (combo('glitter')) for (const a of [-0.25, 0, 0.25]) ray(px, py, a - Math.PI / 2, dmg);
      sfx.laser();
    } else if (g === 'rocket') {
      if (l >= 3 ? !anyTarget() : !brickAbove(px, 30)) return false;
      // Double barrel: two rockets, side by side
      for (const o of l >= 2 ? [-12, 12] : [0]) G.shots.push({ x: px + o, y: py, vx: o * 4, vy: -380, dmg, k: g, rad: 52 + 8 * (l - 1), homing: l >= 3, cluster: l >= 5, reuse: l >= 4 });
      sfx.rocket();
    } else if (g === 'scatter') {
      if (!anyTarget()) return false;
      const fan = (n, turn = 0) => {
        for (let i = 0; i < n; i++) {
          const a = -0.55 + (1.1 * i) / (n - 1) + turn;
          G.shots.push({ x: paddle.x, y: py, vx: Math.sin(a) * 620, vy: -Math.cos(a) * 620, dmg, k: g, life: l >= 2 ? 1.2 : 0.75, bounce: l >= 2 ? 2 : 0, pierce: (l >= 5 ? 2 : 1) + tungsten(), hit: new Set(), knock: l >= 5, flak: l >= 4 });
        }
        sfx.shot();
      };
      fan(5 + (l - 1));
      // Double tap: a second, smaller fan between the pellets of the first
      if (l >= 3) after(0.13, () => { if (G.clearT < 0) fan(4 + (l - 1), 0.55 / (4 + l)); });
    } else if (g === 'arc') {
      if (!anyTarget()) return false;
      const used = new Set(), chains = l >= 5 ? 3 : l >= 3 ? 2 : 1;
      // Live Wire: each second shot goes through the ball. Tesla Saw: a shot goes through a saw disc.
      const b = l >= 5 && ++G.arcN % 2 === 0 ? liveBall() : null, saw = !b && combo('tesla') ? G.shots.find((o) => o.k === 'saw') : null, yo = !b && !saw && combo('livestring') ? G.shots.find((o) => o.k === 'yoyo' && o.y < PADDLE_Y - 40) : null, via = b || saw || yo;
      if (saw) saw.zapT = 0.4;
      const o = { fork: l >= 2, charge: l >= 4, rod: true };
      for (let c = 0; c < chains; c++) {
        if (via) arcZap(via.x, via.y, 3 + (l - 1) + (saw ? 2 : 0), dmg, used, [px, py], o);
        else arcZap(px + (c - (chains - 1) / 2) * 16, py, 3 + (l - 1), dmg, used, null, o);
      }
    } else if (g === 'saw') {
      if (!anyTarget()) return false;
      for (const a of l >= 5 ? [-0.45, 0.45] : [rand(-0.5, 0.5)]) {
        G.shots.push({ x: px, y: py - 6, vx: Math.sin(a) * 430, vy: -Math.cos(a) * 430, dmg, k: g, life: 4 + 0.5 * l + (l >= 3 ? 1.5 : 0), r: l >= 3 ? 13 : 9, cd: new Map(), spin: 0, rev: l >= 5, sparks: l >= 2, split: l >= 4 });
      }
      sfx.saw();
    } else if (g === 'yoyo') {
      if (!throwYoyo(l, 0)) return false;
    } else if (g === 'duck') {
      const targets = allTargets();
      if (!targets.length) return false;
      // a high lob: the duck flies over everything on the way up and lands on the target
      const [tx, ty] = centerOf(flared() || pick(targets)), apex = HUD_H + 16, v0 = Math.sqrt(2 * DUCK_G * (py - apex));
      const flight = v0 / DUCK_G + Math.sqrt((2 * Math.max(10, ty - apex)) / DUCK_G);
      G.shots.push({ x: px, y: py, vx: (tx - px) / flight, vy: -v0, dmg, k: g, rad: l >= 5 ? 60 : 44, bounces: 1 + (l >= 2 ? 1 : 0) + (l >= 5 ? 1 : 0), first: true, spin: 0, kids: l >= 3, knock: l >= 2, pad: l >= 4, kidBounce: l >= 5 ? 1 : 0 });
      sfx.launch();
    }
    return true;
  }
  const DUCK_G = 900;
  // from = a point before (x, y) that the bolt comes from.
  // o.fork = the end of the chain splits in two. o.charge = a struck brick stays charged (Static).
  function arcZap(x, y, jumps, dmg, used, from, o = {}) {
    const pts = from ? [from, [x, y]] : [[x, y]]; let cx = x, cy = y;
    for (let j = 0; j < jumps; j++) {
      // the first jump goes to the flare
      let best = j === 0 && flared() && !used.has(flared()) ? flared() : null, bd = best ? 0 : Infinity;
      for (const o of best ? [] : allTargets()) {
        if (used.has(o)) continue;
        const [ox, oy] = centerOf(o), d = Math.hypot(ox - cx, oy - cy);
        if (j > 0 && d > 140) continue;
        if (d < bd) { bd = d; best = o; }
      }
      if (!best) break;
      used.add(best); [cx, cy] = centerOf(best); pts.push([cx, cy]);
      hitTarget(best, dmg);
      if (o.charge && best.alive && best.w) best.static = G.time + STATIC_S;
    }
    if (pts.length > (from ? 2 : 1)) { G.bolts.push({ pts, t: 0.18, T: 0.18 }); sfx.zap(); }
    else return;
    if (o.rod && combo('rod')) G.shots.push({ x: cx, y: cy - BH / 2 - 2, vx: 0, vy: -900, dmg, k: 'laser', pierce: 3, hit: new Set() });
    if (!o.fork) return;
    const near = allTargets().filter((q) => !used.has(q) && Math.hypot(centerOf(q)[0] - cx, centerOf(q)[1] - cy) < 110).slice(0, 2);
    for (const q of near) {
      used.add(q); G.bolts.push({ pts: [[cx, cy], centerOf(q)], t: 0.18, T: 0.18 });
      hitTarget(q, dmg);
      if (o.charge && q.alive && q.w) q.static = G.time + STATIC_S;
    }
  }
  function rocketBoom(s, x, y, scale = 1) {
    explode(x, y, s.rad * scale, s.dmg, '#ffb14a');
    // Reusable: the casing falls back down
    if (s.reuse && G.clearT < 0) G.shots.push({ k: 'casing', x, y, vx: rand(-50, 50), vy: -160, dmg: s.dmg, rad: s.rad, cluster: s.cluster, spin: 0 });
    if (s.big) {
      G.hitstop = Math.max(G.hitstop, 0.12); shake(14); ring(x, y, s.rad * 2, '#ffffff', 0.5, 5); flashScreen('#ffb14a', 0.3); buzz(60);
      for (const c of G.coins) if (Math.hypot(c.x - x, c.y - y) < s.rad * 1.5) hop(c);
      for (let i = 0; i < 8; i++) after(0.12 + i * 0.04, () => explode(x + Math.cos(i * TAU / 8) * s.rad * 0.9, y + Math.sin(i * TAU / 8) * s.rad * 0.9, 30, Math.ceil(s.dmg / 3), '#ffb14a', true));
    }
    if (!s.cluster) return;
    // Firework: sparks that fall and hurt what they land on
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.5;
      G.shots.push({ x, y, vx: Math.cos(a) * 230, vy: Math.sin(a) * 230, dmg: Math.ceil(s.dmg / 2), k: 'spark', life: 1.6, safeT: 0.2, hue: i / 5 });
    }
  }
  // The empty casing of a Reusable rocket. The paddle catches it, and it flies again as a rocket.
  function updateCasing(s, dt) {
    s.vy += 420 * dt; s.x = clamp(s.x + s.vx * dt, 8, W - 8); s.y += s.vy * dt; s.spin += dt * 9;
    if (s.y < PADDLE_Y - 10) return;
    s.dead = true;
    if (Math.abs(s.x - paddle.x) > paddle.w / 2 + 10 || G.clearT >= 0 || !anyTarget()) return;
    G.shots.push({ x: s.x, y: PADDLE_Y - 8, vx: 0, vy: -420, dmg: s.dmg, k: 'rocket', rad: s.rad, homing: true, cluster: s.cluster });
    paddle.squish = Math.max(paddle.squish, 0.8); sfx.rocket(); say(s.x, PADDLE_Y - 40, 'AGAIN!', GUNS.rocket.color, 0.7);
  }
  function steer(s, dt) {
    if (s.k === 'rocket' && flared()) s.target = flared();
    if (!s.target || !targetLive(s.target)) s.target = nearestTarget(s.x, s.y);
    if (!s.target) return;
    const [tx, ty] = centerOf(s.target), sp = Math.hypot(s.vx, s.vy), cur = Math.atan2(s.vy, s.vx);
    let diff = Math.atan2(ty - s.y, tx - s.x) - cur;
    while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
    const a = cur + clamp(diff, -4 * dt, 4 * dt);
    s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp;
  }
  // The saw bounces like a ball that never falls. It cuts through bricks that it destroys.
  function updateSaw(s, dt) {
    s.life -= dt; s.spin += dt * 22;
    if (s.zapT > 0) s.zapT -= dt;
    if (s.life <= 0) {
      s.dead = true; burst(s.x, s.y, '#ffd6a0', 8, 140);
      if (s.boom && G.clearT < 0) explode(s.x, s.y, s.boom, s.boomDmg, '#ffb14a');
      // Splinter: two small discs. Timber: six.
      const n = s.timber ? 6 : s.split ? 2 : 0;
      for (let i = 0; i < n && G.clearT < 0; i++) {
        const a = (i / n) * TAU + rand(0, 1);
        G.shots.push({ x: s.x, y: s.y, vx: Math.cos(a) * 400, vy: Math.sin(a) * 400, dmg: s.dmg, k: 'saw', life: s.timber ? 2.6 : 2, r: s.timber ? 9 : 7, cd: new Map(), spin: 0 });
      }
      if (n) sfx.saw();
      return;
    }
    s.x += s.vx * dt; s.y += s.vy * dt;
    let wall = 0;
    if (s.x < s.r) { s.x = s.r; s.vx = Math.abs(s.vx); wall = 1; } if (s.x > W - s.r) { s.x = W - s.r; s.vx = -Math.abs(s.vx); wall = -1; }
    if (s.y < HUD_H + s.r) { s.y = HUD_H + s.r; s.vy = Math.abs(s.vy); wall = wall || 2; }
    // Sparks: two sparks fly off the wall and fall on the bricks
    if (wall && s.sparks) for (let i = 0; i < 2; i++) {
      G.shots.push({ x: s.x, y: s.y, vx: (wall === 2 ? rand(-1, 1) : wall * rand(0.3, 1)) * 200, vy: rand(-220, -60), dmg: Math.ceil(s.dmg / 2), k: 'spark', life: 1.4, safeT: 0.1, hue: Math.random() });
    }
    if (s.y > PADDLE_Y - 30) {
      s.y = PADDLE_Y - 30; s.vy = -Math.abs(s.vy);
      // a disc that comes down on the paddle gets a new spin
      if (s.rev && Math.abs(s.x - paddle.x) < paddle.w / 2 + s.r) {
        const v = Math.min(1.12, 640 / Math.hypot(s.vx, s.vy));
        s.vx *= v; s.vy *= v; s.life += 1.5; paddle.squish = 1; sfx.saw(); say(s.x, PADDLE_Y - 44, 'REV!', '#ffd6a0', 0.6);
      }
    }
    const gap = s.mega ? 0.12 : 0.3;
    const fresh = (o) => { const t = s.cd.get(o); if (t != null && G.time - t < gap) return false; s.cd.set(o, G.time); return true; };
    for (const k of G.bricks) {
      if (!k.alive) continue;
      const cx = clamp(s.x, k.x, k.x + k.w), cy = clamp(s.y, k.y, k.y + k.h), dx = s.x - cx, dy = s.y - cy;
      if (dx * dx + dy * dy > s.r * s.r || !fresh(k)) continue;
      burst(cx, cy, '#ffd6a0', 3, 120);
      const broke = hitBrick(k, s.dmg, false);
      // Pea-pocalypse: the brick fires a pea straight up
      if (s.apoc) G.shots.push({ x: k.x + k.w / 2, y: k.y - 2, vx: 0, vy: -720, dmg: Math.ceil(s.dmg / 2), k: 'blaster', pierce: 2, hit: new Set([k]), fat: true });
      if (s.k === 'pea') { sfx.ping(s.n++); if (--s.left <= 0) { s.dead = true; burst(s.x, s.y, GUNS.blaster.color, 10, 160); return; } }
      if (broke && s.k === 'saw' && combo('splinters')) {
        const a0 = Math.atan2(-s.vy, -s.vx);
        for (const o of [-0.5, 0, 0.5]) G.shots.push({ x: s.x, y: s.y, vx: Math.cos(a0 + o) * 560, vy: Math.sin(a0 + o) * 560, dmg: s.dmg, k: 'scatter', life: 0.6, pierce: 1, hit: new Set([k]) });
      }
      if (s.k === 'pea') { /* the pea bounces on */ } else if (broke || (s.mega && k.type !== 'stone')) continue;
      if (Math.abs(dx) > Math.abs(dy)) s.vx = Math.sign(dx || 1) * Math.abs(s.vx); else s.vy = Math.sign(dy || 1) * Math.abs(s.vy);
    }
    for (const f of G.foes) if (!f.dead && Math.hypot(f.x - s.x, f.y - s.y) < f.r + s.r && fresh(f)) damageFoe(f, s.dmg);
    if (bossAt(s.x, s.y, s.r) && fresh(G.boss)) { damageBoss(s.dmg * 2); s.vy = Math.abs(s.vy); }
  }
  function updateDuck(s, dt) {
    s.vy += DUCK_G * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.spin += dt * 7;
    if (s.x < 10) { s.x = 10; s.vx = Math.abs(s.vx); } if (s.x > W - 10) { s.x = W - 10; s.vx = -Math.abs(s.vx); }
    if (s.y > PADDLE_Y - 20) {
      // Bounce Pad: the paddle sends the duck up again, once
      if (s.pad && Math.abs(s.x - paddle.x) < paddle.w / 2 + 10 && G.clearT < 0) {
        s.pad = false; s.y = PADDLE_Y - 20; s.vy = -Math.sqrt(2 * DUCK_G * (PADDLE_Y - HUD_H - 60)); s.vx = rand(-70, 70); s.bounces = Math.max(s.bounces, 0);
        paddle.squish = 1; sfx.quack(); say(s.x, PADDLE_Y - 40, 'BOING!', '#ffe94a', 0.7);
        return;
      }
      s.dead = true; burst(s.x, s.y, '#ffe94a', 6, 100); return;
    }
    if (s.vy < 0) return;
    let hit = !!foeAt(s.x, s.y, 8) || bossAt(s.x, s.y, 8);
    if (!hit) for (const k of G.bricks) if (k.alive && s.x > k.x - 6 && s.x < k.x + k.w + 6 && s.y > k.y - 8 && s.y < k.y + k.h) { hit = true; break; }
    if (!hit) return;
    explode(s.x, s.y, s.rad, s.dmg, '#ffe94a', !s.first);
    s.first = false;
    sfx.quack(); if (!s.egg) say(s.x, s.y - 18, s.small ? 'quack' : 'QUACK!', '#ffe94a', 0.7);
    if (s.knock) for (const c of G.coins) if (c.on && Math.hypot(c.x - s.x, c.y - s.y) < s.rad * 1.4) hop(c);
    if (!s.small && combo('eelduck')) arcZap(s.x, s.y, 3, s.dmg, new Set());
    if (!s.small && combo('duckdown')) for (let i = 0; i < 4; i++) G.shots.push({ x: s.x, y: s.y, vx: rand(-90, 90), vy: rand(60, 160), dmg: Math.ceil(s.dmg / 2), k: 'scatter', life: 1.3, pierce: 1, hit: new Set(), feather: true });
    if (s.kids) G.shots.push({ x: s.x, y: s.y - 8, vx: rand(-170, 170), vy: -330, dmg: Math.ceil(s.dmg / 2), k: 'duck', rad: 28, bounces: s.kidBounce || 0, first: false, spin: 0, small: true });
    if (combo('jetduck') && !s.small) G.shots.push({ x: s.x, y: s.y - 10, vx: 0, vy: -380, dmg: s.dmg, k: 'rocket', rad: 40, homing: true, safeT: 0.3 });
    if (s.bounces-- <= 0) { s.dead = true; return; }
    s.vy = -430; s.vx = rand(-150, 150);
  }
  // Combos of a straight shot and a saw disc: Disco Saw, Rocket Saw, Pea Mill. True when the shot is gone.
  function shotVsDisc(s) {
    const kind = s.k === 'laser' && combo('discosaw') ? 1 : s.k === 'rocket' && !s.big && combo('rocketsaw') ? 2 : s.k === 'blaster' && !s.kid && combo('peamill') ? 3 : 0;
    if (!kind) return false;
    const d = G.shots.find((o) => o.k === 'saw' && !o.dead && !(o.comboT > G.time) && Math.hypot(o.x - s.x, o.y - s.y) < o.r + 5);
    if (!d) return false;
    d.comboT = G.time + 0.25; s.dead = true;
    if (kind === 1) for (let i = 0; i < 4; i++) ray(d.x, d.y, d.spin + (i / 4) * TAU, s.dmg);
    else if (kind === 2 && !d.boom) {
      const v = Math.min(2, 860 / Math.hypot(d.vx, d.vy));
      d.vx *= v; d.vy *= v; d.boom = s.rad; d.boomDmg = s.dmg; say(d.x, d.y - 16, 'STRAPPED!', GUNS.rocket.color, 0.6);
    } else if (kind === 3) {
      const a0 = Math.atan2(d.vy, d.vx);
      for (const o of [-0.4, 0, 0.4]) G.shots.push({ x: d.x, y: d.y, vx: Math.cos(a0 + o) * 640, vy: Math.sin(a0 + o) * 640, dmg: s.dmg, k: 'scatter', life: 0.7, pierce: 1, hit: new Set() });
    }
    return true;
  }
  function updateShots(dt) {
    for (const s of G.shots) {
      if (s.k === 'saw' || s.k === 'pea') { updateSaw(s, dt); continue; }
      if (s.k === 'duck') { updateDuck(s, dt); continue; }
      if (s.k === 'yoyo') { updateYoyo(s, dt); continue; }
      if (s.k === 'goose') { updateGoose(s, dt); continue; }
      if (s.k === 'casing') { updateCasing(s, dt); continue; }
      if (s.homing) steer(s, dt);
      if (shotVsDisc(s)) continue;
      if (s.k === 'spark') s.vy += 520 * dt;
      if (s.safeT > 0) s.safeT -= dt;
      if (s.knock) for (const c of G.coins) if (c.on && Math.abs(c.x - s.x) < 12 && Math.abs(c.y - s.y) < 12) hop(c);
      if (s.k === 'rocket' && Math.random() < dt * 14) addPart({ k: 'spark', x: s.x + rand(-2, 2), y: s.y + 10, vx: rand(-15, 15), vy: 50, t: 0.35, T: 0.35, c: '#8b93b8', s: s.big ? 6 : 3 });
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.life != null) { s.life -= dt; if (s.life <= 0) { s.dead = true; if (s.flak) flak(s); } }
      // Ricochet: a pea comes back from the ceiling at an angle, once. Mirror: a beam comes back as two rays.
      if (s.y < HUD_H && s.rico) { s.rico = false; s.y = HUD_H; s.vy = Math.abs(s.vy) * 0.8; s.vx = (Math.random() < 0.5 ? -1 : 1) * rand(160, 420); s.bounce = 2; s.hit = new Set(); s.pierce = Math.max(s.pierce, 1); }
      if (s.y < HUD_H && s.mirror) { for (const a of [0.9, Math.PI - 0.9]) ray(s.x, HUD_H + 2, a, s.dmg); }
      if (s.bounce > 0) {
        if (s.x < 0 || s.x > W) { s.vx = -s.vx; s.x = clamp(s.x, 0, W); s.bounce--; }
        if (s.y < HUD_H) { s.vy = Math.abs(s.vy); s.y = HUD_H; s.bounce--; }
      }
      if (s.y < HUD_H || s.x < 0 || s.x > W || s.y > H) { s.dead = true; if (s.k === 'rocket') rocketBoom(s, s.x, Math.max(s.y, HUD_H), 0.6); continue; }
      const f = foeAt(s.x, s.y, 3);
      if (f && !(s.hit && s.hit.has(f))) {
        if (s.k === 'rocket') { rocketBoom(s, s.x, s.y); s.dead = true; continue; }
        damageFoe(f, s.dmg);
        if (!s.hit) { s.dead = true; continue; }
        s.hit.add(f);
        if (--s.pierce <= 0) { s.dead = true; continue; }
      }
      if (bossAt(s.x, s.y)) {
        if (s.k === 'rocket') rocketBoom(s, s.x, s.y); else damageBoss(s.dmg);
        s.dead = true; continue;
      }
      for (const e of G.eshots) if (!e.dead && Math.hypot(e.x - s.x, e.y - s.y) < e.r + 4) { e.dead = true; s.dead = true; burst(e.x, e.y, '#9cff57', 6, 100); }
      if (s.dead) continue;
      const color = GUNS[s.k] ? GUNS[s.k].color : '#ffffff';
      for (const k of G.bricks) {
        if (!k.alive || s.x < k.x - 2 || s.x > k.x + k.w + 2 || s.y < k.y || s.y > k.y + k.h + 6) continue;
        if (s.safeT > 0) continue;
        if (s.k === 'rocket') { rocketBoom(s, s.x, s.y); s.dead = true; break; }
        if (!s.hit) { hitBrick(k, s.dmg, false); burst(s.x, s.y, color, 3, 80); s.dead = true; break; }
        // piercing shots damage each brick once and stop at stone
        if (s.hit.has(k)) continue;
        s.hit.add(k);
        if (k.type === 'stone') { s.dead = true; k.flash = 0.12; break; }
        const broke = hitBrick(k, s.dmg, false); burst(s.x, s.y, color, 3, 80);
        if (s.fat && s.k === 'blaster' && combo('peaspark')) arcZap(s.x, s.y, 2, s.dmg, new Set([k]));
        // Popcorn: two small shots fly off sideways
        if (broke && s.pop) for (const d of [-1, 1]) G.shots.push({ x: s.x, y: k.y + k.h / 2, vx: d * 460, vy: -120, dmg: s.dmg, k: 'blaster', life: 0.45, pierce: 1, hit: new Set([k]), kid: true });
        if (--s.pierce <= 0) { s.dead = true; break; }
      }
      // Refract: a beam that stops at a brick splits into two rays that fly to the sides, below the brick
      if (s.dead && s.refract && s.y > HUD_H + 4) for (const a of [-2.9, -0.24]) ray(s.x, s.y + BH / 2, a, s.dmg);
    }
    webCut(dt);
    G.shots = G.shots.filter((s) => !s.dead);
    for (const b of G.bolts) b.t -= dt;
    G.bolts = G.bolts.filter((b) => b.t > 0);
  }

  // ---------- drones ----------
  function updateDrones(dt) {
    const oc0 = overclock();
    if (G.goalieCd > 0) G.goalieCd -= dt;
    if (holstered()) return;
    const active = G.balls.some((b) => !b.stuck) && G.clearT < 0;
    for (const d of G.drones) {
      // a drone with tea from the Tea Trolley works faster
      if (d.tea > 0) d.tea -= dt;
      const oc = oc0 * (d.tea > 0 ? 1.5 : 1);
      if (NEW_BOTS[d.type]) { NEW_BOTS[d.type](d, dt, oc, active); continue; }
      if (d.type === 'orbit') {
        d.a += dt * 2.2 * oc;
        d.x = paddle.x + Math.cos(d.a) * (paddle.w / 2 + 22); d.y = PADDLE_Y - 34 + Math.sin(d.a) * 16;
        d.cd -= dt;
        if (active && d.cd <= 0 && brickAbove(d.x)) {
          d.cd = 1.3 / oc;
          G.shots.push({ x: d.x, y: d.y - 6, vx: 0, vy: -640, dmg: gunDmg(1), k: 'orbit' });
        }
      } else if (d.type === 'hunter') {
        d.cd -= dt;
        if (flared()) d.target = flared();
        else if (!d.target || !d.target.alive) {
          const opts = G.bricks.filter(hurtable);
          d.target = opts.length ? pick(opts) : null;
        }
        let tx = W / 2, ty = 450;
        if (d.target && G.started) { tx = d.target.x + d.target.w / 2; ty = d.target.y + d.target.h + 6; }
        const dx = tx - d.x, dy = ty - d.y, dist = Math.hypot(dx, dy) || 1;
        const acc = 700 * oc;
        d.vx += (dx / dist) * acc * dt; d.vy += (dy / dist) * acc * dt;
        const vm = 230 * oc, v = Math.hypot(d.vx, d.vy);
        if (v > vm) { d.vx *= vm / v; d.vy *= vm / v; }
        d.x += d.vx * dt; d.y += d.vy * dt;
        if (d.target && G.started && dist < 18 && d.cd <= 0) {
          hitBrick(d.target, gunDmg(1), false); d.cd = 0.55 / oc; d.vx *= -0.6; d.vy = Math.abs(d.vy) + 120;
          if (!d.target.alive || Math.random() < 0.3) d.target = null;
        }
      } else if (d.type === 'collect') {
        if (!d.target || d.target.dead) {
          let bd = Infinity; d.target = null;
          for (const c of G.coins.concat(G.pus)) {
            // a coin that lies on a brick is out of reach for the collector too
            if (c.on || (c.claimed && c.claimed !== d)) continue;
            const dd = Math.hypot(c.x - d.x, c.y - d.y); if (dd < bd) { bd = dd; d.target = c; }
          }
          if (d.target) d.target.claimed = d;
        }
        const idx = G.drones.indexOf(d) % 2 ? 46 : -46;
        const tx = d.target ? d.target.x : paddle.x + idx, ty = d.target ? d.target.y : PADDLE_Y - 70;
        const dx = tx - d.x, dy = ty - d.y, dist = Math.hypot(dx, dy) || 1;
        const sp = Math.min(dist / dt, 320 * oc);
        d.x += (dx / dist) * sp * dt; d.y += (dy / dist) * sp * dt;
        if (d.target && dist < 16) {
          d.target.dead = true;
          if (d.target.k) collectPU(d.target); else collectCoin(d.target);
          d.target = null;
        }
      } else if (d.type === 'war') {
        d.t += dt; d.x += d.dir * 38 * oc * dt; d.cd -= dt;
        if (d.x < 40) d.dir = 1; else if (d.x > W - 40) d.dir = -1;
        if (!active || d.cd > 0) continue;
        let best = null, bd = 95;
        for (const k of G.bricks) {
          if (!k.alive || k.type === 'stone' || k.type === 'turtle') continue;
          const dd =Math.abs(k.x + k.w / 2 - d.x) + Math.abs(k.y + k.h / 2 - d.y) * 0.3;
          if (dd < bd) { bd = dd; best = k; }
        }
        if (!best) continue;
        d.cd = 3.4 / oc;
        const bx = best.x + best.w / 2, by = best.y + best.h / 2;
        G.bolts.push({ pts: [[d.x, d.y + 10], [bx, by]], t: 0.2, T: 0.2, c: '#7cf2ff' });
        explode(bx, by, 46, gunDmg(3), '#7cf2ff', true);
      } else if (d.type === 'ufo') {
        if (d.target && !d.target.alive) { d.target = null; d.beam = 0; }
        if (!d.target && active && (d.cd -= dt) <= 0) {
          // the saucer follows the player's aim: it takes the brick that a ball hit last
          const k = G.lastHit;
          d.target = k && hurtable(k) && !k.taken ? k : null;
          if (d.target) d.target.taken = true;
        }
        const side = G.drones.indexOf(d) % 2 ? 80 : -80;
        const tx = d.target ? d.target.x + d.target.w / 2 : paddle.x + side, ty = d.target ? d.target.y + d.target.h + 28 : PADDLE_Y - 150;
        const dx = tx - d.x, dy = ty - d.y, dist = Math.hypot(dx, dy) || 1, sp = Math.min(dist / dt, 260 * oc);
        d.x += (dx / dist) * sp * dt; d.y += (dy / dist) * sp * dt;
        if (!d.target || dist > 6) continue;
        d.beam += dt * oc;
        if (d.beam < 1) continue;
        const k = d.target;
        d.target = null; d.beam = 0; d.cd = 4 / oc; k.taken = false;
        say(k.x + k.w / 2, k.y, 'ZOOP!', '#7ee0ff', 0.7); sfx.teleport(); ring(k.x + k.w / 2, k.y + k.h / 2, 40, '#7ee0ff', 0.4);
        hitBrick(k, Math.ceil(k.maxhp * 0.5), false);
      } else if (d.type === 'goalie') {
        let tx = paddle.x, lowest = -1;
        for (const b of G.balls) if (!b.stuck && b.vy > 0 && b.y > lowest) { lowest = b.y; tx = b.x; }
        d.x += clamp(tx - d.x, -420 * oc * dt, 420 * oc * dt);
        d.x = clamp(d.x, 36, W - 36);
      }
    }
  }

  // ---------- the new bots ----------
  const coinsOn = (k) => G.coins.filter((c) => c.on === k && !c.dead && !c.fat);
  // the brick with the most coins on it; null when no coin lies on a brick
  function richest(skip) {
    const n = new Map();
    for (const c of G.coins) if (c.on && c.on.alive && !c.dead && !c.fat && c.on !== skip) n.set(c.on, (n.get(c.on) || 0) + 1);
    let best = null, bn = 0;
    for (const [k, v] of n) if (v > bn) { bn = v; best = k; }
    return best;
  }
  // the brick of a row whose top is under x
  const brickUnder = (x, row) => G.bricks.find((k) => k.alive && k.row === row && x >= k.x - 1 && x <= k.x + k.w + 1);
  // A bot that fell off the bricks. True when the fall is over; d.caught says whether the paddle has it.
  function fallBot(d, dt, g = 380) {
    d.vy = (d.vy || 0) + g * dt; d.y += d.vy * dt;
    if (d.y < PADDLE_Y - 14) return false;
    d.caught = Math.abs(d.x - paddle.x) < paddle.w / 2 + 14; d.vy = 0;
    if (d.caught) paddle.squish = Math.max(paddle.squish, 0.8);
    return true;
  }
  const botSay = (d, s, c = '#ffffff') => say(clamp(d.x, 70, W - 70), d.y - 20, s, c, 0.9);
  const eachBot = (type, fn) => { if (G && !holstered()) for (const d of G.drones) if (d.type === type) fn(d); };
  // every paddle bounce
  function botBounce(b) {
    eachBot('windup', (d) => { if (d.st === 'ride') d.wind++; });
    eachBot('pogo', (d) => {
      if (d.hop > 0) return;
      const near = (k) => Math.abs(k.x + k.w / 2 - d.x) < 3.2 * (BW + GAP);
      let k = null, bn = 0;
      for (const o of G.bricks) { if (!hurtable(o) || !near(o)) continue; const n = coinsOn(o).length + Math.random() * 0.5; if (n > bn) { bn = n; k = o; } }
      if (!k) { const all = G.bricks.filter(hurtable); if (!all.length) return; k = pick(all); }
      d.from = [d.x, d.y]; d.to = k; d.hop = 0.4;
    });
    eachBot('tea', (d) => { if (++d.n % teaEvery(lv('d_tea')) === 0) d.cups = lv('d_tea') >= 2 ? 2 : 1; });
    eachBot('hen', (d) => {
      if (++d.n % henEvery(lv('d_hen')) !== 0 || d.egg || d.chicks >= (lv('d_hen') >= 3 ? 3 : 2)) return;
      d.egg = { x: d.x + 8, y: d.y + 6, vy: 0, sit: 0 }; sfx.squawk(1); botSay(d, 'Bawk.');
    });
  }
  // a DING on the sweet spot: Greedy Gus pays up
  function botDing() {
    eachBot('gus', (d) => {
      if (!d.belly.length) return;
      for (const c of d.belly) { c.dead = false; c.on = null; c.x = d.x + rand(-8, 8); c.y = d.y; c.vx = rand(-60, 60); c.vy = rand(-120, -40); G.coins.push(c); }
      d.belly = []; botSay(d, 'Fine. FINE.', '#ffd84a'); sfx.spit();
    });
  }
  // every ball hit on a brick: an awake Old Hammer hammers the same brick
  function botBallHit(k) {
    if (!k) return;
    eachBot('dozer', (d) => {
      if (d.awake <= 0) return;
      after(0.3, () => { if (k.alive && G.clearT < 0) { d.swing = 0.25; d.x = clamp(k.x + k.w / 2 + 18, 20, W - 20); d.y = k.y + k.h + 18; hitBrick(k, gunDmg(1 + lv('d_dozer')), false); sfx.whack(); } });
    });
  }
  // every coin that the paddle or a collector takes: each fifth one feeds Mr Slot
  function botCoin() {
    eachBot('coinop', (d) => { if (++d.n % 5 === 0) { d.power = Math.min(16, d.power + 4); d.blink = 0.4; } });
  }
  // a ball against the bots that it can touch
  function botVsBall(b) {
    eachBot('dozer', (d) => {
      if (d.awake > 0 || !ballVsCircle(b, d.x, d.y, 16)) return;
      d.awake = dozerAwake(lv('d_dozer')); botSay(d, pick(['Mm? Wha?', 'Who? What?', 'I was awake.'])); sfx.whack();
    });
    eachBot('crab', (d) => {
      if (d.cd > 0 || d.ball || b.held || Math.abs(b.y - d.y) > 24 || (d.side < 0 ? b.x > b.r + 12 : b.x < W - b.r - 12)) return;
      d.ball = b; d.hold = 0.28; b.held = true; b.x = d.side < 0 ? b.r + 12 : W - b.r - 12; b.y = d.y; sfx.steal();
    });
  }
  const NEW_BOTS = {
    // Hopscotch: one hop per paddle bounce, to the brick with the most coins near it
    pogo(d, dt) {
      if (d.hop <= 0) { if (d.to && !d.to.alive) d.y = Math.min(PADDLE_Y - 70, d.y + 200 * dt); return; }
      d.hop -= dt;
      const k = d.to, p = clamp(1 - d.hop / 0.4, 0, 1), tx = k.x + k.w / 2, ty = k.y - 10;
      d.x = d.from[0] + (tx - d.from[0]) * p; d.y = d.from[1] + (ty - d.from[1]) * p - Math.sin(p * Math.PI) * 46;
      if (d.hop > 0) return;
      d.squash = 0.15;
      if (!k.alive) return;
      shakeCoins(k); sfx.pop(2);
      if (++d.n % (5 - Math.min(lv('d_pogo'), 2)) === 0) { hitBrick(k, gunDmg(1 + lv('d_pogo')), false); botSay(d, 'BOING!', '#7cf2a8'); }
    },
    // Tin Toddler: rides the paddle, then stomps along a row of bricks
    windup(d, dt, oc, active) {
      const l = lv('d_windup');
      if (d.st === 'ride') {
        d.x = paddle.x + paddle.w / 2 - 12; d.y = PADDLE_Y - 13;
        if (d.wind < windNeed(l) || !active) return;
        const rows = G.bricks.filter((k) => hurtable(k) && k.row < 90);
        if (!rows.length) return;
        const row = Math.max(...rows.map((k) => k.row)), k = rows.filter((o) => o.row === row).sort((p, q) => Math.abs(p.x - d.x) - Math.abs(q.x - d.x))[0];
        d.st = 'jump'; d.t = 0; d.from = [d.x, d.y]; d.to = k; d.row = row; d.done = new Set(); d.turns = l >= 2 ? 1 : 0; d.wind = 0;
        d.dir = G.bricks.some((o) => o.alive && o.row === row && o.x > k.x) ? 1 : -1; botSay(d, 'Hup!'); sfx.launch();
      } else if (d.st === 'jump') {
        d.t += dt; const p = Math.min(1, d.t / 0.6), k = d.to;
        d.x = d.from[0] + (k.x + k.w / 2 - d.from[0]) * p; d.y = d.from[1] + (k.y - 9 - d.from[1]) * p - Math.sin(p * Math.PI) * 70;
        if (p >= 1) d.st = 'march';
      } else if (d.st === 'march') {
        d.x += d.dir * 60 * oc * dt; d.step = (d.step || 0) + dt * 9;
        if (d.x < 12 || d.x > W - 12) { if (d.turns-- > 0) { d.dir = -d.dir; d.x = clamp(d.x, 12, W - 12); d.done.clear(); } else d.st = 'fall'; return; }
        const k = brickUnder(d.x, d.row);
        if (!k) { d.st = 'fall'; d.vy = 0; botSay(d, 'Whee.'); return; }
        if (!d.done.has(k)) { d.done.add(k); shakeCoins(k); if (hurtable(k)) hitBrick(k, gunDmg(l >= 3 ? 3 : 2), false); sfx.stone(); }
      } else if (d.st === 'fall') {
        if (!fallBot(d, dt)) return;
        if (d.caught) { d.st = 'ride'; d.wind = 2; say(paddle.x, PADDLE_Y - 40, 'Caught!', '#ffd6a0', 0.7); sfx.net(); }
        else { d.st = 'sulk'; d.t = 6; }
      } else if ((d.t -= dt) <= 0) d.st = 'ride';
    },
    // Sidewall Crab: follows the ball up and down its wall, holds a ball for a moment and throws it at a brick
    crab(d, dt, oc) {
      d.cd -= dt;
      const b = d.ball;
      if (b) {
        if (b.dead || (d.hold -= dt) > 0) { if (b.dead) { d.ball = null; b.held = false; } return; }
        const pile = richest(), k = flared() || pile || G.bricks.filter(hurtable).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))[0];
        const sp = Math.max(ballSpeed(), Math.hypot(b.vx, b.vy)), [tx, ty] = k ? centerOf(k) : [W / 2, TOP + 40], dd = Math.hypot(tx - b.x, ty - b.y) || 1;
        b.vx = ((tx - b.x) / dd) * sp; b.vy = ((ty - b.y) / dd) * sp; b.held = false; d.ball = null; d.cd = 4 / oc;
        if (lv('d_crab') >= 3) b.pierce++;
        sfx.launch(); if (Math.random() < 0.3) botSay(d, pick(['Mine. No, yours.', 'Sideways is a direction.', 'Pinch!']));
        return;
      }
      const near = G.balls.find((o) => !o.stuck && !o.frog && (d.side < 0 ? o.vx < 0 : o.vx > 0));
      if (near) d.y += clamp(near.y - d.y, -110 * oc * dt, 110 * oc * dt);
      d.y = clamp(d.y, 300, PADDLE_Y - 50);
    },
    // Hoovy: drives along the brick tops, takes the coins that lie there, and drives off the edge
    hoover(d, dt, oc) {
      if (d.st === 'wait') {
        if ((d.t -= dt) > 0) return;
        const k = richest();
        if (!k || k.row >= 90) { d.t = 1; return; }
        d.st = 'drive'; d.row = k.row; d.x = k.x + k.w / 2; d.y = k.y - 9; d.dir = Math.random() < 0.5 ? 1 : -1; d.vy = 0;
      } else if (d.st === 'drive') {
        d.x += d.dir * 45 * oc * dt;
        if (d.x < 12 || d.x > W - 12) { d.dir = -d.dir; d.x = clamp(d.x, 12, W - 12); if (Math.random() < 0.3) botSay(d, 'bonk.'); }
        for (const c of G.coins) {
          if (c.dead || c.fat || !c.on || c.on.row !== d.row || Math.abs(c.x - d.x) > 14 || d.bin.length >= hooverBin(lv('d_hoover'))) continue;
          c.dead = true; c.on = null; d.bin.push(c); sfx.steal();
        }
        if (!brickUnder(d.x, d.row) || d.bin.length >= hooverBin(lv('d_hoover'))) { d.st = 'fall'; d.vy = -60; botSay(d, 'Wheee.'); }
      } else if (fallBot(d, dt, lv('d_hoover') >= 3 ? 150 : 300)) {
        if (d.caught) { d.bin.forEach((c, i) => after(i * 0.05, () => { c.x = paddle.x; c.y = PADDLE_Y - 10; collectCoin(c); })); }
        else if (d.bin.length) say(clamp(d.x, 70, W - 70), PADDLE_Y - 30, `Hoovy lost ${d.bin.length} coins`, '#ff9a9a', 1.2);
        d.bin = []; d.st = 'wait'; d.t = 4 / oc;
      }
    },
    // Old Hammer: asleep until a ball hits him (botVsBall), then he hammers what the ball hits (botBallHit)
    dozer(d, dt) {
      if (d.swing > 0) d.swing -= dt;
      if (d.awake <= 0) return;
      d.awake -= dt;
      if (d.awake <= 0) { d.x = clamp(d.x, 40, W - 40); d.y = clamp(d.y, 330, PADDLE_Y - 150); botSay(d, pick(['*yawn*', 'Five more minutes.'])); }
    },
    // Greedy Gus: pulls the coins off the richest brick, one by one, and swallows some
    gus(d, dt, oc) {
      if (!d.target || !d.target.alive || !coinsOn(d.target).length) d.target = richest();
      const k = d.target, tx = k ? k.x + k.w / 2 : W - 60, ty = k ? k.y - 20 : 380, dx = tx - d.x, dy = ty - d.y, dist = Math.hypot(dx, dy) || 1, sp = Math.min(dist / dt, 140 * oc);
      d.x += (dx / dist) * sp * dt; d.y += (dy / dist) * sp * dt;
      if (!k || dist > 12 || (d.cd -= dt) > 0) return;
      d.cd = 0.45 / oc;
      const c = coinsOn(k)[0];
      if (!c) return;
      if (++d.n % gusKeep(lv('d_gus')) === 0 && d.belly.length < 12) { c.dead = true; c.on = null; d.belly.push(c); sfx.steal(); if (Math.random() < 0.4) botSay(d, pick(['Mine.', 'Tax.', 'Handling fee.']), '#ffd84a'); }
      else hop(c);
    },
    // Mr Slot: follows the paddle. With power he punches the lowest brick above him
    coinop(d, dt, oc, active) {
      d.x += clamp(paddle.x - d.x, -120 * dt, 120 * dt);
      if (d.fist > 0) d.fist -= dt; if (d.blink > 0) d.blink -= dt;
      if (d.power <= 0 || !active) return;
      d.power -= dt; d.cd -= dt;
      if (d.power <= 0) botSay(d, 'GAME OVER', '#ff9a9a');
      if (d.cd > 0) return;
      let k = null;
      for (const o of G.bricks) if (hurtable(o) && d.x >= o.x - 2 && d.x <= o.x + o.w + 2 && o.y < d.y && (!k || o.y > k.y)) k = o;
      if (!k) return;
      d.cd = 1.2 / oc; d.fist = 0.2; d.fy = k.y + k.h;
      hitBrick(k, gunDmg(1 + lv('d_coinop')), false); sfx.whack();
    },
    // Mother Hen: lays an egg (botBounce). The paddle catches it and carries it gently until it hatches
    hen(d, dt) {
      const e = d.egg;
      if (!e) return;
      if (e.sit > 0) {
        e.x = paddle.x; e.y = PADDLE_Y - 8;
        if (Math.abs(paddle.vx) > HEN_ROLL) { d.egg = null; say(paddle.x, PADDLE_Y - 40, 'Omelette.', '#fff6c0', 1); sfx.raspberry(); return; }
        if ((e.sit -= dt) > 0) return;
        d.egg = null; d.chicks++; hatch(); return;
      }
      e.vy = Math.min(e.vy + 300 * dt, 150); e.y += e.vy * dt;
      if (e.y < PADDLE_Y - 8) return;
      if (Math.abs(e.x - paddle.x) < paddle.w / 2 + 8) { e.sit = HEN_SIT; say(paddle.x, PADDLE_Y - 40, 'Gently now...', '#fff6c0', 1); sfx.pu(); }
      else d.egg = null;
    },
    // Tea Trolley: brews on paddle bounces (botBounce) and rolls to the drone that waited longest for tea
    tea(d, dt) {
      if (!d.target && d.cups > 0) {
        const opts = G.drones.filter((o) => o !== d && o.type !== 'hen' && !(o.tea > 0));
        if (!opts.length) { d.cups = 0; return; }
        d.target = opts.sort((p, q) => (p.teaAt || 0) - (q.teaAt || 0))[0];
      }
      const o = d.target, tx = o ? o.x : 30, ty = o ? (o.type === 'goalie' ? GOALIE_Y - 8 : o.y + 14) : PADDLE_Y - 96;
      const dx = tx - d.x, dy = ty - d.y, dist = Math.hypot(dx, dy) || 1, sp = Math.min(dist / dt, 190);
      d.x += (dx / dist) * sp * dt; d.y += (dy / dist) * sp * dt;
      if (!o || dist > 14) return;
      o.tea = 8; o.teaAt = G.time; d.target = null; d.cups--;
      if (o.type === 'goalie') G.goalieCd = Math.max(0, G.goalieCd - 3);
      botSay(d, pick(['Tea, dear?', 'Milk, two sugars.', 'Mind the lino.']), '#ffd6a0'); sfx.pu();
    },
  };
  const HEN_SIT = 3, HEN_ROLL = 560;
  // The egg hatches a copy of one of the player's flying drones. It lasts for the level.
  function hatch() {
    const own = ['orbit', 'hunter', 'collect', 'ufo'].filter((t) => G.drones.some((d) => d.type === t && !d.chick));
    const t = own.length ? pick(own) : 'orbit', x = paddle.x, y = PADDLE_Y - 50;
    const d = t === 'orbit' ? { type: t, a: rand(0, TAU), cd: 0.5, x, y } : t === 'hunter' ? { type: t, x, y, vx: 0, vy: 0, cd: 0, target: null } : t === 'collect' ? { type: t, x, y, target: null } : { type: t, x, y, target: null, beam: 0, cd: 2 };
    d.chick = true; G.drones.push(d);
    say(paddle.x, PADDLE_Y - 44, "It's a drone!", '#fff6c0', 1.2, true); sfx.cheer(1);
  }

  // ---------- coins / capsules ----------
  function updateDrops(dt) {
    const ml = lv('magnet');
    if (G.lode > 0) G.lode -= dt;
    const mRad = magnetR(ml), mPow = 500 + 220 * ml;
    const pcx = paddle.x, pcy = PADDLE_Y;
    for (const c of G.coins) {
      if (c.dead) continue;
      if (G.clearT >= 0) {
        // level cleared: every coin flies straight to the paddle, also from a brick that is left
        const dx = pcx - c.x, dy = pcy - c.y, d = Math.hypot(dx, dy) || 1, sp = 900 * dt;
        if (d <= sp + 10) { c.dead = true; collectCoin(c); continue; }
        c.x += (dx / d) * sp; c.y += (dy / d) * sp; c.spin += dt * 12;
        continue;
      }
      // the Auditor's tractor beam takes coins that are in the air
      if (tractorOn(c)) {
        c.vy -= 1300 * dt; c.x += (G.boss.x - c.x) * Math.min(1, dt * 3);
        if (c.y < G.boss.y + G.boss.h) { c.dead = true; say(c.x, c.y + 20, 'TAXED!', '#ff5c5c', 0.6); sfx.steal(); continue; }
      }
      if (c.bub > 0) {
        c.bub -= dt;
        c.x = clamp(c.x + Math.sin(G.time * 3 + c.spin) * 20 * dt, 10, W - 10); c.y = Math.max(HUD_H + 24, c.y - SUDS_V * dt);
        const b = c.bub < SUDS_LIFE - SUDS_ARM && G.balls.find((o) => !o.stuck && Math.hypot(o.x - c.x, o.y - c.y) < o.r + SUDS_R);
        if (!b && c.bub > 0) continue;
        c.bub = 0; c.vx = c.vy = 0; burst(c.x, c.y, '#bfe9ff', 5, 90); sfx.pop(b ? 9 : 3);
        if (b) { c.val *= 2; say(c.x, c.y - 16, 'POP! ×2', '#bfe9ff', 0.6); }
      }
      const grav = G.fx.moon > 0 ? MOON_G : 1;
      if (c.cursed) {
        // the cursed penny flutters down through the bricks; no magnet and no brick holds it
        c.x = clamp(c.x + Math.sin(G.time * 2.4 + c.spin) * 70 * dt, 12, W - 12); c.y += 115 * dt; c.spin += dt * 5;
        if (onPaddle(c.x, c.y, 10)) { c.dead = true; collectCoin(c); pennyCaught(c); }
        else if (c.y > bottom() + 10) { c.dead = true; pennyLost(); }
        continue;
      }
      c.vy = Math.min(c.vy + 420 * grav * dt, (c.fat ? FAT_FALL : 330) * grav); c.vx *= 1 - dt * (c.on ? 6 : 1.5); c.vx += G.wind * dt;
      if (c.on && G.fx.stampede > 0) { c.run = c.run || (c.x < paddle.x ? 1 : -1); c.vx = c.run * STAMPEDE_V; }
      if (c.fat && c.on && (c.crackT -= dt) <= 0) {
        c.crackT = FAT_CRACK_S; burst(c.x, c.y + COIN_R, '#ffd84a', 4, 80);
        hitBrick(c.on, Math.ceil(c.on.maxhp * FAT_CRACK_K), false);
      }
      if (G.lode > 0 && c.y < pcy) {
        const dx = pcx - c.x, dy = pcy - c.y, d = Math.hypot(dx, dy) || 1;
        c.vx = (dx / d) * LODE_V; c.vy = (dy / d) * LODE_V;
      } else if (ml) {
        const dx = pcx - c.x, dy = pcy - c.y, d = Math.hypot(dx, dy);
        if (d < mRad && d > 1) { c.vx += (dx / d) * mPow * dt * 2; c.vy += (dy / d) * mPow * dt; }
      }
      c.x += c.vx * dt; c.y += c.vy * dt;
      if (!c.on) c.spin += dt * 8;
      if (c.x < 6) { c.x = 6; c.vx = Math.abs(c.vx); } if (c.x > W - 6) { c.x = W - 6; c.vx = -Math.abs(c.vx); }
      c.on = G.lode > 0 ? null : coinVsBricks(c);
      if (c.on && c.on.type === 'gobble' && !c.fat) { c.dead = true; c.on.ate += c.val; c.on.punch = 1.4; sfx.steal(); continue; }
      if (c.on) c.sat = true;
      if (c.fat && c.vy > 0 && tossOk(c) && G.time - G.tapT < TOSS_TAP && onPaddle(c.x, c.y, 8)) toss(c);
      else if (onPaddle(c.x, c.y, 8)) {
        c.dead = true;
        if (c.sat && lv('rake')) { const raw = c.val * (1 + RAKE_K * lv('rake')); c.val = Math.floor(raw) + (Math.random() < raw % 1 ? 1 : 0); }
        if (G.fx.stampede > 0) c.val *= 2;
        collectCoin(c);
      } else if (c.y > bottom() + 10) {
        // a coin that falls past the paddle is lost
        c.dead = true;
        if (handsOn()) continue;
        G.spilled += c.val;
        if (c.tossN) heckle('tossLost', 'It was a nice coin. It is a nice hole now.');
        if (G.spilled >= SPILL_HECKLE * coinVal()) heckle('spill', 'Coins fell past the paddle. That was your job.');
      }
    }
    for (const p of G.pus) {
      if (p.dead) continue;
      p.vy = Math.min(p.vy + 60 * dt, 200);
      if (ml >= 3 && !p.pair) {
        const dx = pcx - p.x, dy = pcy - p.y, d = Math.hypot(dx, dy);
        if (d < mRad * 0.8 && d > 1) { p.x += (dx / d) * 160 * dt; }
      }
      p.x = clamp(p.x + G.wind * 0.4 * dt, 16, W - 16); p.y += p.vy * (G.fx.moon > 0 ? 2 * MOON_G : 1) * dt;
      if (onPaddle(p.x, p.y, 10)) {
        // a wishbone: the capsule nearer to the middle of the paddle wins
        const o = p.pair && !p.pair.dead ? p.pair : null, win = o && Math.abs(o.x - paddle.x) < Math.abs(p.x - paddle.x) ? o : p;
        win.dead = true; if (o) snapWish(win === p ? o : p);
        collectPU(win);
      }
      else if (p.y > bottom() + 14) p.dead = true;
    }
    if (G.clearT < 0) mergeCoins();
    G.coins = G.coins.filter((c) => !c.dead);
    G.pus = G.pus.filter((p) => !p.dead);
  }
  // Coin c against the bricks. A brick stops a coin from every side. A coin that comes down slowly on top of a brick
  // stays there: it is out of reach until the brick breaks or a hit shakes it off. Returns the brick that the coin
  // lies on, or null.
  function coinVsBricks(c) {
    let on = null;
    for (const k of G.bricks) {
      if (!k.alive || c.y + COIN_R <= k.y || c.y - COIN_R >= k.y + k.h || c.x + COIN_R <= k.x || c.x - COIN_R >= k.x + k.w) continue;
      const ox = k.w / 2 + COIN_R - Math.abs(c.x - (k.x + k.w / 2)), oy = k.h / 2 + COIN_R - Math.abs(c.y - (k.y + k.h / 2));
      if (ox < oy) {
        const side = c.x < k.x + k.w / 2 ? -1 : 1;
        c.x += side * ox; c.vx = side * Math.abs(c.vx) * COIN_BOUNCE;
      } else if (c.y > k.y + k.h / 2) {
        // only a coin that moves up bounces off the bottom of a brick; a coin that is caught between two rows stays there
        if (c.vy < 0) { c.y = k.y + k.h + COIN_R; c.vy = -c.vy * COIN_BOUNCE; }
      } else {
        c.y = k.y - COIN_R;
        if (k.type === 'jelly') { c.vy = -JELLY_V; k.punch = 1; } else if (c.vy > COIN_REST_V) c.vy *= -COIN_BOUNCE; else { c.vy = 0; on = k; }
      }
    }
    return on;
  }
  function onPaddle(x, y, r) {
    return y + r >= PADDLE_Y - 2 && y - r <= PADDLE_Y + PADDLE_H + 6 && paddles().some((p) => Math.abs(x - p.x) <= p.w / 2 + r);
  }
  function updateParticles(dt) {
    for (const p of G.parts) {
      p.t -= dt;
      if (p.ring) continue;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.k === 'z') continue;
      if (p.k === 'shard') { p.vy += 520 * dt; p.rot += p.vr * dt; } else { p.vy += 260 * dt; p.vx *= 1 - dt * 1.5; }
    }
    G.parts = G.parts.filter((p) => p.t > 0);
    for (const t of G.texts) { if (t.T == null) t.T = t.t; t.t -= dt; t.y -= (t.big ? 12 : 30) * dt; }
    G.texts = G.texts.filter((t) => t.t > 0);
    for (const b of G.beams) b.t -= dt;
    G.beams = G.beams.filter((b) => b.t > 0);
    if (G.cone && (G.cone.t -= dt) <= 0) G.cone = null;
  }

  // ---------- enemies ----------
  const FOE = {
    drifter: { r: 16, hp: 3, color: '#c08cff', coins: 2 },
    shooter: { r: 17, hp: 4, color: '#ff9a4d', coins: 3 },
    mender: { r: 15, hp: 4, color: '#5ee08a', coins: 3 },
    thief: { r: 15, hp: 2, color: '#8b93b8', coins: 2 },
    blimp: { r: 17, hp: 3, color: '#ffd23f', coins: 8 },
    splitter: { r: 24, hp: 9, color: '#8f5cff', coins: 4 },
    bomber: { r: 14, hp: 2, color: '#ff5c5c', coins: 3 },
    spook: { r: 17, hp: 4, color: '#bfe0ff', coins: 3 },
    jester: { r: 16, hp: 3, color: '#ff7ad9', coins: 3 },
    bulwark: { r: 18, hp: 3, color: '#4ad0b0', coins: 4 },
    zapper: { r: 19, hp: 5, color: '#8fa0d8', coins: 4 },
    pinata: { r: 42, hp: 1e9, color: '#ff7ad9', coins: 0 },
    bumper: { r: 22, hp: 1e9, color: '#5ef0ff', coins: 0 },
    snail: { r: 14, hp: 1e9, color: '#c8874a', coins: 0 },
  };
  // Blimps and the targets of the bonus rounds: only a ball touches them, and guns do not aim at them.
  const passive = (f) => f.type === 'blimp' || f.type === 'pinata' || f.type === 'bumper' || f.type === 'snail';
  // The looks of the monsters are in foeart.js, the looks of the bosses in bossart.js.
  const FOE_ART = window.BBFoeArt, BOSS_ART = window.BBBossArt;
  const artEnv = { time: 0, px: 0, py: PADDLE_Y, frozen: false };
  const foeColor = (f) => (passive(f) ? FOE[f.type].color : FOE_ART.color(f));
  // The first level of each later monster. From SWAP_FROM a monster of a level can come as one of them.
  const FOE_FROM = { spook: 19, jester: 23, bulwark: 27, zapper: 29 };
  const SWAP_FROM = 24, SWAP_CHANCE = 0.3;
  // A champion is bigger and tougher, and it pays: more coins and a capsule.
  const CHAMP_FROM = 18, CHAMP_CHANCE = 0.15, CHAMP_MAX = 2, CHAMP_R = 1.3, CHAMP_HP = 2.5, CHAMP_COINS = 3;
  // Spook: solid, then it fades and nothing can hit it. It comes back with a BOO that throws the balls near it away.
  const SPOOK_SOLID = 3.5, SPOOK_GONE = 1.8, SPOOK_FADE = 0.4, SPOOK_BOO = 90;
  const ghost = (f) => f.type === 'spook' && f.fade < 0.5;
  // Shellback: only a ball cracks its shell, in SHELL_HITS hits. A smash leaves one hit. Without the shell it runs.
  const SHELL_HITS = 3, PANIC_V = 150;
  // Jinx: it jumps away from a ball that comes near, then it must wait JINX_CD seconds. It always carries a capsule.
  const JINX_NEAR = 70, JINX_CD = 2.2, JINX_CRIES = ['Nyah!', 'Missed!', 'Too slow!', 'Over here!'];
  // Thunderhead: it follows the paddle, charges for ZAP_CHARGE seconds and drops a lightning column.
  const ZAP_MIN = 5, ZAP_MAX = 8, ZAP_CHARGE = 1.2, ZAP_WARN = 0.6;
  const FOE_LINES = { spook: 'A spook. Wait until you can see it. Then hit it.', jester: 'A jinx. It hates the ball. Use that.', bulwark: 'A shellback. Guns bounce off. Your ball does not.', zapper: 'A thunderhead. Do not stand under the dark one.' };
  // Guns, drones and blasts do nothing to these.
  const gunProof = (f) => passive(f) || ghost(f) || f.shell > 0;
  // The shopkeeper crosses the field on his lunch break. A ball hit shakes a coin out of him, five times at most.
  const SNAIL_CRIES = ["Hey! I'm on my lunch!", 'Mind the shell!', 'I will remember this. Slowly.', 'Not the face!', 'This is why I close early.'];
  function spawnSnail() {
    if (G.clearT >= 0) return;
    const dir = Math.random() < 0.5 ? 1 : -1, z = foeZone();
    const f = spawnFoe('snail', dir > 0 ? -20 : W + 20, (z.top + z.bot) / 2);
    f.dir = dir; f.paid = 0;
  }
  function snailHit(f) {
    f.flash = 0.12; sfx.eek();
    say(clamp(f.x, 100, W - 100), f.y - 26, snailSay('lunch') || pick(SNAIL_CRIES), '#ffffff', 1.4);
    if (f.paid++ < 5) dropCoin(f.x, f.y, 1, true);
  }
  function bonusHit(f) {
    if (f.type === 'snail') { snailHit(f); return; }
    f.flash = 0.12; if (G.safari) G.popped++;
    if (f.type === 'pinata') {
      sfx.whack(); shake(3); burst(f.x, f.y, pick(RAINBOW), 10, 200);
      dropCoin(f.x, f.y + 20, 2 + Math.floor(G.popped / 6), true);
      if (G.popped % 8 === 0) { G.pus.push({ x: f.x, y: f.y, vy: 110, k: rollPU() }); say(f.x, f.y - 50, pick(['WHACK!', 'POW!', 'OOF!', 'CANDY!']), pick(RAINBOW), 0.8, true); }
      return;
    }
    sfx.ping(G.popped + G.rounds); if (G.safari || !f.lit) dropCoin(f.x, f.y, 1, true);
    if (f.lit) return;
    f.lit = true;
    if (G.foes.some((o) => o.type === 'bumper' && !o.lit)) return;
    if (!G.safari && G.rounds >= 3) return;
    G.rounds++;
    if (G.rounds >= 2 && G.safari) sticker('tilt');
    say(W / 2, H * 0.6, 'JACKPOT! ×' + G.rounds, '#ffd23f', 1.4, true); sfx.jackpot(); flashScreen('#ffd23f', 0.3);
    for (const o of G.foes) if (o.type === 'bumper') { o.lit = false; dropCoin(o.x, o.y, 3 * Math.min(G.rounds, 4), true); }
  }
  // Blimps: bonus targets that cross the field. Only a ball can hurt a blimp, and each hit shakes loot out.
  // hits = ball hits to pop it, coins = coins on the pop, w = how often it comes, from = first level.
  const BLIMPS = {
    loot: { hits: 3, r: 20, speed: 40, coins: 8, w: 10, from: 8, body: '#ffd23f', band: '#ff7ad9', mark: '$', call: 'LOOT BLIMP!' },
    gift: { hits: 2, r: 19, speed: 44, coins: 2, w: 4, from: 12, body: '#ff7ad9', band: '#ffffff', mark: '?', call: 'GIFT BLIMP!' },
    gold: { hits: 1, r: 15, speed: 84, coins: 30, w: 1, from: 16, body: '#fff3a0', band: '#ffb02e', mark: '★', call: 'GOLDEN BLIMP! Quick!' },
    bomb: { hits: 2, r: 21, speed: 36, coins: 4, w: 3, from: 20, body: '#ff5c5c', band: '#2b0b10', mark: '!', call: 'BOMBER BLIMP! Pop it!' },
    mother: { hits: 6, r: 30, speed: 25, coins: 16, w: 2, from: 24, body: '#ffb02e', band: '#c08cff', mark: '$$', call: 'MOTHER SHIP!' },
    windbag: { hits: 12, r: 44, speed: 20, coins: 40, w: 1, from: 28, body: '#c08cff', band: '#ffd23f', mark: '', call: 'THE WINDBAG! Only the ball can pop it!' },
  };
  const CONVOY_FROM = 18;
  const BLIMP_PAD = 7;   // px added to a blimp's radius for ball hits, so that a near miss counts
  function rollBlimp() {
    if (G.level === FROM.blimp && !G.safari) return 'loot';
    const opts = Object.entries(BLIMPS).filter(([k, d]) => (G.safari ? k === 'loot' || k === 'gift' || k === 'gold' || G.level >= d.from : G.level >= blimpLevel(k, d)) && !(G.safari && k === 'bomb'));
    const wt = (k, d) => d.w * (k === 'gold' ? 1 + lv('goldtix') : 1);
    let r = Math.random() * opts.reduce((a, [k, d]) => a + wt(k, d), 0);
    for (const [k, d] of opts) { r -= wt(k, d); if (r <= 0) return k; }
    return 'loot';
  }
  // With x and y: a small blimp that comes out of a mother ship.
  function spawnBlimp(kind = rollBlimp(), x, y, dir = Math.random() < 0.5 ? 1 : -1) {
    const d = BLIMPS[kind];
    const lane = G.safari ? rand(HUD_H + 70, PADDLE_Y - 190) : clamp(brickBottom() + 50 + rand(0, 50), TOP + 70, PADDLE_Y - 230);
    const f = spawnFoe('blimp', x != null ? x : dir > 0 ? -d.r - 6 : W + d.r + 6, y != null ? y : lane);
    f.kind = kind; f.dir = dir; f.baseY = f.y; f.r = d.r; f.speed = d.speed * (G.safari ? 1.15 : 1);
    // a blimp crosses the field twice (once in a safari): it turns round at the far wall
    f.turns = G.safari || x != null ? 0 : 1;
    f.hp = f.maxhp = d.hits + (kind === 'gold' || G.safari ? 0 : lv('hull'));
    if (x != null) { f.hitCd = 0.5; return f; }
    if (G.safari) return f;
    say(W / 2, f.y - 34, d.call, d.body, 1.4); sfx.blimp();
    if (Math.random() < 0.4) heckle('blimp');
    if (G.level === FROM.blimp) say(W / 2, f.y - 12, 'Hit it with the ball for coins!', '#ffffff', 2.4);
    pinBlimp(f);
    return f;
  }
  function blimpHit(f) {
    const n = Math.round((2 + lv('cargo')) * (pact('blimps') ? 1.5 : 1));
    shake(3);
    if (f.kind === 'gift') G.pus.push({ x: f.x, y: f.y, vy: 110, k: rollPU() });
    else if (f.kind !== 'gold') dropCoin(f.x, f.y, f.kind === 'mother' ? n + 2 : n, true);
    if (f.kind !== 'windbag') return;
    if (f.hp > 1 && (f.hp - 1) % 4 === 0) spawnBlimp('loot', f.x, f.y + f.r * 0.6, f.hp % 8 < 4 ? 1 : -1);
    if (!f.leak && f.hp <= 5) { f.leak = true; f.la = 0; say(f.x, f.y - f.r - 12, "I'm full of hot air!", '#ffffff', 1.8); sfx.raspberry(); }
  }
  // A convoy: a leader and four small blimps in a line. All five popped pay a bonus.
  function spawnConvoy() {
    const dir = Math.random() < 0.5 ? 1 : -1, id = ++G.convoyN;
    const lane = G.safari ? rand(HUD_H + 90, PADDLE_Y - 220) : clamp(brickBottom() + 70, TOP + 90, PADDLE_Y - 240);
    G.convoys[id] = 0;
    for (let i = 0; i < 5; i++) {
      const f = spawnBlimp('loot', (dir > 0 ? -24 : W + 24) - dir * i * 44, lane, dir);
      f.convoy = id; f.t = -i * 0.45; f.hitCd = 0;
      f.turns = 0;
      if (i) { f.r = 14; f.small = true; f.hp = f.maxhp = 1; }
    }
    say(W / 2, lane - 46, 'BLIMP CONVOY! Pop all five!', '#ffd23f', 1.8); sfx.blimp();
  }
  function popBlimp(f) {
    G.popped++; run.stats.blimps++; shake(6); buzz([20, 20, 40]); G.hitstop = Math.max(G.hitstop, 0.04);
    if (run.stats.blimps >= 25) sticker('bubble');
    if (f.kind === 'windbag') sticker('windbag');
    say(f.x, f.y - 20, f.kind === 'gold' ? 'GOLDEN JACKPOT!' : 'JACKPOT!', '#ffd23f', 1.2, f.kind === 'gold');
    if (f.kind === 'gold') { G.slowmo = Math.max(G.slowmo, 0.5); flashScreen('#ffd23f', 0.25); sfx.jackpot(); }
    if ((f.kind === 'loot' && !f.small) || f.kind === 'gift') G.pus.push({ x: f.x, y: f.y, vy: 110, k: rollPU() });
    if (f.convoy && ++G.convoys[f.convoy] === 5) {
      sticker('convoy');
      say(W / 2, f.y - 40, 'CONVOY BONUS!', '#ffd23f', 1.6, true); dropCoin(f.x, f.y, 15, true); flashScreen('#ffd23f', 0.25); sfx.jackpot();
    }
    if (f.kind === 'windbag') {
      G.slowmo = Math.max(G.slowmo, 0.6); sfx.roar(); flashScreen('#c08cff', 0.3);
      for (let i = 0; i < 3; i++) G.pus.push({ x: f.x + (i - 1) * 40, y: f.y, vy: 110, k: rollPU() });
    }
    if (f.kind === 'bomb') airStrike(4, 54, 4);
    if (f.kind === 'mother') [-26, 0, 26].forEach((dy, i) => spawnBlimp('loot', f.x, f.y + dy, i % 2 ? -1 : 1));
    if (relic('pirate')) airStrike(6, 40, 3);
    if (relic('captain')) for (let i = 0; i < Math.max(1, Math.min(run.hats || 0, 10)); i++) after(i * 0.08, () => { G.shots.push({ x: paddle.x + rand(-paddle.w / 2, paddle.w / 2), y: PADDLE_Y - 6, vx: 0, vy: -640, dmg: ballDmg(), k: 'orbit' }); sfx.shot(); });
    // Blimp Baron: the pops of convoy blimps do not count, so that convoys do not call each other
    if (setById('baron') && !f.convoy && !G.safari && (run.baronN = (run.baronN || 0) + 1) % 5 === 0) after(0.6, () => { if (G.clearT < 0) spawnConvoy(); });
    if (!run.hudLoose && !G.safari && !G.loose && run.level >= LOOSE_FROM && Math.random() < LOOSE_CHANCE) knockHud();
  }
  // Bombs on random bricks.
  function airStrike(n, rad, dmg) {
    const opts = G.bricks.filter((k) => k.alive && k.type !== 'stone' && k.type !== 'turtle');
    for (let i = 0; i < n && opts.length; i++) {
      const k = opts.splice((Math.random() * opts.length) | 0, 1)[0];
      after(0.15 + i * 0.12, () => explode(k.x + k.w / 2, k.y + k.h / 2, rad, gunDmg(dmg), '#ff5c5c', i > 0));
    }
  }
  // Monsters get tougher with the bricks, but more slowly.
  function foeScale() { return (1 + (run.level - 1) / 14) * Math.max(1, Math.sqrt(hpMult(run.level) * heatMult())); }
  function brickBottom() { let y = TOP; for (const b of G.bricks) if (b.alive && b.y + b.h > y) y = b.y + b.h; return y; }
  function foeZone() {
    const top = Math.max(G.boss ? 190 : TOP, Math.min(brickBottom() + 24, 330));
    return { top, bot: Math.max(top + 60, Math.min(top + 200, PADDLE_Y - 190)) };
  }
  function spawnFoe(type, x, y) {
    const d = FOE[type], z = foeZone();
    const hp = Math.round(d.hp * foeScale());
    const f = { type, x: x != null ? x : rand(40, W - 40), y: y != null ? y : rand(z.top, z.bot), r: d.r, hp, maxhp: hp,
      vx: rand(-1, 1) * 55, vy: rand(-1, 1) * 30, t: Math.random() * 6, cd: rand(1.5, 3.5), hitCd: 0, flash: 0, loot: 0, dir: Math.random() < 0.5 ? -1 : 1, frozenT: 0 };
    if (!passive(f)) f.skin = Math.floor(Math.random() * (FOE_ART.skins[type] || 1));
    if (type === 'spook') f.fade = 1;
    if (type === 'bulwark') f.shell = SHELL_HITS;
    if (type === 'jester') { f.blink = 0; f.tp = 0; }
    if (type === 'zapper') { f.charge = 0; f.cd = rand(ZAP_MIN, ZAP_MAX); }
    // only a monster of the level itself can be a champion, not one that a boss, a hive or a split makes
    if (x == null && !passive(f) && !G.boss && run.level >= CHAMP_FROM && G.champs < CHAMP_MAX && Math.random() < CHAMP_CHANCE) {
      G.champs++; f.champ = true; f.r = Math.round(d.r * CHAMP_R); f.hp = f.maxhp = Math.round(hp * CHAMP_HP);
      say(clamp(f.x, 70, W - 70), f.y - f.r - 14, 'CHAMPION!', '#ffd23f', 1.4); sfx.taunt();
      heckle('champ', 'A champion. Big, slow, full of coins. Like me, but hostile.');
    }
    if (FOE_FROM[type]) heckle(type, FOE_LINES[type]);
    G.foes.push(f); burst(f.x, f.y, foeColor(f), 10, 120);
    return f;
  }
  function shellCrack(f) {
    f.shell--; f.flash = 0.12; sfx.stone(); burst(f.x, f.y, '#d8e6f0', 6, 150);
    if (f.shell > 0) return;
    f.panic = true; sfx.pop(0); ring(f.x, f.y, f.r * 2.2, '#d8e6f0');
    say(f.x, f.y - f.r - 10, 'CRACK!', '#e8ffd0', 0.8);
  }
  // The spook is solid again: the balls near it fly straight away from it.
  function boo(f) {
    ring(f.x, f.y, SPOOK_BOO, '#bfe0ff', 0.35, 3); sfx.taunt();
    say(clamp(f.x, 40, W - 40), f.y - f.r - 10, 'BOO!', '#e8f4ff', 0.7);
    for (const b of G.balls) {
      const dx = b.x - f.x, dy = b.y - f.y, d = Math.hypot(dx, dy);
      if (b.stuck || !d || d > SPOOK_BOO) continue;
      const sp = Math.hypot(b.vx, b.vy);
      b.vx = (dx / d) * sp; b.vy = (dy / d) * sp;
    }
  }
  // The jinx jumps to a place that is far from ball b.
  function jinxHop(f, b, z) {
    poof(f.x, f.y, foeColor(f));
    for (let i = 0; i < 8; i++) {
      f.x = rand(40, W - 40); f.y = rand(z.top, z.bot);
      if (Math.hypot(f.x - b.x, f.y - b.y) > 2 * JINX_NEAR) break;
    }
    poof(f.x, f.y, foeColor(f)); sfx.teleport();
    f.blink = 0.3; f.tp = JINX_CD;
    if (Math.random() < 0.4) say(clamp(f.x, 50, W - 50), f.y - f.r - 10, pick(JINX_CRIES), '#ffffff', 0.8);
  }
  // ball = the hit comes from a ball. A blimp takes one hit per ball hit, whatever the damage.
  function damageFoe(f, dmg, ball = false) {
    if (f.dead) return;
    if (f.type === 'pinata' || f.type === 'bumper' || f.type === 'snail') { if (ball && G.clearT < 0) bonusHit(f); return; }
    if (f.type === 'blimp') {
      // at the end of a level the blimps fly off
      if (G.clearT >= 0) { f.dead = true; burst(f.x, f.y, BLIMPS[f.kind].body, 10, 160); return; }
      if (!ball) return;
      dmg = 1; blimpHit(f);
    }
    // the end of a level (damage 999) takes every monster
    if (dmg < 999 && ghost(f)) return;
    if (dmg < 999 && f.shell > 0) { if (ball) shellCrack(f); else f.flash = 0.06; return; }
    f.hp -= dmg; f.flash = 0.12; sfx.foeHit();
    if (f.hp > 0) return;
    f.dead = true; sfx.foePop(); burst(f.x, f.y, foeColor(f), 16, 220); ring(f.x, f.y, f.r * 2.4, foeColor(f));
    run.score += 50; run.stats.foes++; addFever(0.06);
    if (relic('shatter') && f.frozenT > 0 && G.clearT < 0) explode(f.x, f.y, 44, gunDmg(2), '#bfeeff', true);
    if (f.type === 'blimp') dropCoin(f.x, f.y, (f.small ? 3 : BLIMPS[f.kind].coins) * (f.double ? 2 : 1), true);
    else dropCoin(f.x, f.y, FOE[f.type].coins * (f.champ ? CHAMP_COINS : 1) + f.loot * 2);
    if (f.loot) say(f.x, f.y - 16, 'Loot back x2!', '#ffd84a');
    if (G.clearT >= 0) return;
    trophy(f);
    if (f.type === 'jester' || f.champ) G.pus.push({ x: f.x, y: f.y, vy: 110, k: rollPU() });
    if (f.champ) { say(clamp(f.x, 90, W - 90), f.y - 26, 'CHAMPION DOWN!', '#ffd23f', 1.2, true); shake(6); G.hitstop = Math.max(G.hitstop, 0.06); sfx.cheer(1); }
    if (f.type === 'blimp') popBlimp(f);
    if (f.type === 'splitter') for (const sd of [-1, 1]) spawnFoe('drifter', f.x + sd * 14, f.y).vx = sd * 55;
  }
  // circle-vs-ball bounce; returns true on contact
  function ballVsCircle(b, cx, cy, r) {
    const dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy), min = r + b.r;
    if (d >= min || d === 0) return false;
    const nx = dx / d, ny = dy / d, dot = b.vx * nx + b.vy * ny;
    if (dot < 0) { b.vx -= 2 * dot * nx; b.vy -= 2 * dot * ny; }
    b.x = cx + nx * min; b.y = cy + ny * min;
    return true;
  }
  function ballVsRect(b, x, y, w, h) {
    const cx = clamp(b.x, x, x + w), cy = clamp(b.y, y, y + h), dx = b.x - cx, dy = b.y - cy;
    if (dx * dx + dy * dy > b.r * b.r) return false;
    const kx = x + w / 2, ky = y + h / 2;
    const ox = w / 2 + b.r - Math.abs(b.x - kx), oy = h / 2 + b.r - Math.abs(b.y - ky);
    if (ox < oy) { const sg = Math.sign(b.x - kx) || 1; b.vx = sg * Math.abs(b.vx); b.x += sg * ox; }
    else { const sg = Math.sign(b.y - ky) || 1; b.vy = sg * Math.abs(b.vy); b.y += sg * oy; }
    return true;
  }
  // Enemy projectiles. k: undefined = slime, 'curse' = cursed coin (falls, takes coins), 'paper' = tax form (zigzag).
  function enemyShot(x, y, angle, speed, k) {
    G.eshots.push({ x, y, vx: Math.sin(angle) * speed, vy: Math.cos(angle) * speed, r: k ? 8 : 6, k, t: 0 });
  }
  function aimAtPaddle(x, y) { return Math.atan2(paddle.x - x, PADDLE_Y - y); }
  // Something nasty reached the paddle. The Deflector absorbs it; otherwise the paddle is small and slow for a moment.
  function hurtPaddle(x, color = '#9cff57') {
    if (G.shield > 0) { G.shield--; burst(x, PADDLE_Y, '#6ee7ff', 12, 160); sfx.net(); say(x, PADDLE_Y - 20, 'Blocked!', '#6ee7ff', 0.8); return false; }
    G.stun = 1.5; pip('pipStun'); burst(x, PADDLE_Y, color, 14, 160); sfx.stun(); shake(5); buzz(30);
    if (hasAtt('att_jar') && G.jar && G.jar.coins > 0) shatterTipJar();
    return true;
  }
  // A laser column: a warning first, then the beam. It stuns the paddle if the paddle stays in it.
  function laserAt(x, warn = 1) { G.lasers.push({ x, w: 36, warn, fire: 0.45, hit: false }); sfx.beamWarn(); }

  function updateFoes(dt) {
    const frozen = G.fx.freeze > 0;
    // staggered arrivals
    if (G.foeQueue.length && G.started && !frozen) {
      G.foeQueueT -= dt;
      if (G.foeQueueT <= 0) { spawnFoe(G.foeQueue.shift()); G.foeQueueT = 2.2; }
    }
    // hives
    for (const b of G.bricks) {
      if (!b.alive || b.type !== 'hive' || !G.started || frozen) continue;
      b.spawnT -= dt;
      if (b.spawnT <= 0) {
        b.spawnT = 9;
        if (G.foes.filter((f) => f.type === 'drifter').length < 4) spawnFoe('drifter', b.x + b.w / 2, b.y + b.h + 16);
      }
    }
    const z = foeZone();
    for (const f of G.foes) {
      if (f.flash > 0) f.flash -= dt; if (f.hitCd > 0) f.hitCd -= dt;
      if (f.frozenT > 0) f.frozenT -= dt;
      if (frozen || f.frozenT > 0) { if (f.type === 'spook') f.fade = 1; continue; }
      f.t += dt;
      if (f.type === 'blimp') {
        if (f.leak) {
          // a Windbag with a leak shoots around like a balloon that you let go
          f.la += dt * 3; f.x += Math.cos(f.la * 0.7) * 150 * dt * f.dir;
          f.baseY = clamp(f.baseY + Math.sin(f.la) * 110 * dt, HUD_H + 60, PADDLE_Y - 210);
          if (f.x < f.r) { f.x = f.r; f.dir = 1; } else if (f.x > W - f.r) { f.x = W - f.r; f.dir = -1; }
          f.y = f.baseY; f.r = 18 + 5 * f.hp;
          if (Math.random() < dt * 3) { sfx.raspberry(); burst(f.x - f.dir * f.r, f.y, '#ffffff', 3, 120); }
        } else {
          f.x += f.dir * f.speed * dt; f.y = f.baseY + Math.sin(f.t * 1.4) * (f.convoy ? 10 : 5);
          if (f.turns > 0 && ((f.x < f.r + 8 && f.dir < 0) || (f.x > W - f.r - 8 && f.dir > 0))) { f.turns--; f.dir = -f.dir; }
          if ((f.x < -60 && f.dir < 0) || (f.x > W + 60 && f.dir > 0)) f.dead = true;
        }
      } else if (f.type === 'drifter' || f.type === 'splitter' || f.type === 'spook') {
        f.vx += Math.sin(f.t * 0.9) * 12 * dt; f.vy += Math.cos(f.t * 0.7) * 10 * dt;
        const sp = Math.hypot(f.vx, f.vy) || 1, want = f.type === 'drifter' ? 55 : 36; f.vx *= want / sp; f.vy *= want / sp;
        f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.type === 'spook') {
          const T = SPOOK_SOLID + SPOOK_GONE + 2 * SPOOK_FADE, p = f.t % T, was = f.fade;
          f.fade = p < SPOOK_SOLID ? 1 : p < SPOOK_SOLID + SPOOK_FADE ? 1 - (p - SPOOK_SOLID) / SPOOK_FADE : p < T - SPOOK_FADE ? 0 : (p - T + SPOOK_FADE) / SPOOK_FADE;
          if (was < 1 && f.fade >= 1 && G.clearT < 0) boo(f);
        }
      } else if (f.type === 'bulwark') {
        // low in the zone, where the balls pass
        f.x += f.dir * (f.panic ? PANIC_V : 30) * dt;
        if (f.x < 30) f.dir = 1; else if (f.x > W - 30) f.dir = -1;
        f.y += (z.bot - 14 - f.y) * Math.min(1, dt * 1.5);
      } else if (f.type === 'jester') {
        f.x += Math.cos(f.t * 1.3) * 40 * dt; f.y += Math.sin(f.t * 2.1) * 25 * dt;
        if (f.blink > 0) f.blink -= dt;
        if (f.tp > 0) f.tp -= dt;
        const near = f.tp <= 0 && G.balls.find((o) => !o.stuck && Math.hypot(o.x - f.x, o.y - f.y) < JINX_NEAR + f.r);
        if (near) jinxHop(f, near, z);
      } else if (f.type === 'zapper') {
        f.y += (z.top + 4 + Math.sin(f.t * 1.1) * 6 - f.y) * Math.min(1, dt * 1.5);
        if (f.charge > 0) {
          f.charge += dt / ZAP_CHARGE;
          if (f.charge >= 1) { f.charge = 0; f.cd = rand(ZAP_MIN, ZAP_MAX); if (G.clearT < 0) laserAt(f.x, ZAP_WARN); }
        } else {
          f.x += clamp(paddle.x - f.x, -45 * dt, 45 * dt);
          if (G.clearT < 0 && (f.cd -= dt) <= 0) { f.charge = 0.01; sfx.riser(); }
        }
      } else if (f.type === 'shooter') {
        f.x += f.dir * 70 * dt;
        if (f.x < 30 || f.x > W - 30) f.dir *= -1;
        f.y += (z.top + 20 - f.y) * Math.min(1, dt * 1.5);
        f.cd -= dt;
        if (f.cd <= 0 && G.clearT < 0) { f.cd = rand(3, 4.2); enemyShot(f.x, f.y + f.r, aimAtPaddle(f.x, f.y) + rand(-0.12, 0.12), 170); sfx.spit(); }
      } else if (f.type === 'mender') {
        f.x += f.dir * 45 * dt; if (f.x < 30 || f.x > W - 30) f.dir *= -1;
        f.y += (z.top + 6 + Math.sin(f.t) * 10 - f.y) * Math.min(1, dt * 2);
        f.cd -= dt;
        if (f.cd <= 0) {
          f.cd = 3.5;
          let best = null, bd = 160;
          for (const b of G.bricks) {
            if (!b.alive || b.type === 'stone' || b.hp >= b.maxhp) continue;
            const d = Math.hypot(b.x + b.w / 2 - f.x, b.y + b.h / 2 - f.y); if (d < bd) { bd = d; best = b; }
          }
          if (best) { best.hp++; best.flash = 0.15; G.bolts.push({ pts: [[f.x, f.y], [best.x + best.w / 2, best.y + best.h / 2]], t: 0.3, T: 0.3, c: '#5ee08a' }); }
        }
      } else if (f.type === 'thief') {
        let target = null, bd = Infinity;
        for (const c of G.coins) { const d = Math.hypot(c.x - f.x, c.y - f.y); if (d < bd) { bd = d; target = c; } }
        if (f.loot >= 10 || (f.loot > 0 && !target && (f.idle = (f.idle || 0) + dt) > 4)) f.fleeing = true;
        let tx, ty;
        if (f.fleeing) { tx = f.x; ty = -40; }
        else if (target) { tx = target.x; ty = target.y; f.idle = 0; }
        else { tx = W / 2 + Math.sin(f.t * 0.6) * 160; ty = z.top + 30; }
        const dx = tx - f.x, dy = ty - f.y, d = Math.hypot(dx, dy) || 1, sp = f.fleeing ? 90 : 130;
        f.x += (dx / d) * Math.min(sp * dt, d); f.y += (dy / d) * Math.min(sp * dt, d);
        if (target && !f.fleeing && Math.hypot(target.x - f.x, target.y - f.y) < f.r + 6) {
          target.dead = true; f.loot += target.val; sfx.steal();
        }
        if (f.fleeing && f.y < HUD_H - 10) {
          f.dead = true; f.escaped = true;
          say(clamp(f.x, 80, W - 80), HUD_H + 20, `Thief got away with ${f.loot}!`, '#ff6b8b', 1.4);
        }
      } else if (f.type === 'snail' && f.shelf) {
        f.x = W / 2 + Math.sin(f.t * 0.9) * 170; f.dir = Math.cos(f.t * 0.9) >= 0 ? 1 : -1;
        if (G.clearT < 0 && (f.cd -= dt) <= 0) { f.cd = 0.34; throwStock(f); }
      } else if (f.type === 'snail') {
        f.x += f.dir * 14 * dt;
        if ((f.x < -40 && f.dir < 0) || (f.x > W + 40 && f.dir > 0)) f.dead = true;
      } else if (f.type === 'pinata') {
        f.x = W / 2 + Math.sin(f.t * 1.3) * 130; f.y = 225 + Math.cos(f.t * 2.6) * 22;
      } else if (f.type === 'bomber') {
        updateBomber(f, dt, z);
      }
      if (f.type !== 'thief' && !passive(f) && !f.dive) {
        if (f.x < f.r) { f.x = f.r; f.vx = Math.abs(f.vx); } if (f.x > W - f.r) { f.x = W - f.r; f.vx = -Math.abs(f.vx); }
        if (f.y < z.top) { f.y = Math.min(f.y + 60 * dt, z.top); f.vy = Math.abs(f.vy); }
        if (f.y > z.bot) { f.y = z.bot; f.vy = -Math.abs(f.vy); }
      }
    }
    G.foes = G.foes.filter((f) => !f.dead);

    updateBoss(dt);
    if (frozen) return;

    for (const s of G.eshots) {
      s.t += dt;
      if (s.k === 'curse') s.vy = Math.min(s.vy + 320 * dt, 260);
      if (s.k === 'paper') s.x += Math.cos(s.t * 6) * 110 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.k && (s.x < 8 || s.x > W - 8)) { s.vx = -s.vx; s.x = clamp(s.x, 8, W - 8); }
      if (s.x < -10 || s.x > W + 10 || s.y > bottom() + 10) { s.dead = true; continue; }
      if (s.vy > 0 && s.y + s.r >= PADDLE_Y && s.y - s.r <= PADDLE_Y + PADDLE_H && Math.abs(s.x - paddle.x) <= paddle.w / 2 + s.r) {
        s.dead = true;
        const hurt = hurtPaddle(s.x, s.k === 'curse' ? '#ff5c5c' : '#9cff57');
        if (hurt && s.k === 'curse') {
          const tax = Math.min(run.coins, 3 + Math.floor(run.level / 5));
          run.coins -= tax; sfx.curse(); say(s.x, PADDLE_Y - 24, `TAXED −${tax}`, '#ff5c5c', 1.1);
        }
        // the Deflector sends a blocked shot back up
        if (!hurt && s.k !== 'sock') G.shots.push({ x: s.x, y: PADDLE_Y - 8, vx: 0, vy: -650, dmg: gunDmg(3), k: 'back' });
      }
    }
    G.eshots = G.eshots.filter((s) => !s.dead);

    for (const l of G.lasers) {
      if (l.warn > 0) { l.warn -= dt; if (l.warn <= 0) { sfx.beam(); shake(4); } continue; }
      l.fire -= dt;
      if (!l.hit && Math.abs(paddle.x - l.x) < paddle.w / 2 + l.w / 2) { l.hit = true; hurtPaddle(paddle.x, '#ff2a4d'); }
    }
    G.lasers = G.lasers.filter((l) => l.fire > 0);
  }
  // Bomber: hovers, flashes a warning, then dives at the place where the paddle was. Pop it before it lands.
  function updateBomber(f, dt, z) {
    if (!f.dive) {
      f.x += f.dir * 60 * dt; if (f.x < 30 || f.x > W - 30) f.dir *= -1;
      f.y += (z.top + 10 - f.y) * Math.min(1, dt * 1.5);
      if (G.clearT >= 0 || (f.cd -= dt) > -0.7) return; // the last 0.7 s is the warning
      const dx = paddle.x - f.x, dy = PADDLE_Y - f.y, d = Math.hypot(dx, dy) || 1;
      f.dive = true; f.vx = (dx / d) * 340; f.vy = (dy / d) * 340; sfx.spit();
      return;
    }
    f.x += f.vx * dt; f.y += f.vy * dt;
    if (f.y < PADDLE_Y - 4) return;
    f.dead = true; burst(f.x, f.y, '#ff5c5c', 14, 200); ring(f.x, f.y, 40, '#ff5c5c'); sfx.boom(true);
    if (Math.abs(f.x - paddle.x) <= paddle.w / 2 + f.r) hurtPaddle(f.x, '#ff5c5c');
  }

  // ---------- bosses ----------
  // Every boss has three phases (at 66% and 33% health) and its own attacks. An attack can stun the paddle or take
  // a few coins; it never takes a life. Overtime damage guarantees that every boss falls.
  const BOSSES = [null,
    { name: 'Crate King', w: 150, h: 46, says: ['Fragile? ME?', 'Ship it!', 'Handle with care!', 'This side up!'], dies: 'Return to sender...' },
    { name: 'Twin Cannon', w: 160, h: 44, says: ['Pew. Pew.', 'Have you tried dodging?', 'Reloading...', 'Target acquired!'], dies: 'Out of ammo...' },
    { name: 'Bazaar Baron', w: 140, h: 48, says: ['No refunds!', 'Everything must go!', 'Prices just went up!', 'That will cost you!'], dies: 'I am ruined!' },
    { name: 'Slime Queen', w: 130, h: 66, says: ['Wobble wobble!', 'Bow to the goo!', 'Sticky situation!', 'Bloop.'], dies: 'I am melting...' },
    { name: 'The Auditor', w: 170, h: 50, says: ['Receipts, please.', 'That is not deductible.', 'You owe 3 coins. And interest.', 'Audit time!'], dies: 'Filing... for... bankruptcy...' },
    { name: 'Gullet, the Coin Purse', w: 150, h: 58, says: ['Exact change only!', 'Feed me!', 'Keep the change? I WILL.', 'Snap!', 'No coin left behind!'], dies: 'I am... all... spent...' },
    { name: 'Number One, the First Brick', w: 124, h: 54, says: ['Slowly, dear.', 'One brick a day.', 'Mind the mortar.', 'I am not going anywhere.', 'I have been here since the first Tuesday.'], dies: LORE.memories[2] },
  ];
  const BOSS_Y = 94, STOMP_Y = 420;
  // Number One, the First Brick (level 100). She never attacks. Only a ball hurts her: guns, drones and blasts
  // go 'tink'. She drifts over the middle, and FIRST_RING bricks of her map's wheel turn around her; she lays new
  // bricks under herself (at most LAY_MAX bricks stand at a time) and builds the ring again at every phase.
  const FIRST_K = 16, LAY_MAX = 44, LAY_ROWS = [5, 7];
  // The health of a boss follows the brick toughness of its level, and the heat at a lower rate: area damage
  // does not help against one target. Boss levels get a longer clock. Gullet has less: his hide takes most damage.
  const BOSS_K = [0, 75, 55, 50, 35, 35, 22, FIRST_K];
  const bossHp = (n, kind) => Math.round(BOSS_K[kind] * hpMult(n));
  const BOSS_CLOCK_S = 20;
  const bossAlt = () => Math.min(2, (run.level > ACT1 ? 1 : 0) + (run.stars ? 1 : 0));
  function makeBoss(kind) {
    const d = BOSSES[kind], hp = Math.round(bossHp(run.level, kind) * Math.pow(heatMult(), 0.6));
    const B = { kind, x: W / 2, y: BOSS_Y, w: d.w, h: d.h, hp, maxhp: hp, t: 0, phase: 1, atkT: 3, moveT: 4, talkT: 5, flash: 0, dead: false,
      coinAcc: 0, talk: null, state: 'idle', stateT: 0, vx: 95, vy: 40, alt: bossAlt() };
    if (kind === 7) return Object.assign(B, { tinkT: -9, memory: '', atkT: 5 });
    if (kind !== 6) return B;
    return Object.assign(B, { y: GULLET_Y, w: GULLET_W0, purse: [], gulps: [], full: 0, open: 0, claspT: 0, gulpT: 0, hicT: 0, sprayT: -9, tinkT: -9, ate: 0 });
  }
  function bossSay(s) {
    G.boss.talk = { s, t: 2.2 }; sfx.taunt();
    if (lv('d_parrot') && G.clearT < 0 && G.time - G.lastBounceT < 2) after(0.9, () => parrotEcho(s));
  }
  // Polly the parrot rides on the paddle. Every PARROT_EVERY paddle bounces she pecks the lowest brick that she can
  // hurt. She repeats the lines of a boss, and that hurts the boss.
  const PARROT_EVERY = 5, PARROT_LINES = ['Polly wants a brick!', 'SQUAWK!', 'Pieces of eight!', 'Peck peck!', 'Who is a pretty bird?'];
  const parrotX = () => paddle.x + paddle.w / 2 - 10;
  function parrotPeck() {
    let k = null;
    for (const o of G.bricks) if (hurtable(o) && (!k || o.y > k.y)) k = o;
    if (!k) return;
    G.bolts.push({ pts: [[parrotX(), PADDLE_Y - 12], [k.x + k.w / 2, k.y + k.h / 2]], t: 0.2, T: 0.2, c: '#7cf2a8' });
    hitBrick(k, gunDmg(2), false); sfx.squawk(1);
    say(clamp(parrotX(), 90, W - 90), PADDLE_Y - 30, pick(PARROT_LINES), '#7cf2a8', 0.9);
  }
  function parrotEcho(s) {
    const B = G.boss;
    if (!B || B.dead || G.clearT >= 0) return;
    G.bolts.push({ pts: [[parrotX(), PADDLE_Y - 12], [B.x, B.y + B.h]], t: 0.2, T: 0.2, c: '#7cf2a8' });
    say(clamp(parrotX(), 120, W - 120), PADDLE_Y - 40, `SQUAWK! ${s.toUpperCase()}`, '#7cf2a8', 1.4);
    sfx.squawk(2); damageBoss(gunDmg(4));
  }
  // The Slime Queen splits in two at phase 3: a twin mirrors her x position. Both are QUEEN_SPLIT of her size and
  // share her health.
  const QUEEN_SPLIT = 0.7;
  const bossXs = (B) => (B.twin ? [B.x, W - B.x] : [B.x]);
  // The Bazaar Baron can leave his hat behind when he teleports. A ball that hits it pays.
  const HAT_CHANCE = 0.25, HAT_S = 4, HAT_W = 124, HAT_PAY = 6;
  function hatHit(B) {
    poof(B.hat.x, B.hat.y - 12, '#ffd23f'); dropCoin(B.hat.x, B.hat.y, HAT_PAY, true); sfx.jackpot();
    B.hat = null; bossSay('My hat!');
  }
  // raw = the damage ignores Gullet's hide.
  function damageBoss(dmg, raw = false) {
    const B = G.boss; if (!B || B.dead) return;
    // the Crate King lands on his head after a stomp
    if (B.kind === 1 && B.state === 'rest') dmg *= 2;
    if (B.kind === 6 && !raw) { dmg *= GULLET_HIDE; gulletTink(B); }
    if (B.kind === 7 && !raw) { gulletTink(B); return; }
    B.hp -= dmg; B.flash = 0.1; sfx.bossHit();
    // a boss leaks coins as it takes damage: 25 drops over the fight
    B.coinAcc += Math.min(dmg / B.maxhp, 0.2);
    while (B.coinAcc >= 0.04) { B.coinAcc -= 0.04; dropCoin(B.x + rand(-40, 40), B.y + B.h, 1); }
    const phase = B.hp > B.maxhp * 0.66 ? 1 : B.hp > B.maxhp * 0.33 ? 2 : 3;
    if (phase > B.phase && B.hp > 0) {
      B.phase = phase; B.atkT = 1.5;
      say(W / 2, clamp(B.y + B.h + 54, 170, 420), phase === 3 ? (B.kind === 7 ? 'SHE REMEMBERS!' : 'ENRAGED!') : 'PHASE 2!', '#ff2a4d', 1.6, true);
      sfx.warn(); flashScreen('#ff2a4d', 0.3); shake(8); G.hitstop = 0.08;
      bossSay(pick(BOSSES[B.kind].says));
      BOSS_PHASE[B.kind](B);
    }
    if (B.hp > 0 && B.kind === 6 && B.phase === 3) gulletSpray(B);
    if (B.hp > 0) return;
    B.dead = true; shake(16); sfx.bossDie(); buzz([40, 40, 40, 40, 120]);
    if (B === G.boss) run.hats = (run.hats || 0) + 1;
    if (B.kind === 6) gulletBurst(B);
    G.slowmo = 1.2; flashScreen('#ffffff', 0.6); G.lasers = []; G.eshots = [];
    G.cam = { x: B.x, y: B.y + B.h / 2, t: 1.2, T: 1.2 }; sfx.roar();
    for (let i = 0; i < 7; i++) after(i * 0.07, () => { const x = B.x + rand(-60, 60), y = B.y + rand(-5, B.h); burst(x, y, pick(RAINBOW), 20, 260); ring(x, y, 50, '#ffd23f'); });
    dropCoin(B.x, B.y + 20, 15 + 10 * B.kind);
    run.score += 2000 * B.kind;
    say(W / 2, H / 2, BOSSES[B.kind].name + ' defeated!', '#ffd23f', 2, true);
    say(W / 2, H / 2 + 34, `"${BOSSES[B.kind].dies}"`, '#ffffff', 2);
    for (const b of G.bricks) if (b.alive && b.type !== 'stone') destroyBrick(b);
    for (const f of G.foes) damageFoe(f, 999);
  }
  // Drops n new bricks into free cells below the boss.
  function dropBricks(n, type, hp) {
    const free = [];
    for (let r = 4; r <= 8; r++) for (let c = 0; c < COLS; c++) if (!G.bricks.some((b) => b.alive && b.row === r && b.col === c)) free.push([r, c]);
    for (let i = 0; i < n && free.length; i++) {
      const [r, c] = free.splice((Math.random() * free.length) | 0, 1)[0];
      const b = makeBrick(r, c, type, Math.max(1, Math.round(hp * hpMult(run.level) * heatMult())));
      b.delay = G.time; G.bricks.push(b);
    }
    sfx.stone();
  }
  function poof(x, y, color) { burst(x, y, color, 16, 200); ring(x, y, 60, color, 0.35); }
  const sweepX = (B, speed) => W / 2 + Math.sin(B.t * speed) * (W / 2 - B.w / 2 - 8);

  // Gullet, the Coin Purse. His hide takes GULLET_HIDE of the damage. His weak spot is the open clasp on top: a ball
  // that comes down on it does GULLET_CLASP times the damage, and then the clasp is shut for GULLET_GULP_S. The clasp
  // is open for GULLET_OPEN_S of every GULLET_CYCLE seconds, while he inhales and while he lies after a belly flop;
  // from phase 3 it is broken and always open. He inhales the coins that lie on bricks or fly near him (not fat
  // coins). He holds at most GULLET_HOLD coins and keeps their values; each coin makes him GULLET_GROW wider. He gives
  // them back when he hiccups (phase 2), when a hit sprays them out (phase 3) and when he bursts.
  const GULLET_Y = 110, GULLET_W0 = 130, GULLET_GROW = 2.5, GULLET_HOLD = 30, GULLET_HIDE = 0.25, GULLET_CLASP = 3;
  const GULLET_LIP = 0.45; // half width of the clasp, as a part of his width
  const GULLET_CYCLE = 7, GULLET_OPEN_S = 2.5, GULLET_GULP_S = 0.6, GULLET_HIC_S = 0.3, GULLET_SWEEP = 0.5;
  const GULLET_SUCK_R = 170, GULLET_PULL = 5, GULLET_INHALE_S = 2.2, GULLET_HIC_N = 3, GULLET_SPRAY_S = 0.3, GULLET_SPRAY_N = 2;
  const claspOpen = (B) => B.open > 0.6 && B.gulpT <= 0;
  const gulletFood = (B, c) => !c.dead && !c.fat && !(c.bub > 0) && (c.on || Math.hypot(c.x - B.x, c.y - B.y - B.h / 2) < GULLET_SUCK_R);
  const gulletRoom = (B) => GULLET_HOLD - B.purse.length - B.gulps.length;
  const gulletResume = (B) => { B.t = Math.asin(clamp((B.x - W / 2) / (W / 2 - B.w / 2 - 8), -1, 1)) / GULLET_SWEEP; };
  function gulletFit(B) {
    B.w = GULLET_W0 + GULLET_GROW * B.purse.length; B.full = B.purse.length / GULLET_HOLD;
    B.x = clamp(B.x, B.w / 2, W - B.w / 2);
  }
  // A coin of value val flies out of his clasp with speed (vx, vy).
  function gulletSpit(B, val, vx, vy) {
    dropCoin(B.x, B.y + 8, 1, true);
    const c = G.coins[G.coins.length - 1];
    c.val = val; c.vx = vx; c.vy = vy; c.bub = 0;
  }
  function gulletTink(B) {
    if (G.time - B.tinkT < 0.3) return;
    B.tinkT = G.time;
    const x = B.x + rand(-B.w / 3, B.w / 3);
    say(x, B.y + B.h + 6, 'tink', '#c9d0ff', 0.4); burst(x, B.y + B.h - 4, '#b08a5a', 4, 80);
  }
  // Ball b has bounced off the boss. Gullet: a ball that was pushed out over his top came down on him.
  function ballHitBoss(b, dmg) {
    const B = G.boss;
    if (B.kind === 7) { damageBoss(dmg, true); return; }
    if (B.kind !== 6 || !claspOpen(B) || b.y + b.r > B.y + 0.5 || Math.abs(b.x - B.x) > B.w * GULLET_LIP) { damageBoss(dmg); return; }
    // up and out to the side, so that the ball does not stay between him and the ceiling
    const sp = Math.hypot(b.vx, b.vy), side = Math.sign(b.x - B.x) || 1;
    b.vx = side * sp * 0.5; b.vy = -sp * 0.866;
    B.gulpT = GULLET_GULP_S; sfx.spit();
    say(b.x, B.y - 14, 'GULP! ×3', '#ffd23f', 0.8, true); ring(b.x, B.y, 40, '#ffd23f', 0.3);
    damageBoss(dmg * GULLET_CLASP, true);
  }
  function gulletInhale(B) {
    let room = gulletRoom(B);
    for (const c of G.coins) {
      if (room <= 0) return;
      if (!gulletFood(B, c)) continue;
      c.dead = true; room--;
      B.gulps.push({ x: c.x, y: c.y, spin: c.spin, val: c.val, t: 0 });
    }
  }
  // Timers, the clasp, and the coins on their way into his clasp.
  function gulletTick(B, dt) {
    B.gulpT = Math.max(0, B.gulpT - dt); B.hicT = Math.max(0, B.hicT - dt); B.claspT += dt;
    const st = B.state;
    const want = B.phase === 3 || st === 'inhale' || st === 'rest' ? 1 : st === 'aim' || st === 'drop' || B.gulpT > 0 ? 0 : B.claspT % GULLET_CYCLE < GULLET_OPEN_S ? 1 : 0;
    B.open += (want - B.open) * Math.min(1, dt * 8);
    if (!B.gulps.length) return;
    const mx = B.x, my = B.y + 8, k = Math.min(1, dt * GULLET_PULL);
    for (const g of B.gulps) {
      g.x += (mx - g.x) * k; g.y += (my - g.y) * k; g.spin += dt * 14;
      if ((g.t += dt) < 1.2 && Math.hypot(mx - g.x, my - g.y) > 12) continue;
      g.in = true; B.purse.push(g.val); B.ate++;
    }
    if (!B.gulps.some((g) => g.in)) return;
    B.gulps = B.gulps.filter((g) => !g.in); gulletFit(B); sfx.steal();
  }
  // Phase 2 attack: three hiccups. Each one throws up to GULLET_HIC_N coins in arcs, and at times a cursed coin.
  function gulletHiccups(B) {
    if (!B.purse.length) bossSay('Hic... I am empty!');
    for (let i = 0; i < 3; i++) after(0.3 + i * 0.4, () => {
      if (G.boss !== B || B.dead) return;
      B.hicT = GULLET_HIC_S; sfx.spit(); say(B.x, B.y - 10, 'HIC!', '#ffd23f', 0.6);
      for (let j = 0; j < GULLET_HIC_N && B.purse.length; j++) gulletSpit(B, B.purse.pop(), (Math.random() < 0.5 ? -1 : 1) * rand(110, 220), rand(-200, -120));
      if (Math.random() < 0.5) enemyShot(B.x + rand(-30, 30), B.y + B.h, rand(-0.6, 0.6), 110, 'curse');
      gulletFit(B);
    });
  }
  function gulletSpray(B) {
    if (G.time - B.sprayT < GULLET_SPRAY_S || !B.purse.length) return;
    B.sprayT = G.time;
    for (let i = 0; i < GULLET_SPRAY_N && B.purse.length; i++) gulletSpit(B, B.purse.pop(), rand(-200, 200), rand(-200, -90));
    gulletFit(B);
  }
  function gulletBurst(B) {
    const vals = B.purse.concat(B.gulps.map((g) => g.val));
    B.purse = []; B.gulps = [];
    for (const v of vals) gulletSpit(B, v, rand(-240, 240), rand(-260, -60));
    if (vals.length) say(B.x, B.y + B.h + 30, 'RIIIP!', '#ffd23f', 1.4, true);
  }
  const gulletLater = (B, s, line) => after(s, () => { if (G.boss === B && !B.dead) bossSay(line); });

  // One-time events when a boss enters phase 2 or 3.
  const BOSS_PHASE = [null,
    () => dropBricks(4, 'normal', 2),
    (B) => { for (const x of [80, 240, 400]) laserAt(x + rand(-30, 30), 1.3); },
    (B) => { for (let i = 0; i < 2 + B.phase; i++) enemyShot(B.x + rand(-30, 30), B.y + B.h, rand(-0.5, 0.5), 60, 'curse'); },
    (B) => {
      for (const s of [-1, 1]) spawnFoe(B.phase === 2 ? 'splitter' : 'drifter', clamp(B.x + s * 80, 30, W - 30), 230);
      if (B.phase < 3) return;
      B.twin = true; B.w = Math.round(BOSSES[4].w * QUEEN_SPLIT); B.h = Math.round(BOSSES[4].h * QUEEN_SPLIT);
      poof(W - B.x, B.y + B.h / 2, '#7ee05a');
    },
    (B) => { dropBricks(4, 'steel', 3); for (let i = 0; i < B.phase - 1; i++) spawnFoe('bomber'); },
    (B) => {
      if (B.phase === 2) { dropBricks(3, 'normal', 2); if (!B.ate) gulletLater(B, 1.2, 'Not one coin? I am all skin!'); return; }
      poof(B.x, B.y + 8, '#ffd23f'); sfx.stone(); gulletLater(B, 1.2, 'My clasp! It is BROKEN!');
    },
    (B) => {
      B.memory = LORE.memories[B.phase - 2]; bossSay(B.memory);
      relayRing(); layBricks(B, 2 + B.phase);
      for (const s of [-1, 1]) spawnFoe('mender', clamp(B.x + s * 130, 30, W - 30), 280);
    },
  ];
  // Lays n bricks into free cells of LAY_ROWS under the boss.
  function layBricks(B, n) {
    if (G.bricks.filter((b) => b.alive).length >= LAY_MAX) return;
    const c0 = Math.round((B.x - LEFT - BW / 2) / (BW + GAP)), free = [];
    for (let r = LAY_ROWS[0]; r <= LAY_ROWS[1]; r++) for (let c = Math.max(0, c0 - 2); c <= Math.min(COLS - 1, c0 + 2); c++) if (!G.bricks.some((b) => b.alive && b.row === r && b.col === c)) free.push([r, c]);
    for (let i = 0; i < n && free.length; i++) {
      const [r, c] = free.splice((Math.random() * free.length) | 0, 1)[0], steel = B.phase > 1 && Math.random() < 0.3;
      const b = makeBrick(r, c, steel ? 'steel' : 'normal', Math.max(1, Math.round((steel ? 3 : 2) * hpMult(run.level) * heatMult())));
      b.delay = G.time; G.bricks.push(b);
    }
    sfx.stone();
  }
  // The broken bricks of her ring stand up again.
  function relayRing() {
    for (const b of G.bricks) if (b.wheel != null && !b.alive) { b.alive = true; b.hp = b.maxhp; b.delay = G.time; b.flash = 0.2; }
  }
  // Movement and attacks. live = the ball is in play, so attacks are allowed.
  const BOSS_AI = [null,
    // Crate King: sweeps, throws crates and slime; from phase 2 he stomps down at the paddle.
    (B, dt, live) => {
      if (B.state === 'idle') {
        B.x = sweepX(B, 0.55); B.y += (BOSS_Y - B.y) * Math.min(1, dt * 4);
        if (!live || (B.atkT -= dt) > 0) return;
        const roll = Math.random();
        if (B.phase >= 2 && roll < 0.35) { B.state = 'aim'; B.stateT = 0.9; bossSay('STOMP!'); }
        else if (roll < 0.65) { B.atkT = 3.6 - B.phase * 0.4; dropBricks(B.phase, 'normal', 2); }
        else { B.atkT = 2.9 - B.phase * 0.3; for (const a of [-0.35, 0, 0.35]) enemyShot(B.x, B.y + B.h, a, 160); sfx.bossFire(); }
      } else if (B.state === 'aim') {
        B.x = clamp(B.x + clamp(paddle.x - B.x, -280 * dt, 280 * dt) + rand(-2, 2), B.w / 2, W - B.w / 2);
        if ((B.stateT -= dt) <= 0) B.state = 'drop';
      } else if (B.state === 'drop') {
        B.y += 900 * dt;
        if (B.y < STOMP_Y) return;
        B.y = STOMP_Y; B.state = 'rest'; B.stateT = 1.8;
        bossSay('This side up!'); say(B.x, B.y - 16, 'DIZZY! Double damage', '#ffd23f', 1.6);
        shake(12); sfx.boom(); ring(B.x, B.y + B.h, 130, '#c8874a', 0.5, 4);
        for (const a of [-1.1, -0.6, 0.6, 1.1]) enemyShot(B.x, B.y + B.h, a, 190);
      } else if (B.state === 'rest') {
        if ((B.stateT -= dt) <= 0) B.state = 'rise';
      } else {
        B.y -= 260 * dt;
        if (B.y > BOSS_Y) return;
        // continue the sweep from where he is
        B.y = BOSS_Y; B.state = 'idle'; B.atkT = 2; B.t = Math.asin(clamp((B.x - W / 2) / (W / 2 - B.w / 2 - 8), -1, 1)) / 0.55;
      }
    },
    // Twin Cannon: aimed double shots, laser columns on the paddle, blob minions.
    (B, dt, live) => {
      B.x = sweepX(B, 0.7);
      if (!live || (B.atkT -= dt) > 0) return;
      const roll = Math.random(), by = B.y + B.h;
      if (roll < 0.4) { B.atkT = 2.3; for (const ox of [-55, 55]) enemyShot(B.x + ox, by, aimAtPaddle(B.x + ox, by), 185); sfx.bossFire(); }
      else if (roll < 0.78) {
        B.atkT = 2.8;
        const xs = [paddle.x];
        if (B.phase >= 2) xs.push(clamp(paddle.x + (Math.random() < 0.5 ? -130 : 130), 40, W - 40));
        if (B.phase >= 3) xs.push(rand(40, W - 40));
        for (const x of xs) laserAt(x);
      } else { B.atkT = 3; if (G.foes.length < 4) { for (let i = 0; i < B.phase; i++) spawnFoe('drifter', clamp(B.x + rand(-60, 60), 30, W - 30), 230); bossSay('Minions!'); } }
    },
    // Bazaar Baron: teleports, throws coins (some are cursed), fans of slime, hired help.
    (B, dt, live) => {
      B.y = (B.by || BOSS_Y) + Math.sin(B.t * 2) * 5;
      if (!live) return;
      if ((B.moveT -= dt) <= 0) {
        B.moveT = 5.5 - B.phase; poof(B.x, B.y + B.h / 2, '#d4a5ff');
        if (!B.hat && Math.random() < HAT_CHANCE) B.hat = { x: B.x, y: B.y, t: HAT_S };
        B.x = pick([90, W / 2, W - 90].filter((x) => Math.abs(x - B.x) > 40));
        // from phase 2 the Baron also appears lower in the field
        B.by = B.phase >= 2 && Math.random() < 0.5 ? 292 : BOSS_Y;
        B.y = B.by + Math.sin(B.t * 2) * 5;
        poof(B.x, B.y + B.h / 2, '#d4a5ff'); sfx.teleport();
      }
      if ((B.atkT -= dt) > 0) return;
      const roll = Math.random(), by = B.y + B.h;
      if (roll < 0.4) {
        B.atkT = 2.7; dropCoin(B.x, by, 3);
        for (let i = 0; i < B.phase; i++) enemyShot(B.x + rand(-30, 30), by, rand(-0.7, 0.7), 110, 'curse');
        if (Math.random() < 0.5) bossSay('Free samples!');
      } else if (roll < 0.72) { B.atkT = 2.3; const aim = aimAtPaddle(B.x, by); for (const a of [-0.5, -0.25, 0, 0.25, 0.5]) enemyShot(B.x, by, aim + a, 165); sfx.bossFire(); }
      else if (B.phase >= 3 && roll < 0.88) { B.atkT = 3.2; for (let i = 0; i < 10; i++) after(i * 0.12, () => { if (!B.dead) enemyShot(B.x, B.y + B.h, -1.2 + i * 0.27, 150); }); }
      else { B.atkT = 3.2; if (G.foes.length < 5) spawnFoe(Math.random() < 0.5 ? 'thief' : 'mender', B.x, 230); }
    },
    // Slime Queen: bounces around the top, rains slime, spawns blobs.
    (B, dt, live, fast) => {
      B.x += B.vx * fast * dt; B.y += B.vy * fast * dt;
      if (B.x < B.w / 2) { B.x = B.w / 2; B.vx = Math.abs(B.vx); } if (B.x > W - B.w / 2) { B.x = W - B.w / 2; B.vx = -Math.abs(B.vx); }
      if (B.y < 66) { B.y = 66; B.vy = Math.abs(B.vy); } if (B.y > 116) { B.y = 116; B.vy = -Math.abs(B.vy); }
      if (!live || (B.atkT -= dt) > 0) return;
      const roll = Math.random();
      if (roll < 0.45) { B.atkT = 2.8; for (let i = 0; i < 3 + B.phase; i++) enemyShot(rand(20, W - 20), HUD_H + 4, 0, rand(190, 250)); sfx.bossFire(); bossSay('Rain!'); }
      else if (roll < 0.75) { B.atkT = 2.4; for (const a of [-0.6, -0.3, 0, 0.3, 0.6]) enemyShot(B.x, B.y + B.h, a, 170); sfx.bossFire(); }
      else { B.atkT = 3; if (G.foes.length < 5) spawnFoe('drifter', B.x, B.y + B.h + 30); }
    },
    // The Auditor: a saucer. Tax forms, laser columns, and a tractor beam that takes falling coins.
    (B, dt, live) => {
      if (B.state === 'tractor') {
        if ((B.stateT -= dt) <= 0) { B.state = 'idle'; B.atkT = 1.5; }
        return;
      }
      B.x = sweepX(B, 0.5); B.y = BOSS_Y + Math.sin(B.t * 1.7) * 14;
      if (!live || (B.atkT -= dt) > 0) return;
      const roll = Math.random(), by = B.y + B.h;
      if (roll < 0.3) { B.atkT = 2.6; for (let i = 0; i < 1 + B.phase; i++) enemyShot(B.x + rand(-50, 50), by, rand(-0.3, 0.3), 125, 'paper'); sfx.bossFire(); }
      else if (roll < 0.6) { B.atkT = 2.8; laserAt(paddle.x); for (let i = 0; i < B.phase; i++) laserAt(rand(40, W - 40), 1 + i * 0.35); }
      else if (roll < 0.8 && G.coins.length > 2) { B.state = 'tractor'; B.stateT = 2.4; bossSay('Mine now.'); sfx.teleport(); }
      else { B.atkT = 3; if (G.foes.length < 4) spawnFoe(Math.random() < 0.5 ? 'bomber' : 'shooter'); }
    },
    // Gullet: waddles along the top and inhales coins, belly flops at the paddle; from phase 2 he hiccups coins.
    (B, dt, live) => {
      gulletTick(B, dt);
      if (B.state === 'idle') {
        B.x = sweepX(B, GULLET_SWEEP); B.y += (GULLET_Y - Math.abs(Math.sin(B.t * 4)) * 4 - B.y) * Math.min(1, dt * 6);
        if (!live || (B.atkT -= dt) > 0) return;
        const roll = Math.random(), p = B.phase === 3 ? 0.5 : 0.4, food = gulletRoom(B) > 0 && G.coins.some((c) => gulletFood(B, c));
        if (roll < p && food) { B.state = 'inhale'; B.stateT = GULLET_INHALE_S; bossSay('Ssssnnnfff!'); sfx.teleport(); }
        else if (roll < p && B.phase >= 2 && B.purse.length) { B.atkT = 3; gulletHiccups(B); }
        else if (roll < p && !B.purse.length) { B.atkT = 2; bossSay('Feed me... I am so flat!'); }
        else if (roll < 0.68) { B.state = 'aim'; B.stateT = 1; bossSay('Belly flop!'); }
        else if (B.phase >= 2) { B.atkT = 3; gulletHiccups(B); }
        else { B.atkT = 2.6; const by = B.y + B.h, aim = aimAtPaddle(B.x, by); for (const a of [-0.3, 0, 0.3]) enemyShot(B.x, by, aim + a, 160); sfx.bossFire(); }
      } else if (B.state === 'inhale') {
        if (live) gulletInhale(B);
        const full = gulletRoom(B) <= 0;
        if ((B.stateT -= dt) > 0 && !full) return;
        if (full) bossSay('Stuffed! No more!');
        B.state = 'idle'; B.atkT = 1.5; gulletResume(B);
      } else if (B.state === 'aim') {
        B.x = clamp(B.x + clamp(paddle.x - B.x, -220 * dt, 220 * dt), B.w / 2, W - B.w / 2);
        if ((B.stateT -= dt) <= 0) B.state = 'drop';
      } else if (B.state === 'drop') {
        B.y += 900 * dt;
        if (B.y < STOMP_Y) return;
        B.y = STOMP_Y; B.state = 'rest'; B.stateT = 1.8;
        bossSay('SPLAT!'); say(B.x, B.y - 16, 'Clasp open! Hit it from above', '#ffd23f', 1.6);
        shake(12); sfx.boom(); ring(B.x, B.y + B.h, B.w * 0.9, '#c8874a', 0.5, 4);
        const n = 2 + Math.floor(B.w / 50);
        for (let i = 0; i < n; i++) enemyShot(B.x - B.w / 2 + (B.w * (i + 0.5)) / n, B.y + B.h, 0, 200);
      } else if (B.state === 'rest') {
        if ((B.stateT -= dt) <= 0) B.state = 'rise';
      } else {
        B.y -= 260 * dt;
        if (B.y > GULLET_Y) return;
        B.y = GULLET_Y; B.state = 'idle'; B.atkT = 2; gulletResume(B);
      }
    },
    // Number One: drifts over the middle and lays bricks. She has no attack.
    (B, dt, live) => {
      B.x = W / 2 + Math.sin(B.t * 0.35) * 100; B.y = BOSS_Y + 8 + Math.sin(B.t * 1.1) * 6;
      if (!live || (B.atkT -= dt) > 0) return;
      B.atkT = 7 - B.phase; layBricks(B, 1 + B.phase);
    },
  ];
  function updateBoss(dt) {
    const B = G.boss;
    if (!B) return;
    if (B.flash > 0) B.flash -= dt;
    if (B.talk && (B.talk.t -= dt) <= 0) B.talk = null;
    if (B.hat && (B.hat.t -= dt) <= 0) { poof(B.hat.x, B.hat.y - 12, '#d4a5ff'); B.hat = null; }
    if (B.dead || G.fx.freeze > 0) return;
    const live = G.started && G.clearT < 0;
    // Spike the Boss's Tea sabotage effects!
    if (G.bossTea && live) {
      const tea = G.bossTea;
      if (tea.id === 'decaf') {
        dt *= 0.7;
        if (tea.yawn > 0) { tea.yawn -= dt; return; }
        if ((tea.t -= dt) <= 0) { tea.t = 6.5; tea.yawn = 2.0; bossSay('Zzz... *YAWN*'); say(B.x, B.y - 12, '💤 DECAF YAWN!', '#9ab8ff', 1.3); }
      } else if (tea.id === 'pepper') {
        if ((tea.t -= dt) <= 0) {
          tea.t = 5.0; bossSay('ACHOOO!! 🔥'); sfx.boom(true); shake(5);
          ring(B.x, B.y + B.h, 110, '#ff6b3d', 0.4, 3);
          const near = G.bricks.filter(hurtable).slice(0, 4);
          for (const k of near) hitBrick(k, Math.max(2, Math.round(ballDmg() * 2)), false);
        }
      } else if (tea.id === 'sherbet') {
        if ((tea.t -= dt) <= 0) {
          tea.t = 5.5; bossSay('*HIC!* My coins!'); sfx.teaSip();
          for (let i = 0; i < 4; i++) dropCoin(B.x + rand(-40, 40), B.y + B.h + 8, 2, true);
        }
      }
    }
    const fast = 1 + 0.25 * (B.phase - 1);
    B.t += dt * fast;
    BOSS_AI[B.kind](B, dt, live, fast);
    if (live && (B.talkT -= dt) <= 0) { B.talkT = rand(7, 11); bossSay(pick(BOSSES[B.kind].says)); }
  }
  const tractorOn = (c) => G.boss && !G.boss.dead && G.boss.state === 'tractor' && Math.abs(c.x - G.boss.x) < 70 && c.y > G.boss.y;

  function foeAt(x, y, pad = 0) {
    for (const f of G.foes) if (!f.dead && !gunProof(f) && Math.hypot(f.x - x, f.y - y) <= f.r + pad) return f;
    return null;
  }
  function bossAt(x, y, pad = 0) {
    const B = G.boss; if (!B || B.dead) return false;
    return y >= B.y - pad && y <= B.y + B.h + pad && bossXs(B).some((bx) => x >= bx - B.w / 2 - pad && x <= bx + B.w / 2 + pad);
  }
  function levelDone() { return G.safari ? G.clock >= G.par : G.boss ? G.boss.dead : destructibleLeft() === 0; }

  // ---------- drawing: enemies and bosses ----------
  // d = a row of BLIMPS, or the colours of the player's War Blimp.
  function drawBlimp(x, y, r, dir, d, flash, pips) {
    const w = r * 1.53, h = r * 0.88;
    ctx.fillStyle = '#7a4a1e'; rr(x - w * 0.27, y + h - 1, w * 0.54, h * 0.47, 2); ctx.fill();
    ctx.fillStyle = flash ? '#ffffff' : d.body; ctx.beginPath(); ctx.ellipse(x, y, w, h, 0, 0, 7); ctx.fill();
    if (!flash) {
      ctx.fillStyle = d.band; ctx.beginPath(); ctx.ellipse(x, y, w * 0.45, h, 0, 0, 7); ctx.fill();
      ctx.fillStyle = d.body; ctx.beginPath(); ctx.ellipse(x, y, w * 0.16, h, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.ellipse(x - w * 0.23, y - h * 0.4, w * 0.46, h * 0.23, 0, 0, 7); ctx.fill();
    }
    ctx.fillStyle = d.band === '#ffffff' ? '#ff9a3d' : d.band; ctx.beginPath(); ctx.moveTo(x - dir * w, y); ctx.lineTo(x - dir * (w + 9), y - 8); ctx.lineTo(x - dir * (w + 9), y + 8); ctx.fill();
    ctx.fillStyle = '#3a2600'; ctx.font = `bold ${Math.round(r * 0.76)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(d.mark, x, y + 1);
    for (let i = 0; i < pips; i++) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x - (pips - 1) * 3 + i * 6, y - h - 6, 2, 0, 7); ctx.fill(); }
  }
  const WAR_BLIMP = { body: '#7cf2ff', band: '#2f8cff', mark: '✦' };
  function eyes(x, y, gap, r, look, pupil = '#1b1f33') {
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x - gap, y, r, 0, 7); ctx.arc(x + gap, y, r, 0, 7); ctx.fill();
    ctx.fillStyle = pupil; ctx.beginPath(); ctx.arc(x - gap + look, y + r * 0.3, r * 0.5, 0, 7); ctx.arc(x + gap + look, y + r * 0.3, r * 0.5, 0, 7); ctx.fill();
  }
  function drawSnail(f) {
    const d = f.dir, flash = f.flash > 0;
    if (f.shelf) { ctx.fillStyle = '#7a4a1e'; rr(14, f.y + 13, W - 28, 7, 3); ctx.fill(); }
    ctx.fillStyle = flash ? '#ffffff' : '#e8c98a'; rr(f.x - 16, f.y + 4, 32, 9, 4); ctx.fill();
    ctx.beginPath(); ctx.ellipse(f.x + d * 15, f.y - 2, 5, 8, d * 0.3, 0, 7); ctx.fill();
    ctx.fillStyle = flash ? '#ffffff' : '#c8874a'; ctx.beginPath(); ctx.arc(f.x - d * 3, f.y - 2, 11, 0, 7); ctx.fill();
    ctx.strokeStyle = '#7a4a1e'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(f.x - d * 3, f.y - 2, 6, 0, 5); ctx.stroke();
    ctx.strokeStyle = '#e8c98a'; ctx.beginPath(); ctx.moveTo(f.x + d * 14, f.y - 8); ctx.lineTo(f.x + d * 12, f.y - 17); ctx.moveTo(f.x + d * 18, f.y - 8); ctx.lineTo(f.x + d * 20, f.y - 17); ctx.stroke();
    ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(f.x + d * 12, f.y - 18, 2, 0, 7); ctx.arc(f.x + d * 20, f.y - 18, 2, 0, 7); ctx.fill();
  }
  function drawPinata(f) {
    const flash = f.flash > 0, col = (c) => (flash ? '#ffffff' : c);
    ctx.strokeStyle = '#c9d0ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(W / 2, HUD_H); ctx.lineTo(f.x, f.y - 18); ctx.stroke();
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(Math.sin(f.t * 1.3) * 0.25); ctx.scale(1.25, 1.25);
    RAINBOW.forEach((c, i) => { ctx.fillStyle = col(c); ctx.fillRect(-32 + i * 8, -18, 8, 36); });
    ctx.fillStyle = col('#ff7ad9'); rr(24, -40, 26, 26, 6); ctx.fill();
    ctx.fillStyle = col('#ffe066'); ctx.fillRect(30, -52, 6, 14); ctx.fillRect(40, -52, 6, 14);
    ctx.fillStyle = col('#5ef0ff'); for (const lx of [-28, -14, 8, 22]) ctx.fillRect(lx, 18, 7, 16);
    ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(40, -30, 3, 0, 7); ctx.fill();
    ctx.restore();
  }
  function drawBumper(f) {
    ctx.globalCompositeOperation = 'lighter'; glow(f.x, f.y, f.r * (f.lit ? 2.4 : 1.6), f.lit ? '#ffd23f' : '#5ef0ff', f.lit ? 0.6 : 0.25);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const r = f.r * (f.flash > 0 ? 1.15 : 1);
    ctx.fillStyle = f.lit ? '#ffd23f' : '#1d2a52'; ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = f.lit ? '#fff6c0' : '#5ef0ff'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(f.x, f.y, r - 2, 0, 7); ctx.stroke();
    ctx.fillStyle = f.lit ? '#7a5300' : '#5ef0ff'; ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('★', f.x, f.y + 1);
  }
  function drawFoes(t) {
    artEnv.time = t; artEnv.px = paddle.x;
    for (const f of G.foes) {
      if (f.type === 'snail') { drawSnail(f); continue; }
      if (f.type === 'pinata') { drawPinata(f); continue; }
      if (f.type === 'bumper') { drawBumper(f); continue; }
      if (f.type === 'blimp') {
        drawBlimp(f.x, f.y, f.r, f.dir, BLIMPS[f.kind], f.flash > 0, f.hp);
        if (f.kind === 'windbag' && f.flash <= 0) {
          eyes(f.x, f.y - f.r * 0.1, f.r * 0.32, f.r * 0.16, clamp((paddle.x - f.x) / 60, -3, 3));
          ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(f.x + f.r * 0.32, f.y - f.r * 0.1, f.r * 0.22, 0, 7); ctx.stroke();
        }
        continue;
      }
      artEnv.frozen = G.fx.freeze > 0 || f.frozenT > 0;
      FOE_ART.draw(ctx, f, artEnv);
      if (G.fx.freeze > 0 || f.frozenT > 0) { ctx.fillStyle = 'rgba(168,230,255,0.5)'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r + 3, 0, 7); ctx.fill(); }
      if (f.hp < f.maxhp) {
        const by = f.y - f.r * (f.champ ? 1.9 : 1.5) - 4;
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(f.x - 12, by, 24, 3);
        ctx.fillStyle = foeColor(f); ctx.fillRect(f.x - 12, by, 24 * Math.max(0, f.hp / f.maxhp), 3);
      }
    }
    drawLasers(t);
    drawBoss(t);
    drawBoss(t, G.cameo);
    artEnv.frozen = G.fx.freeze > 0;
    for (const s of G.eshots) FOE_ART.shot(ctx, s, artEnv);
  }
  function drawLasers(t) {
    for (const l of G.lasers) {
      if (l.warn > 0) {
        ctx.fillStyle = `rgba(255,42,77,${0.1 + 0.12 * (Math.sin(t * 30) > 0 ? 1 : 0)})`; ctx.fillRect(l.x - l.w / 2, HUD_H, l.w, bottom() - HUD_H);
        ctx.fillStyle = '#ff2a4d'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', l.x, PADDLE_Y - 40);
      } else {
        const k = clamp(l.fire / 0.45, 0, 1);
        ctx.fillStyle = `rgba(255,42,77,${0.75 * k})`; ctx.fillRect(l.x - l.w / 2, HUD_H, l.w, bottom() - HUD_H);
        ctx.fillStyle = `rgba(255,255,255,${k})`; ctx.fillRect(l.x - l.w / 6, HUD_H, l.w / 3, bottom() - HUD_H);
      }
    }
  }
  const bossEnv = { time: 0, look: 0, frozen: false, xs: [], queenSplit: QUEEN_SPLIT, hatW: HAT_W, paddleY: PADDLE_Y };
  // B = the boss, or a cameo, which has the same fields.
  // An old brick with soft corners, Hettie's chalk on her and the first coin shining through. Her eyes open
  // wider and she cracks with each phase.
  function drawFirstBrick(t, B, look) {
    const w = B.w, h = B.h, x = B.x - w / 2, y = B.y, white = B.flash > 0;
    ctx.globalCompositeOperation = 'lighter'; glow(B.x, y + h / 2, 34 + 6 * Math.sin(t * 2), '#ffd23f', 0.3 + 0.1 * B.phase); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, white ? '#ffffff' : '#f0b08a'); g.addColorStop(0.5, white ? '#ffffff' : '#d9825a'); g.addColorStop(1, white ? '#ffffff' : '#a85a3a');
    ctx.fillStyle = g; rr(x, y, w, h, 16); ctx.fill();
    ctx.strokeStyle = '#6e3320'; ctx.lineWidth = 3; rr(x, y, w, h, 16); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; rr(x + 9, y + 5, w - 18, 6, 3); ctx.fill();
    ctx.strokeStyle = 'rgba(80,30,15,0.55)'; ctx.lineWidth = 1.6; ctx.beginPath();
    if (B.phase >= 2) { ctx.moveTo(x + 30, y + 2); ctx.lineTo(x + 37, y + 13); ctx.lineTo(x + 31, y + 21); }
    if (B.phase >= 3) { ctx.moveTo(x + w - 16, y + h - 2); ctx.lineTo(x + w - 25, y + h - 16); ctx.lineTo(x + w - 18, y + h - 25); ctx.moveTo(x + w - 34, y + 2); ctx.lineTo(x + w - 39, y + 11); }
    ctx.stroke();
    // chalk: a wobbly 1
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.beginPath();
    ctx.moveTo(x + 11, y + h - 21); ctx.lineTo(x + 16, y + h - 27); ctx.lineTo(x + 17, y + h - 9); ctx.moveTo(x + 11, y + h - 9); ctx.lineTo(x + 23, y + h - 10); ctx.stroke(); ctx.lineCap = 'butt';
    eyes(B.x, y + 22, 20, 8, look);
    const lid = B.phase === 1 ? 0.55 : B.phase === 2 ? 0.3 : 0;
    ctx.fillStyle = white ? '#ffffff' : '#e39468';
    if (lid) for (const ex of [B.x - 20, B.x + 20]) ctx.fillRect(ex - 9.5, y + 13, 19, 17 * lid);
    ctx.strokeStyle = '#6e3320'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(B.x, y + 33, 9, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = 'rgba(255,110,110,0.35)'; ctx.beginPath(); ctx.arc(B.x - 38, y + 35, 6, 0, TAU); ctx.arc(B.x + 38, y + 35, 6, 0, TAU); ctx.fill();
  }
  function drawBoss(t, B = G.boss) {
    if (!B || B.dead) return;
    const y = B.y, hot = B.phase === 3, look = clamp((paddle.x - B.x) / 60, -3, 3), frozen = G.fx.freeze > 0;
    ctx.globalCompositeOperation = 'lighter'; glow(B.x, y + B.h / 2, B.w * 0.75, hot ? '#ff2a4d' : '#ffd23f', 0.3 + 0.1 * Math.sin(t * 5), 60);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    bossEnv.time = t; bossEnv.look = look; bossEnv.frozen = frozen; bossEnv.xs = bossXs(B);
    if (B.hat) BOSS_ART.hat(ctx, B.hat.x, B.hat.y, Math.sin(t * 12) * 0.08, bossEnv, B.alt);
    if (B.gulps) for (const g of B.gulps) drawCoin(g);
    if (B.kind === 7) drawFirstBrick(t, B, frozen ? 0 : look); else BOSS_ART.draw(ctx, B, bossEnv);
    if (!B.talk) return;
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(B.talk.s).width + 18, bx = clamp(B.x, tw / 2 + 6, W - tw / 2 - 6), by = y + B.h + 22;
    ctx.globalAlpha = Math.min(1, B.talk.t * 3);
    ctx.fillStyle = '#ffffff'; rr(bx - tw / 2, by - 12, tw, 24, 10); ctx.fill();
    ctx.beginPath(); ctx.moveTo(B.x - 6, by - 11); ctx.lineTo(B.x, by - 20); ctx.lineTo(B.x + 6, by - 11); ctx.fill();
    ctx.fillStyle = '#1b1f33'; ctx.fillText(B.talk.s, bx, by + 1);
    ctx.globalAlpha = 1;
  }
  // ---------- level end ----------
  function finishLevel() {
    for (const c of G.coins) collectCoin(c);
    for (const y of G.shots) if (y.coins) { for (const c of y.coins) collectCoin(c); y.coins = []; }
    for (const b of G.balls) if (b.studs && b.studs.length) bankStuds(b, false);
    G.coins = [];
    if (G.safari) {
      const record = G.levelCoins > (run.safariBest || 0);
      if (record) run.safariBest = G.levelCoins;
      lastSummary = { safari: G.safari, picked: G.levelCoins, popped: G.popped, record };
      run.fever = G.fever0;
      saveRun(); showTally(); return;
    }
    const lvl = run.level, late = G.timeUp, timed = clockOn();
    // one star each for: clearing, beating the clock, losing no ball
    const stars = 1 + (G.clock <= G.par && !pact('sunday') ? 1 : 0) + (G.flawless ? 1 : 0);
    const sal = pact('salary') ? SALARY_K : pact('sunday') ? SUNDAY_K : pact('arf') ? ARF_K : 1;
    const clear = Math.round((15 + lvl * 4) * COIN_MULT * levelVal() * (1 + 0.15 * lv('bounty')) * sal);
    const speed = (timed || pact('speedrun')) && !pact('ice') ? Math.round(clear * clamp(1 - G.clock / G.par, 0, 1) * (pact('speedrun') ? SPEEDRUN_K : 1)) : 0;
    const starPay = Math.round(stars * (3 + lvl) * levelVal() * sal);
    const heatBonus = Math.round((clear + speed + starPay) * (heatPay() - 1));
    // Bank Mortimer's Tip Jar automatically on level clear!
    if (hasAtt('att_jar') && G.jar && G.jar.coins > 0) bankTipJar();
    // Softened overtime cliff: still pays 50% of clear bonus & keeps Piggy Bank interest!
    const pay = late ? { bonus: Math.round(clear * 0.5), speed: 0, starBonus: 0, heatBonus: 0 } : { bonus: clear, speed, starBonus: starPay, heatBonus };
    run.coins += pay.bonus + pay.speed + pay.starBonus + pay.heatBonus;
    // Mortimer's Mortgage: a share of the level pay goes to the debt
    let mortgage = 0, debtPaid = false;
    if (run.debt > 0 && lvl >= MORTGAGE_FROM) {
      mortgage = -Math.min(run.debt, Math.round((pay.bonus + pay.speed + pay.starBonus + pay.heatBonus) * MORTGAGE_SHARE));
      run.debt += mortgage; run.coins += mortgage; debtPaid = run.debt <= 0;
    }
    const pl = lv('piggy');
    const interest = pl ? Math.min(Math.floor(run.coins * 0.05 * pl), piggyCap() * pl) : 0;
    const bonds = bondPay(lv('bonds'));
    const betWon = run.bet && !late && G.clock <= G.par / 2 ? Math.round(run.bet * BET_PAYS) : 0;
    const dare = run.dare ? DARES[run.dare].text : '', darePay = run.dare && DARES[run.dare].done() ? betStake() : 0;
    const insurance = special('bill') && !late ? G.bill : 0;
    // the Back Alley pays the level bonuses a second time
    const alley = run.alley && !late ? pay.bonus + pay.speed + pay.starBonus + pay.heatBonus : 0;
    run.alley = false; run.coins += alley;
    run.coins += interest + bonds + betWon + darePay + insurance;
    // the ball boy takes his wage last; a player who cannot pay loses him
    const wage = lv('ballboy') ? Math.round(pay.bonus * BOY_WAGE) : 0, boyQuit = wage > run.coins;
    if (boyQuit) run.up.ballboy = 0; else run.coins -= wage;
    if (pact('notake') && G.def.boss && run.lives < maxLives()) run.lives++;
    const seals = earnSeals(stars, darePay > 0, !!G.def.boss);
    const tpGain = earnTP(stars, !!G.def.boss);
    run.stats.stars += stars;
    run.star3 = stars === 3 ? run.star3 + 1 : 0;
    sticker('first');
    if (lvl === 10) sticker('boss1');
    if (lvl === ACT1) sticker('landlord');
    if (lvl === LEVELS.length) sticker('firstbrick');
    if (late) sticker('late');
    if (G.comboBest >= 50) sticker('streak');
    if (run.star3 >= 5) sticker('plumber');
    if (G.lost >= 3) sticker('butter');
    if (G.balls.some((b) => b.chicken)) sticker('chicken');
    if (G.wantedWon) sticker('bounty');
    if (run.stats.foes >= 200) sticker('mash');
    bankStats();
    // heat follows the pace of the player; boss fights do not change it
    let heat = 0;
    if (lvl >= FROM.heat && !G.def.boss) {
      const r = G.clock / G.par0, was = run.heat;
      if (!pact('ice')) run.heat = clamp(run.heat + heatStep(r * Math.pow(HEAT_BRICKS / Math.max(10, G.brick0), 0.6), late), pact('sauce') ? 3 : HEAT_MIN, 99);
      heat = run.heat - was;
    }
    lastSummary = { level: lvl, name: G.def.name, picked: G.levelCoins, spilled: G.spilled, ...pay, lost: late ? Math.round(clear * 0.5) + starPay + heatBonus : 0, interest, bonds, bet: run.bet, betWon, heat, dare, darePay, insurance, alley, mortgage, debtPaid, debt: run.debt || 0, post: deliverPost(),
      wage: boyQuit ? 0 : wage, boyQuit, seals, tp: tpGain,
      combo: G.comboBest, streak: G.streakCoins, stars, time: Math.ceil(G.clock), par: G.par, flawless: G.flawless, late, timed, boss: !!G.def.boss };
    run.bet = 0; run.nextSpecial = null; run.wanted = false; run.dare = null; run.odd = null; if (!G.def.boss) run.favourite = false;
    if (run.heat >= 8) sticker('hot');
    run.score += 100 * lvl * stars;
    run.level = run.daily ? dailyNext() || run.level + 1 : run.level + 1;
    if (G.wantedWon) run.wantedWon = (run.wantedWon || 0) + 1;
    run.pendingRelic = (lvl % 5 === 0 || G.wantedWon) && relicChoices().length > 0 && !(pact('drawer') && lvl < DRAWER_UNTIL);
    rollDeals(true);
    recordBest();
    saveRun();
    showTally();
  }
  // Bazaar Seals: only skill pays them, and the price index never touches them. Returns the number earned.
  function earnSeals(stars, dare, boss) {
    if (G.timeUp) return 0;
    let n = run.level >= SEAL_FROM || pact('arf') ? (stars === 3 ? 1 : 0) + (dare ? 1 : 0) + (boss ? 2 : 0) + (G.ding3 >= 3 ? 1 : 0) : 0;
    if (relic('bloodclock') && G.par > 0 && G.clock <= G.par * 0.5) n++;
    if (pact('arf')) n *= 2;
    if (pact('none') && boss) n++;
    if (pact('under') && G.clock <= G.par) n++;
    if (!n) return 0;
    run.seals += n; run.sealsEver += n;
    if (run.sealsEver >= 5) sticker('seal');
    return n;
  }
  const snailBill = () => { const line = snailSay('invoice'); return line ? `<div class="stat">🧾 <i>${line}</i></div>` : ''; };
  function gameOver() {
    mode = 'over'; pauseBtn.style.display = 'none'; A.music(0); A.fever(false); sfx.over();
    bankStats();
    const record = run.daily ? dailyRecord() : run.level > best.level || run.score > best.score;
    recordBest();
    const keep = Math.floor(run.coins / 2), st = run.stats, nemesis = nemesisCrown();
    if (pact('notake')) store.del(SAVE_KEY);
    showOverlay(`<div class="center">
      <h2>${pact('coinop') ? 'Out of coins' : 'Out of balls'}</h2>
      ${snailBubble('gameOver')}
      ${record ? '<div class="newbest">★ NEW BEST ★</div>' : ''}
      <div class="stat">Reached level <b>${run.level}</b> · Score <b>${run.score}</b></div>
      <div class="stat">Bricks <b>${st.bricks}</b> · Monsters <b>${st.foes}</b> · Stars <b>${st.stars}</b></div>
      <div class="stat">Coins earned <b>${st.coins}</b> · Best streak <b>${st.streak}</b></div>
      <div class="stat">Best: level <b>${best.level}</b> · score <b>${best.score}</b></div>
      ${nemesis}
      ${snailBill()}
      ${stickerNote()}
      <div style="height:1.2em"></div>
      ${run.daily ? '' : pact('notake') ? '<button class="big gold" data-act="newrun">New run</button>' : `<button class="big gold" data-act="continue">Try again (keep upgrades, ${keep} 🪙)</button>
      <button class="big alt" data-act="newrun">New run</button>`}
      <button class="big alt" data-act="menu">Menu</button>
      ${run.daily ? '' : pact('notake') ? '<div class="hint">🚫 No Take-Backs: this run is over.</div>' : '<div class="hint">Trying again keeps everything you bought but costs half your coins.</div>'}
    </div>`);
  }

  // ---------- overlays ----------
  // cls 'see' makes the overlay translucent so the canvas shows through.
  // ovAt = the time when the menu of the current mode came up. A real tap in the first OV_GUARD ms does nothing, so
  // that a fast double tap does not go through two screens.
  const OV_GUARD = 350;
  let ovMode = '', ovAt = 0;
  function showOverlay(html, cls = '') {
    if (mode !== ovMode) { ovMode = mode; ovAt = performance.now(); }
    ov.innerHTML = html; ov.className = 'show ' + cls;
  }
  let labRaf = 0;
  function stopLabPreview() { if (labRaf) { cancelAnimationFrame(labRaf); labRaf = 0; } }
  function hideOverlay() { stopLabPreview(); ov.className = ''; ov.innerHTML = ''; ovMode = ''; }
  const soundBtns = () => `<div class="pair"><button class="big alt" data-act="mute">Sound: ${muted ? 'off' : 'on'}</button><button class="big alt" data-act="music">Music: ${musicOff ? 'off' : 'on'}</button></div>`;
  const relicIcons = () => RELICS.filter((r) => run.relics[r.id]).map((r) => `<span title="${r.name}: ${r.desc}">${r.icon}</span>`).join('');
  function playMusic() { A.music(feverOn() || (G.boss && !G.boss.dead) ? 2 : 1); }

  function showMenu() {
    mode = 'menu'; pauseBtn.style.display = 'none'; G = null; A.music(0); A.fever(false);
    const saved = loadRun();
    // the shopkeeper counts the days that the player was away
    const away = meta.seen ? Math.floor((Date.now() - meta.seen) / 864e5) : 0;
    meta.seen = Date.now(); saveMeta();
    showOverlay(`<div class="center">
      <div class="logo">BRICK<br>BAZAAR</div>
      <div class="tag">Smash bricks. Grab coins. Shop for silly hardware.</div>
      ${(away >= 1 && snailBubble('away', away)) || snailBubble('menu')}
      ${saved ? `<button class="big gold" data-act="resume">Continue · level ${saved.level} · ${saved.coins} 🪙</button>` : ''}
      <button class="big" data-act="newrun">${saved ? 'New run' : 'Play'}</button>
      ${stickerCount() >= DAILY_STICKERS ? `<button class="big alt" data-act="daily">🗓️ Bazaar of the Day${meta.dailyBest ? ` · best ${meta.dailyBest}` : ''}${meta.dailyDays ? ` · ${meta.dailyDays} day${meta.dailyDays > 1 ? 's' : ''}` : ''}</button>` : ''}
      ${stickerCount() ? `<button class="big alt" data-act="album">📒 Sticker album ${stickerCount()}/${STICKERS.length}</button>` : ''}
      ${meta.stars ? `<div class="stat">${'⭐'.repeat(Math.min(meta.stars, 10))} ${meta.stars} star${meta.stars > 1 ? 's' : ''}</div>` : ''}
      ${soundBtns()}
      ${meta.bricks ? `<div class="stat life">You have smashed <b>${meta.bricks.toLocaleString('en')}</b> bricks. That is ${brickFact(meta.bricks)}.</div>` : ''}
      ${best.level ? `<div class="stat" style="margin-top:1em">Best: level <b>${best.level}</b> · score <b>${best.score}</b></div>` : ''}
      <div class="hint">Drag or move the mouse to steer · tap or click to launch<br>Right click or Esc pauses. Guns and drones fire on their own. One hand is enough.</div>
    </div>`, 'see');
  }
  function showAlbum() {
    mode = 'album';
    const have = stickerCount();
    const cell = (on, icon, name, text) => `<div class="stk ${on ? 'on' : ''}"><span class="si">${icon}</span><b>${name}</b><i>${text}</i></div>`;
    const cells = STICKERS.map((k) => { const on = !!meta.stickers[k.id]; return cell(on, on ? k.icon : '❔', on ? k.name : '???', k.hint); }).join('');
    const kits = PACTS.map((k) => cell(have >= k.need, k.icon, k.name, have >= k.need ? `${k.boon} ${k.curse}` : `Opens at ${k.need} stickers.`)).join('');
    showOverlay(`<div class="shop">
      <div class="shop-head"><div><div class="t">Sticker Album</div><div class="sub">${have} of ${STICKERS.length} · ${meta.blimps} blimps popped · ${meta.wins} campaign${meta.wins === 1 ? '' : 's'} won</div></div></div>
      <div class="items">${cells}<div class="teaser">🧺 The Shed of Junk: stickers open more heirlooms</div>${kits}</div>
      <div class="shopfoot"><button class="big" data-act="menu">Back</button></div>
    </div>`);
  }
  // keep = the relic that a star run takes along (undefined for a normal run)
  function showKits(keep) {
    mode = 'kits'; pactKeep = keep;
    if (!pactDeal.length || keep !== undefined) { pactDeal = []; pactRummage = 0; dealPacts(); }
    pactLine = snailSay('kits');
    renderKits();
  }
  function renderKits() {
    const card = (k) => `<button class="relic kit pact ${pactPick === k.id ? 'on' : ''}" data-kit="${k.id}">
      <span class="ric">${k.icon}</span><span class="rnm">${k.name}</span><span class="rds"><span class="boon">＋ ${k.boon}</span><br><span class="curse">－ ${k.curse}</span></span></button>`;
    const cards = pactDeal.map((id) => card(PACT_BY_ID[id])).join('') + card(PACTS[0]);
    const more = PACTS.filter((p) => p.id !== 'none' && stickerCount() >= p.need).length > PACT_DEAL;
    const rummage = more && pactRummage < 3 ? `<button class="big alt" data-act="rummage">🔍 ${pactRummage ? 'Rummage again (costs a life)' : 'Rummage for others (free once)'}</button>` : '';
    const sign = pactPick ? `<button class="big gold" data-act="sign">✍️ Sign for ${PACT_BY_ID[pactPick].name}</button>` : '<div class="hint">Tap a card to read it. Then sign the Grudge Ledger.</div>';
    showOverlay(`<div class="center"><div class="tally-sub">THE SHED OF JUNK</div><h2>Sign for an heirloom</h2>
      ${pactKeep === undefined && LORE.act1 ? `<div class="lore"><b>📖 The Notice · 1</b> ${LORE.act1[0]}</div>` : ''}
      <div class="keeper"><span class="snail">🐌</span><span class="bubble">${pactLine || 'Returned without a receipt. They work out of spite.'}</span></div>
      <div class="relics">${cards}</div>${sign}${rummage}
      <div class="hint">An heirloom lasts for the whole run: the gift and the grudge.${pactRummage ? ` Lives: ${'❤️'.repeat(3 - Math.max(0, pactRummage - 1))}` : ''}</div></div>`, 'see');
  }
  function signPact() {
    if (!pactPick) return;
    const id = pactPick, lost = pactRummage > 1 ? pactRummage - 1 : 0;
    pactDeal = []; pactPick = null; pactRummage = 0;
    beginRun(id, pactKeep);
    // each rummage after the free one cost a life
    if (lost && !pact('coinop')) { run.lives = Math.max(1, run.lives - lost); saveRun(); }
  }
  function showPause() {
    mode = 'pause'; A.music(0);
    const owned = RELICS.filter((r) => run.relics[r.id]);
    showOverlay(`<div class="center">
      <h2>Paused</h2>
      ${snailSay('bugle') ? `<div class="stat">📰 <i>The Bazaar Bugle:</i> <b>${snailSay('bugle')}</b></div>` : ''}
      <div class="stat">Level <b>${run.level}</b> · <b>${run.coins}</b> 🪙 · ${'❤️'.repeat(run.lives)}${run.heat ? ` · ${heatTag()}` : ''}</div>
      ${owned.length ? `<div class="owned">${owned.map((r) => `<div><span>${r.icon}</span> <b>${r.name}</b> ${r.desc}</div>`).join('')}</div>` : ''}
      ${run.hermit && run.hermit.length ? `<div class="owned">${run.hermit.map(relicById).map((r) => `<div><span>${r.icon}</span> <b>${r.name}</b> (borrowed for this level) ${r.desc}</div>`).join('')}</div>` : ''}
      ${run.daily ? '' : `<div class="owned"><div><span>${myPact().icon}</span> <b>${myPact().name}</b> <span class="boon">＋ ${myPact().boon}</span> <span class="curse">－ ${myPact().curse}</span>${run.curse && ODDS[run.curse] && !pact('bouncy') ? ` Twist: ${ODDS[run.curse].text}` : ''}</div></div>`}
      <div style="height:1em"></div>
      <button class="big" data-act="unpause">Resume</button>
      ${soundBtns()}
      <button class="big alt" data-act="lull">🌙 Lullaby: ${meta.lull === false ? 'off' : 'on'}</button>
      <button class="big alt" data-act="quit">Quit to menu</button>
      <div class="hint">Quitting keeps your run from the last shop visit.</div>
    </div>`);
  }

  const heatTag = () => (run.heat > 0 ? '🌶️ Heat ' : '🧊 Heat ') + run.heat;
  const priceTag = () => { const p = Math.round((priceIndex() - 1) * 100); return Math.abs(p) < 5 ? '' : p > 0 ? ` · 📈 prices +${p}%` : ` · 📉 prices ${p}%`; };
  let shopCat = 'weap', techBranch = 'striker', techSel = 't_sweet', labSlot = 'left';
  function startLabPreview() {
    stopLabPreview();
    const cv = document.getElementById('labCanvas');
    if (!cv || !run) return;
    const c = cv.getContext('2d');
    const step = (now) => {
      if (mode !== 'shop' || shopCat !== 'lab' || !cv.isConnected) { labRaf = 0; return; }
      const t = now * 0.001;
      const cw = cv.width, ch = cv.height;
      c.clearRect(0, 0, cw, ch);
      // Blueprint grid backdrop
      c.fillStyle = '#0c1026'; c.fillRect(0, 0, cw, ch);
      c.strokeStyle = 'rgba(94,240,255,0.08)'; c.lineWidth = 1;
      for (let gx = 0; gx < cw; gx += 20) { c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, ch); c.stroke(); }
      for (let gy = 0; gy < ch; gy += 20) { c.beginPath(); c.moveTo(0, gy); c.lineTo(cw, gy); c.stroke(); }
      // Animated paddle preview
      const chassis = myChassis();
      const slots = (run.paddle && run.paddle.slots) || {};
      const pw = Math.min(180, Math.round(108 * (chassis.wMul || 1) * (1 + 0.08 * Math.max(0, chassisLv(chassis.id) - 1))));
      const cx = cw / 2 + Math.sin(t * 1.4) * 34;
      const vx = Math.cos(t * 1.4) * 34 * 1.4 * 12;
      drawPaddleRig(c, cx, ch * 0.56, pw, t, chassis, slots, {
        vx,
        jarN: slots.left === 'att_jar' ? 4 : 0,
        teslaCharge: slots.right === 'att_tesla' ? (t * 0.5) % 1 : 0,
        furnaceHot: slots.core === 'att_furnace' && Math.sin(t * 3) > 0,
        mk5Shield: chassis.id === 'mk5',
      });
      labRaf = requestAnimationFrame(step);
    };
    labRaf = requestAnimationFrame(step);
  }
  function buyBossTea(id) {
    const tea = TECH.TEAS.find((x) => x.id === id);
    if (!tea || !run || run.bossTea) { sfx.nope(); return false; }
    if (run.coins < tea.cost) { sfx.nope(); quip('poor'); return false; }
    run.coins -= tea.cost;
    run.bossTea = tea.id;
    shopMsg = `🫖 Spiked the boss's kettle with ${tea.icon} ${tea.name}!`;
    quip('teaBought'); sfx.teaSip(); buzz(16); saveRun(); return true;
  }
  function renderTeaBar() {
    if (!run || !levelDef(run.level).boss || !TECH.TEAS.length) return '';
    const picked = run.bossTea;
    const btns = TECH.TEAS.map((tea) => {
      const isMe = picked === tea.id;
      const can = !picked && run.coins >= tea.cost;
      return `<button class="tea-btn ${isMe ? 'armed' : can ? 'can' : ''}" data-tea="${tea.id}" ${picked ? 'disabled' : ''} title="${tea.desc}">
        <span class="tea-ic">${tea.icon}</span><span class="tea-nm">${tea.name}</span>
        <span class="tea-cost">${isMe ? '✓ Armed' : tea.cost ? `${tea.cost} 🪙` : 'FREE'}</span>
      </button>`;
    }).join('');
    return `<div class="tea-bar"><div class="tea-head">🫖 <b>Boss ahead!</b> Spike the boss's tea before entering:</div><div class="tea-grid">${btns}</div></div>`;
  }
  function renderTechTree() {
    const branches = TECH.BRANCHES;
    if (!branches.some((b) => b.id === techBranch)) techBranch = branches[0].id;
    const curB = branches.find((b) => b.id === techBranch);
    const bNodes = TECH.NODES.filter((n) => n.branch === techBranch);
    if (!bNodes.some((n) => n.id === techSel)) techSel = bNodes[0].id;
    const pos = (n) => ({
      x: n.col === 0 ? 96 : n.col === 1 ? 264 : 180,
      y: 36 + n.tier * 66,
    });
    const bTabs = branches.map((b) => {
      const ns = TECH.NODES.filter((n) => n.branch === b.id);
      const owned = ns.reduce((s, n) => s + techLv(n.id), 0);
      const total = ns.reduce((s, n) => s + n.max, 0);
      const can = ns.some(techCanBuy);
      return `<button class="tech-btab ${b.id === techBranch ? 'on' : ''} ${can ? 'can' : ''}" style="--bc:${b.color}" data-tech-branch="${b.id}">
        <span>${b.icon} ${b.name}</span><em>${owned}/${total}</em>
      </button>`;
    }).join('');
    // SVG connector lines
    const lines = [];
    for (const n of bNodes) {
      const p2 = pos(n);
      for (const rid of n.req || []) {
        const rn = techById(rid); if (!rn) continue;
        const p1 = pos(rn);
        const lit = techLv(rn.id) > 0 && (techLv(n.id) > 0 || techReqMet(n));
        lines.push(`<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" class="tech-line ${lit ? 'lit' : ''}" style="stroke:${lit ? curB.color : '#ffffff26'}" />`);
      }
    }
    const nodesHtml = bNodes.map((n) => {
      const p = pos(n), l = techLv(n.id), maxed = l >= n.max, can = techCanBuy(n), met = techReqMet(n);
      const cls = [
        'tech-node',
        n.cap ? 'cap' : '',
        n.id === techSel ? 'sel' : '',
        maxed ? 'max' : l > 0 ? 'owned' : can ? 'can' : met ? 'open' : 'locked',
      ].filter(Boolean).join(' ');
      return `<button class="${cls}" style="left:${(p.x / 360) * 100}%;top:${(p.y / 270) * 100}%;--bc:${curB.color}" data-tech-sel="${n.id}">
        <span class="tn-ic">${n.icon}</span>
        <span class="tn-lv">${l}/${n.max}</span>
        <span class="tn-nm">${n.name}</span>
      </button>`;
    }).join('');
    const sel = techById(techSel) || bNodes[0];
    const sl = techLv(sel.id), sMax = sl >= sel.max, sCan = techCanBuy(sel), sMet = techReqMet(sel);
    const reqNames = (sel.req || []).map((r) => techById(r)?.name || r).join(sel.anyReq ? ' or ' : ' + ');
    let buyBtn;
    if (sMax) buyBtn = `<button class="buy max" disabled>★ Maxed (${sl}/${sel.max})</button>`;
    else if (!sMet) buyBtn = `<button class="buy no" disabled>🔒 Requires ${reqNames}</button>`;
    else buyBtn = `<button class="buy ${sCan ? '' : 'no'}" data-tech-buy="${sel.id}">${sl ? 'Upgrade' : 'Unlock'} · ${techTpCost(sel)} ⚡ · ${techCost(sel)} 🪙</button>`;
    return `<div class="tech-wrap">
      <div class="tech-btabs">${bTabs}</div>
      <div class="tech-sub" style="color:${curB.color}">${curB.icon} <b>${curB.name}</b> — ${curB.sub}</div>
      <div class="tech-graph">
        <svg class="tech-svg" viewBox="0 0 360 270" preserveAspectRatio="none">${lines.join('')}</svg>
        ${nodesHtml}
      </div>
      <div class="tech-detail" style="--bc:${curB.color}">
        <div class="td-head"><span class="td-ic">${sel.icon}</span><div><div class="td-nm">${sel.name} <span class="td-rk">Lv ${sl}/${sel.max}</span></div><div class="td-ds">${sel.desc(Math.min(sl, sel.max - 1))}</div></div></div>
        ${sel.note ? `<div class="td-note">“${sel.note}”</div>` : ''}
        ${buyBtn}
      </div>
    </div>`;
  }
  function renderPaddleLab() {
    const curCh = myChassis(), curLv = chassisLv(curCh.id);
    const slots = (run.paddle && run.paddle.slots) || {};
    const slotBadges = TECH.SLOTS.map((s) => {
      const aid = slots[s.id], a = aid ? attById(aid) : null;
      return `<span class="lab-badge ${a ? 'on' : ''}">${s.icon} ${a ? `${a.icon} ${a.name}` : 'Empty'}</span>`;
    }).join('');
    const chassisCards = TECH.CHASSIS.map((c) => {
      const cl = chassisLv(c.id), eq = curCh.id === c.id, locked = cl === 0 && run.level < c.at;
      const upCost = Math.round(c.upCost * Math.pow(1.6, Math.max(0, cl - 1))), upTp = c.upTp || 1;
      let btn;
      if (locked) btn = `<button class="buy no" disabled>🔒 Level ${c.at}</button>`;
      else if (cl === 0) {
        const can = run.coins >= c.cost && run.tp >= (c.tp || 0);
        btn = `<button class="buy ${can ? '' : 'no'}" data-chassis="${c.id}">Build · ${c.cost} 🪙${c.tp ? ` · ${c.tp} ⚡` : ''}</button>`;
      } else if (!eq) {
        btn = `<button class="buy" data-chassis="${c.id}">Equip (Lv ${cl})</button>`;
      } else if (cl < 3) {
        const can = run.coins >= upCost && run.tp >= upTp;
        btn = `<button class="buy ${can ? '' : 'no'}" data-chassis="${c.id}">Upgrade Lv ${cl + 1} · ${upCost} 🪙 · ${upTp} ⚡</button>`;
      } else {
        btn = `<button class="buy max" disabled>★ Equipped (MAX)</button>`;
      }
      return `<div class="lab-card ${eq ? 'eq' : ''} ${locked ? 'locked' : ''}" style="--cc:${c.color}">
        <div class="top"><span class="ic">${c.icon}</span><span class="nm">${c.name}</span>${cl ? `<span class="lab-lv">Lv ${cl}/3</span>` : ''}</div>
        <div class="ds">${c.perk}</div>
        <div class="td-note">“${c.lore}”</div>
        ${btn}
      </div>`;
    }).join('');
    const slotTabs = TECH.SLOTS.map((s) => {
      const aid = slots[s.id], a = aid ? attById(aid) : null;
      const can = TECH.ATTACHMENTS.some((x) => x.slot === s.id && !run.paddle.att[x.id] && run.level >= x.at && run.coins >= x.cost && run.tp >= (x.tp || 0));
      return `<button class="slot-tab ${labSlot === s.id ? 'on' : ''} ${can ? 'can' : ''}" data-lab-slot="${s.id}">${s.icon} ${s.name.split(' ')[0]}${a ? ` <i>${a.icon}</i>` : ''}</button>`;
    }).join('');
    const attCards = TECH.ATTACHMENTS.filter((a) => a.slot === labSlot).map((a) => {
      const owned = !!(run.paddle && run.paddle.att && run.paddle.att[a.id]);
      const mounted = slots[a.slot] === a.id;
      const locked = !owned && run.level < a.at;
      let btn;
      if (locked) btn = `<button class="buy no" disabled>🔒 Level ${a.at}</button>`;
      else if (mounted) btn = `<button class="buy max" data-att="${a.id}">✓ Mounted (Click to unmount)</button>`;
      else if (owned) btn = `<button class="buy" data-att="${a.id}">Mount on ${a.slot}</button>`;
      else {
        const can = run.coins >= a.cost && run.tp >= (a.tp || 0);
        btn = `<button class="buy ${can ? '' : 'no'}" data-att="${a.id}">Build · ${a.cost} 🪙${a.tp ? ` · ${a.tp} ⚡` : ''}</button>`;
      }
      return `<div class="lab-card ${mounted ? 'eq' : ''} ${locked ? 'locked' : ''}" style="--cc:${a.color}">
        <div class="top"><span class="ic">${a.icon}</span><span class="nm">${a.name}</span></div>
        <div class="ds">${a.desc}</div>
        <div class="td-note">“${a.lore}”</div>
        ${btn}
      </div>`;
    }).join('');
    return `<div class="lab-wrap">
      <div class="lab-stage">
        <canvas id="labCanvas" class="lab-canvas" width="380" height="106"></canvas>
        <div class="lab-meta"><b>${curCh.icon} ${curCh.name} Lv ${curLv}</b><div class="lab-badges">${slotBadges}</div></div>
      </div>
      <div class="lab-sec">🛸 Paddle Chassis <small>(swap anytime)</small></div>
      <div class="lab-grid">${chassisCards}</div>
      <div class="lab-sec">🔧 Modular Attachments <small>(visible on your paddle!)</small></div>
      <div class="slot-bar">${slotTabs}</div>
      <div class="lab-grid">${attCards}</div>
    </div>`;
  }
  function renderFusionGrimoire() {
    if (!run || shopCat !== 'up') return '';
    const partial = FUSIONS.filter((f) => !run.relics[f.id] && ((run.relics[f.a] ? 1 : 0) + (run.relics[f.b] ? 1 : 0) === 1));
    const fused = FUSIONS.filter((f) => run.relics[f.id]);
    if (!partial.length && !fused.length) return '';
    const rows = [
      ...partial.map((f) => {
        const ra = relicById(f.a), rb = relicById(f.b);
        return `<div class="grim-row"><span>${f.icon} <b>${f.name}</b></span><span>${run.relics[f.a] ? '✅' : '⬜'} ${ra.icon} ${ra.name} + ${run.relics[f.b] ? '✅' : '⬜'} ${rb.icon} ${rb.name}</span></div>`;
      }),
      ...fused.map((f) => `<div class="grim-row done"><span>${f.icon} <b>${f.name}</b> (Fused!)</span><span>${f.desc}</span></div>`),
    ].join('');
    return `<div class="grimoire"><div class="grim-head">⚗️ Fusion Grimoire <small>(1/2 pairs highlighted in Relic Drafts!)</small></div>${rows}</div>`;
  }
  function openShop() {
    mode = 'shop'; pauseBtn.style.display = 'none'; A.music(0);
    if (shopLevel !== run.level) { shopLevel = run.level; shopRerolls = 0; }
    shopMsg = ''; haggleArm = false; lastBox = null;
    snailMail(); greet();
    renderShop(false);
  }
  // The story of the back room: before each of its levels the shop shows one chapter card, and before the levels in
  // LORE.letterAt a letter arrives by Snail Mail with MAIL_PAY coins (times levelVal) taped to it. Both stay on the
  // screen for the whole visit.
  const MAIL_PAY = 10;
  function snailMail() {
    if (run.daily || !(LORE.letterAt.includes(run.level) || LORE.act1LetterAt.includes(run.level)) || (run.mail && run.mail.at === run.level)) return;
    run.mail = { at: run.level, pay: Math.round(MAIL_PAY * levelVal()) };
    run.coins += run.mail.pay; sfx.coin(3);
  }
  function loreCard() {
    const i = run.level - ACT1 - 1, paid = run.mail && run.mail.at === run.level;
    if (run.daily || i >= LORE.chapters.length) return '';
    const mail = (list, m) => (m >= 0 ? `<div class="letter">✉️ ${list[m]}${paid ? ` <b>+${run.mail.pay} 🪙</b>` : ''}</div>` : '');
    // act one: "The Notice"
    if (i < 0) return LORE.act1 && LORE.act1[run.level - 1] ? `<div class="lore"><b>📖 The Notice · ${run.level}</b> ${LORE.act1[run.level - 1]}${mail(LORE.act1Letters, LORE.act1LetterAt.indexOf(run.level))}</div>` : '';
    return `<div class="lore"><b>📖 ${LORE.streets[Math.floor(i / 10)]} · ${run.level}</b> ${LORE.chapters[i]}${mail(LORE.letters, LORE.letterAt.indexOf(run.level))}</div>`;
  }
  const SHOP_TABS_FROM = 10; // with fewer items than this, the shop is one short list without tabs
  function renderShop(keepScroll, flashId) {
    stopLabPreview();
    const prev = ov.querySelector('.items');
    const st = keepScroll && prev ? prev.scrollTop : 0;
    const open = (it) => { const s = itemState(it); return s === 'ok' || s === 'poor'; };
    const fresh = (it) => run.level > 2 && it.at === run.level;
    const stock = ITEMS.filter(unlocked);
    const cats = CATS.filter((c) => stock.some((it) => it.cat === c.id));
    const specialTab = shopCat === 'tech' || shopCat === 'lab';
    if (!specialTab && !cats.some((c) => c.id === shopCat)) shopCat = cats.length ? cats[0].id : 'weap';
    let bodyHtml = '';
    if (shopCat === 'tech') {
      bodyHtml = renderTechTree();
    } else if (shopCat === 'lab') {
      bodyHtml = renderPaddleLab();
    } else {
      const cards = stock.filter((it) => it.cat === shopCat).map((it) => {
        const state = itemState(it);
        const l = it.use ? 0 : lv(it.id);
        const max = maxOf(it);
        const pips = max > 8 ? `<div class="lvl">Level ${l}</div>` : max > 1 ? `<div class="pips">${Array.from({ length: max }, (_, i) => `<span class="pip ${i < l ? 'on' : ''}"></span>`).join('')}</div>` : '';
        const desc = it.desc(l);
        const sale = onSale(it) && open(it);
        let btn;
        if (state === 'locked') btn = `<button class="buy no" disabled>🔒 ${pactLock(it) || it.reqText || 'Locked'}</button>`;
        else if (state === 'max') btn = `<button class="buy max" disabled>${it.id === 'life' ? 'Full' : it.use ? 'Sold out' : 'Maxed'}</button>`;
        else {
          const verb = l ? 'Upgrade' : 'Buy';
          btn = `<button class="buy ${state === 'ok' ? '' : 'no'}" data-buy="${it.id}">${it.verb && !itemCost(it) ? it.verb : `${it.verb || verb} · ${itemCost(it)} ${it.seals ? '🦭' : '🪙'}`}</button>`;
        }
        const set = run.level >= SET_FROM && SETS.find((s) => s.items.includes(it.id));
        const cbs = it.gunItem && l ? COMBOS.filter((c) => (c.a === it.gun || c.b === it.gun) && lv('gun_' + (c.a === it.gun ? c.b : c.a))) : [];
        const setLine = (set ? `<div class="setline ${setOn(set) ? 'on' : ''}">🧩 ${set.icon} ${set.name} ${setHave(set)}/${set.items.length}: ${set.text}</div>` : '')
          + (it.cap ? `<div class="setline ${l >= max ? 'on' : ''}">★ Top level: ${it.cap.name}. ${it.cap.text}</div>` : '')
          + cbs.map((c) => `<div class="setline ${comboOn(c) ? 'on' : ''}">${c.icon} ${c.name} (${GUNS[c.a].name} and ${GUNS[c.b].name} at level ${comboReq()}): ${c.text}</div>`).join('');
        return `<div class="card ${state === 'locked' ? 'locked' : ''} ${state === 'ok' ? 'can' : ''} ${sale ? 'onsale' : ''} ${flashId === it.id ? 'flash' : ''}">
          ${priceLocked(it) ? '<span class="sale lock">🔒</span>' : sale ? `<span class="sale">−${techLv('t_deals') ? 40 : 30}%</span>` : fresh(it) ? '<span class="sale new">NEW</span>' : ''}
          <div class="top"><span class="ic">${it.icon}</span><span class="nm">${it.name}</span></div>
          ${pips}<div class="ds">${desc}</div>${due(it.id) ? `<div class="setline on">📦 ${due(it.id)} in the post</div>` : ''}${setLine}${btn}</div>`;
      }).join('');
      const later = ITEMS.filter((it) => !unlocked(it) && it.at > run.level).map((it) => it.at);
      const teaser = later.length ? `<div class="teaser">🔒 More stock arrives after level ${Math.min(...later) - 1}</div>` : '';
      bodyHtml = cards + renderFusionGrimoire() + teaser;
    }
    const tabs = cats.map((c) => {
      const items = stock.filter((it) => it.cat === c.id);
      const can = items.some((it) => itemState(it) === 'ok'), sale = items.some((it) => onSale(it) && open(it));
      return `<button class="tab ${c.id === shopCat ? 'on' : ''} ${can ? 'can' : ''}" data-cat="${c.id}">${c.name}${sale ? '<i>%</i>' : items.some(fresh) ? '<i>NEW</i>' : ''}</button>`;
    }).join('')
      + `<button class="tab special ${shopCat === 'tech' ? 'on' : ''} ${canAffordAnyTech() ? 'can' : ''}" data-cat="tech">🌳 Tech${run.tp ? `<i>${run.tp}⚡</i>` : ''}</button>`
      + `<button class="tab special ${shopCat === 'lab' ? 'on' : ''} ${canAffordAnyLab() ? 'can' : ''}" data-cat="lab">🛠️ Lab</button>`;
    const relics = relicIcons(), sets = SETS.filter(setOn).map((s) => `<span title="${s.name}: ${s.text}">${s.icon}</span>`).join('');
    const msg = shopMsg || (lockArmed() ? '🔒 Pick an upgrade to lock its price.' : '');
    showOverlay(`<div class="shop">
      <div class="shop-head"><div><div class="t">The Bazaar</div><div class="sub">${'❤️'.repeat(run.lives)} · next up: level ${run.level}${run.heat ? ` · ${heatTag()}` : ''}${priceTag()}${districtTag()}</div></div>
        <div class="purse"><div class="coins ${flashId ? 'bump' : ''}">${run.coins} 🪙</div><div class="coins tp">${run.tp || 0} ⚡</div>${run.sealsEver ? `<div class="coins seals">${run.seals} 🦭</div>` : ''}</div></div>
      ${relics || sets ? `<div class="relicbar">${relics ? `Relics ${relics}` : ''}${sets ? ` · Sets ${sets}` : ''}</div>` : ''}
      <div class="keeper"><span class="snail${run.sundry ? ' small' : ''}">🐌</span><span class="bubble">${keeper}</span></div>
      ${run.sundry ? '<div class="lore sundry">🥪 Mortimer is at lunch. Sundry minds the till. He mixed up all the price tags.</div>' : ''}
      ${loreCard()}
      ${renderTeaBar()}
      ${msg ? `<div class="shopmsg">${msg}${lastBox ? ' <button class="mini" data-act="don">🎲 Double or nothing?</button>' : ''}</div>` : ''}
      <div class="tabs">${tabs}</div>
      <div class="items ${specialTab ? 'fullpane' : ''}">${bodyHtml}</div>
      <div class="shopfoot"><div class="minis">
        <button class="mini" data-act="tip">🫙 Tip ${tipCost()} 🪙</button>
        <button class="mini ${haggleArm ? 'armed' : ''}" data-act="haggle" ${run.haggle && run.haggle.at === run.level ? 'disabled' : ''}>🤝 ${haggleArm ? 'Pick an item' : 'Haggle'}</button>
      </div><button class="big" data-act="next">Start level ${run.level} ▶</button></div>
    </div>`);
    const items = ov.querySelector('.items'); if (items) items.scrollTop = st;
    if (shopCat === 'lab') startLabPreview();
  }
  function startMini() {
    const id = run.pendingMini, stake = lastPaid;
    run.pendingMini = null;
    if (!run.arcade || run.arcade.at !== run.level) run.arcade = { at: run.level };
    run.arcade[id] = true; saveRun();
    mode = 'mini';
    showOverlay('<div class="mghost"></div>');
    const bonus = arcadeBonus();
    window.BBMini.play(id, ov.firstChild, { stake, bonus, level: run.level, sfx, say: (key) => snailSay(key), done: (mult) => {
      if (mode !== 'mini') return;
      const win = Math.round(stake * (mult || 0) * bonus);
      run.coins += win; saveRun();
      if (id === 'shell' && win) sticker('spin');
      quip(win > stake ? 'arcadeWin' : 'arcadeLose');
      shopMsg = win ? `🎪 You won ${win} coins.` : '🎪 The arcade keeps your stake.';
      mode = 'shop'; renderShop(false);
    } });
  }
  function takeRelic(id) {
    if (run.heirloom) { run.curse = relicTwist[id] || 'grease'; run.heirloom = false; }
    run.relics[id] = true; run.pendingRelic = false; saveRun();
    if (Object.keys(run.relics).length >= 8) sticker('hoard');
    sfx.relic(); buzz(30);
    if (run.level === 1) startLevel(); else openShop();
  }

  ov.addEventListener('click', (e) => {
    audio();
    if (e.isTrusted && performance.now() - ovAt < OV_GUARD) return;
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.cat) { shopCat = t.dataset.cat; sfx.tab(); renderShop(false); return; }
    if (t.dataset.techBranch) { techBranch = t.dataset.techBranch; sfx.tab(); renderShop(false); return; }
    if (t.dataset.techSel) { techSel = t.dataset.techSel; sfx.tick(); renderShop(true); return; }
    if (t.dataset.techBuy) { buyTech(t.dataset.techBuy); renderShop(true); return; }
    if (t.dataset.labSlot) { labSlot = t.dataset.labSlot; sfx.tab(); renderShop(true); return; }
    if (t.dataset.chassis) { buyOrEquipChassis(t.dataset.chassis); renderShop(true); return; }
    if (t.dataset.att) { buyOrEquipAtt(t.dataset.att); renderShop(true); return; }
    if (t.dataset.tea) { buyBossTea(t.dataset.tea); renderShop(true); return; }
    if (t.dataset.buy) {
      const it = ITEM_BY_ID[t.dataset.buy];
      if (lockArmed() && !it.seals) { lockPick(it); renderShop(true, it.id); return; }
      if (haggleArm) { haggle(it); renderShop(true, it.id); return; }
      const ok = buy(it);
      if (ok && run.pendingMini) startMini(); else if (ok && run.pendingSafari) startSafari(); else if (ok && run.pendingRelic) showRelics(); else renderShop(true, ok ? it.id : null);
      return;
    }
    if (t.dataset.relic) { takeRelic(t.dataset.relic); return; }
    if (t.dataset.keep) { beginStarRun(t.dataset.keep); return; }
    if (t.dataset.kit) { pactPick = t.dataset.kit; pactLine = snailSay(pactPick === 'none' ? 'pactNone' : 'pactPick') || pactLine; sfx.tick(); renderKits(); return; }
    if (t.dataset.fork) { takeFork(t.dataset.fork); return; }
    if (t.dataset.district) { takeDistrict(t.dataset.district); return; }
    const act = t.dataset.act;
    if (act === 'newrun') showKits();
    else if (act === 'sign') signPact();
    else if (act === 'rummage') { pactRummage++; dealPacts(); pactLine = snailSay('kits') || pactLine; sfx.stone(); renderKits(); }
    else if (act === 'album') showAlbum();
    else if (act === 'reroll') { run.reroll = false; saveRun(); showRelics(relicShown); }
    else if (act === 'ngplus') showKeepRelic();
    else if (act === 'daily') beginDaily();
    else if (act === 'tip') { tip(); if (run.pendingRelic) showRelics(); else renderShop(true); }
    else if (act === 'haggle') { haggleArm = !haggleArm; if (haggleArm) quip('haggleArm'); renderShop(true); }
    else if (act === 'don') { doubleOrNothing(); renderShop(true); }
    else if (act === 'resume') {
      run = loadRun(); lastSummary = null;
      if (run.pendingSafari) startSafari();
      else if (run.pendingRelic && relicChoices().length) showRelics();
      else if (run.level === 1) startLevel();
      else openShop();
    }
    else if (act === 'next') { lastSummary = null; startLevel(); }
    else if (act === 'tallynext') afterTally();
    else if (act === 'unpause') { mode = 'play'; hideOverlay(); playMusic(); ach('pause', 'Found the pause button'); heckle('back', 'Welcome back. We did not look.'); }
    else if (act === 'uncrash') {
      mode = 'play'; hideOverlay(); playMusic(); sticker('crash'); G.slowmo = Math.max(G.slowmo || 0, 0.8);
      say(W / 2, H * 0.5, '🐌 jk', '#ffffff', 2, true); candyRain();
    }
    else if (act === 'quit') { showMenu(); }
    else if (act === 'menu') { showMenu(); }
    else if (act === 'continue' && !pact('notake')) { run.coins = Math.floor(run.coins / 2); run.lives = Math.min(3, maxLives()); saveRun(); startLevel(); }
    else if (act === 'mute') { muted = !muted; store.set(MUTE_KEY, muted); A.setSfx(!muted); t.textContent = 'Sound: ' + (muted ? 'off' : 'on'); }
    else if (act === 'lull') { meta.lull = meta.lull === false; saveMeta(); t.textContent = '🌙 Lullaby: ' + (meta.lull ? 'on' : 'off'); }
    else if (act === 'music') { musicOff = !musicOff; store.set(MUSIC_KEY, musicOff); A.setMusic(!musicOff); t.textContent = 'Music: ' + (musicOff ? 'off' : 'on'); }
  });

  // ---------- juice helpers ----------
  const TAU = Math.PI * 2;
  const easeOutBack = (k) => 1 + 2.70158 * Math.pow(k - 1, 3) + 1.70158 * Math.pow(k - 1, 2);
  const RAINBOW = ['#ff5c5c', '#ff9a3d', '#ffe066', '#9cff57', '#5ef0ff', '#7c8cff', '#c08cff', '#ff7ad9'];
  const rainbow = (t, o = 0) => RAINBOW[Math.floor(t * 8 + o) % RAINBOW.length];
  // f > 0 lightens toward white, f < 0 darkens toward black
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16), to = f > 0 ? 255 : 0, k = Math.abs(f);
    const ch = (s) => Math.round(((n >> s) & 255) * (1 - k) + to * k);
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  }
  const hud = { coins: 0, coinPop: 0 };

  // How loud the effects are. One place to turn the whole game up or down.
  const FX = {
    parts: 320,      // most particles alive at once
    burst: 0.7,      // share of the sparks that a burst asks for
    shards: 4,       // pieces of a broken brick
    shake: 0.55, shakeMax: 8,
    flash: 0.4, flashMax: 0.26,
    texts: 9,        // most small floating texts at once; the oldest goes first
    sparkGlow: 0.45, // share of the glow around a spark
  };
  function addPart(p) { if (p.ring || G.parts.length < FX.parts) G.parts.push(p); }
  function burst(x, y, color, n = 8, sp = 160) {
    // a busy screen gets smaller bursts
    n = Math.max(2, Math.round(n * FX.burst * (G.parts.length > FX.parts * 0.5 ? 0.5 : 1)));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = rand(sp * 0.3, sp), T = rand(0.3, 0.65);
      addPart({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: T, T, c: color, s: rand(2, 4) });
    }
  }
  function shards(b) {
    const c = brickColor(b);
    for (let i = 0; i < FX.shards; i++) {
      const T = rand(0.5, 0.9);
      addPart({ k: 'shard', x: b.x + rand(4, b.w - 4), y: b.y + rand(3, b.h - 3), vx: rand(-120, 120), vy: rand(-200, -20), t: T, T, c, s: rand(4, 9), rot: rand(0, TAU), vr: rand(-12, 12) });
    }
  }
  function ring(x, y, rad, color, T = 0.3, lw = 3) { addPart({ x, y, ring: rad, t: T, T, c: color, lw }); }
  function say(x, y, s, c, T = 1, big = false) {
    if (!big) {
      let n = 0, old = -1;
      for (let i = 0; i < G.texts.length; i++) if (!G.texts[i].big && G.texts[i] !== G.coinText) { n++; if (old < 0) old = i; }
      if (n >= FX.texts) G.texts.splice(old, 1);
    } else {
      // Offset overlapping big banners vertically so they stay legible
      for (const tx of G.texts) if (tx.big && Math.abs(tx.y - y) < 28) y += 30;
      y = clamp(y, HUD_H + 34, PADDLE_Y - 36);
    }
    G.texts.push({ x, y, s, c, t: T, T, big });
  }
  function flashScreen(color, a) { a = Math.min(FX.flashMax, a * FX.flash); if (a > G.flash) { G.flash = a; G.flashC = color; } }
  function shake(v) { G.shake = Math.min(FX.shakeMax, Math.max(G.shake, v * FX.shake)); }
  // Runs fn after t seconds of game time. Timers die with the level.
  function after(t, fn) { G.timers.push({ t, fn }); }
  function runTimers(dt) {
    if (!G.timers.length) return;
    const due = [];
    for (const tm of G.timers) { tm.t -= dt; if (tm.t <= 0) due.push(tm); }
    if (!due.length) return;
    G.timers = G.timers.filter((tm) => tm.t > 0);
    for (const tm of due) tm.fn();
  }
  function setFx(k, dur) { G.fx[k] = Math.max(G.fx[k], dur); G.fxMax[k] = G.fx[k]; }

  // ---------- fever ----------
  // Breaking bricks fills the gauge. A full gauge starts a fever: double coins and double ball damage.
  const feverOn = () => G.feverT > 0;
  const coinMult = () => 1 + (feverOn() ? 1 : 0) + (G.fx.x2 > 0 ? 1 : 0) + (G.fx.film > 0 ? 1 : 0) + (G.happy ? 2 : 0) + (G.balls.some((b) => b.chicken) ? 1 : 0) + (special('night') || special('insomnia') ? 0.5 : 0);
  function addFever(v) {
    if (feverOn() || G.clearT >= 0 || G.level < feverFrom()) return;
    G.feverIdle = 0;
    run.fever = Math.min(1, run.fever + v * (relic('engine') ? 1.4 : 1) * (pact('fever') ? 2 : 1));
    if (run.fever >= 1) startFever();
  }
  function startFever() {
    run.fever = 0; G.feverT = G.feverMax = 8 + (relic('engine') ? 4 : 0) + (pact('fever') ? 3 : 0);
    const fl = TECH.FEVERS.length ? pick(TECH.FEVERS) : { id: 'pinball', name: 'FEVER! ×2', icon: '🔥', color: '#ffe066', desc: '' };
    G.feverFlavour = fl.id;
    G.feverBumpers = fl.id === 'pinball' ? [{ x: 24, y: 310, r: 16, flash: 0 }, { x: W - 24, y: 310, r: 16, flash: 0 }, { x: 24, y: 450, r: 16, flash: 0 }, { x: W - 24, y: 450, r: 16, flash: 0 }] : [];
    if (fl.id === 'monsoon') for (let i = 0; i < 4; i++) addPin();
    say(W / 2, H * 0.44, `${fl.icon} ${fl.name}`, fl.color, 2.0, true);
    if (fl.desc) say(W / 2, H * 0.49, fl.desc, '#ffffff', 1.8);
    heckle('fever');
    sfx.fever(); sfx.riser(); buzz([30, 40, 30]); flashScreen(fl.color, 0.35); A.music(2); A.fever(true, fl.id);
    for (let i = 0; i < 3; i++) after(i * 0.12, () => ring(paddle.x, PADDLE_Y, 260, RAINBOW[i * 2], 0.6, 4));
    if (relic('twinfever')) for (const b of G.balls.slice()) if (!b.stuck) splitBall(b.x, b.y, b.vx, b.vy);
    if (relic('bola_rel')) startBola();
  }
  function updateFever(dt) {
    if (feverOn()) {
      if (!(relic('graveyard') && night() && G.combo > 0)) G.feverT -= dt;
      if (G.feverT <= 0) { G.feverT = 0; G.feverFlavour = null; G.feverBumpers = []; A.music(G.boss && !G.boss.dead ? 2 : 1); A.fever(false); }
      return;
    }
    G.feverIdle += dt;
    if (G.feverIdle > 5) run.fever = Math.max(0, run.fever - 0.03 * dt);
  }

  // ---------- special bricks and capsules ----------
  function stormStrike() {
    const cands = [];
    for (const k of G.bricks) if (hurtable(k)) cands.push({ x: k.x + k.w / 2, y: k.y + k.h / 2, hit: () => hitBrick(k, gunDmg(2), false) });
    for (const f of G.foes) if (!f.dead && !gunProof(f)) cands.push({ x: f.x, y: f.y, hit: () => damageFoe(f, gunDmg(2)) });
    if (G.boss && !G.boss.dead) cands.push({ x: G.boss.x + rand(-50, 50), y: G.boss.y + G.boss.h, hit: () => damageBoss(gunDmg(2)) });
    if (!cands.length) return;
    const c = pick(cands);
    G.bolts.push({ pts: [[c.x + rand(-40, 40), HUD_H], [c.x, c.y]], t: 0.22, T: 0.22, c: '#fff6a0' });
    burst(c.x, c.y, '#fff6a0', 6, 160); sfx.zap(); c.hit();
  }
  function zapRow(b) {
    const cy = b.y + b.h / 2, dmg = gunDmg(2 + Math.floor(Math.min(G.level, 50) / 8));
    G.beams.push({ y: cy, t: 0.3 });
    sfx.zap(); sfx.boom(true); flashScreen('#ffe94a', 0.18); shake(5);
    for (const o of G.bricks) if (o.alive && o !== b && o.row === b.row) hitBrick(o, dmg, false);
    for (const f of G.foes) if (!f.dead && Math.abs(f.y - cy) < f.r + 10) damageFoe(f, dmg);
  }
  const BROOD_FIRE = 2;
  function splitBall(x, y, vx, vy) {
    if (pact('only')) return;
    const s = ballSpeed(), base = vx == null ? 0 : Math.atan2(vx, -vy);
    for (const d of vx == null ? [-0.6, 0.6] : [0.45]) {
      if (G.balls.length >= MAX_BALLS) break;
      const a = base + d, nb = makeBall(x, y, Math.sin(a) * s, -Math.cos(a) * s);
      nb.pierce = lv('pierce'); G.balls.push(nb);
      if (relic('chicken')) nb.chicken = true;
      if (relic('daycare')) nb.baby = 4;
      if (relic('brood')) nb.fireT = BROOD_FIRE;
    }
    ring(x, y, 46, '#ffffff', 0.35); sfx.split();
  }

  function nuke() {
    if (!run.crashed && run.level >= 15) after(0.7, fakeCrash);
    sfx.nuke(); flashScreen('#ffffff', 0.8); shake(16); buzz([60, 30, 120]); G.hitstop = 0.1;
    ring(W / 2, H / 2, 420, '#ff5c5c', 0.7, 6);
    const dmg = Math.round(3 * power());
    for (const k of G.bricks) if (k.alive && k.type !== 'stone') hitBrick(k, dmg, false);
    for (const f of G.foes) damageFoe(f, dmg * 2);
    if (G.boss && !G.boss.dead) damageBoss(Math.ceil(G.boss.maxhp * 0.06), true);
  }
  function rollDice(x, y) {
    const n = 1 + ((Math.random() * 6) | 0);
    sfx.dice(); say(x, y - 14, `🎲 ${n}: ${['', 'COINS!', 'CAPSULE!', 'BOOM!', 'SPLIT!', 'FEVER!', 'ZAP!'][n]}`, '#ffffff', 1.1);
    if (n === 1) dropCoin(x, y, 6);
    else if (n === 2) G.pus.push({ x, y, vy: 110, k: rollPU() });
    else if (n === 3) explode(x, y, 60, Math.round(3 * power()), '#f4f6ff');
    else if (n === 4) splitBall(x, y);
    else if (n === 5) addFever(0.35);
    else for (let i = 0; i < 4; i++) after(i * 0.12, stormStrike);
  }
  // Streak milestones get a shout.
  const CHEERS = [[10, 'NICE!'], [20, 'GREAT!'], [30, 'AMAZING!'], [45, 'UNSTOPPABLE!'], [60, 'BRICKTASTIC!'], [80, 'LEGENDARY!']];
  function cheer() {
    const i = CHEERS.findIndex(([n]) => n === G.combo);
    if (i < 0 || G.level < FROM.streak) return;
    say(W / 2, H * 0.4, CHEERS[i][1], RAINBOW[(i * 2 + 2) % RAINBOW.length], 1.3, true);
    sfx.cheer(i); flashScreen('#ffffff', 0.12);
  }

  // ---------- relics ----------
  // Tiered, build-defining relics: common, rare, mythic, cursed.
  const RELICS = [
    { id: 'mirror', tier: 'common', icon: '🪞', name: 'Mirror Paddle', desc: 'A ghost paddle copies your moves on the opposite side (never breaks your streak!).' },
    { id: 'chain', tier: 'rare', icon: '🧨', name: 'Chain Reaction', desc: 'Every brick destroyed by an explosion echoes a scaled 50% blast.' },
    { id: 'hydra', tier: 'rare', icon: '🐍', name: 'Hydra Ball', desc: 'Each paddle bounce has a 15% chance to split the ball, up to 5 balls.' },
    { id: 'popcorn', tier: 'common', icon: '🍿', name: 'Popcorn', desc: 'A destroyed brick has a 22% chance to pop a neighbour for 65% ball damage.' },
    { id: 'midas', tier: 'rare', icon: '👑', name: 'Midas Touch', desc: 'Every 12th brick you break turns another brick to gold.' },
    { id: 'coinshot', tier: 'common', icon: '💸', name: 'Coin Cannon', desc: 'Each coin you grab has a 30% chance to fire a free shot.' },
    { id: 'engine', tier: 'common', icon: '🔥', name: 'Fever Engine', desc: 'Fever fills 40% faster and lasts 4 seconds longer.' },
    { id: 'aftershock', tier: 'rare', icon: '🌋', name: 'Aftershock', desc: 'Every 4th paddle bounce launches a free homing rocket.' },
    { id: 'leech', tier: 'rare', icon: '🧛', name: 'Brick Leech', desc: 'Every 60 bricks broken restores a life. Full lives pay 15 coins.' },
    { id: 'whip', tier: 'common', icon: '🪢', name: 'Whip Bounce', at: 12, desc: 'A fast-moving paddle hit gives the ball double damage until its next bounce.' },
    { id: 'boomerang', tier: 'common', icon: '🪃', name: 'Boomerang', desc: 'A lost ball has a 35% chance to come back from the top.' },
    { id: 'twinfever', tier: 'rare', icon: '👯', name: 'Fever Twins', desc: 'When a fever starts, every ball splits in two.' },
    { id: 'bombardier', tier: 'rare', icon: '💣', name: 'Bombardier', desc: 'Gold bricks explode when they break.' },
    { id: 'overload', tier: 'rare', icon: '🌩️', name: 'Coin Storm', desc: 'Every 25 coins you grab call down 3 lightning strikes.' },
    { id: 'frost', tier: 'common', icon: '🧊', name: 'Frostbite', desc: 'A ball hit freezes a monster for 2 seconds.' },
    { id: 'seismic', tier: 'rare', icon: '🥁', name: 'Seismic Paddle', desc: 'Every 6th paddle bounce cracks every brick on the board.' },
    { id: 'pirate', tier: 'rare', at: 10, icon: '🏴‍☠️', name: 'Sky Pirates', desc: 'Popping a blimp calls an air strike of 6 bombs.' },
    { id: 'balloons', tier: 'common', at: 10, icon: '🎈', name: 'Balloon Party', desc: 'Every 40 bricks you break call a blimp.' },
    { id: 'stopwatch', tier: 'common', at: 10, icon: '⏱️', name: 'Stopwatch', desc: 'The clock stops during a fever.' },
    { id: 'bank', tier: 'common', icon: '🎱', name: 'Bank Shot', desc: 'Each wall bounce since the paddle adds +100% damage to the next brick hit, up to +300%.' },
    { id: 'spin', tier: 'common', icon: '🌀', name: 'Curveball', desc: 'A moving paddle puts spin on the ball, and the ball curves.' },
    // Second shelf (reworked!)
    { id: 'hermit', tier: 'rare', icon: '🦀', name: 'Hermit Crab', at: 6, desc: "Each level the crab moves into a safe unowned relic and works it for you." },
    { id: 'apple', tier: 'common', icon: '🍎', name: 'Falling Apple', desc: 'The ball feels gravity and flies in arcs. A hit on the way down does double damage.' },
    { id: 'rewind', tier: 'rare', icon: '⏪', name: 'Ctrl-Z', desc: 'Once per level, a lost ball rewinds 1.5 seconds. The bricks stay broken.' },
    { id: 'ghost', tier: 'common', icon: '👻', name: 'Unfinished Business', desc: 'A lost ball haunts the last brick that it hit. That brick takes double from the ball.' },
    { id: 'accordion', tier: 'common', icon: '🪗', name: 'Accordion Paddle', at: 4, desc: 'Each DING in a row stretches the paddle 12%. A miss squeezes it back. Honk.' },
    { id: 'latepaddle', tier: 'common', icon: '👣', name: 'Late Paddle', desc: 'A ghost paddle follows half a second behind you (preserves your streak!).' },
    { id: 'hats', tier: 'common', icon: '👒', name: 'Hat Rack', at: 10, desc: 'Each boss that you beat leaves a hat on your paddle. Each hat: paddle 5% wider.' },
    { id: 'pacifist', tier: 'cursed', icon: '🕊️', name: 'Pacifist', at: 6, desc: 'CURSED: Guns and drones are off. Each paddle bounce gives +8% ball damage, up to +200%!' },
    { id: 'snowball', tier: 'common', icon: '☃️', name: 'Snowball', desc: 'The ball grows with the streak: 4% per brick, up to double. It melts on a miss.' },
    { id: 'veteran', tier: 'rare', icon: '🎖️', name: 'Veteran Ball', at: 4, desc: 'Your balls keep career hits across the whole run! Ranks at 25/70/140/250 hits (+25% dmg each).' },
    { id: 'jr', tier: 'common', icon: '🐛', name: 'Pip Jr.', desc: "Pip's newborn rides the ball. It fears the floor: a falling ball slows when you are far." },
    { id: 'chicken', tier: 'cursed', icon: '🐔', name: 'Poultry License', at: 10, desc: 'CURSED: Every ball is a rubber chicken: double coins, but hits 35% softer.' },
    { id: 'sauna', tier: 'common', icon: '🧖', name: 'Sauna Stone', at: 8, desc: 'Each point of Heat makes the ball 6% bigger and +5% stronger.' },
    { id: 'insurance', tier: 'common', icon: '🚑', name: 'Insurance Fraud', desc: 'A lost ball pays a claim: 1 coin per 5 hits that it made. The snail has questions.' },
    { id: 'strike', tier: 'cursed', icon: '🪧', name: 'Pip on Strike', at: 8, desc: "CURSED: Pip strikes (no pins), but his picket sign makes the paddle 28% wider." },
    { id: 'snooze', tier: 'common', icon: '⏰', name: 'Snooze Button', at: 6, desc: "Time's up? Snooze: +20 seconds, once per level. The bricks wake up grumpy: +40% health." },
    { id: 'nightshift', tier: 'rare', icon: '🌒', name: 'Eclipse Lens', desc: 'Every 3rd level (and every Fever) is an Eclipse: bricks are 25% softer & coins pay +50%!' },
    { id: 'feelings', tier: 'common', icon: '😢', name: 'Sensitive Bricks', desc: 'The bricks next to a broken brick cry for 3 seconds. The ball hurts them 50% more.' },
    { id: 'lawyer', tier: 'cursed', icon: '💼', name: 'Crow Lawyer', at: 12, desc: 'CURSED: Quill catches 40% of your lost balls and throws them back. His fee: 5% of your coins.' },
    { id: 'sheep', tier: 'common', icon: '🐑', name: 'Fever Dream', at: 6, desc: 'In a fever the bricks are sheep. Each sheep counts double for the streak.' },
    { id: 'helmet', tier: 'common', icon: '🪖', name: "Lumpy's Helmet", at: 14, desc: 'Lumpy wears a helmet: three times the health, and every ball hit on him pays 2 coins.' },
    // ---- NEW CANVAS-TRANSFORMING MYTHIC / RARE / CURSED RELICS ----
    { id: 'singularity', tier: 'mythic', at: 5, icon: '🕳️', name: 'Singularity Core', desc: 'MYTHIC: Every 5th paddle bounce opens a swirling gravity well for 4.5s that slingshots balls (+100% dmg) & vacuums coins!' },
    { id: 'wormhole', tier: 'mythic', at: 5, icon: '🌀', name: 'Wormhole Rails', desc: 'MYTHIC: Side walls become glowing linked portals permanently! Every warp fires a phantom laser across the exit row!' },
    { id: 'pinball', tier: 'rare', at: 4, icon: '🎰', name: 'Bazaar Bumpers', desc: 'Spawns 3 neon arcade bumpers in mid-air each level. Ball ricochets deal +100% dmg & spit coins!' },
    { id: 'tether', tier: 'mythic', at: 6, icon: '⚡', name: 'Arc Tether', desc: 'MYTHIC: Whenever 2+ balls are in play, a crackling plasma arc links the closest pair, slicing every brick & foe between them!' },
    { id: 'sawblade', tier: 'cursed', at: 5, icon: '🪚', name: 'Buzzsaw Ball', desc: 'CURSED: Your ball becomes a spinning buzzsaw that PIERCES straight through bricks! Curse: paddle −20% narrower, ball +16% faster.' },
    { id: 'bloodclock', tier: 'cursed', at: 8, icon: '⏳', name: 'Vampiric Clock', desc: 'CURSED: Clock ticks 25% faster, but breaking bricks rewinds +0.3s. Clearing with >50% time left pays +1 Bazaar Seal!' },
    { id: 'bola_rel', tier: 'rare', at: 4, icon: '🪢', name: 'The Bola Rig', desc: 'Every 14s (and on Fever), tethers two balls with an elastic clothesline that slices bricks & bungee-saves a falling partner once!' },
    { id: 'chaosdice', tier: 'cursed', at: 4, icon: '🎲', name: 'Chaos Dice', desc: 'CURSED: Every sweet-spot DING rolls wild chaos (lightning storm, coin fountain, giant pulse, or micro-fireball)!' },
  ];
  for (const f of FUSIONS) RELICS.push({ id: f.id, tier: 'mythic', icon: f.icon, name: f.name, desc: f.desc, fused: true });
  const relicById = (id) => RELICS.find((r) => r.id === id);
  // A fused relic with keep also counts as its two parts.
  const relic = (id) => !!(run && (run.relics[id] || (run.hermit && run.hermit.includes(id)) || FUSIONS.some((f) => f.keep && run.relics[f.id] && (f.a === id || f.b === id))));
  // Safe borrow pool: Hermit/Lobster never borrow cursed or build-sabotaging relics!
  const NO_BORROW = ['hermit', 'hats', 'leech', 'pacifist', 'chicken', 'lawyer', 'strike', 'sawblade', 'bloodclock'];
  function hermitMove() {
    const n = run.relics.lobster || pact('hermitlife') ? 2 : run.relics.hermit ? 1 : 0;
    run.hermit = [];
    if (!n) return;
    const pool = RELICS.filter((r) => !r.fused && !run.relics[r.id] && !fusedAway(r.id) && !NO_BORROW.includes(r.id) && (r.at || 0) <= run.level && !FUSIONS.some((f) => f.keep && run.relics[f.id] && (f.a === r.id || f.b === r.id)));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    run.hermit = pool.slice(0, n).map((r) => r.id);
  }
  const hermitText = () => (run.hermit && run.hermit.length ? `${run.relics.lobster ? '🦞' : '🦀'} moved into ${run.hermit.map((id) => relicById(id).icon + ' ' + relicById(id).name).join(' and ')}` : '');
  // Eclipse Lens works 24/7: every 3rd level OR during any Fever!
  const night = () => !!(run && (run.level % 3 === 0 || (G && feverOn())));
  const RANKS = ['', 'Pvt.', 'Sgt.', 'Sir', 'Lord'];
  // Relics that keep a ball that fell out. True when the ball stays in play.
  function relicSave(b) {
    const up = () => { b.y = bottom() - b.r - 2; b.vy = -Math.abs(b.vy); b.x = clamp(b.x, b.r, W - b.r); };
    if (b.baby > 0) { up(); sfx.net(); return true; }
    // Bola bungee save!
    if (G && G.bola && !G.bola.saved && (G.bola.a === b || G.bola.b === b)) {
      const other = G.bola.a === b ? G.bola.b : G.bola.a;
      if (other && !other.dead && other.y < PADDLE_Y - 80) {
        G.bola.saved = true; b.y = PADDLE_Y - 12; b.vy = -Math.abs(b.vy || ballSpeed()); b.vx = (other.x - b.x) * 1.4;
        sfx.bolaWhip(); ring(b.x, b.y, 44, '#5ef0ff', 0.35); say(clamp(b.x, 70, W - 70), PADDLE_Y - 40, 'BUNGEE SAVE!', '#5ef0ff', 1.1, true);
        return true;
      }
    }
    if (relic('rewind') || relic('dejavu')) {
      const h = b.hist, deja = relic('dejavu');
      if (h && h.length >= 2 && (deja ? !clockOn() || timeLeft() > 4 : !G.rewound)) {
        const [x, y, vx, vy] = h[0];
        b.x = x; b.y = Math.min(y, PADDLE_Y - 120); b.vx = vx; b.vy = -Math.abs(vy); b.hist = []; b.trail = [];
        if (deja) G.clock += 4; else G.rewound = true;
        say(W / 2, H * 0.5, deja ? '◀◀ DÉJÀ VU −4 s' : '◀◀ REWIND', '#c9d0ff', 1.2, true); sfx.teleport();
        return true;
      }
    }
    if (relic('lawyer') && !G.boss && Math.random() < (relicUp('lawyer') ? 0.6 : 0.4)) {
      const fee = relic('ambulance') ? 0 : Math.max(1, Math.ceil(run.coins * 0.05));
      run.coins -= Math.min(run.coins, fee); up(); sfx.squawk(1);
      say(clamp(b.x, 90, W - 90), bottom() - 50, fee ? `Quill's fee: ${fee}` : 'Pro bono!', fee ? '#ff9a9a' : '#7cf2a8', 1.4, true);
      return true;
    }
    return false;
  }
  // Insurance Fraud: the claim falls from the top, and the paddle must catch it.
  function claim(b, k) {
    const n = Math.min(20, Math.floor((b.hits || 0) / 5)) * k;
    if (!n) return;
    after(0.6, () => { if (G.clearT < 0) { dropCoin(rand(80, W - 80), HUD_H + 10, n, true); say(W / 2, HUD_H + 50, `CLAIM PAID +${n}`, '#7cf2a8', 1.4, true); } });
    heckle('claim', 'Did it fall, or was it pushed?');
  }
  // A ball is lost for good.
  function relicLoss(b) {
    if (relic('ghost') && b.lastK && b.lastK.alive) b.lastK.haunt = true;
    if (relic('insurance')) claim(b, relic('ambulance') ? 2 : 1);
    if ((b.career || 0) >= 2) {
      heckle('ballChairmanLost', `${b.name || 'Ball'} made Partner and immediately fell in the pit.`);
    }
  }
  // The extra width of the paddle from relics.
  const relicW = () => (relic('accordion') ? 1 + (relicUp('accordion') ? 0.16 : 0.12) * Math.min(G.sweetN, 5) : 1) * (relic('strike') ? 1.28 : 1) * (relic('hats') ? 1 + 0.05 * (run.hats || 0) : 1) * (relic('sawblade') ? 0.8 : 1);
  // The extra size of a ball from relics & Boulder Fever.
  const relicR = (b) => (relic('snowball') ? 1 + 0.04 * Math.min(G.combo, 25) : 1) * (relic('sauna') ? 1 + 0.06 * clamp(run.heat || 0, 0, 7) : 1) * (b.baby > 0 ? 0.55 : 1) * (pact('only') ? 1.3 : 1) * (G && feverOn() && G.feverFlavour === 'boulder' ? 2.0 : 1);
  // The damage of a ball hit, from relics, ball career, and chassis.
  function relicHit(b, k) {
    let m = 1;
    if (pact('glass')) m *= 1.5;
    if (pact('only')) m *= ONLY_K;
    if (pact('hoard')) m *= 1 + hoardBonus();
    if (pact('fever') && !feverOn()) m *= 0.7;
    if (relic('apple') && b.down) m *= relicUp('apple') ? 2.5 : 2;
    if (relic('chicken')) m *= 0.65;
    if (relic('sauna') && run.heat > 0) m *= 1 + 0.05 * Math.min(run.heat, 10);
    if (relic('pacifist')) m *= 1 + 0.08 * Math.min(G.paddleHits, 25);
    if (relic('kungfu') && b.whip) m *= Math.min(2.5, 1 + 0.3 * Math.max(0, (G.whipN || 1) - 1));
    if (b.slingshot > 0) m *= 2;
    if (b.bumperBoost > 0) m *= 2;
    // The Ball Grows Up (Gerald's Career Arc)
    const cRank = TECH.BALL_RANKS[b.career || 0];
    if (cRank) m *= cRank.dmg;
    // Veteran relic (persisted across the run!)
    if (relic('veteran')) {
      run.vetHits = (run.vetHits || 0) + 1;
      const vh = run.vetHits;
      const r = (vh >= 250) + (vh >= 140) + (vh >= 70) + (vh >= 25);
      if (r > (b.rank || 0)) { b.rank = r; if (b.name) b.name = `${RANKS[r]} ${b.name.replace(/^(Pvt\.|Sgt\.|Sir|Lord) /, '')}`; say(clamp(b.x, 90, W - 90), b.y - 22, `${b.name || RANKS[r]}!`, '#ffd23f', 1.4, true); sfx.promote(); }
      m *= 1 + (relicUp('veteran') ? 0.35 : 0.25) * r;
    }
    if (!k) return m;
    if (k.haunt) m *= 2;
    if (k.sadT > G.time) m *= 1.5;
    if (k.iced) { m *= 2; k.iced = false; } else if (relic('yeti') && G.combo >= 15) k.iced = true;
    if (relic('sumo') && G.sweetN >= 3) for (const o of G.bricks) if (o.alive && Math.abs(o.x - k.x) <= BW + GAP + 1 && Math.abs(o.y - k.y) <= BH + GAP + 1) shakeCoins(o);
    b.lastK = k;
    return m;
  }
  // A part of a fused relic is not offered again.
  const fusedAway = (id) => FUSIONS.some((f) => run.relics[f.id] && (f.a === id || f.b === id));
  const ONLY_DEAD_RELICS = ['hydra', 'twinfever', 'brood', 'daycare', 'tether', 'bola_rel'];
  function fusionHintFor(id) {
    if (!run) return null;
    for (const f of FUSIONS) {
      if (run.relics[f.id]) continue;
      if (f.a === id && run.relics[f.b]) return { f, other: relicById(f.b) };
      if (f.b === id && run.relics[f.a]) return { f, other: relicById(f.a) };
    }
    return null;
  }
  function relicChoices(not = [], minTier = null) {
    if (pact('hermitlife')) return [];
    let pool = RELICS.filter((r) => !run.relics[r.id] && !r.fused && !fusedAway(r.id) && !not.includes(r.id) && (r.at || 0) <= run.level && !(pact('only') && ONLY_DEAD_RELICS.includes(r.id)));
    if (minTier === 'mythic') {
      const m = pool.filter((r) => r.tier === 'mythic' || r.tier === 'rare');
      if (m.length) pool = m;
    } else if (minTier === 'rare') {
      const m = pool.filter((r) => r.tier !== 'common');
      if (m.length) pool = m;
    }
    // Weighted draft: boost fusion partners 2.8x and Mythic/Rare slightly on higher levels
    const count = pact('none') && !run.daily ? 4 : 3;
    const picked = [];
    const bag = pool.slice();
    while (picked.length < count && bag.length) {
      const weights = bag.map((r) => {
        let w = r.tier === 'mythic' ? (run.level >= 10 ? 1.4 : 0.8) : r.tier === 'cursed' ? 0.9 : 1;
        if (fusionHintFor(r.id)) w *= 2.8;
        return w;
      });
      const sum = weights.reduce((a, b) => a + b, 0);
      let roll = Math.random() * sum, idx = 0;
      for (let i = 0; i < bag.length; i++) { roll -= weights[i]; if (roll <= 0) { idx = i; break; } }
      picked.push(bag.splice(idx, 1)[0]);
    }
    return picked;
  }
  function fuseRelics(f) {
    delete run.relics[f.a]; delete run.relics[f.b]; run.relics[f.id] = true;
    sticker('fusion'); sfx.relic();
    return `⚗️ ${relicById(f.a).icon} + ${relicById(f.b).icon} = ${f.icon} ${f.name}!`;
  }
  let relicShown = [], relicTwist = {};
  // not = relics that a reroll leaves out
  function showRelics(not = []) {
    mode = 'relic'; pauseBtn.style.display = 'none';
    const minTier = run.pendingRelic === 'mythic' ? 'mythic' : run.pendingRelic === 'rare' ? 'rare' : (lastSummary && lastSummary.boss ? 'mythic' : null);
    relicShown = relicChoices(not, minTier).map((r) => r.id);
    // the Cursed Heirloom: each card carries one twist, and the twist stays for the whole run
    const twists = ['grease', 'tiny', 'bouncy'].sort(() => Math.random() - 0.5), cursed = !!run.heirloom;
    relicTwist = {};
    if (cursed) relicShown.forEach((id, i) => { relicTwist[id] = twists[i % twists.length]; });
    const twist = (id) => (cursed ? `<br><span class="curse">－ ${ODDS[relicTwist[id]].icon} ${ODDS[relicTwist[id]].name}: ${ODDS[relicTwist[id]].text}</span>` : '');
    const cards = relicShown.map(relicById).map((r, i) => {
      const tm = TECH.RELIC_TIERS[r.tier || 'common'] || TECH.RELIC_TIERS.common;
      const fh = fusionHintFor(r.id);
      const fuseBadge = fh ? `<div class="rfuse">⚗️ Fuses with ${fh.other.icon} ${fh.other.name} → ${fh.f.icon} ${fh.f.name}</div>` : '';
      return `<button class="relic" data-relic="${r.id}" style="animation-delay:${i * 0.12}s;border-color:${tm.border};background:${tm.bg}">
        <span class="ric">${r.icon}</span><span class="rnm">${r.name}<span class="rtier" style="color:${tm.color}">${tm.label}</span></span>
        <span class="rds">${r.desc}${twist(r.id)}${fuseBadge}</span></button>`;
    }).join('');
    const reroll = run.reroll && relicChoices(relicShown, minTier).length ? '<button class="big alt" data-act="reroll">🔄 Three other relics</button>' : '';
    showOverlay(`<div class="center"><div class="tally-sub">${cursed ? 'THE CURSED HEIRLOOM' : minTier === 'mythic' ? '🏛️ GILDED PEDESTAL' : 'A GIFT FROM THE BAZAAR'}</div><h2>Pick a relic</h2>${snailBubble('relicPick')}<div class="relics">${cards}</div>
      ${reroll}<div class="hint">${cursed ? 'The relic and its twist last for the whole run.' : 'Relics last for the whole run. Fusions combine Upstairs!'}</div></div>`, 'see');
    sfx.relic();
  }
  function relicBricks(b, cx, cy) {
    if (relic('popcorn') && Math.random() < (relicUp('popcorn') ? 0.35 : 0.22)) {
      const near = G.bricks.filter((o) => o.alive && o.type !== 'stone' && Math.abs(o.col - b.col) + Math.abs(o.row - b.row) === 1);
      if (near.length) { const o = pick(near); after(0.07, () => { burst(o.x + o.w / 2, o.y + o.h / 2, '#fff6c0', 5, 120); hitBrick(o, Math.max(2, Math.round(ballDmg() * 0.65)), false); }); }
    }
    if (relic('midas') && run.stats.bricks % (relicUp('midas') ? 8 : 12) === 0) {
      const opts = G.bricks.filter((o) => o.alive && o.type === 'normal' && !o.mimic && !o.wanted);
      if (opts.length) { const o = pick(opts); o.type = 'gold'; o.flash = 0.3; o.punch = 1; ring(o.x + o.w / 2, o.y + o.h / 2, 40, '#ffd23f', 0.4); say(o.x + o.w / 2, o.y - 6, 'MIDAS!', '#ffd23f', 0.9); }
    }
    if (relic('balloons') && run.stats.bricks % 40 === 0 && !G.boss) spawnBlimp();
    if (relic('leech') && run.stats.bricks % 60 === 0) {
      if (run.lives < maxLives()) { run.lives++; sfx.life(); say(cx, cy, '+1 LIFE', '#ff5c8a', 1.2); } else dropCoin(cx, cy, 15, true);
    }
    if (relic('bloodclock') && G.clock > 0) G.clock = Math.max(0, G.clock - (relicUp('bloodclock') ? 0.45 : 0.3));
  }

  // Rebound: one brick next to k takes dmg.
  function popNeighbour(k, dmg) {
    const near = G.bricks.filter((o) => o.alive && o.type !== 'stone' && k.row < 90 && o.row < 90 && Math.abs(o.col - k.col) + Math.abs(o.row - k.row) === 1);
    if (!near.length) return;
    const o = pick(near);
    after(0.07, () => { burst(o.x + o.w / 2, o.y + o.h / 2, '#7cf2ff', 5, 120); hitBrick(o, dmg, false); });
  }
  // Mother Lode: a broken gold brick blasts the gold and bomb bricks around it. A blast that breaks one goes on.
  function motherLode(b) {
    if (b.row >= 90) return;
    for (const o of G.bricks) {
      if (!o.alive || (o.type !== 'gold' && o.type !== 'bomb') || o.row >= 90 || Math.abs(o.col - b.col) > 1 || Math.abs(o.row - b.row) > 1) continue;
      after(0.12, () => { if (o.alive) explode(o.x + o.w / 2, o.y + o.h / 2, 24, gunDmg(3), '#ffd23f', true); });
    }
  }
  // Payday: the nearest gold brick or chest to x, or null.
  function paydayTarget(x) {
    let best = null;
    for (const k of G.bricks) if (hurtable(k) && (k.type === 'gold' || k.type === 'chest') && (!best || Math.abs(k.x - x) < Math.abs(best.x - x))) best = k;
    return best;
  }
  // CUCKOO: every broken brick calls, at most every CUCKOO_GAP seconds.
  const CUCKOO_GAP = 0.3;
  function cuckoo(x, y) {
    if (G.time - G.cuckooT < CUCKOO_GAP) return;
    G.cuckooT = G.time; sfx.ding(4); after(0.14, () => sfx.ding(2));
    if (Math.random() < 0.3) say(clamp(x, 60, W - 60), y - 14, 'cuckoo!', '#ffe680', 0.8);
  }
  // INSOMNIA MARKET: a "z" rises from a sleeping brick.
  function snore() {
    const k = pick(G.bricks.filter((o) => o.alive && o.type !== 'stone'));
    if (k) addPart({ k: 'z', x: k.x + k.w / 2 + rand(-6, 10), y: k.y, vx: rand(-8, 8), vy: -24, t: 1.6, T: 1.6, c: '#c9d0ff', s: rand(9, 13) });
  }
  // Trophy Hunter: the first monsters of each kind in a level drop a capsule.
  function trophy(f) {
    const n = lv('foebounty');
    if (!n || passive(f) || (G.trophies[f.type] = (G.trophies[f.type] || 0) + 1) > n) return;
    G.pus.push({ x: f.x, y: f.y, vy: 110, k: rollPU() }); say(f.x, f.y - 26, '🏆 TROPHY!', '#ffd23f', 1);
  }

  // ---------- Pip and his pins ----------
  // Pip, a woodlouse in a cap, rides on the paddle. The player steers; Pip talks.
  // From level FROM.pin he pins a tack on a brick. A ball that hits the pinned brick makes a bullseye: BULL_K times the
  // damage for that hit, coins that grow with each bullseye in a row, and the streak goes on over the next paddle
  // bounce. Each BULL_CAPSULE-th bullseye of a level drops a capsule. A pin lasts pinLife() seconds; a pin that runs
  // out ends the row. The next pin comes after pinGap() seconds.
  // Pip at the wheel: while the capsule "Pip drives" runs, and on the special PIP'S SHIFT, Pip steers the paddle
  // when the player gives no input for PIP_WAIT seconds. He returns the ball and aims it at a pin. He does not go
  // for coins or capsules, and a bullseye or a sweet-spot hit of a ball that he returned pays nothing. In the rounds where the paddle is the tool (Stock Toss and the plug-in rounds) he never steers.
  const handsOn = () => G.safari === 'stock' || !!G.api;
  const pinsOn = () => G.level >= FROM.pin && !G.safari && G.started && G.clearT < 0 && !relic('strike');
  // A pin on a loot blimp comes with the blimp and does not count for pinMax; it stays as long as the blimp does.
  // A called pin (from CALL_FROM) pays double if the ball touched a wall after its last paddle bounce.
  // The capsule Tack Jar gives JAR_PINS more pins for a short time.
  const pinMax = () => 1 + lv('tack2') + (G.fx.jar > 0 ? JAR_PINS : 0);
  const pinGap = () => (G.fx.jar > 0 ? JAR_GAP : PIN_GAP * Math.pow(1 - COFFEE_K, lv('coffee')) * (odd('jitter') ? JITTER_K : 1));
  const pinLife = () => PIN_S * (odd('jitter') ? JITTER_K : 1);
  const onBlimp = (m) => !!m.ref.r;
  const pinPos = (m) => (onBlimp(m) ? [m.ref.x, m.ref.y] : [m.ref.x + m.ref.w / 2, m.ref.y + m.ref.h / 2]);
  const pinLive = (m) => (onBlimp(m) ? !m.ref.dead : m.ref.alive && G.time - m.t <= pinLife());
  function pinBlimp(f) {
    if (!pinsOn() || Math.random() >= BLIMP_PIN) return;
    G.marks.push({ ref: f, t: G.time, call: false }); pip('pipMark');
  }
  const dropPin = (m) => { G.marks = G.marks.filter((q) => q !== m); };
  function addPin() {
    const all = G.bricks.filter((k) => hurtable(k) && !G.marks.some((m) => m.ref === k));
    // a brick with nothing below it, so that a ball can reach it
    const open = all.filter((k) => !G.bricks.some((q) => q.alive && q !== k && q.y > k.y && q.x < k.x + k.w && q.x + q.w > k.x));
    const from = open.length ? open : all;
    if (!from.length) return;
    const m = { ref: pick(from), t: G.time, call: G.level >= CALL_FROM && Math.random() < CALL_CHANCE };
    G.marks.push(m);
    const [x, y] = pinPos(m);
    sfx.ping(3); ring(x, y, 30, '#fff27a', 0.3); pip('pipMark');
  }
  function updatePins(dt) {
    if (!pinsOn()) { G.marks = []; return; }
    for (const m of G.marks.slice()) {
      if (pinLive(m)) continue;
      if (!onBlimp(m) && m.ref.alive) { G.bullN = 0; pip('pipMiss'); }
      dropPin(m);
    }
    if (G.marks.filter((m) => !onBlimp(m)).length < pinMax() && (G.pinT -= dt) <= 0) { G.pinT = pinGap(); addPin(); }
  }
  // Ball b hits brick or blimp k. If Pip pinned k, the hit is a bullseye. Returns the damage factor.
  // A pinned blimp pops at once and drops double cargo.
  function pinTouch(b, k) {
    const m = G.marks.find((q) => q.ref === k);
    if (!m) return 1;
    if (onBlimp(m) && !b.auto) { k.hp = 1; k.double = true; }
    if (!b.auto && capped('glasses') && k.alive && k.type === 'normal') k.hp = 1;
    bullseye(b, m);
    return b.auto ? 1 : BULL_K + lv('glasses');
  }
  function bullseye(b, m) {
    const [x, y] = pinPos(m);
    dropPin(m); G.pinT = pinGap();
    // a bullseye that Pip steered is his, not the player's: it pays nothing and counts for nothing
    if (b.auto) { sfx.ding(0); ring(x, y, 26, '#8fb4ff', 0.35); say(clamp(x, 70, W - 70), y - 18, "Pip's bullseye", '#8fb4ff', 0.9); return; }
    const n = Math.min(++G.bullN, 5), called = m.call && b.banks > 0;
    b.bull = true; G.bulls++;
    // Jackpot Shelf: the coins that lie on the pinned brick are worth double
    const shelf = G.coins.filter((c) => c.on === m.ref && !c.dead && !c.shelved);
    for (const c of shelf) { c.val *= 2; c.shelved = true; }
    if (shelf.length) say(clamp(x, 70, W - 70), y - 56, 'JACKPOT SHELF! Coins ×2', '#ffd84a', 1.1);
    sfx.ding(n); ring(x, y, 26 + n * 6, '#fff27a', 0.35); ring(x, y, 12, '#ffffff', 0.25, 2); burst(x, y, '#fff27a', 8, 150);
    say(clamp(x, 70, W - 70), y - 18, called ? 'CALLED IT! ×2' : n > 1 ? 'BULLSEYE ×' + n : 'BULLSEYE!', called ? '#7cf2ff' : '#fff27a', 0.9, n >= 5 || called);
    pip('pipBull');
    for (let i = 0; i < n * (special('dayoff') ? 2 : 1) * (called ? 2 : 1); i++) collectCoin({ x, y, val: coinWorth() });
    if (techLv('t_bounty')) {
      const bonus = (techLv('t_bounty') + 1) * 3;
      for (let i = 0; i < bonus; i++) spawnCoin(x, y, coinWorth(), true);
      addFever(0.1 * (techLv('t_bounty') + 1));
    }
    if (G.bulls % BULL_CAPSULE === 0 && G.fx.jar <= 0) { G.pus.push({ x, y, vy: 110, k: rollPU() }); say(clamp(x, 70, W - 70), y - 38, "PIP'S TIP!", '#8fb4ff', 1.1); }
    if (lv('tack')) after(0.06, () => explode(x, y, TACK_RAD, Math.max(1, Math.round(ballDmg())), '#ff5c8a', true));
  }
  // Spotter's Flare: the aiming weapons go for a brick that Pip pinned.
  function flared() {
    const m = lv('flare') ? G.marks.find((q) => !onBlimp(q) && hurtable(q.ref)) : null;
    return m ? m.ref : null;
  }
  const pipOn = () => !handsOn() && (G.fx.pip > 0 || special('dayoff'));
  const pipDrives = () => pipOn() && !G.down && G.time - G.inputT > PIP_WAIT;
  // The bounce angle that sends a ball from x = lx on the paddle line to pin m.
  function aimAngle(lx, m) {
    const [mx, my] = pinPos(m);
    return clamp(Math.atan2(mx - lx, Math.max(30, PADDLE_Y - 8 - my)), -AIM_MAX, AIM_MAX);
  }
  // The ball that reaches the paddle line first, and the x where it does: [ball, x]. The side walls fold its path.
  function incoming() {
    let ball = null, bt = Infinity;
    for (const b of G.balls) {
      if (b.stuck || b.frog || b.vy <= 0 || b.y > PADDLE_Y) continue;
      const t = (PADDLE_Y - b.r - b.y) / b.vy;
      if (t < bt) { bt = t; ball = b; }
    }
    if (!ball) return null;
    if (special('wrap')) return [ball, (((ball.x + ball.vx * bt) % W) + W) % W];
    const span = W - 2 * ball.r;
    let u = (ball.x + ball.vx * bt - ball.r) % (2 * span);
    if (u < 0) u += 2 * span;
    return [ball, ball.r + (u > span ? 2 * span - u : u)];
  }
  // Pip at the wheel. G.autoBall is the ball that he goes for.
  function autopilot(dt) {
    const on = pipDrives();
    if (on !== G.drove) { G.drove = on; pip(on ? 'pipBack' : 'pipGrab'); }
    G.autoBall = null;
    if (!on) return;
    const half = paddle.w / 2, inc = incoming();
    paddle.tx = clamp(paddle.tx, half, W - half);
    if (!inc) return;
    const [ball, lx] = inc, m = G.marks[0];
    G.autoBall = ball;
    // with no pin: the smallest move that returns the ball, but not straight up
    let off = m ? clamp(aimAngle(lx, m) / BOUNCE_K, -AIM_OFF, AIM_OFF) : clamp((lx - paddle.tx) / half, -LAZY, LAZY);
    if (!m && Math.abs(off) < 0.15) off = lx < W / 2 ? 0.15 : -0.15;
    const want = clamp(lx - off * half, half, W - half);
    paddle.tx += clamp(want - paddle.tx, -AUTO_SPEED * dt, AUTO_SPEED * dt);
  }
  // Pip says a line above the paddle. After a line he is quiet for PIP_GAP seconds, unless now is set.
  function pip(key, now = false) {
    if (handsOn() || (!now && G.time - G.pipT < PIP_GAP)) return;
    const line = snailSay(key);
    if (!line) return;
    G.pipT = G.time; say(clamp(paddle.x, 110, W - 110), PADDLE_Y - 34, line, '#cfe8ff', 1.8);
  }
  function drawPins(t) {
    for (const m of G.marks) {
      const [x, y] = pinPos(m), p = (t * 1.5) % 1, left = onBlimp(m) ? 1 : clamp(1 - (G.time - m.t) / pinLife(), 0, 1);
      if (G.drove && m === G.marks[0]) {
        ctx.strokeStyle = 'rgba(255,242,122,0.3)'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 7]); ctx.lineDashOffset = -t * 30;
        ctx.beginPath(); ctx.moveTo(paddle.x, PADDLE_Y); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.strokeStyle = `rgba(255,242,122,${(1 - p) * 0.9})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 8 + 16 * p, 0, TAU); ctx.stroke();
      // the white arc shows the time that the pin has left
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(x, y, 13, -Math.PI / 2, -Math.PI / 2 + TAU * left); ctx.stroke();
      // the tack
      ctx.strokeStyle = '#dfe6ff'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 5, y - 9); ctx.stroke();
      ctx.fillStyle = m.call ? '#2f9bff' : '#ff2a4d'; ctx.beginPath(); ctx.arc(x + 6, y - 11, 5.5, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(x + 4.5, y - 12.5, 1.8, 0, TAU); ctx.fill();
      if (m.call) { ctx.fillStyle = '#7cf2ff'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('OFF A WALL ×2', clamp(x, 44, W - 44), y + 22); }
    }
  }
  // Pip on the paddle. His cap points forward while he steers and backward while the player does. A stun rolls him up.
  function drawPip(t, x, y) {
    const px = x + 22, low = G.balls.reduce((a, b) => (!b.stuck && (!a || b.y > a.y) ? b : a), null);
    ctx.fillStyle = G.stun > 0 ? '#7d8a6a' : '#8d93ad'; ctx.beginPath(); ctx.ellipse(px, y + 1, 10, 8, 0, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(30,34,60,0.45)'; ctx.lineWidth = 1;
    for (const dx of [-4, 0, 4]) { ctx.beginPath(); ctx.moveTo(px + dx, y - 7 + Math.abs(dx) * 0.4); ctx.lineTo(px + dx, y + 1); ctx.stroke(); }
    if (G.stun > 0) return;
    eyes(px, y - 3, 3.2, 2.2, clamp(((low ? low.x : px) - px) / 60, -1.5, 1.5));
    ctx.fillStyle = pipOn() ? '#ffb02e' : '#2f6bff'; ctx.beginPath(); ctx.ellipse(px, y - 7, 6.5, 3.5, 0, Math.PI, 0); ctx.fill();
    ctx.fillRect(G.drove ? px + 3 : px - 10, y - 8, 7, 1.8);
  }

  // ---------- the loose HUD ----------
  // Once per run, from LOOSE_FROM, a blimp pop can knock the coin counter off the HUD. It hangs on a chain as a target:
  // each ball hit knocks LOOSE_PAY coins out, LOOSE_HITS times at most. After LOOSE_S seconds a winch pulls it back up.
  const LOOSE_FROM = 16, LOOSE_CHANCE = 0.35, LOOSE_S = 12, LOOSE_HITS = 10, LOOSE_PAY = 3;
  const LOOSE_W = 116, LOOSE_H = 44, LOOSE_X = 120, LOOSE_LEN = 230;
  function knockHud() {
    run.hudLoose = true;
    G.loose = { t: LOOSE_S, len: 0, a: 0.6, va: 0, hits: 0, spinT: 0, hitCd: 0, up: false };
    sfx.stone(); sfx.boom(true); shake(8); say(LOOSE_X, HUD_H + 30, 'CLANG!', '#ffd84a', 1.2, true);
    heckle('hudLoose', 'Who glued the HUD on? Me. Badly.');
  }
  // The centre of the hanging counter.
  const loosePos = (L) => [LOOSE_X + Math.sin(L.a) * L.len, HUD_H + Math.cos(L.a) * L.len];
  function updateLoose(dt) {
    const L = G.loose;
    if (!L) return;
    L.t -= dt; L.hitCd -= dt; L.spinT = Math.max(0, L.spinT - dt);
    if (L.t <= 0 || L.hits >= LOOSE_HITS || G.clearT >= 0) L.up = true;
    L.len = L.up ? L.len - 200 * dt : Math.min(LOOSE_LEN, L.len + 520 * dt);
    if (L.up && L.len <= 0) { G.loose = null; sfx.reload(); return; }
    L.va = (L.va - 9 * Math.sin(L.a) * dt) * (1 - 0.35 * dt); L.a += L.va * dt;
    if (L.up || L.hitCd > 0) return;
    const [x, y] = loosePos(L);
    const b = G.balls.find((o) => !o.stuck && !o.frog && ballVsRect(o, x - LOOSE_W / 2, y - LOOSE_H / 2, LOOSE_W, LOOSE_H));
    if (!b) return;
    L.hits++; L.hitCd = 0.15; L.spinT = 0.6; L.va += Math.sign(b.vx || 1) * 0.5;
    dropCoin(x, y + LOOSE_H / 2, LOOSE_PAY, true); sfx.whack(); burst(x, y, '#ffd84a', 8, 160);
    if (L.hits >= LOOSE_HITS) sticker('loose');
  }
  function drawLoose(t) {
    const L = G.loose;
    if (!L) return;
    const [x, y] = loosePos(L), top = y - LOOSE_H / 2;
    ctx.strokeStyle = '#9aa3d6'; ctx.lineWidth = 3; ctx.setLineDash([5, 3]);
    ctx.beginPath(); ctx.moveTo(LOOSE_X, HUD_H - 2); ctx.lineTo(x, top); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(8,10,26,0.94)'; rr(x - LOOSE_W / 2, top, LOOSE_W, LOOSE_H, 10); ctx.fill();
    ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 2.5; rr(x - LOOSE_W / 2, top, LOOSE_W, LOOSE_H, 10); ctx.stroke();
    drawCoin({ x: x - LOOSE_W / 2 + 18, y, spin: L.spinT * 20, val: 0 });
    const n = L.spinT > 0 ? String(Math.floor(Math.random() * 10 ** String(run.coins).length)) : String(run.coins);
    ctx.fillStyle = '#ffd84a'; ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(n, x + 10, y + 1);
    ctx.fillStyle = '#9aa3d6'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.fillText(`${LOOSE_HITS - L.hits} hits left`, x, top + LOOSE_H + 9);
  }

  // ---------- shop deals ----------
  function rollDeals(allowSundry = false) {
    run.deals = []; run.sundry = null;
    run.dareOffer = pick(Object.keys(DARES).filter((k) => DARES[k].ok()));
    const next = levelDef(run.level), fixed = next.boss || next.wheel || next.map.some((row) => /[XL()]/.test(row));
    run.oddOffer = pick(Object.keys(ODDS).filter((k) => (k !== 'flip' || (!fixed && !pact('under'))) && (k !== 'jitter' || run.level >= FROM.pin) && k !== run.curse));
    run.offer = pick(specialPool(next, run.level)).id;
    if (run.level < FROM.sales || pact('mail')) return;
    const pool = upgradePool();
    const saleCount = 2 + (techLv('t_deals') ? 2 : 0);
    for (let i = 0; i < saleCount && pool.length; i++) run.deals.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0].id);
    if (allowSundry) sundryShift();
  }

  // ---------- level results ----------
  // The results screen. The button is outside the part that scrolls, so that it is always in view.
  function showTally() {
    mode = 'tally'; pauseBtn.style.display = 'none'; A.music(0); A.fever(false);
    const s = lastSummary;
    const row = (label, v) => (v ? `<div class="trow"><span>${label}</span><b data-count="${v}">0</b></div>` : '');
    const chip = (text, cls = '') => `<div class="chip ${cls}">${text}</div>`;
    const purse = `<div class="trow total"><span>Purse</span><b id="purse" data-count="${run.coins}">0</b></div>`;
    const page = (body) => showOverlay(`<div class="tallyv"><div class="tbody">${body}</div>
      <div class="tfoot"><button class="big gold" data-act="tallynext">${tallyLabel(s)}</button></div></div>`, 'see');
    if (s.safari) {
      page(`<div class="tally-sub">BONUS ROUND</div><div class="tally-title">${BONUS[s.safari].over}</div>
        ${s.record ? '<div class="newbest">★ BEST HAUL ★</div>' : ''}
        <div class="trows">${row(BONUS[s.safari].count, s.popped)}${row('Coins grabbed', s.picked)}${purse}</div>
        ${snailBubble('tallyBonus')}${stickerNote()}`);
      countUp();
      return;
    }
    const parts = [['clear', s.bonus], ['speed', s.speed], ['stars', s.starBonus], ['heat', s.heatBonus], ['piggy', s.interest], ['bonds', s.bonds],
      ['bet', s.betWon], ['dare', s.darePay], ['insurance', s.insurance], ['alley', s.alley], ['ball boy', -s.wage], ['mortgage', s.mortgage]].filter(([, v]) => v);
    const fresh = run.level > 2 ? ITEMS.filter((it) => it.at === run.level) : [];
    const verdict = s.late ? 'tallyLate' : s.boss ? 'tallyBoss' : !s.flawless ? 'tallyClumsy' : s.time < s.par * 0.25 ? 'tallyFast'
      : s.stars === 3 ? 'tallyThree' : s.time > s.par * 0.8 ? 'tallySlow' : 'tallyOk';
    page(`<div class="tally-sub">${run.daily ? `🗓️ ${run.daily.i}/${DAILY_LEVELS.length} · ` : ''}LEVEL ${s.level} · ${s.name.toUpperCase()}</div>
      <div class="tally-title ${s.late ? 'late' : ''}">${s.late ? "TIME'S UP!" : 'CLEARED!'}</div>
      <div class="stars">${[0, 1, 2].map((i) => `<span class="star ${i < s.stars ? 'on' : ''}" style="animation-delay:${0.25 + i * 0.3}s">★</span>`).join('')}</div>
      <div class="trows">
        ${row('Coins grabbed', s.picked)}${row('Bonus', parts.reduce((a, [, v]) => a + v, 0))}
        ${parts.length > 1 ? `<div class="tparts">${parts.map(([k, v]) => `${k} ${v}`).join(' · ')}</div>` : ''}
        ${s.late ? `<div class="trow lost"><span>Bonus lost to the clock</span><b>−${s.lost}</b></div>` : ''}
        ${purse}
      </div>
      ${snailBubble(verdict)}
      ${s.heat > 0 ? chip(`🌶️ Heat ${run.heat}: tougher bricks, bonuses +${Math.round((heatPay() - 1) * 100)}%`, 'hot') : s.heat < 0 ? chip(`🧊 Heat cools to ${run.heat}: softer bricks`) : ''}
      ${s.spilled >= Math.max(5, s.picked * 0.15) ? chip(`🪙 ${s.spilled} coins fell past the paddle.`) : ''}
      ${s.bet && !s.betWon ? chip(`🎟️ Speed bet lost: −${s.bet} coins`, 'bad') : ''}
      ${s.dare && !s.darePay ? chip(`🤞 Dare failed: ${s.dare.toLowerCase()}`) : ''}
      ${s.tp ? chip(`⚡ +${s.tp} Tech Point${s.tp > 1 ? 's' : ''} (${run.tp} total) — spend in 🌳 Tech Tree or 🛠️ Paddle Lab!`, 'new') : ''}
      ${s.seals ? chip(`🦭 +${s.seals} Bazaar Seal${s.seals > 1 ? 's' : ''}. You have ${run.seals}. Spend them Upstairs.`, 'new') : ''}
      ${s.boyQuit ? chip('🧢 The ball boy quit: you could not pay his wage.', 'bad') : ''}
      ${s.debtPaid ? chip('🏚️ The mortgage is paid. Mortimer frames the receipt.', 'new') : s.mortgage ? chip(`🏚️ Mortgage: ${s.debt} coins still to pay.`) : ''}
      ${s.post ? chip(`📦 Snail Mail delivered: ${s.post}`, 'new') : ''}
      ${fresh.length ? chip(`🔓 New in the bazaar: ${fresh.map((it) => `<b>${it.icon} ${it.name}</b>`).join(' · ')}`, 'new') : ''}
      ${stickerNote()}`);
    for (let i = 0; i < s.stars; i++) setTimeout(() => { if (mode === 'tally') sfx.star(i); }, 250 + i * 300);
    countUp();
  }
  function countUp() {
    const els = [...ov.querySelectorAll('[data-count]')], t0 = performance.now();
    let lastTick = 0, skipped = false;
    const snap = () => { skipped = true; els.forEach((el) => { el.textContent = el.dataset.count; }); };
    const body = ov.querySelector('.tbody');
    if (body) body.addEventListener('click', snap, { once: true });
    function tick(now) {
      if (skipped || !els.length || !els[0].isConnected) return;
      let busy = false, anyTick = false;
      els.forEach((el, i) => {
        const k = clamp((now - t0 - 400 - i * 180) / 520, 0, 1);
        el.textContent = Math.round(+el.dataset.count * (1 - Math.pow(1 - k, 3)));
        if (k < 1) busy = true;
        if (k > 0 && k < 1) anyTick = true;
      });
      if (anyTick && now - lastTick > 55) { lastTick = now; sfx.tick(); }
      if (busy) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  const tallyLabel = (s) => (run.daily && run.daily.i >= DAILY_LEVELS.length ? 'Closing time ▶' : s.boss && !s.safariDone ? `Bonus round: ${BONUS[bossBonus(s.level)].name} ▶` : forkNext(s) ? 'Which way? ▶' : districtDue() ? 'Moving day ▶' : run.pendingRelic ? 'Claim a relic 🎁' : 'To the Bazaar ▶');
  function afterTally() {
    const s = lastSummary;
    if (run.daily && run.daily.i >= DAILY_LEVELS.length) { showDailyEnd(); return; }
    if (s && s.level === ACT1 && !run.champion) { run.champion = true; meta.wins++; saveMeta(); saveRun(); showVictory(); return; }
    if (s && s.level === LEVELS.length && !run.legend) { run.legend = true; meta.ends = (meta.ends || 0) + 1; saveMeta(); saveRun(); showEnding(); return; }
    // every boss pays with a bonus round
    if (s && s.boss && !s.safariDone) { s.safariDone = true; startSafari(bossBonus(s.level)); return; }
    if (run.pendingSafari) { startSafari(); return; }
    if (forkNext(s)) { s.forked = true; showFork(); return; }
    if (districtDue()) { showDistricts(afterTally); return; }
    if (run.pendingRelic) { showRelics(); return; }
    openShop();
  }
  // From level FORK_FROM, after every third level, the snail offers three ways on.
  const FORK_FROM = 12;
  const FORKS = {
    skip: { icon: '🚪', name: 'The Shortcut', text: () => `Skip level ${run.level}. You get its clear bonus: ${forkPay()} coins.`, line: 'Nobody uses it. It is quite clean.' },
    scenic: { icon: '🌄', name: 'The Scenic Route', text: () => 'A bonus round, right now.', line: 'Slow. Pretty. My kind of road.' },
    alley: { icon: '🕳️', name: 'The Back Alley', text: () => 'The next level has a special of the day and pays its bonus twice.', line: 'I would not. So you should.' },
    bootleg: { icon: '🖨️', name: "Ambrose's Bootleg Copy", text: () => 'Play a shady mirrored knockoff of the next map with extra blimps, weird bricks & +45% coins!', line: 'Printed behind the skips. Do not tell the Auditor.' },
  };
  const forkPay = () => Math.round((15 + run.level * 4) * COIN_MULT * levelVal());
  // The doors that are open. A level that gives a relic cannot be skipped; before a boss only the Scenic Route is open.
  function forkDoors() {
    const boss = !!levelDef(run.level).boss;
    return Object.keys(FORKS).filter((k) => k === 'scenic' || (!boss && (k !== 'skip' || run.level % 5 !== 0)));
  }
  // True when the results screen of s leads to a fork. One open door is no fork.
  const forkNext = (s) => !!s && !s.safari && !s.forked && !s.boss && !run.daily && s.level >= FORK_FROM && s.level % 3 === 0 && forkDoors().length > 1;
  function showFork() {
    mode = 'fork';
    const doors = forkDoors().map((k) => `<button class="relic kit" data-fork="${k}"><span class="ric">${FORKS[k].icon}</span><span class="rnm">${FORKS[k].name}</span>
      <span class="rds">${FORKS[k].text()}<br><i>🐌 "${FORKS[k].line}"</i></span></button>`).join('');
    showOverlay(`<div class="center"><div class="tally-sub">A FORK IN THE ROAD</div><h2>Which way?</h2><div class="relics">${doors}</div></div>`, 'see');
    sfx.relic();
  }
  function takeFork(k) {
    if (k === 'scenic') { startSafari(pick(BONUS_ORDER)); return; }
    if (k === 'skip') {
      run.coins += forkPay(); run.level++;
      rollDeals(true); recordBest();
    } else if (k === 'bootleg') {
      run.bootleg = true; quip('bootleg');
    } else {
      run.alley = true; run.nextSpecial = pick(specialPool(levelDef(run.level), run.level)).id;
    }
    saveRun(); sfx.buy(); afterTally();
  }
  function showVictory() {
    mode = 'victory'; sfx.clear();
    const st = run.stats;
    showOverlay(`<div class="center tally">
      <div class="tally-sub">THE AUDIT IS OVER</div>
      <div class="tally-title">THE BAZAAR<br>IS YOURS!</div>
      ${snailBubble('victory')}
      <div class="stat">Score <b>${run.score}</b> · Stars <b>${st.stars}</b>/${ACT1 * 3}</div>
      <div class="stat">Bricks smashed <b>${st.bricks}</b> · Monsters popped <b>${st.foes}</b></div>
      <div class="stat">Coins earned <b>${st.coins}</b> · Best streak <b>${st.streak}</b></div>
      <div style="height:1em"></div>
      <button class="big gold" data-act="tallynext">Keep going: the back room ▶</button>
      <button class="big" data-act="ngplus">Start again with a star ⭐</button>
      <div class="hint">The back room: 50 more levels down five new streets, with a story, to level ${LEVELS.length}.<br>A star run keeps one relic and starts at Heat ${STAR_HEAT * ((meta.stars || 0) + 1)}. Each star brings one more kind of blimp from level ${FROM.blimp}.</div>
    </div>`, 'see');
  }

  // The end of the back room: the four cards of the ending stay on the screen until the player moves on.
  function showEnding() {
    mode = 'victory'; sfx.clear();
    const st = run.stats;
    showOverlay(`<div class="center tally">
      <div class="tally-sub">LEVEL ${LEVELS.length} · THE FIRST WALL</div>
      <div class="tally-title">THE FIRST<br>COIN</div>
      <div class="ending">${LORE.ending.map((s) => `<p>${s}</p>`).join('')}</div>
      <div class="stat">Score <b>${run.score}</b> · Stars <b>${st.stars}</b>/${LEVELS.length * 3}</div>
      <div class="stat">Bricks smashed <b>${st.bricks}</b> · Coins earned <b>${st.coins}</b></div>
      <div style="height:1em"></div>
      <button class="big gold" data-act="tallynext">Keep going: Endless ▶</button>
      <button class="big" data-act="ngplus">Start again with a star ⭐</button>
      <div class="hint">Endless levels get tougher forever. A boss returns every 10 levels.</div>
    </div>`, 'see');
  }

  // ---------- new game plus ----------
  // After the campaign the player can start again with a star: one relic of the run stays, and each star of meta adds
  // STAR_HEAT heat at the start and opens one more blimp kind from FROM.blimp (blimpLevel).
  const STAR_HEAT = 2;
  function showKeepRelic() {
    const owned = RELICS.filter((r) => run.relics[r.id]);
    if (!owned.length) { beginStarRun(null); return; }
    mode = 'relic';
    const cards = owned.map((r, i) => `<button class="relic" data-keep="${r.id}" style="animation-delay:${i * 0.08}s">
      <span class="ric">${r.icon}</span><span class="rnm">${r.name}</span><span class="rds">${r.desc}</span></button>`).join('');
    showOverlay(`<div class="center"><div class="tally-sub">A STAR RUN</div><h2>Keep one relic</h2><div class="relics">${cards}</div></div>`, 'see');
  }
  function beginStarRun(keep) {
    meta.stars = (meta.stars || 0) + 1; saveMeta();
    showKits(keep);
  }
  const blimpLevel = (k, d) => { const i = Object.keys(BLIMPS).indexOf(k); return i >= 1 && i <= (run.stars || 0) ? Math.min(d.from, FROM.blimp) : d.from; };

  // ---------- Bazaar of the Day ----------
  // A short run on DAILY_LEVELS with a fixed loadout. A hash of the date picks one special for every level and one
  // relic. It has its own best score and a count of the days played in meta. It never writes the normal save.
  const DAILY_STICKERS = 5, DAILY_COINS = 600;
  const DAILY_LEVELS = [12, 16, 19, 23, 27, 31, 35, 38, 43, 47];
  const DAILY_KIT = { gun_blaster: 3, gun_laser: 2, gun_rocket: 2, belt: 3, rounds: 1, d_orbit: 2, d_collect: 1, width: 3, magnet: 3, net: 2,
    shield: 1, dmg: 4, crit: 3, twin: 1, splash: 2, pierce: 1, luck: 3, value: 2, bait: 1 };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function dayHash(s) { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }
  function beginDaily() {
    const day = today(), rnd = mulberry32(dayHash(day));
    // the special must fit every map of the list
    const specials = SPECIALS.filter((x) => !x.clock && !x.open && !x.fixed && !x.from), relics = RELICS.filter((r) => !r.fused && !r.at);
    run = newRun(); lastSummary = null; shopLevel = 0;
    run.daily = { day, i: 0, special: specials[(rnd() * specials.length) | 0].id };
    run.relics[relics[(rnd() * relics.length) | 0].id] = true;
    run.level = DAILY_LEVELS[0]; run.coins = DAILY_COINS; run.up = { ...DAILY_KIT };
    if (meta.dailyDay !== day) { meta.dailyDay = day; meta.dailyDays = (meta.dailyDays || 0) + 1; }
    saveMeta(); rollDeals(); openShop();
  }
  // The level after a daily level, or 0 when the day is done.
  const dailyNext = () => DAILY_LEVELS[++run.daily.i] || 0;
  function dailyRecord() {
    const rec = run.score > (meta.dailyBest || 0);
    if (rec) { meta.dailyBest = run.score; saveMeta(); }
    return rec;
  }
  function showDailyEnd() {
    mode = 'over'; pauseBtn.style.display = 'none';
    const rec = dailyRecord();
    showOverlay(`<div class="center"><div class="tally-sub">BAZAAR OF THE DAY · ${run.daily.day}</div><div class="tally-title">CLOSING TIME!</div>
      ${snailBubble('victory')}${rec ? '<div class="newbest">★ NEW DAILY BEST ★</div>' : ''}
      <div class="stat">Score <b>${run.score}</b> · Best <b>${meta.dailyBest}</b></div>
      <div class="stat">Days at the bazaar <b>${meta.dailyDays}</b> · ${RELICS.filter((r) => run.relics[r.id]).map((r) => r.icon).join(' ')}</div>
      ${stickerNote()}<div style="height:1em"></div><button class="big gold" data-act="menu">Menu</button></div>`, 'see');
  }
  // Fireworks behind the results screen.
  function celebrate(dt) {
    G.celebT -= dt;
    if (G.celebT <= 0) {
      G.celebT = rand(0.25, 0.6);
      const x = rand(50, W - 50), y = rand(HUD_H + 60, H * 0.6), c = pick(RAINBOW);
      burst(x, y, c, 26, 240); ring(x, y, 60, c, 0.5); sfx.firework();
    }
    updateParticles(dt);
  }

  // ---------- drawing ----------
  const sprites = {};
  function sprite(key, w, h, paint) {
    let s = sprites[key];
    if (!s) { s = sprites[key] = document.createElement('canvas'); s.width = w; s.height = h; paint(s.getContext('2d'), w, h); }
    return s;
  }
  function glowSprite(color) {
    return sprite('glow' + color, 64, 64, (c) => {
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, color + 'ff'); g.addColorStop(0.4, color + '66'); g.addColorStop(1, color + '00');
      c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    });
  }
  // Soft light blob. color must be #rrggbb. The caller sets the 'lighter' blend mode and resets globalAlpha.
  function glow(x, y, r, color, a = 1, ry = r) {
    ctx.globalAlpha = a; ctx.drawImage(glowSprite(color), x - r, y - ry, r * 2, ry * 2);
  }

  const stars = Array.from({ length: 70 }, () => ({ x: Math.random() * W, y: Math.random() * H, s: Math.random() * 1.6 + 0.4, v: Math.random() * 10 + 2, p: Math.random() * TAU }));
  const floaters = Array.from({ length: 16 }, (_, i) => ({ x: Math.random() * W, y: Math.random() * H, v: 12 + Math.random() * 22, c: BRICK_COLORS[i % BRICK_COLORS.length], r: Math.random() * TAU, vr: rand(-0.4, 0.4), s: 0.6 + Math.random() * 0.9 }));
  let bgCanvas = null, bgKey = -1;
  // Each level gets its own sky. Only cool hues: warm skies hide coins and gold bricks.
  const SKY_HUES = [235, 282, 200, 320, 172, 258, 345, 215, 300, 188];
  function bgSprite() {
    const key = G ? G.level : 0;
    if (bgKey === key) return bgCanvas;
    bgKey = key;
    if (!bgCanvas) { bgCanvas = document.createElement('canvas'); bgCanvas.width = W / 2; bgCanvas.height = H / 2; }
    const x = bgCanvas.getContext('2d'), cw = bgCanvas.width, chh = bgCanvas.height, h = districtHue(key) || SKY_HUES[key % SKY_HUES.length];
    x.globalCompositeOperation = 'source-over';
    const g = x.createLinearGradient(0, 0, 0, chh);
    g.addColorStop(0, `hsl(${h},55%,15%)`); g.addColorStop(0.6, `hsl(${(h + 25) % 360},60%,8%)`); g.addColorStop(1, `hsl(${(h + 50) % 360},60%,4%)`);
    x.fillStyle = g; x.fillRect(0, 0, cw, chh);
    const rnd = mulberry32(key * 131 + 7);
    x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const cx = rnd() * cw, cy = rnd() * chh * 0.9, r = 60 + rnd() * 110, hh = (h + rnd() * 50 + 335) % 360;
      const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, `hsla(${hh},80%,45%,0.22)`); rg.addColorStop(1, `hsla(${hh},80%,45%,0)`);
      x.fillStyle = rg; x.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    paintDistrict(x, key);
    return bgCanvas;
  }
  function drawBg(t) {
    const bg = bgSprite();
    if (padX > W || padY > H) { ctx.fillStyle = '#05060d'; fillView(); }
    ctx.drawImage(bg, 0, 0, W, H);
    // in the margins the background goes on as a mirror image, so that there is no seam
    if (padY > 0) for (const y of [0, 2 * H]) { ctx.save(); ctx.translate(0, y); ctx.scale(1, -1); ctx.drawImage(bg, 0, 0, W, H); ctx.restore(); }
    if (padX > 0) for (const x of [0, 2 * W]) { ctx.save(); ctx.translate(x, 0); ctx.scale(-1, 1); ctx.drawImage(bg, 0, 0, W, H); ctx.restore(); }
    ctx.fillStyle = '#ffffff';
    const beat = G && mode === 'play' ? A.beat() : 0; // the stars swell with the music
    for (const s of stars) {
      const y = (s.y + t * s.v) % H, d = s.s * (1 + beat);
      ctx.globalAlpha = (0.2 + s.s * 0.2) * (0.65 + 0.35 * Math.sin(t * 2.5 + s.p)); ctx.fillRect(s.x, y, d, d);
      if (padY > 0) { ctx.fillRect(s.x, y - H, d, d); ctx.fillRect(s.x, y + H, d, d); }
      if (padX > 0) { ctx.fillRect(s.x - W, y, d, d); ctx.fillRect(s.x + W, y, d, d); }
    }
    ctx.globalAlpha = 1;
    if (G) return;
    for (const f of floaters) {
      const y = bottom() + 40 - ((f.y + t * f.v) % (H + 2 * padY + 80));
      ctx.save(); ctx.translate(f.x + Math.sin(t * 0.5 + f.r) * 14, y); ctx.rotate(f.r + t * f.vr); ctx.scale(f.s, f.s);
      ctx.globalAlpha = 0.5; ctx.drawImage(brickSprite('normal', f.c), -BW / 2, -BH / 2, BW, BH);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  const SS = 3; // brick sprites are painted at 3x so they stay sharp on high-density screens
  function brickSprite(type, col) {
    return sprite('b' + type + col, BW * SS, BH * SS, (c) => {
      c.scale(SS, SS);
      let g = c.createLinearGradient(0, 0, 0, BH);
      g.addColorStop(0, shade(col, 0.4)); g.addColorStop(0.45, col); g.addColorStop(1, shade(col, -0.4));
      if (type === 'prism') { g = c.createLinearGradient(0, 0, BW, 0); RAINBOW.forEach((rc, i) => g.addColorStop(i / (RAINBOW.length - 1), rc)); }
      c.fillStyle = g; rr(0, 0, BW, BH, 5, c); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.3)'; c.lineWidth = 1; rr(0.75, 0.75, BW - 1.5, BH - 1.5, 4.5, c); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.32)'; rr(3, 2, BW - 6, 4.5, 2.2, c); c.fill();
      c.fillStyle = 'rgba(0,0,0,0.2)'; rr(2, BH - 5, BW - 4, 3.5, 1.7, c); c.fill();
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const mx = BW / 2, my = BH / 2;
      if (type === 'steel') {
        c.fillStyle = '#5d6b80';
        for (const [dx, dy] of [[5, 5], [BW - 5, 5], [5, BH - 5], [BW - 5, BH - 5]]) { c.beginPath(); c.arc(dx, dy, 1.6, 0, TAU); c.fill(); }
      } else if (type === 'gold') {
        c.fillStyle = '#7a5300'; c.font = 'bold 14px system-ui, sans-serif'; c.fillText('$', mx, my + 1);
      } else if (type === 'bomb') {
        c.fillStyle = '#2b0b10'; c.beginPath(); c.arc(mx - 1, my + 1, 6.5, 0, TAU); c.fill();
        c.strokeStyle = '#2b0b10'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(mx + 3, my - 4); c.quadraticCurveTo(mx + 7, my - 9, mx + 10, my - 5); c.stroke();
        c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(mx + 10, my - 5, 2.2, 0, TAU); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.45)'; c.beginPath(); c.arc(mx - 3, my - 1, 1.8, 0, TAU); c.fill();
      } else if (type === 'stone') {
        c.strokeStyle = '#2c3045'; c.lineWidth = 1.5; c.beginPath();
        c.moveTo(8, 4); c.lineTo(16, 12); c.lineTo(12, 17); c.moveTo(30, 3); c.lineTo(34, 10); c.stroke();
      } else if (type === 'hive') {
        c.fillStyle = 'rgba(30,5,50,0.6)';
        for (const dx of [-12, 0, 12]) { c.beginPath(); c.arc(mx + dx, my + 0.5, 4.5, 0, TAU); c.fill(); }
      } else if (type === 'volt') {
        c.fillStyle = '#3a2a00'; c.beginPath();
        c.moveTo(mx + 2, my - 8); c.lineTo(mx - 5, my + 1); c.lineTo(mx - 1, my + 1); c.lineTo(mx - 3, my + 8); c.lineTo(mx + 5, my - 2); c.lineTo(mx + 1, my - 2);
        c.closePath(); c.fill();
      } else if (type === 'prism') {
        c.fillStyle = 'rgba(255,255,255,0.92)'; c.beginPath();
        c.moveTo(mx, my - 7); c.lineTo(mx + 7, my); c.lineTo(mx, my + 7); c.lineTo(mx - 7, my); c.closePath(); c.fill();
      } else if (type === 'mystery') {
        c.fillStyle = '#4a0f3a'; c.font = 'bold 15px system-ui, sans-serif'; c.fillText('?', mx, my + 1);
      } else if (type === 'tnt') {
        c.fillStyle = '#5a1500'; c.font = 'bold 11px system-ui, sans-serif'; c.fillText('TNT', mx, my + 1);
      } else if (type === 'chest') {
        c.fillStyle = '#ffd23f'; c.fillRect(1, my - 2, BW - 2, 4);
        c.fillStyle = '#5a3b00'; c.beginPath(); c.arc(mx, my, 3.5, 0, TAU); c.fill();
      } else if (type === 'pinata') {
        RAINBOW.forEach((rc, i) => { c.fillStyle = rc; c.fillRect(3 + i * 4.75, 3, 4.75, BH - 6); });
        c.fillStyle = 'rgba(255,255,255,0.5)'; for (let i = 0; i < 7; i++) c.fillRect(4 + i * 5.5, BH - 6, 3, 3);
      } else if (type === 'dice') {
        c.fillStyle = '#1b1f33';
        for (const [dx, dy] of [[-9, -4], [9, -4], [0, 0], [-9, 4], [9, 4]]) { c.beginPath(); c.arc(mx + dx, my + dy + 0.5, 2, 0, TAU); c.fill(); }
      } else if (type === 'jelly') {
        c.fillStyle = 'rgba(255,255,255,0.5)'; for (const [dx, dy, r] of [[-12, -2, 3], [-2, 3, 2], [9, -3, 2.5], [14, 4, 1.5]]) { c.beginPath(); c.arc(mx + dx, my + dy, r, 0, TAU); c.fill(); }
        c.strokeStyle = 'rgba(120,20,80,0.5)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(5, BH - 4); c.quadraticCurveTo(mx, BH - 9, BW - 5, BH - 4); c.stroke();
      } else if (type === 'gobble') {
        c.fillStyle = '#16400f'; rr(8, my - 1, BW - 16, 8, 4, c); c.fill();
        c.fillStyle = '#ffffff'; for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(11 + i * 5, my - 1); c.lineTo(13.5 + i * 5, my + 3); c.lineTo(16 + i * 5, my - 1); c.fill(); }
        c.fillStyle = '#ffffff'; c.beginPath(); c.arc(mx - 8, 5, 3, 0, TAU); c.arc(mx + 8, 5, 3, 0, TAU); c.fill();
        c.fillStyle = '#16400f'; c.beginPath(); c.arc(mx - 8, 5.5, 1.4, 0, TAU); c.arc(mx + 8, 5.5, 1.4, 0, TAU); c.fill();
      } else if (type === 'pillow') {
        c.strokeStyle = 'rgba(60,20,110,0.55)'; c.lineWidth = 1.4; c.beginPath();
        c.moveTo(6, 5); c.quadraticCurveTo(mx, 9, BW - 6, 5); c.moveTo(6, BH - 5); c.quadraticCurveTo(mx, BH - 9, BW - 6, BH - 5); c.stroke();
        c.fillStyle = 'rgba(60,20,110,0.7)'; c.beginPath(); c.arc(mx, my, 2.2, 0, TAU); c.fill();
        c.fillStyle = '#ffe066'; for (const dx of [4, BW - 4]) { c.beginPath(); c.arc(dx, my, 2, 0, TAU); c.fill(); }
      } else if (type === 'key') {
        c.strokeStyle = '#6b4a00'; c.lineWidth = 2.2; c.beginPath(); c.arc(mx - 9, my, 4, 0, TAU); c.stroke();
        c.beginPath(); c.moveTo(mx - 5, my); c.lineTo(mx + 13, my); c.moveTo(mx + 7, my); c.lineTo(mx + 7, my + 5); c.moveTo(mx + 12, my); c.lineTo(mx + 12, my + 4); c.stroke();
      } else if (type === 'lock') {
        c.strokeStyle = '#d7dcf0'; c.lineWidth = 2; c.beginPath(); c.arc(mx, my - 2, 4.5, Math.PI, 0); c.stroke();
        c.fillStyle = '#ffd23f'; rr(mx - 7, my - 2, 14, 9, 2, c); c.fill();
        c.fillStyle = '#5a3b00'; c.beginPath(); c.arc(mx, my + 2, 1.6, 0, TAU); c.fill();
      } else if (type === 'listed') {
        c.fillStyle = '#2f6bff'; c.beginPath(); c.arc(mx, my, 7, 0, TAU); c.fill();
        c.strokeStyle = '#ffffff'; c.lineWidth = 1; c.beginPath(); c.arc(mx, my, 5.2, 0, TAU); c.stroke();
        c.fillStyle = '#ffffff'; c.fillRect(mx - 3, my - 1.5, 6, 1.2); c.fillRect(mx - 2, my + 1, 4, 1.2);
        c.fillStyle = 'rgba(120,100,60,0.5)'; c.fillRect(3, BH - 4, BW - 6, 1.5);
      } else if (type === 'fuse') {
        c.strokeStyle = '#2a1608'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(5, my + 2);
        c.bezierCurveTo(14, my - 8, 22, my + 9, 30, my - 1); c.lineTo(37, my - 3); c.stroke();
        c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(38, my - 3, 2.4, 0, TAU); c.fill();
      } else if (type === 'domino') {
        c.strokeStyle = '#1b1f33'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(mx, 3); c.lineTo(mx, BH - 3); c.stroke();
        c.fillStyle = '#1b1f33';
        for (const [dx, dy] of [[-15, -4], [-7, 4], [7, -4], [11, 0], [15, 4]]) { c.beginPath(); c.arc(mx + dx, my + dy + 0.5, 1.9, 0, TAU); c.fill(); }
      } else if (type === 'tag') {
        c.fillStyle = '#3a0a14'; c.beginPath(); c.arc(6, my, 2.2, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1; c.setLineDash([2, 2]); rr(2.5, 2.5, BW - 5, BH - 5, 3, c); c.stroke(); c.setLineDash([]);
      } else if (type === 'turtle') {
        // shell plates, and the pale belly along the bottom edge: the side where the ball does nothing
        c.strokeStyle = 'rgba(20,70,25,0.6)'; c.lineWidth = 1.2; c.beginPath();
        c.moveTo(14, 2); c.lineTo(12, BH - 5); c.moveTo(BW - 14, 2); c.lineTo(BW - 12, BH - 5); c.moveTo(3, 9); c.lineTo(BW - 3, 9); c.stroke();
        c.fillStyle = '#f2e6b8'; rr(1.5, BH - 5.5, BW - 3, 4.5, 2, c); c.fill();
        c.fillStyle = 'rgba(160,120,60,0.6)'; for (let i = 0; i < 5; i++) c.fillRect(6 + i * 8, BH - 4.5, 3, 2.5);
      }
    });
  }
  // 1854 -> 1.9k, so that a number fits on a brick
  const short = (n) => (n < 1000 ? n : n < 10000 ? (n / 1000).toFixed(1) + 'k' : Math.round(n / 1000) + 'k');
  const CRACKS = [[[8, 0], [13, 7], [9, 12], [15, 20]], [[32, 0], [27, 8], [33, 13], [29, 20]], [[0, 9], [10, 11], [20, 8], [30, 12], [44, 10]]];
  const INTRO = 0.35; // seconds a brick takes to drop into place
  function drawBricks(t) {
    const wh = G.def.wheel, dance = feverOn() ? A.beat() * 0.06 : 0; // in a fever the bricks pulse with the music
    const sleepy = special('insomnia') && G.fx.panic <= 0, cheesy = special('cheese');
    if (wh && !wh.ry) {
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 2; ctx.beginPath();
      for (const b of G.bricks) if (b.alive && b.wheel != null) { ctx.moveTo(wh.x, wh.y); ctx.lineTo(b.x + b.w / 2, b.y + b.h / 2); }
      ctx.stroke();
    }
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const b of G.bricks) {
      if (!b.alive) continue;
      const it = (G.time - b.delay) / INTRO;
      if (it <= 0) continue;
      const oy = it < 1 ? -(1 - easeOutBack(it)) * 46 : 0;
      const sc = 1 + b.punch * 0.16 + dance, w = b.w * sc, h = b.h * sc, cx = b.x + b.w / 2, cy = b.y + b.h / 2 + oy;
      ctx.globalAlpha = it < 1 ? Math.min(1, it * 2) : 1;
      ctx.drawImage(brickSprite(spriteType(b), brickColor(b)), cx - w / 2, cy - h / 2, w, h);
      if (cheesy && b.type === 'normal') {
        ctx.fillStyle = 'rgba(255,208,58,0.72)'; rr(cx - w / 2, cy - h / 2, w, h, 5); ctx.fill();
        ctx.fillStyle = 'rgba(150,90,0,0.4)';
        for (const [hx, hy, hr] of [[-0.3, -0.15, 3.2], [0.12, 0.2, 2.6], [0.33, -0.2, 2]]) { ctx.beginPath(); ctx.arc(cx + hx * w, cy + hy * h, hr, 0, TAU); ctx.fill(); }
      }
      if (b.type === 'runner') {
        const k = Math.sin(b.hop * 18) * 5;
        ctx.strokeStyle = '#1b1f33'; ctx.lineWidth = 2.5; ctx.beginPath();
        ctx.moveTo(cx - 9, cy + h / 2 - 1); ctx.lineTo(cx - 9 + k, cy + h / 2 + 9); ctx.moveTo(cx + 9, cy + h / 2 - 1); ctx.lineTo(cx + 9 - k, cy + h / 2 + 9); ctx.stroke();
      }
      if (b.type === 'runner' || (G.fx.panic > 0 && b.type !== 'stone')) {
        const ball = G.balls[0];
        eyes(cx, cy - 1, 8, 4.5, ball ? clamp((ball.x - cx) / 60, -2.5, 2.5) : 0);
        ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      } else if ((b.type === 'normal' && b.maxhp > 1 && !b.nemesis) || b.type === 'steel' || b.type === 'pinata' || b.type === 'turtle') {
        ctx.fillStyle = b.type === 'steel' ? '#26303f' : 'rgba(0,0,0,0.45)'; ctx.fillText(short(b.hp), cx, cy + 1);
      } else if (b.type === 'tag') {
        ctx.fillStyle = '#3a0a14'; ctx.fillText('$' + tagPrice(), cx + 3, cy + 1);
      }
      if (b.listed) {
        // one scaffold pole for each hit, and a notice until the first serve
        ctx.strokeStyle = '#c8874a'; ctx.lineWidth = 2; ctx.beginPath();
        for (let i = 0; i < b.hits; i++) { ctx.moveTo(b.x + 6 + i * 30, b.y - 2); ctx.lineTo(b.x + 6 + i * 30, b.y + b.h + 2); }
        ctx.stroke();
        if (!G.started) { ctx.fillStyle = '#9fd0ff'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.fillText('LISTED: do not hit it', clamp(cx, 70, W - 70), b.y - 9); ctx.font = 'bold 12px system-ui, sans-serif'; }
      }
      if (sleepy && b.type !== 'stone' && b.type !== 'runner') {
        ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.5; ctx.beginPath();
        for (const ex of [cx - 14, cx + 14]) { ctx.moveTo(ex - 3.5, cy - 1); ctx.quadraticCurveTo(ex, cy + 2.5, ex + 3.5, cy - 1); }
        ctx.stroke();
      }
      if (b.type !== 'stone' && b.hp < b.maxhp) {
        const n = Math.min(3, 1 + Math.floor((1 - b.hp / b.maxhp) * 3));
        ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 1.2; ctx.beginPath();
        for (let i = 0; i < n; i++) CRACKS[i].forEach(([px, py], j) => (j ? ctx.lineTo(b.x + px, b.y + oy + py) : ctx.moveTo(b.x + px, b.y + oy + py)));
        ctx.stroke();
      }
      if (b.flash > 0) { ctx.globalAlpha = Math.min(1, b.flash * 8); ctx.fillStyle = '#ffffff'; rr(cx - w / 2, cy - h / 2, w, h, 5); ctx.fill(); }
      if (b.nemesis && meta.nemesis) {
        ctx.globalAlpha = 1; ctx.strokeStyle = '#1a1026'; ctx.fillStyle = '#1a1026'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, cy + 3); ctx.quadraticCurveTo(cx - 7, cy + 9, cx - 13, cy + 1); ctx.moveTo(cx, cy + 3); ctx.quadraticCurveTo(cx + 7, cy + 9, cx + 13, cy + 1); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx + 8, cy - 4, 4.5, 0, TAU); ctx.moveTo(cx + 12, cy - 2); ctx.lineTo(cx + 15, cy + 7); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx - 8, cy - 4, 1.6, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.fillText(`🧐 ${meta.nemesis.name} · ${short(b.hp)}`, clamp(cx, 90, W - 90), b.y - 9);
        ctx.font = 'bold 12px system-ui, sans-serif';
      }
      if (b.wanted) {
        const left = Math.ceil(WANTED_S - G.clock);
        ctx.globalAlpha = 1; ctx.strokeStyle = Math.sin(t * 10) > 0 ? '#ff2a4d' : '#ffd23f'; ctx.lineWidth = 2.5; rr(b.x - 3, b.y - 3, b.w + 6, b.h + 6, 7); ctx.stroke();
        ctx.fillStyle = left > 0 ? '#ffd23f' : '#8b93b8'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.fillText(left > 0 ? '🤠 WANTED ' + left : 'too late', cx, b.y - 10);
        ctx.font = 'bold 12px system-ui, sans-serif';
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    for (const b of G.bricks) {
      if (b.alive && b.static > G.time) glow(b.x + b.w / 2, b.y + b.h / 2, 15, '#9ab8ff', 0.25 + 0.35 * Math.random());
      if (b.alive && b.iced) glow(b.x + b.w / 2, b.y + b.h / 2, 20, '#bfeeff', 0.55);
      if (b.alive && b.sadT > G.time) glow(b.x + b.w - 8, b.y + b.h - 5, 6, '#5ec8ff', 0.8);
      if (b.alive && b.haunt) glow(b.x + b.w / 2, b.y + b.h / 2, 16, '#ffffff', 0.25 + 0.2 * Math.sin(t * 4 + b.col));
      if (!b.alive || b.type === 'normal' || b.type === 'stone' || b.type === 'steel' || G.time - b.delay < INTRO) continue;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      if (b.type === 'bomb') glow(cx, cy, 18 + 4 * Math.sin(t * 6 + b.col), '#ff4d5e', 0.5);
      else if (b.type === 'gold') { const ph = (t * 0.7 + b.col * 0.11 + b.row * 0.07) % 2.4; if (ph < 1) glow(b.x + ph * b.w, cy, 12, '#fff6c0', 0.55 * Math.sin(ph * Math.PI)); }
      else if (b.type === 'volt') glow(cx, cy, 16, '#ffe94a', 0.25 + 0.3 * Math.random());
      else if (b.type === 'prism') glow(cx, cy, 18, rainbow(t * 0.5, b.col), 0.4);
      else if (b.type === 'mystery') glow(cx, cy, 16, '#ff7ad9', 0.3 + 0.2 * Math.sin(t * 5 + b.col));
      else if (b.type === 'hive') glow(cx, cy, 14, '#d15cff', 0.2 + 0.4 * clamp(1 - b.spawnT / 9, 0, 1));
      else if (b.type === 'tnt') glow(cx, cy, 22 + 5 * Math.sin(t * 8 + b.col), '#ff8a3d', 0.55);
      else if (b.type === 'chest') glow(cx, cy, 14, '#ffd23f', 0.25 + 0.2 * Math.sin(t * 4 + b.col));
      else if (b.type === 'dice') glow(cx, cy, 14, rainbow(t * 0.4, b.col), 0.35);
      else if (b.type === 'pinata') glow(cx, cy, 18, rainbow(t * 0.8, b.col), 0.4);
      else if (b.type === 'key') glow(cx, cy, 16, '#ffd23f', 0.3 + 0.2 * Math.sin(t * 4 + b.col));
      else if (b.type === 'fuse') glow(b.x + 38, cy - 3, 7, '#ffb02e', 0.4 + 0.4 * Math.random());
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  function paddleBody(cx, w, y, top, bot) {
    const x = cx - w / 2, g = ctx.createLinearGradient(0, y, 0, y + PADDLE_H);
    g.addColorStop(0, top); g.addColorStop(1, bot);
    ctx.fillStyle = g; rr(x, y, w, PADDLE_H, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; rr(x + 5, y + 2, w - 10, 3, 1.5); ctx.fill();
  }
  // Shared renderer for both live gameplay paddle AND Paddle Lab live preview canvas!
  function drawPaddleRig(c, cx, y, w, t, ch, slots, opts = {}) {
    const x = cx - w / 2, h = PADDLE_H;
    const stun = !!opts.stun, glue = !!opts.glue, vx = opts.vx || 0;
    const topC = stun ? '#d8ffb0' : glue ? '#fff3a8' : ch.color;
    const botC = stun ? '#4f9a1e' : glue ? '#e0a800' : ch.trim;

    // Underbelly Core attachment (drawn beneath hull)
    if (slots.core === 'att_grav') {
      c.save(); c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const rr0 = 10 + i * 7 + Math.sin(t * 6 + i) * 2;
        c.strokeStyle = `rgba(180,124,255,${0.55 - i * 0.14})`; c.lineWidth = 2;
        c.beginPath(); c.arc(cx, y + h + 4, rr0, 0, TAU); c.stroke();
      }
      c.restore();
    } else if (slots.core === 'att_burn') {
      const fl = 10 + Math.sin(t * 28) * 5 + Math.min(12, Math.abs(vx) * 0.015);
      c.fillStyle = '#ff6b3d'; c.beginPath(); c.moveTo(cx - 12, y + h - 1); c.lineTo(cx, y + h + fl + 6); c.lineTo(cx + 12, y + h - 1); c.fill();
      c.fillStyle = '#ffe680'; c.beginPath(); c.moveTo(cx - 6, y + h - 1); c.lineTo(cx, y + h + fl); c.lineTo(cx + 6, y + h - 1); c.fill();
    } else if (slots.core === 'att_furnace') {
      const hot = !!opts.furnaceHot;
      c.fillStyle = hot ? '#fff27a' : '#ff7a3d'; rr(cx - 14, y + h - 3, 28, 7, 3, c); c.fill();
      c.fillStyle = hot ? '#ffffff' : '#ffe680'; rr(cx - 8, y + h - 1, 16, 3, 1.5, c); c.fill();
    }

    // Chassis hull art
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, topC); g.addColorStop(1, botC);
    if (ch.id === 'mk3') {
      // MK-III Parabolic Dish: curved concave top
      c.fillStyle = g; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(cx, y + 6, x + w, y); c.lineTo(x + w, y + h); c.quadraticCurveTo(cx, y + h + 4, x, y + h); c.closePath(); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x + 6, y + 2); c.quadraticCurveTo(cx, y + 7, x + w - 6, y + 2); c.stroke();
    } else if (ch.id === 'mk4') {
      // MK-IV Pinball Flipper Rig: articulated twin wings
      c.fillStyle = g; rr(x, y, w, h, 7, c); c.fill();
      c.strokeStyle = '#fff3a8'; c.lineWidth = 2; c.beginPath(); c.moveTo(cx - 6, y + 2); c.lineTo(cx - 6, y + h - 2); c.moveTo(cx + 6, y + 2); c.lineTo(cx + 6, y + h - 2); c.stroke();
      c.fillStyle = '#ff5ea8'; c.beginPath(); c.arc(cx, y + h / 2, 4, 0, TAU); c.fill();
    } else if (ch.id === 'mk5') {
      // MK-V Dreadnought Carrier: armored flight deck + blinking runway lights + central reactor
      c.fillStyle = g; rr(x, y - 1, w, h + 2, 5, c); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1.5;
      for (let i = 1; i < 4; i++) { const lx = x + (w * i) / 4; c.beginPath(); c.moveTo(lx, y); c.lineTo(lx, y + h); c.stroke(); }
      const blink = Math.sin(t * 10) > 0;
      c.fillStyle = blink ? '#7cf2a8' : '#2a5a40'; c.beginPath(); c.arc(x + 10, y + h / 2, 2.5, 0, TAU); c.arc(x + w - 10, y + h / 2, 2.5, 0, TAU); c.fill();
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(cx, y + h / 2, 4 + Math.sin(t * 8), 0, TAU); c.fill();
    } else {
      // MK-I Plank & MK-II Mag-Rail Sled
      c.fillStyle = g; rr(x, y, w, h, 7, c); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.55)'; rr(x + 5, y + 2, w - 10, 3, 1.5, c); c.fill();
      if (ch.id === 'mk2') {
        c.fillStyle = '#ff5ea8'; rr(x + 8, y + h - 4, w - 16, 2.5, 1, c); c.fill();
        if (Math.abs(vx) > 90 || opts.preview) {
          const fl = 8 + Math.sin(t * 24) * 3;
          c.fillStyle = '#5ef0ff';
          c.beginPath(); c.moveTo(x, y + 3); c.lineTo(x - fl, y + h / 2); c.lineTo(x, y + h - 3); c.fill();
          c.beginPath(); c.moveTo(x + w, y + 3); c.lineTo(x + w + fl, y + h / 2); c.lineTo(x + w, y + h - 3); c.fill();
        }
      }
    }

    // Wing Tips attachment
    if (slots.tips === 'att_spring') {
      c.strokeStyle = '#ff9a3d'; c.lineWidth = 2.5;
      for (const sx of [x - 5, x + w + 1]) {
        c.beginPath(); c.moveTo(sx, y + 2); c.lineTo(sx + 4, y + 5); c.lineTo(sx, y + 8); c.lineTo(sx + 4, y + 11); c.stroke();
      }
    } else if (slots.tips === 'att_bumper') {
      for (const bx of [x, x + w]) {
        c.fillStyle = '#ff5ea8'; c.beginPath(); c.arc(bx, y + h / 2, 7.5, 0, TAU); c.fill();
        c.fillStyle = '#ffe680'; c.beginPath(); c.arc(bx, y + h / 2, 3.5, 0, TAU); c.fill();
      }
    } else if (slots.tips === 'att_blades') {
      c.fillStyle = '#5ef0ff';
      c.beginPath(); c.moveTo(x + 2, y + 1); c.lineTo(x - 14, y + h / 2); c.lineTo(x + 2, y + h - 1); c.fill();
      c.beginPath(); c.moveTo(x + w - 2, y + 1); c.lineTo(x + w + 14, y + h / 2); c.lineTo(x + w - 2, y + h - 1); c.fill();
    }

    // Left Mount attachment
    if (slots.left === 'att_saw') {
      c.save(); c.translate(x + 12, y - 5); c.rotate(t * 10);
      c.fillStyle = '#ffd6a0'; c.beginPath(); c.arc(0, 0, 6.5, 0, TAU); c.fill();
      c.strokeStyle = '#ff9a3d'; c.lineWidth = 2; c.beginPath(); c.moveTo(-7, 0); c.lineTo(7, 0); c.moveTo(0, -7); c.lineTo(0, 7); c.stroke();
      c.restore();
    } else if (slots.left === 'att_cryo') {
      c.fillStyle = '#8ee8ff'; rr(x + 6, y - 8, 12, 8, 3, c); c.fill();
      if (!opts.preview) {
        c.fillStyle = 'rgba(142,232,255,0.09)';
        c.beginPath(); c.moveTo(x + 12, y - 8); c.lineTo(x - 28, y - 165); c.lineTo(cx, y - 165); c.closePath(); c.fill();
      }
    } else if (slots.left === 'att_jar') {
      const jx = x + 6, jy = y - 14, fill = Math.min(1, (opts.jarCoins || 0) / 12);
      c.fillStyle = 'rgba(214,251,255,0.35)'; c.strokeStyle = '#bfe9ff'; c.lineWidth = 1.5;
      rr(jx, jy, 12, 14, 3, c); c.fill(); c.stroke();
      if (fill > 0) { c.fillStyle = '#ffd84a'; rr(jx + 1.5, jy + 13 - fill * 11, 9, fill * 11, 2, c); c.fill(); }
      c.fillStyle = '#c8874a'; rr(jx + 1, jy - 2, 10, 3, 1, c); c.fill();
    }

    // Right Mount attachment
    if (slots.right === 'att_prism') {
      c.fillStyle = '#ff7cf0';
      c.beginPath(); c.moveTo(x + w - 12, y - 11); c.lineTo(x + w - 5, y); c.lineTo(x + w - 19, y); c.closePath(); c.fill();
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(x + w - 12, y - 4, 2.2, 0, TAU); c.fill();
    } else if (slots.right === 'att_tesla') {
      const tx = x + w - 12;
      c.strokeStyle = '#9ab8ff'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(tx, y); c.lineTo(tx, y - 11); c.stroke();
      const chg = opts.tesla != null ? opts.tesla : 0.7;
      c.fillStyle = chg > 0.7 ? '#ffffff' : '#9ab8ff'; c.beginPath(); c.arc(tx, y - 12, 3.5 + chg * 2, 0, TAU); c.fill();
    } else if (slots.right === 'att_mortar') {
      c.save(); c.translate(x + w - 12, y - 2); c.rotate(-0.25);
      c.fillStyle = '#ff9a3d'; rr(-4, -10, 8, 11, 2, c); c.fill();
      c.fillStyle = '#2a1700'; c.fillRect(-3, -10, 6, 3);
      c.restore();
    }
  }
  function drawPaddle(t) {
    if (lv('chill')) { ctx.fillStyle = `rgba(126,224,255,${0.025 * lv('chill')})`; ctx.fillRect(0, PADDLE_Y - CHILL_H, W, CHILL_H); }
    const sq = paddle.squish, kick = paddle.kick || 0, w = paddle.w * (1 + sq * 0.1), y = PADDLE_Y + sq * 3 - kick * 8, x = paddle.x - w / 2;
    const glue = G.fx.glue > 0, fire = G.fx.fire > 0, stun = G.stun > 0;
    const ch = myChassis(), slots = (run && run.paddle && run.paddle.slots) || {};
    const col = stun ? '#9cff57' : glue ? '#ffe066' : feverOn() ? rainbow(t) : ch.color;
    ctx.globalCompositeOperation = 'lighter';
    glow(paddle.x, y + PADDLE_H / 2, w * 0.8, col, 0.4, 26);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    if (relic('mirror')) {
      const mx = W - paddle.x;
      ctx.strokeStyle = 'rgba(196,139,255,0.22)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(paddle.x, PADDLE_Y + 7); ctx.lineTo(mx, PADDLE_Y + 7); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 0.55; paddleBody(mx, paddle.w * 0.7, PADDLE_Y, '#ffd0f5', '#b04aff'); ctx.globalAlpha = 1;
    }
    if (relic('latepaddle')) { ctx.globalAlpha = 0.4; paddleBody(lateX(), paddle.w * 0.6, PADDLE_Y, '#d6ffe6', '#3fbf7a'); ctx.globalAlpha = 1; }
    if (relic('hats') && run.hats) { ctx.font = '13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; for (let i = 0; i < Math.min(run.hats, 10); i++) ctx.fillText('🎩', paddle.x - paddle.w / 2 + 12, PADDLE_Y + 2 - i * 8); }
    if (relic('strike')) { ctx.font = '15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText('🪧', paddle.x + paddle.w / 2 - 12, PADDLE_Y + 2); }
    if (G.shield > 0) { ctx.strokeStyle = 'rgba(110,231,255,0.65)'; ctx.lineWidth = 2; rr(x - 7, y - 7, w + 14, PADDLE_H + 14, 12); ctx.stroke(); }
    drawPaddleRig(ctx, paddle.x, y, w, t, ch, slots, { stun, glue, vx: paddle.vx, jarCoins: G.jar ? G.jar.coins : 0, tesla: G.tesla || 0, furnaceHot: G.furnaceHot });
    if (capped('width')) {
      const tw = (w / 2) * (1 - TIP_OFF);
      ctx.fillStyle = '#ff9a3d'; rr(x, y, tw, PADDLE_H, 7); ctx.fill(); rr(x + w - tw, y, tw, PADDLE_H, 7); ctx.fill();
      ctx.fillStyle = '#ffe2b8'; for (let i = 1; i < 3; i++) { ctx.fillRect(x + (tw * i) / 3, y + 2, 1.5, PADDLE_H - 4); ctx.fillRect(x + w - (tw * i) / 3 - 1.5, y + 2, 1.5, PADDLE_H - 4); }
    }
    if (lv('gun_blaster')) { ctx.fillStyle = '#7cf2ff'; ctx.fillRect(x + 3, y - 5, 6, 6); ctx.fillRect(x + w - 9, y - 5, 6, 6); }
    const center = ['laser', 'rocket', 'scatter', 'arc', 'saw', 'duck', 'yoyo'].filter((g2) => lv('gun_' + g2));
    center.forEach((g2, i) => { ctx.fillStyle = GUNS[g2].color; ctx.fillRect(paddle.x - center.length * 4 + i * 8 + 1, y - 6, 6, 7); });
    if (fire) { ctx.fillStyle = '#ff8a3d'; ctx.fillRect(x + 10, y + PADDLE_H - 3, w - 20, 2); }
    if (G.level >= FROM.sweet && !stun) {
      const sx = clamp(sweetX(), x + 7, x + w - 7), pulse = 0.6 + 0.4 * Math.sin(t * 8);
      ctx.globalCompositeOperation = 'lighter'; glow(sx, y + 2, 12 + G.sweetN * 3, '#fff27a', 0.5 * pulse); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff27a'; rr(sx - 5, y - 3, 10, PADDLE_H + 3, 3); ctx.fill();
      ctx.fillStyle = '#ffffff'; rr(sx - 2, y - 2, 4, PADDLE_H + 1, 2); ctx.fill();
    }
    if (!handsOn()) drawPip(t, x, y);
    if (lv('d_parrot')) { ctx.font = '18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText('🦜', x + w - 10, y + 3); }
    const ml = lv('magnet');
    if (ml) {
      ctx.strokeStyle = 'rgba(255,216,74,0.12)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(paddle.x, PADDLE_Y, magnetR(ml), Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    }
  }
  function drawOverclocked(t) {
    // Wormhole Rails glowing side portals
    if (relic('wormhole')) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const a = 0.35 + 0.15 * Math.sin(t * 6);
      ctx.fillStyle = `rgba(94,240,255,${a})`; ctx.fillRect(0, HUD_H, 4, PADDLE_Y - HUD_H);
      ctx.fillStyle = `rgba(255,122,217,${a})`; ctx.fillRect(W - 4, HUD_H, 4, PADDLE_Y - HUD_H);
      ctx.restore();
    }
    // Singularity Core swirling gravity well
    if (G.well) {
      const w = G.well;
      ctx.save(); ctx.translate(w.x, w.y); ctx.rotate(t * 5);
      for (let i = 0; i < 4; i++) {
        ctx.strokeStyle = i === 0 ? '#ffffff' : '#c08cff'; ctx.lineWidth = 3 - i * 0.5;
        ctx.globalAlpha = (0.75 - i * 0.15) * Math.min(1, w.t);
        ctx.beginPath(); ctx.arc(0, 0, 12 + i * 11, i, i + Math.PI * 1.3); ctx.stroke();
      }
      ctx.fillStyle = '#120826'; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill();
      ctx.restore(); ctx.globalAlpha = 1;
    }
    // Neon Pinball Bumpers (relic or Pinball Fever)
    for (const bp of (G.pinBumpers || []).concat(G.feverBumpers || [])) {
      const fl = bp.flash > 0;
      ctx.save();
      ctx.fillStyle = fl ? '#ffffff' : '#2a164a'; ctx.strokeStyle = fl ? '#ffe680' : '#ff5ea8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(bp.x, bp.y, bp.r + (fl ? 3 : 0), 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = fl ? '#ff5ea8' : '#ffe680'; ctx.beginPath(); ctx.arc(bp.x, bp.y, bp.r * 0.45, 0, TAU); ctx.fill();
      ctx.restore();
    }
    // Bola elastic clothesline
    if (G.bola && !G.bola.a.dead && !G.bola.b.dead) {
      ctx.save(); ctx.strokeStyle = '#5ef0ff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(G.bola.a.x, G.bola.a.y); ctx.lineTo(G.bola.b.x, G.bola.b.y); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(G.bola.a.x, G.bola.a.y); ctx.lineTo(G.bola.b.x, G.bola.b.y); ctx.stroke();
      ctx.restore();
    }
    // Arc Tether crackling plasma link
    if (G.tetherPair && !G.tetherPair[0].dead && !G.tetherPair[1].dead) {
      const [a, b] = G.tetherPair, mx = (a.x + b.x) / 2 + rand(-8, 8), my = (a.y + b.y) / 2 + rand(-8, 8);
      ctx.save(); ctx.strokeStyle = relic('sawchain') ? '#ffe680' : '#7cf2ff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(mx, my); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.restore();
    }
    // Capsule Mini-Drone Orbs
    for (const o of G.orbs || []) {
      ctx.fillStyle = '#7cf2a8'; ctx.beginPath(); ctx.arc(o.x, o.y, 5.5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(o.x, o.y, 2.2, 0, TAU); ctx.fill();
    }
    // Disco Fever pulsing spotlights
    if (feverOn() && G.feverFlavour === 'disco') {
      const bt = A.beat();
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.08 + bt * 0.14;
      ctx.fillStyle = rainbow(t * 2); ctx.beginPath(); ctx.moveTo(W / 2, HUD_H); ctx.lineTo(W * 0.15 + Math.sin(t * 3) * 80, H); ctx.lineTo(W * 0.45 + Math.sin(t * 3) * 80, H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = rainbow(t * 2, 4); ctx.beginPath(); ctx.moveTo(W / 2, HUD_H); ctx.lineTo(W * 0.55 + Math.cos(t * 3) * 80, H); ctx.lineTo(W * 0.85 + Math.cos(t * 3) * 80, H); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  // The ball boy at the bottom of the field, with a ring that shrinks while the player can tap.
  function drawBoy(t) {
    if (!G.boy) return;
    const x = G.boy.x, y = H - 40, k = clamp(G.boy.t / BOY_S, 0, 1);
    ctx.strokeStyle = k > 0.35 ? '#7cf2a8' : '#ff6b3d'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x, y, 18 + 46 * k, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#e8ecff'; ctx.lineWidth = 2.5; ctx.beginPath();
    ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 8); ctx.moveTo(x, y + 8); ctx.lineTo(x - 5, y + 18); ctx.moveTo(x, y + 8); ctx.lineTo(x + 5, y + 18);
    ctx.moveTo(x - 9, y - 6 - Math.abs(Math.sin(t * 18)) * 6); ctx.lineTo(x, y); ctx.lineTo(x + 9, y - 6 - Math.abs(Math.cos(t * 18)) * 6); ctx.stroke();
    ctx.fillStyle = '#ffd27a'; ctx.beginPath(); ctx.arc(x, y - 10, 6, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff5c5c'; ctx.beginPath(); ctx.arc(x, y - 12, 6, Math.PI, 0); ctx.fill(); ctx.fillRect(x, y - 13, 9, 2.5);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('TAP!', x, y - 34 - 12 * k);
  }
  function ballGlowColor(b, t) {
    return b.potato ? '#ff9a3d' : G.fx.fire > 0 || b.fireT > 0 || comet() ? '#ff8a3d' : G.fx.gold > 0 ? '#ffd23f' : feverOn() ? rainbow(t, b.r0) : b.pierce > 0 ? '#ffb36b' : '#7fe9ff';
  }
  // Heavy Core: the ball is darker steel with each level.
  const CORE_LOOK = ['#ffffff', '#eef2ff', '#dde4f4', '#c8d2e8', '#b1bedb', '#99a9cc', '#8092bd'];
  function drawBall(b) {
    if (b.charged) { glow(b.x, b.y, b.r + 16, '#ffd23f', 0.55 + 0.15 * Math.sin(G.time * 12)); ctx.globalAlpha = 1; }
    const fire = G.fx.fire > 0 || b.fireT > 0 || comet();
    if (b.tail) {
      ctx.fillStyle = '#9aa6c9';
      for (const q of b.tail) { ctx.beginPath(); ctx.arc(q.x, q.y, 2.5, 0, TAU); ctx.fill(); }
      const e = b.tail[b.tail.length - 1];
      ctx.fillStyle = '#5d6b80'; ctx.beginPath(); ctx.arc(e.x, e.y, 4.5, 0, TAU); ctx.fill();
    }
    if (b.chicken) {
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(Math.atan2(b.vy, b.vx) + Math.sin(tAcc * 20) * 0.3);
      const r = b.r * 1.25;
      ctx.fillStyle = '#ffe94a'; ctx.beginPath(); ctx.ellipse(0, 0, r * 1.3, r * 0.85, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(r * 1.25, -r * 0.35, r * 0.55, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff5c5c'; ctx.beginPath(); ctx.arc(r * 1.2, -r * 0.95, r * 0.28, 0, TAU); ctx.arc(r * 1.5, -r * 0.85, r * 0.22, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff9a3d'; ctx.beginPath(); ctx.moveTo(r * 1.7, -r * 0.45); ctx.lineTo(r * 2.25, -r * 0.3); ctx.lineTo(r * 1.7, -r * 0.1); ctx.fill();
      ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(r * 1.4, -r * 0.45, r * 0.12, 0, TAU); ctx.fill();
      ctx.restore();
      return;
    }
    ctx.fillStyle = b.potato ? '#e0b070' : fire ? '#ffe2c0' : CORE_LOOK[Math.min(lv('dmg'), 6)]; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    if (capped('dmg') && !fire && !b.potato) { ctx.strokeStyle = '#4a5a80'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 1, 0, TAU); ctx.stroke(); }
    if (b.studs) b.studs.forEach((v, i) => {
      const a = (i / BARN_MAX) * TAU + tAcc * 2;
      ctx.fillStyle = '#a8730a'; ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * (b.r + 2), b.y + Math.sin(a) * (b.r + 2), 3.4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * (b.r + 2), b.y + Math.sin(a) * (b.r + 2), 2.4, 0, TAU); ctx.fill();
    });
    if (b.duckT > 0) drawDuck({ x: b.x, y: b.y - b.r - 4, spin: tAcc * 9, small: true });
    if (b.discoT > 0) for (let i = 0; i < 6; i++) {
      const a = tAcc * 5 + (i / 6) * TAU;
      ctx.fillStyle = rainbow(tAcc * 2, i); ctx.fillRect(b.x + Math.cos(a) * (b.r + 4) - 1.5, b.y + Math.sin(a) * (b.r + 4) - 1.5, 3, 3);
    }
    ctx.fillStyle = 'rgba(120,200,255,0.35)'; ctx.beginPath(); ctx.arc(b.x + b.r * 0.25, b.y + b.r * 0.3, b.r * 0.6, 0, TAU); ctx.fill();
    if (b.pierce > 0 && !fire) { ctx.strokeStyle = '#ff8a3d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 1, 0, TAU); ctx.stroke(); }
    // Buzzsaw Ball relic rotating saw teeth
    if (relic('sawblade')) {
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(tAcc * 14);
      ctx.strokeStyle = '#ffd6a0'; ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; ctx.beginPath(); ctx.moveTo(Math.cos(a) * b.r, Math.sin(a) * b.r); ctx.lineTo(Math.cos(a + 0.25) * (b.r + 4), Math.sin(a + 0.25) * (b.r + 4)); ctx.stroke(); }
      ctx.restore();
    }
    // The Ball Grows Up (Gerald's Career Arc accessories!)
    if ((b.career || 0) >= 3) {
      // Chairman halo + moustache
      ctx.strokeStyle = '#ffe680'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(b.x, b.y - b.r - 4, b.r * 0.75, 2.5, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#3a2400'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(b.x - 4, b.y + 1); ctx.quadraticCurveTo(b.x, b.y - 1.5, b.x + 4, b.y + 1); ctx.stroke();
    } else if ((b.career || 0) === 2) {
      // Senior Partner monocle
      ctx.strokeStyle = '#ffe680'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(b.x + 2, b.y - 1, b.r * 0.45, 0, TAU); ctx.stroke();
    } else if ((b.career || 0) === 1) {
      // Junior Bouncer tiny Pip cap
      ctx.fillStyle = '#2f8cff'; ctx.beginPath(); ctx.arc(b.x, b.y - b.r + 1, b.r * 0.65, Math.PI, 0); ctx.fill();
      ctx.fillRect(b.x, b.y - b.r, b.r * 0.9, 2);
    }
    if (b.potato && b.potato.n) {
      ctx.fillStyle = '#5a3200'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.potato.n, b.x, b.y + 0.5);
    }
  }
  function drawAim() {
    if (!lv('aim')) return;
    for (const b of G.balls) {
      if (!b.stuck) continue;
      const a = launchAngle(b);
      let x = b.x, y = b.y, vx = Math.sin(a), vy = -Math.cos(a), bounced = false;
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      // after the first brick or ceiling bounce the path goes on, fainter, to the next one
      for (let i = 0, n = 46; i < n; i++) {
        x += vx * 9; y += vy * 9;
        if (x < 7) { x = 7; vx = -vx; } if (x > W - 7) { x = W - 7; vx = -vx; }
        const k = y < HUD_H + 7 ? null : G.bricks.find((o) => o.alive && x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h);
        if (y < HUD_H + 7 || k) {
          if (bounced) break;
          bounced = true; n = i + 30; ctx.fillStyle = 'rgba(255,240,150,0.4)';
          if (k && Math.min(x - k.x, k.x + k.w - x) * BH < Math.min(y - k.y, k.y + k.h - y) * BW) vx = -vx; else vy = -vy;
          x += vx * 9; y += vy * 9;
          continue;
        }
        if (bounced && y > PADDLE_Y) break;
        if (i % 2 === 0) { ctx.beginPath(); ctx.arc(x, y, 2, 0, TAU); ctx.fill(); }
      }
    }
  }
  // A coin in the air spins. A coin that lies on a brick is flat. In the Penny Stampede it stands up and has legs.
  // A fat coin is bigger.
  // [rim, face, shine] of a coin, by the levels of Gold Plating and Golden Age.
  const COIN_LOOK = [['#7a421a', '#d98a4a', '#ffd9b0'], ['#6b7488', '#d3daea', '#ffffff'], ['#a8730a', '#ffd84a', '#fff6c0']];
  const coinTier = () => { const n = lv('value') + lv('goldage'); return n >= 3 ? 2 : n >= 1 ? 1 : 0; };
  function drawCoin(c) {
    if (c.cursed) {
      glow(c.x, c.y, 26, '#b56bff', 0.5 + 0.2 * Math.sin(G.time * 8)); ctx.globalAlpha = 1;
      ctx.font = '22px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🧿', c.x, c.y);
      return;
    }
    const look = COIN_LOOK[c.fat ? 2 : coinTier()];
    const R = c.fat ? 1.6 : 1, walk = c.on && c.run && G.fx.stampede > 0, flat = c.on && !walk;
    const sx = flat || walk ? 1 : Math.abs(Math.cos(c.spin)), sy = flat ? 0.55 : 1, y = c.y + COIN_R - 7 * sy * R - (walk ? 3 : 0);
    if (walk) {
      const step = Math.sin(G.time * 22 + c.x) * 2.5;
      ctx.strokeStyle = '#8a5a00'; ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.moveTo(c.x - 2, y + 5); ctx.lineTo(c.x - 2 + step, c.y + COIN_R); ctx.moveTo(c.x + 2, y + 5); ctx.lineTo(c.x + 2 - step, c.y + COIN_R); ctx.stroke();
    }
    ctx.fillStyle = look[0]; ctx.beginPath(); ctx.ellipse(c.x, y, (7 * sx + 1) * R, 7 * sy * R, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = look[1]; ctx.beginPath(); ctx.ellipse(c.x, y, (5.5 * sx + 0.5) * R, 5.5 * sy * R, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = look[2]; ctx.beginPath(); ctx.ellipse(c.x - 1.5 * sx * R, y - 2 * sy * R, (2 * sx + 0.3) * R, 1.6 * sy * R, 0, 0, TAU); ctx.fill();
    if (lv('goldage') >= 5 && sx > 0.5) { ctx.fillStyle = '#7cf2ff'; ctx.beginPath(); ctx.moveTo(c.x, y - 2.5 * sy * R); ctx.lineTo(c.x + 2.5 * R, y); ctx.lineTo(c.x, y + 2.5 * sy * R); ctx.lineTo(c.x - 2.5 * R, y); ctx.fill(); }
    if (c.sat && !c.on && lv('rake')) { ctx.strokeStyle = '#7cf2a8'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(c.x, y, (8.5 * sx + 1) * R, 8.5 * sy * R, 0, 0, TAU); ctx.stroke(); }
    if (c.fat && !c.on && c.vy > 0 && c.y > PADDLE_Y - TOSS_HINT && c.y < PADDLE_Y && tossOk(c)) {
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('TAP!', c.x, y - 20);
    }
    if (c.bub > 0) {
      const r = SUDS_R + Math.sin(G.time * 5 + c.spin) * 1.2;
      ctx.strokeStyle = 'rgba(191,233,255,0.8)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(c.x, y, r, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(191,233,255,0.14)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(c.x, y, r - 3, 3.6, 4.6); ctx.stroke();
    }
    if (c.val > 1 && sx > 0.5 && !flat) { ctx.fillStyle = '#8a5a00'; ctx.font = `bold ${c.fat ? 11 : 8}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(c.val, c.x, y + 0.5); }
  }
  function drawPU(p, t) {
    const d = PU[p.k];
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.sin(t * 6 + p.x) * 0.12);
    ctx.fillStyle = d.c; rr(-16, -10, 32, 20, 10); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; rr(-11, -7.5, 22, 5, 2.5); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.5; rr(-16, -10, 32, 20, 10); ctx.stroke();
    ctx.fillStyle = '#10142c'; ctx.font = 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(d.l, 0, 1.5);
    ctx.restore();
  }
  // The new bots, drawn with a few shapes each.
  const BOT_ART = {
    pogo(d) {
      const sq = d.squash > 0 ? 0.6 : 1; if (d.squash > 0) d.squash -= 1 / 60;
      ctx.strokeStyle = '#c9d0ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(d.x, d.y + 9);
      for (let i = 0; i < 4; i++) ctx.lineTo(d.x + (i % 2 ? 3 : -3), d.y + 9 - (i + 1) * 2.2 * sq);
      ctx.lineTo(d.x, d.y - 2); ctx.stroke();
      ctx.fillStyle = '#7cf2a8'; ctx.beginPath(); ctx.arc(d.x, d.y - 7, 6, 0, TAU); ctx.fill();
      ctx.fillStyle = '#0d2a1c'; ctx.fillRect(d.x - 3, d.y - 9, 2, 2); ctx.fillRect(d.x + 1, d.y - 9, 2, 2);
    },
    windup(d, t) {
      if (d.st === 'sulk') return;
      const key = d.st === 'ride' ? d.wind * (Math.PI / 4) : t * 10, leg = d.st === 'march' ? Math.sin(d.step || 0) * 3 : 0;
      ctx.strokeStyle = '#ffd6a0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(d.x - 3, d.y + 4); ctx.lineTo(d.x - 3 + leg, d.y + 9); ctx.moveTo(d.x + 3, d.y + 4); ctx.lineTo(d.x + 3 - leg, d.y + 9); ctx.stroke();
      ctx.fillStyle = '#ff7a59'; rr(d.x - 6, d.y - 8, 12, 13, 2); ctx.fill();
      ctx.fillStyle = '#ffe3c2'; ctx.beginPath(); ctx.arc(d.x, d.y - 12, 5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1b1f33'; ctx.fillRect(d.x - 3, d.y - 13, 1.6, 1.6); ctx.fillRect(d.x + 1.4, d.y - 13, 1.6, 1.6);
      ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(d.x - 6, d.y - 2); ctx.lineTo(d.x - 10, d.y - 2);
      ctx.moveTo(d.x - 10, d.y - 2 - 4 * Math.cos(key)); ctx.lineTo(d.x - 10, d.y - 2 + 4 * Math.cos(key)); ctx.stroke();
      if (d.st === 'ride') { ctx.fillStyle = '#ffd23f'; ctx.fillRect(d.x - 7, d.y - 22, 14 * Math.min(1, d.wind / windNeed(lv('d_windup'))), 2); }
    },
    crab(d, t) {
      const open = d.ball ? 0.1 : 0.5 + 0.2 * Math.sin(t * 5);
      ctx.strokeStyle = '#ff7a59'; ctx.lineWidth = 1.5;
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(d.x, d.y + i * 4); ctx.lineTo(d.x - d.side * 7, d.y + i * 6); ctx.stroke(); }
      ctx.fillStyle = '#ff5c5c'; ctx.beginPath(); ctx.ellipse(d.x, d.y, 7, 10, 0, 0, TAU); ctx.fill();
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(d.x - d.side * 9, d.y + s * 11, 5, open, TAU - open); ctx.lineTo(d.x - d.side * 9, d.y + s * 11); ctx.fill(); }
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(d.x - d.side * 4, d.y - 4, 2, 0, TAU); ctx.arc(d.x - d.side * 4, d.y + 4, 2, 0, TAU); ctx.fill();
    },
    hoover(d) {
      if (d.st === 'wait') return;
      const cap = hooverBin(lv('d_hoover'));
      if (d.st === 'fall' && lv('d_hoover') >= 3) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.fillStyle = '#ff7ad9'; ctx.beginPath(); ctx.arc(d.x, d.y - 20, 13, Math.PI, 0); ctx.fill(); ctx.beginPath(); ctx.moveTo(d.x - 13, d.y - 20); ctx.lineTo(d.x, d.y - 6); ctx.lineTo(d.x + 13, d.y - 20); ctx.stroke(); }
      ctx.fillStyle = '#9aa6c9'; ctx.beginPath(); ctx.ellipse(d.x, d.y, 11, 8, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#5b6488'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(d.x, d.y, 11, 8, 0, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#7cf2a8'; ctx.beginPath(); ctx.arc(d.x + d.dir * 6, d.y - 2, 1.8, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(d.x - 9, d.y - 14, 18, 3); ctx.fillStyle = '#ffd84a'; ctx.fillRect(d.x - 9, d.y - 14, (18 * d.bin.length) / cap, 3);
    },
    dozer(d, t) {
      const up = d.awake > 0;
      ctx.save(); ctx.translate(d.x, d.y);
      ctx.save(); ctx.rotate(d.swing > 0 ? -1.6 * (d.swing / 0.25) : 0.5);
      ctx.strokeStyle = '#b98a5a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(-16, -14); ctx.stroke();
      ctx.fillStyle = '#8b93b8'; rr(-24, -22, 14, 10, 2); ctx.fill(); ctx.restore();
      ctx.fillStyle = up ? '#ffb14a' : '#7c86ad'; rr(-11, -8, 22, 17, 4); ctx.fill();
      ctx.strokeStyle = '#1b1f33'; ctx.lineWidth = 1.5; ctx.fillStyle = '#1b1f33';
      if (up) { ctx.beginPath(); ctx.arc(-4, -1, 2, 0, TAU); ctx.arc(4, -1, 2, 0, TAU); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(-4, -1, 2.5, 0, Math.PI); ctx.stroke(); ctx.beginPath(); ctx.arc(4, -1, 2.5, 0, Math.PI); ctx.stroke(); }
      ctx.restore();
      if (!up) { ctx.fillStyle = '#c9d0ff'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center'; const p = (t * 0.5) % 1; ctx.globalAlpha = 1 - p; ctx.fillText('z', d.x + 12 + p * 6, d.y - 12 - p * 14); ctx.globalAlpha = 1; }
      else { ctx.fillStyle = '#ffb14a'; ctx.fillRect(d.x - 11, d.y + 12, (22 * d.awake) / dozerAwake(lv('d_dozer')), 2); }
    },
    gus(d) {
      const r = 9 + d.belly.length * 0.6;
      ctx.fillStyle = '#6fd36f'; ctx.beginPath(); ctx.arc(d.x, d.y, r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(d.x - 3.5, d.y - 3, 3, 0, TAU); ctx.arc(d.x + 3.5, d.y - 3, 3, 0, TAU); ctx.fill();
      const look = d.target ? 1.2 : 0;
      ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(d.x - 3.5 + look, d.y - 2, 1.4, 0, TAU); ctx.arc(d.x + 3.5 + look, d.y - 2, 1.4, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#1b1f33'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(d.x, d.y + 3, 3.5, 0.2, Math.PI - 0.2); ctx.stroke();
      if (d.belly.length) { ctx.fillStyle = '#ffd84a'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(d.belly.length, d.x, d.y + r + 9); }
    },
    coinop(d, t) {
      const on = d.power > 0;
      if (d.fist > 0) { ctx.strokeStyle = '#c9d0ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(d.x, d.y - 15); ctx.lineTo(d.x, d.fy + 6); ctx.stroke(); ctx.fillStyle = '#ff5c5c'; ctx.beginPath(); ctx.arc(d.x, d.fy + 5, 6, 0, TAU); ctx.fill(); }
      ctx.fillStyle = '#5a3fa0'; rr(d.x - 11, d.y - 15, 22, 30, 3); ctx.fill();
      ctx.fillStyle = on ? '#7cf2ff' : '#1b1f33'; ctx.fillRect(d.x - 8, d.y - 11, 16, 10);
      ctx.fillStyle = '#ffd23f'; ctx.fillRect(d.x - 2, d.y + 4, 4, 1.5);
      for (let i = 0; i < 4; i++) { ctx.fillStyle = d.power > i * 4 ? '#ffd23f' : '#33295e'; ctx.beginPath(); ctx.arc(d.x - 6 + i * 4, d.y + 10, 1.5, 0, TAU); ctx.fill(); }
      if (!on && Math.floor(t * 2) % 2) { ctx.fillStyle = '#ffd23f'; ctx.font = 'bold 7px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('INSERT COIN', d.x, d.y - 19); }
    },
    hen(d, t) {
      ctx.fillStyle = '#b98a5a'; ctx.beginPath(); ctx.ellipse(d.x, d.y + 8, 15, 5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fffbe8'; ctx.beginPath(); ctx.ellipse(d.x, d.y, 11, 9, 0, 0, TAU); ctx.arc(d.x + 8, d.y - 8, 5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff5c5c'; ctx.beginPath(); ctx.arc(d.x + 6, d.y - 13, 2, 0, TAU); ctx.arc(d.x + 9, d.y - 14, 2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff9a3d'; ctx.beginPath(); ctx.moveTo(d.x + 12, d.y - 9); ctx.lineTo(d.x + 17, d.y - 7); ctx.lineTo(d.x + 12, d.y - 5); ctx.fill();
      ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(d.x + 9, d.y - 9, 1, 0, TAU); ctx.fill();
      const e = d.egg; if (!e) return;
      ctx.fillStyle = '#fff6dc'; ctx.beginPath(); ctx.ellipse(e.x, e.y - 4, 5, 6.5, e.sit > 0 ? clamp(paddle.vx / 900, -0.6, 0.6) : 0, 0, TAU); ctx.fill();
      if (e.sit > 0) { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(e.x - 10, e.y - 18, 20, 3); ctx.fillStyle = '#fff6c0'; ctx.fillRect(e.x - 10, e.y - 18, 20 * (1 - e.sit / HEN_SIT), 3); }
    },
    tea(d, t) {
      ctx.fillStyle = '#b98a5a'; rr(d.x - 10, d.y - 2, 20, 8, 2); ctx.fill();
      ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(d.x - 6, d.y + 8, 2.5, 0, TAU); ctx.arc(d.x + 6, d.y + 8, 2.5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe3f2'; ctx.beginPath(); ctx.arc(d.x, d.y - 7, 6, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ffe3f2'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(d.x + 5, d.y - 8); ctx.lineTo(d.x + 10, d.y - 11); ctx.stroke();
      if (d.cups > 0) { ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1; for (const o of [-2, 2]) { ctx.beginPath(); ctx.moveTo(d.x + o, d.y - 14); ctx.quadraticCurveTo(d.x + o + 3 * Math.sin(t * 5 + o), d.y - 19, d.x + o, d.y - 24); ctx.stroke(); } }
    },
  };
  function drawDrones(t) {
    for (const d of G.drones) {
      if (d.tea > 0 || d.chick) {
        ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        const y = d.type === 'goalie' ? GOALIE_Y - 4 : d.y - 12;
        if (d.tea > 0) ctx.fillText('☕', d.x + 10, y);
        if (d.chick) ctx.fillText('🐤', d.x, y - 2);
      }
      if (BOT_ART[d.type]) { BOT_ART[d.type](d, t); continue; }
      if (d.type === 'orbit') {
        ctx.fillStyle = '#e8f0ff'; ctx.fillRect(d.x - 10, d.y - 1.5, 20, 3);
        ctx.fillStyle = '#9ab8ff'; ctx.beginPath(); ctx.arc(d.x, d.y, 6, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(d.x - 1.5, d.y - 1.5, 2, 0, TAU); ctx.fill();
      } else if (d.type === 'hunter') {
        ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.ellipse(d.x, d.y, 8, 6, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2b2200'; ctx.fillRect(d.x - 3, d.y - 6, 2, 12); ctx.fillRect(d.x + 2, d.y - 6, 2, 12);
        ctx.globalAlpha = 0.6; ctx.fillStyle = '#e8f6ff';
        const f = Math.sin(t * 50) * 2;
        ctx.beginPath(); ctx.ellipse(d.x - 4, d.y - 8 - f, 5, 3, -0.4, 0, TAU); ctx.ellipse(d.x + 4, d.y - 8 - f, 5, 3, 0.4, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
      } else if (d.type === 'collect') {
        ctx.fillStyle = '#7cf2a8'; rr(d.x - 8, d.y - 7, 16, 14, 4); ctx.fill();
        ctx.fillStyle = '#0d2a1c'; ctx.fillRect(d.x - 5, d.y - 3, 3, 3); ctx.fillRect(d.x + 2, d.y - 3, 3, 3);
        ctx.strokeStyle = '#7cf2a8'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(d.x, d.y - 7); ctx.lineTo(d.x, d.y - 12); ctx.stroke();
      } else if (d.type === 'war') {
        drawBlimp(d.x, d.y + Math.sin(d.t * 2) * 4, 13, d.dir, WAR_BLIMP, false, 0);
      } else if (d.type === 'ufo') {
        if (d.target && d.beam > 0) {
          ctx.fillStyle = `rgba(126,224,255,${0.25 + 0.2 * Math.sin(t * 30)})`;
          ctx.beginPath(); ctx.moveTo(d.x - 5, d.y - 4); ctx.lineTo(d.x + 5, d.y - 4); ctx.lineTo(d.target.x + d.target.w, d.target.y + d.target.h); ctx.lineTo(d.target.x, d.target.y + d.target.h); ctx.fill();
        }
        ctx.fillStyle = '#bfe9ff'; ctx.beginPath(); ctx.ellipse(d.x, d.y - 3, 7, 6, 0, Math.PI, 0); ctx.fill();
        ctx.fillStyle = '#9aa6c9'; ctx.beginPath(); ctx.ellipse(d.x, d.y, 14, 5, 0, 0, TAU); ctx.fill();
        for (let i = 0; i < 3; i++) { ctx.fillStyle = Math.floor(t * 5 + i) % 2 ? '#ffd23f' : '#ff7ad9'; ctx.beginPath(); ctx.arc(d.x - 8 + i * 8, d.y + 1, 1.8, 0, TAU); ctx.fill(); }
      } else if (d.type === 'goalie') {
        const ready = G.goalieCd <= 0;
        ctx.globalAlpha = ready ? 1 : 0.35;
        ctx.fillStyle = '#7cf2a8'; rr(d.x - 32, GOALIE_Y, 64, 6, 3); ctx.fill();
        ctx.globalAlpha = 1;
        if (!ready) {
          const tot = goalieRecharge(lv('d_goalie')) / overclock();
          ctx.fillStyle = '#7cf2a8'; ctx.fillRect(d.x - 32, GOALIE_Y + 8, 64 * (1 - G.goalieCd / tot), 2);
        }
      }
    }
  }
  function drawSaw(s) {
    const n = s.mega ? 24 : 16;
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.spin);
    ctx.fillStyle = s.mega ? '#ffe2b8' : '#dfe6f2'; ctx.beginPath();
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU, r = i % 2 ? s.r : s.r * 0.72; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = s.mega ? '#ff8a3d' : '#8b93b8'; ctx.beginPath(); ctx.arc(0, 0, s.r * 0.3, 0, TAU); ctx.fill();
    if (s.mega) { ctx.strokeStyle = '#ff8a3d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, s.r * 0.55, 0, 4); ctx.stroke(); }
    if (s.zapT > 0) { ctx.strokeStyle = '#9ab8ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, s.r + 3, 0, TAU); ctx.stroke(); }
    ctx.restore();
  }
  function drawDuck(s) {
    if (s.egg) { ctx.fillStyle = '#fffbe8'; ctx.beginPath(); ctx.ellipse(s.x, s.y, 4.5, 6, 0, 0, TAU); ctx.fill(); return; }
    const k = s.small ? 0.6 : 1;
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(Math.sin(s.spin) * 0.5); ctx.scale(k, k);
    ctx.fillStyle = '#ffe94a'; ctx.beginPath(); ctx.ellipse(0, 2, 10, 7, 0, 0, TAU); ctx.arc(6, -6, 5.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff9a3d'; ctx.beginPath(); ctx.moveTo(10, -7); ctx.lineTo(16, -5); ctx.lineTo(10, -3); ctx.fill();
    ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(7.5, -7.5, 1.2, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // The Last Pea shows how many bounces it has left.
  function drawPea(s) {
    ctx.fillStyle = '#2f8cff'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
    ctx.fillStyle = GUNS.blaster.color; ctx.beginPath(); ctx.arc(s.x, s.y, s.r - 2, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(s.x - s.r * 0.3, s.y - s.r * 0.35, s.r * 0.3, 0, TAU); ctx.fill();
    ctx.fillStyle = '#10142c'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s.left, s.x, s.y + 1);
  }
  function drawYoyo(y) {
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(clamp(paddle.x + y.off, 4, W - 4), PADDLE_Y); ctx.lineTo(y.x, y.y); ctx.stroke();
    if (y.loopT > 0) { ctx.strokeStyle = GUNS.yoyo.color; ctx.lineWidth = 3; ctx.globalAlpha = y.loopT / 0.35; ctx.beginPath(); ctx.arc(y.x, y.y, YOYO_LOOP, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - y.loopT / 0.35)); ctx.stroke(); ctx.globalAlpha = 1; }
    ctx.save(); ctx.translate(y.x, y.y); ctx.rotate(y.spin);
    ctx.fillStyle = '#b0307a'; ctx.beginPath(); ctx.arc(0, 0, y.r, 0, TAU); ctx.fill();
    ctx.fillStyle = GUNS.yoyo.color; ctx.beginPath(); ctx.arc(0, 0, y.r - 2, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, y.r * 0.55, 0, 3.6); ctx.stroke();
    ctx.restore();
    if (combo('pulltoy')) drawDuck({ x: y.x, y: y.y + y.r + 10, spin: y.spin * 0.2, small: true });
    // the coins that it carries turn around it
    y.coins.forEach((c, i) => {
      const a = y.spin * 0.2 + (i / y.coins.length) * TAU;
      ctx.fillStyle = '#a8730a'; ctx.beginPath(); ctx.arc(y.x + Math.cos(a) * (y.r + 6), y.y + Math.sin(a) * (y.r + 6), 4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(y.x + Math.cos(a) * (y.r + 6), y.y + Math.sin(a) * (y.r + 6), 3, 0, TAU); ctx.fill();
    });
  }
  function drawGoose(s) {
    const d = Math.sign(s.vx) || 1, flap = Math.sin(s.t * 14) * 5;
    ctx.save(); ctx.translate(s.x, s.y); ctx.scale(d * 0.8, 0.8);
    ctx.fillStyle = '#fff6c0'; ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(-14, -6 - flap); ctx.lineTo(2, -1); ctx.fill();
    ctx.fillStyle = '#ffe94a'; ctx.beginPath(); ctx.ellipse(0, 2, 10, 6, 0, 0, TAU); ctx.arc(8, -4, 5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff9a3d'; ctx.beginPath(); ctx.moveTo(12, -5); ctx.lineTo(18, -3); ctx.lineTo(12, -1); ctx.fill();
    ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(9.5, -5.5, 1.2, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function drawCloud(x, y) {
    const lit = G.time - G.lastBounceT < 0.5;
    ctx.fillStyle = lit ? '#e8ecff' : '#6b7399';
    ctx.beginPath(); ctx.arc(x - 26, y + 4, 14, 0, TAU); ctx.arc(x - 8, y - 6, 18, 0, TAU); ctx.arc(x + 14, y - 3, 16, 0, TAU); ctx.arc(x + 30, y + 5, 12, 0, TAU); ctx.fill();
    ctx.fillRect(x - 30, y + 4, 62, 13);
    ctx.fillStyle = '#1b1f33'; ctx.beginPath(); ctx.arc(x - 8, y + 2, 2, 0, TAU); ctx.arc(x + 10, y + 2, 2, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#1b1f33'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 13, y - 4); ctx.lineTo(x - 4, y - 1); ctx.moveTo(x + 15, y - 4); ctx.lineTo(x + 6, y - 1); ctx.stroke();
  }
  function drawRocket(s) {
    const k = s.big ? 2.4 : 1;
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(Math.atan2(s.vy, s.vx) + Math.PI / 2); ctx.scale(k, k);
    ctx.fillStyle = '#c9d0ff'; ctx.beginPath(); ctx.moveTo(-3.5, 2); ctx.lineTo(-7, 8); ctx.lineTo(-3.5, 6); ctx.moveTo(3.5, 2); ctx.lineTo(7, 8); ctx.lineTo(3.5, 6); ctx.fill();
    ctx.fillStyle = '#ffb14a'; rr(-3.5, -8, 7, 14, 3); ctx.fill();
    ctx.fillStyle = '#ff5c5c'; ctx.beginPath(); ctx.moveTo(-3.5, -6); ctx.lineTo(0, -13); ctx.lineTo(3.5, -6); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, -2, 1.6, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff5a2a'; ctx.beginPath(); ctx.moveTo(-3, 6); ctx.lineTo(0, 12 + Math.random() * 6); ctx.lineTo(3, 6); ctx.fill();
    ctx.fillStyle = '#ffe94a'; ctx.beginPath(); ctx.moveTo(-1.5, 6); ctx.lineTo(0, 9 + Math.random() * 3); ctx.lineTo(1.5, 6); ctx.fill();
    ctx.restore();
  }
  function drawShots() {
    // Hardened Rounds make the shots bigger
    const K = 1 + 0.18 * lv('rounds');
    for (const s of G.shots) {
      if (s.k === 'saw') { drawSaw(s); continue; }
      if (s.k === 'pea') { drawPea(s); continue; }
      if (s.k === 'duck') { drawDuck(s); continue; }
      if (s.k === 'yoyo') { drawYoyo(s); continue; }
      if (s.k === 'rocket') { drawRocket(s); continue; }
      if (s.k === 'goose') { drawGoose(s); continue; }
      if (s.k === 'casing') {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.spin);
        ctx.fillStyle = '#8b93b8'; rr(-3.5, -7, 7, 14, 2); ctx.fill(); ctx.fillStyle = '#ffb14a'; ctx.fillRect(-3.5, -2, 7, 3);
        ctx.restore(); continue;
      }
      if (s.feather) { ctx.fillStyle = '#fff6c0'; ctx.beginPath(); ctx.ellipse(s.x, s.y, 2, 5, Math.sin(tAcc * 6 + s.x) * 0.8, 0, TAU); ctx.fill(); continue; }
      if (s.k === 'laser') {
        ctx.save(); ctx.translate(s.x, s.y); if (s.vx) ctx.rotate(Math.atan2(s.vy, s.vx) + Math.PI / 2);
        ctx.fillStyle = 'rgba(255,124,240,0.35)'; ctx.fillRect(-2 * K, 8, 4 * K, 26);
        ctx.fillStyle = '#ff7cf0'; ctx.fillRect(-2 * K, -14, 4 * K, 22); ctx.fillStyle = '#ffffff'; ctx.fillRect(-0.75 * K, -12, 1.5 * K, 18);
        ctx.restore();
      } else if (s.k === 'ray') {
        const v = Math.hypot(s.vx, s.vy) || 1;
        ctx.strokeStyle = rainbow(tAcc * 2 + s.hue); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - (s.vx / v) * 22, s.y - (s.vy / v) * 22); ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - (s.vx / v) * 14, s.y - (s.vy / v) * 14); ctx.stroke();
      } else if (s.k === 'spark') { ctx.fillStyle = rainbow(s.hue + tAcc); ctx.beginPath(); ctx.arc(s.x, s.y, 3, 0, TAU); ctx.fill(); }
      else if (s.k === 'scatter') { ctx.fillStyle = '#b9ff6b'; ctx.beginPath(); ctx.arc(s.x, s.y, 2.5 * K, 0, TAU); ctx.fill(); }
      else if (s.k === 'back') { ctx.fillStyle = '#9cff57'; ctx.beginPath(); ctx.arc(s.x, s.y, 6, 0, TAU); ctx.fill(); }
      else if (s.kid) { ctx.fillStyle = '#7cf2ff'; ctx.beginPath(); ctx.arc(s.x, s.y, 2.5 * K, 0, TAU); ctx.fill(); }
      else if (s.fat) {
        ctx.fillStyle = '#2f8cff'; ctx.beginPath(); ctx.arc(s.x, s.y, 5.5 * K, 0, TAU); ctx.fill();
        ctx.fillStyle = '#7cf2ff'; ctx.beginPath(); ctx.arc(s.x, s.y, 4 * K, 0, TAU); ctx.fill();
      } else {
        const c = s.k === 'orbit' ? '#9ab8ff' : '#7cf2ff';
        ctx.globalAlpha = 0.35; ctx.fillStyle = c; ctx.fillRect(s.x - 1.5 * K, s.y + 3, 3 * K, 14); ctx.globalAlpha = 1;
        ctx.fillRect(s.x - 1.5 * K, s.y - 7, 3 * K, 10);
      }
    }
    // Spider Web: the strings between the web yo-yos
    const web = G.shots.filter((s) => s.k === 'yoyo' && s.web && s.y < PADDLE_Y - 40).sort((p, q) => p.x - q.x);
    if (web.length > 1) {
      ctx.strokeStyle = GUNS.yoyo.color; ctx.lineWidth = 2; ctx.globalAlpha = 0.55 + 0.3 * Math.sin(tAcc * 20);
      ctx.beginPath(); web.forEach((s, i) => (i ? ctx.lineTo(s.x, s.y - s.r - 3) : ctx.moveTo(s.x, s.y - s.r - 3))); ctx.stroke(); ctx.globalAlpha = 1;
    }
    // Thunderhead: the storm cloud of the Arc Coil
    if (thunderhead()) drawCloud(cloudX(), HUD_H + 24);
    if (G.cone && G.cone.t > 0) {
      const c = G.cone, top = HUD_H, dy = PADDLE_Y - top, hw = CONE_W + dy * CONE_K;
      ctx.globalAlpha = (c.t / 0.35) * 0.35; ctx.fillStyle = '#ffd6a0';
      ctx.beginPath(); ctx.moveTo(c.x - CONE_W, PADDLE_Y); ctx.lineTo(c.x - hw, top); ctx.lineTo(c.x + hw, top); ctx.lineTo(c.x + CONE_W, PADDLE_Y); ctx.fill();
      ctx.globalAlpha = 1;
    }
    for (const b of G.bolts) {
      ctx.strokeStyle = b.c || '#cfe0ff'; ctx.lineWidth = b.straight ? 5 : 2.5; ctx.globalAlpha = clamp(b.t / (b.T || 0.18), 0, 1); ctx.beginPath();
      for (let i = 0; i < b.pts.length - 1; i++) {
        const [x1, y1] = b.pts[i], [x2, y2] = b.pts[i + 1];
        ctx.moveTo(x1, y1);
        for (let j = 1; j < 5 && !b.straight; j++) { const f = j / 5; ctx.lineTo(x1 + (x2 - x1) * f + rand(-6, 6), y1 + (y2 - y1) * f + rand(-6, 6)); }
        ctx.lineTo(x2, y2);
      }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    for (const b of G.beams) {
      const k = b.t / 0.3;
      ctx.globalAlpha = k; ctx.fillStyle = '#ffe94a'; ctx.fillRect(0, b.y - 7 * k, W, 14 * k);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, b.y - 2 * k, W, 4 * k); ctx.globalAlpha = 1;
    }
  }
  // Everything that glows is drawn in one additive pass.
  function drawGlowPass(t) {
    ctx.globalCompositeOperation = 'lighter';
    for (const b of G.balls) {
      const c = ballGlowColor(b, t), n = b.trail.length;
      for (let i = 0; i < n; i += 2) glow(b.trail[i], b.trail[i + 1], b.r * (0.8 + (i / n) * 1.4), c, (i / n) * 0.3);
      glow(b.x, b.y, b.r * 3.2 * (b.potato ? 1 + 0.3 * b.potato.n : 1), c, 0.55);
    }
    const plain = Math.ceil(coinVal());
    for (const c of G.coins) if (c.val > plain) glow(c.x, c.y, 16, '#ffd84a', 0.5);
    for (const p of G.pus) glow(p.x, p.y, 26, PU[p.k].c, 0.35 + 0.15 * Math.sin(t * 8 + p.x));
    for (const s of G.shots) glow(s.x, s.y, s.r ? s.r * 1.6 : s.big ? 34 : s.k === 'rocket' ? 16 : s.k === 'back' ? 14 : 9, GUNS[s.k] ? GUNS[s.k].color : s.k === 'back' ? '#9cff57' : s.k === 'ray' || s.k === 'spark' ? rainbow(t + s.hue) : '#9ab8ff', 0.6);
    for (const e of G.eshots) glow(e.x, e.y, 16, '#9cff57', 0.5);
    for (const p of G.parts) if (p.k === 'spark') glow(p.x, p.y, p.s * 2.6, p.c, Math.min(1, (p.t / p.T) * 1.6) * FX.sparkGlow);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  function drawParts() {
    for (const p of G.parts) {
      if (p.ring) {
        ctx.strokeStyle = p.c; ctx.globalAlpha = p.t / p.T; ctx.lineWidth = p.lw || 3;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.ring * (1 - (p.t / p.T) * 0.6), 0, TAU); ctx.stroke();
      } else if (p.k === 'shard') {
        ctx.globalAlpha = Math.min(1, p.t * 3); ctx.fillStyle = p.c;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.s / 2, -p.s / 3, p.s, p.s / 1.5); ctx.restore();
      } else if (p.k === 'z') {
        ctx.globalAlpha = Math.min(1, (p.t / p.T) * 2); ctx.fillStyle = p.c; ctx.font = `bold ${Math.round(p.s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('z', p.x, p.y);
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawTexts() {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const tx of G.texts) {
      const age = (tx.T || tx.t) - tx.t, pop = age < 0.14 ? 0.6 + 0.4 * easeOutBack(age / 0.14) : 1;
      ctx.globalAlpha = Math.min(1, tx.t * 3);
      ctx.font = `bold ${Math.round((tx.big ? 27 : tx.sz || 13) * pop)}px system-ui, sans-serif`;
      ctx.lineWidth = tx.big ? 5 : 3; ctx.strokeStyle = 'rgba(5,6,18,0.75)'; ctx.strokeText(tx.s, tx.x, tx.y);
      ctx.fillStyle = tx.c; ctx.fillText(tx.s, tx.x, tx.y);
    }
    ctx.globalAlpha = 1;
  }
  // Big faint streak counter behind the action.
  function drawCombo(t) {
    if (G.combo < 3 || G.level < FROM.streak) return;
    const pop = G.comboPop, y = 455, next = Math.ceil((G.combo + 1) / STREAK_STEP) * STREAK_STEP;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.1 + pop * 0.18; ctx.fillStyle = feverOn() ? rainbow(t) : '#ffffff';
    ctx.font = `900 ${Math.round(120 * (1 + pop * 0.12))}px system-ui, sans-serif`; ctx.fillText(G.combo, W / 2, y);
    ctx.globalAlpha = 0.32; ctx.font = 'bold 13px system-ui, sans-serif'; ctx.fillStyle = '#ffe680';
    ctx.fillText(`STREAK · +${streakCoins(next)} coins at ${next}`, W / 2, y + 72);
    ctx.globalAlpha = 1;
  }
  function drawNet(t) {
    if (G.net <= 0) return;
    ctx.strokeStyle = '#6ee7ff'; ctx.globalAlpha = 0.5 + 0.2 * Math.sin(t * 4); ctx.lineWidth = 2;
    ctx.beginPath(); for (let x = 0; x <= W; x += 12) ctx.lineTo(x, NET_Y + Math.sin(x * 0.2 + t * 3) * 2); ctx.stroke();
    ctx.globalAlpha = 0.8; ctx.fillStyle = '#6ee7ff'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    if (!G.safari) ctx.fillText('NET ×' + G.net, W - 8, NET_Y - 10);
    ctx.globalAlpha = 1;
  }

  const FX_HUD = [['wide', 'W'], ['slow', 'S'], ['fire', 'F'], ['glue', 'G'], ['mega', 'B'], ['storm', '⚡'], ['x2', '×2'], ['freeze', '❄'], ['gold', '★'], ['over', 'A'], ['pip', 'P'], ['jar', '📌'], ['film', '🎞'], ['coffee', '☕'], ['quake', '≋'], ['stampede', '🪙'], ['suds', '🧼'], ['barn', '🪙'], ['moon', '🌙']];
  const fxColor = (k) => (PU[k] || PU.ammo).c;
  function drawHUD(t) {
    const g = ctx.createLinearGradient(0, 0, 0, HUD_H);
    g.addColorStop(0, 'rgba(8,10,26,0.94)'); g.addColorStop(1, 'rgba(8,10,26,0.74)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, HUD_H);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    // level dial: the ring drains toward the par time
    const lx = 28, ly = 32, left = clockOn() ? 1 : clamp(1 - G.clock / G.par, 0, 1);
    ctx.fillStyle = '#9aa3d6'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.fillText('LEVEL', lx, 8);
    ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.arc(lx, ly, 15, 0, TAU); ctx.stroke();
    ctx.strokeStyle = G.crumbling ? (Math.sin(t * 10) > 0 ? '#ffa94d' : '#ff6b3d') : left < 0.25 ? '#ffa94d' : '#5ef0ff';
    ctx.beginPath(); ctx.arc(lx, ly, 15, -Math.PI / 2, -Math.PI / 2 + TAU * (G.crumbling ? 1 : left)); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = `bold ${G.level > 99 ? 11 : 15}px system-ui, sans-serif`; ctx.fillText(G.level, lx, ly + 1);
    // coins and lives
    ctx.textAlign = 'left';
    if (G.loose) { ctx.strokeStyle = 'rgba(255,216,74,0.45)'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]); rr(60, 6, 92, 26, 8); ctx.stroke(); ctx.setLineDash([]); }
    else {
      drawCoin({ x: 70, y: 19, spin: 0, val: 0 });
      ctx.fillStyle = '#ffd84a'; ctx.font = `bold ${Math.round(20 * (1 + hud.coinPop * 0.25))}px system-ui, sans-serif`; ctx.fillText(Math.round(hud.coins), 82, 20);
    }
    if (pact('coinop')) { ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = '#ffd23f'; ctx.fillText(`🕹️ ball ${ballFee()}`, 62, 41); }
    else { ctx.font = '15px system-ui, sans-serif'; ctx.fillStyle = '#ff5c8a'; ctx.fillText(run.lives > 6 ? '♥×' + run.lives : '♥'.repeat(Math.max(0, run.lives)), 62, 41); }
    if (run.heat) { ctx.font = 'bold 11px system-ui, sans-serif'; ctx.fillStyle = run.heat > 0 ? '#ff9a3d' : '#a8e6ff'; ctx.fillText((run.heat > 0 ? '🌶' : '🧊') + run.heat, 158, 41); }
    // guns: the bar is the clip, or the reload progress in grey
    let ax = 176;
    ctx.font = '13px system-ui, sans-serif';
    for (const gk in GUNS) {
      if (!lv('gun_' + gk)) continue;
      const loading = G.reload[gk] > 0;
      ctx.globalAlpha = loading ? 0.4 : 1; ctx.fillStyle = '#ffffff'; ctx.fillText(GUNS[gk].icon, ax + 2, 15); ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(ax, 25, 24, 3);
      ctx.fillStyle = loading ? '#8b93b8' : GUNS[gk].color;
      ctx.fillRect(ax, 25, 24 * clamp(loading ? 1 - G.reload[gk] / reloadTime(gk) : G.clip[gk] / clipSize(gk), 0, 1), 3);
      ax += 33;
    }
    // active capsules: a dial per effect
    let tx = 204;
    ctx.textAlign = 'center'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.lineWidth = 2.5;
    for (const [k, l] of FX_HUD) {
      if (G.fx[k] <= 0) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.beginPath(); ctx.arc(tx, 40, 9, 0, TAU); ctx.fill();
      ctx.strokeStyle = fxColor(k); ctx.beginPath(); ctx.arc(tx, 40, 9, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(G.fx[k] / (G.fxMax[k] || 1), 0, 1)); ctx.stroke();
      ctx.fillStyle = fxColor(k); ctx.fillText(l, tx, 40.5);
      tx += 23;
    }
    ctx.textAlign = 'left'; ctx.font = 'bold 12px system-ui, sans-serif';
    if (G.shield > 0) { ctx.fillStyle = '#6ee7ff'; ctx.fillText('🛡×' + G.shield, tx - 6, 41); }
    drawClock(t);
    // fever gauge
    if (G.level < feverFrom()) return;
    const fy = HUD_H - 11;
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(0, fy, W, 5);
    if (feverOn()) {
      const fw = W * (G.feverT / G.feverMax), fg = ctx.createLinearGradient(0, 0, W, 0);
      RAINBOW.forEach((c, i) => fg.addColorStop(i / (RAINBOW.length - 1), c));
      ctx.fillStyle = fg; ctx.fillRect(0, fy, fw, 5);
    } else if (run.fever > 0) {
      const fw = W * run.fever;
      ctx.fillStyle = '#ff9a3d'; ctx.fillRect(0, fy, fw, 5);
      ctx.fillStyle = '#fff3c0'; ctx.fillRect(Math.max(0, fw - 4), fy, 4, 5);
    }
    // the slow parcel: it crawls along the HUD from level PARCEL_FROM and arrives at level PARCEL_AT as a small snail
    if (run.level >= PARCEL_FROM && !run.daily) {
      const k = clamp((run.level - PARCEL_FROM) / (PARCEL_AT - PARCEL_FROM), 0, 1);
      ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(k < 1 ? '📦' : '🐌', 70 + 340 * k, HUD_H - 5 + (k < 1 ? 0 : Math.abs(Math.sin(t * 2)) * -1.5));
    }
  }

  // The clock: a bar that runs down along the bottom of the HUD, and the seconds beside the pause button.
  function drawClock(t) {
    if (!clockOn()) return;
    const y = HUD_H - 6, left = timeLeft(), k = left / G.par, hurry = left <= 10 && G.started;
    const col = G.timeUp ? '#ff2a4d' : k > 0.4 ? '#5ef0ff' : k > 0.2 ? '#ffd23f' : '#ff6b3d';
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(0, y, W, 6);
    ctx.globalAlpha = G.timeUp || hurry ? 0.6 + 0.4 * Math.sin(t * 14) : 1;
    ctx.fillStyle = col; ctx.fillRect(0, y, G.timeUp ? W : W * k, 6);
    ctx.globalAlpha = 1;
    if (!G.timeUp && k > 0) { ctx.fillStyle = '#ffffff'; ctx.fillRect(W * k - 3, y - 1, 3, 8); }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = col;
    ctx.font = `bold ${hurry && !G.timeUp ? 16 : 13}px system-ui, sans-serif`;
    ctx.fillText(G.timeUp ? 'NO BONUS' : '⏱ ' + Math.ceil(left), 424, 42);
    ctx.textAlign = 'left';
  }

  function wrapText(text, x, y, maxW, lh) {
    let line = '';
    for (const w of text.split(' ')) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, y); y += lh; line = w; } else line = test;
    }
    if (line) ctx.fillText(line, x, y);
  }
  function drawBossBar() {
    const B = G.boss; if (!B || B.dead) return;
    const y = HUD_H + 3;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(10, y, W - 20, 11, 5); ctx.fill();
    ctx.fillStyle = B.hp < B.maxhp * 0.4 ? '#ff2a4d' : '#ffd23f'; rr(11, y + 1, Math.max(8, (W - 22) * Math.max(0, B.hp / B.maxhp)), 9, 4); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(BOSSES[B.kind].name, W / 2, y + 6);
    // what she remembers stays on the screen until the next memory
    if (B.memory) { ctx.fillStyle = '#ffe9c8'; ctx.font = 'italic bold 12px system-ui, sans-serif'; ctx.fillText('“' + B.memory + '”', W / 2, y + 23); }
  }
  function drawBanner(t) {
    if (mode !== 'play') return;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (G.toasts.length) {
      const tt = G.toasts[0], a = Math.min(1, tt.t * 3, (2.6 - tt.t) * 5);
      ctx.font = 'bold 13px system-ui, sans-serif';
      const tw = ctx.measureText(tt.s).width + 26, ty = HUD_H + 4 + 22 * a;
      ctx.globalAlpha = a; ctx.fillStyle = 'rgba(16,18,40,0.92)'; rr(W / 2 - tw / 2, ty - 13, tw, 26, 13); ctx.fill();
      ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 1.5; rr(W / 2 - tw / 2, ty - 13, tw, 26, 13); ctx.stroke();
      ctx.fillStyle = '#ffe680'; ctx.fillText(tt.s, W / 2, ty + 1); ctx.globalAlpha = 1;
    }
    if (G.heckle) {
      const a = Math.min(1, G.heckle.t * 2, (4 - G.heckle.t) * 4);
      ctx.globalAlpha = a; ctx.textAlign = 'left'; ctx.font = 'bold 13px system-ui, sans-serif';
      const full = ctx.measureText(G.heckle.s).width, two = full > W - 76, tw = (two ? W - 76 : full) + 20;
      ctx.fillStyle = '#f4f6ff'; rr(46, H - 62 - (two ? 16 : 0), tw, 28 + (two ? 16 : 0), 12); ctx.fill();
      ctx.fillStyle = '#1b1f33';
      if (two) wrapText(G.heckle.s, 56, H - 63, W - 76, 16); else ctx.fillText(G.heckle.s, 56, H - 47);
      ctx.font = '26px system-ui, sans-serif'; ctx.fillText('🐌', 8, H - 46);
      ctx.globalAlpha = 1; ctx.textAlign = 'center';
    }
    if (special('bill')) {
      ctx.textAlign = 'right'; ctx.font = 'bold 13px system-ui, sans-serif'; ctx.fillStyle = Math.sin(t * 8) > 0 ? '#ff6b8b' : '#ffb0c0';
      ctx.fillText('🧾 BILL: ' + G.bill + ' 🪙', W - 8, HUD_H + 12); ctx.textAlign = 'center';
    }
    if (G.banner > 0) {
      const s = 0.7 + 0.3 * easeOutBack(clamp((3.2 - G.banner) / 0.35, 0, 1));
      ctx.save(); ctx.translate(W / 2, H * 0.55); ctx.scale(s, s); ctx.globalAlpha = Math.min(1, G.banner);
      if (G.def.boss) { ctx.fillStyle = Math.sin(t * 14) > 0 ? '#ff2a4d' : '#ffd23f'; ctx.font = 'bold 18px system-ui, sans-serif'; ctx.fillText('⚠ WARNING ⚠', 0, -44); }
      ctx.fillStyle = '#ffffff'; ctx.font = '900 42px system-ui, sans-serif'; ctx.fillText(G.safari ? G.def.title : 'LEVEL ' + G.level, 0, 0);
      ctx.fillStyle = '#ffd23f'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.fillText(G.def.name, 0, 34);
      if (G.def.tip) {
        const isNew = G.def.tip.startsWith('NEW');
        ctx.fillStyle = isNew ? '#7cf2ff' : '#c9d0ff'; ctx.font = (isNew ? 'bold 16px' : '15px') + ' system-ui, sans-serif'; wrapText(G.def.tip, 0, 62, 380, 21);
      }
      if (G.special) {
        ctx.fillStyle = '#ff7ad9'; ctx.font = 'bold 17px system-ui, sans-serif'; ctx.fillText("TODAY'S SPECIAL: " + G.special.name, 0, -66);
        ctx.fillStyle = '#ffd0f0'; ctx.font = '14px system-ui, sans-serif'; ctx.fillText(G.special.text, 0, -44);
      }
      drawDistrictBanner();
      ctx.restore(); ctx.globalAlpha = 1;
    }
    if (clockOn() && G.started && G.clearT < 0 && !G.timeUp && timeLeft() <= 5) {
      ctx.globalAlpha = 0.22; ctx.fillStyle = G.safari ? '#ffd23f' : '#ff6b3d'; ctx.font = '900 190px system-ui, sans-serif';
      ctx.fillText(Math.ceil(timeLeft()), W / 2, H * 0.5); ctx.globalAlpha = 1;
    }
    if (G.level === 1 && !G.started) {
      ctx.fillStyle = 'rgba(124,242,255,' + (0.6 + 0.3 * Math.sin(t * 4)) + ')'; ctx.font = 'bold 15px system-ui, sans-serif';
      const dx = Math.sin(t * 3) * 8;
      ctx.fillText('◀', paddle.x - paddle.w / 2 - 22 - dx, PADDLE_Y + 8); ctx.fillText('▶', paddle.x + paddle.w / 2 + 22 + dx, PADDLE_Y + 8);
    }
    if (G.balls.some((b) => b.stuck && b.serve)) {
      ctx.fillStyle = 'rgba(255,255,255,' + (0.55 + 0.35 * Math.sin(t * 5)) + ')'; ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillText('tap to launch', W / 2, PADDLE_Y + 50);
    } else if (pipOn() && !G.drove && G.clearT < 0) {
      ctx.fillStyle = 'rgba(143,180,255,' + (0.55 + 0.35 * Math.sin(t * 5)) + ')'; ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillText('let go: Pip steers', W / 2, PADDLE_Y + 50);
    }
  }
  const vignette = () => sprite('vignette', 120, 200, (c) => {
    const g = c.createRadialGradient(60, 100, 50, 60, 100, 125);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
    c.fillStyle = g; c.fillRect(0, 0, 120, 200);
  });

  function drawPortals(t) {
    G.portals.forEach((p, i) => {
      const c = i ? '#7cf2ff' : '#c08cff';
      ctx.globalCompositeOperation = 'lighter'; glow(p.x, p.y, 26, c, 0.5 + 0.2 * Math.sin(t * 6 + i)); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      ctx.strokeStyle = c; ctx.lineWidth = 2.5;
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(p.x, p.y, 5 + k * 4, t * (3 + k) * (i ? -1 : 1) + k, t * (3 + k) * (i ? -1 : 1) + k + 3.6); ctx.stroke(); }
    });
  }
  function drawWind(t) {
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const x = (((i * 97 + t * G.wind * 1.6) % (W + 80)) + W + 80) % (W + 80) - 40, y = HUD_H + 40 + i * 38;
      ctx.moveTo(x, y); ctx.lineTo(x + G.wind * 0.3, y);
    }
    ctx.stroke();
  }
  // Night Market: the field is dark. The balls, the loot and the special bricks are the only lights.
  const NIGHT_LIGHTS = new Set(['gold', 'bomb', 'tnt', 'volt', 'prism', 'mystery', 'pinata', 'chest', 'dice', 'runner']);
  let nightC = null;
  function drawNight() {
    const top = HUD_H, hgt = PADDLE_Y - 130 - top, k = 0.5;
    if (!nightC) { nightC = document.createElement('canvas'); nightC.width = W * k; nightC.height = Math.ceil(hgt * k); }
    const c = nightC.getContext('2d');
    c.setTransform(k, 0, 0, k, 0, -top * k);
    c.globalCompositeOperation = 'source-over'; c.clearRect(0, top, W, hgt);
    c.fillStyle = 'rgba(3,4,14,0.95)'; c.fillRect(0, top, W, hgt);
    c.globalCompositeOperation = 'destination-out';
    const hole = (x, y, r) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    };
    for (const b of G.balls) hole(b.x, b.y, 95);
    for (const o of G.coins) hole(o.x, o.y, 28);
    for (const o of G.pus) hole(o.x, o.y, 44);
    for (const o of G.shots) hole(o.x, o.y, 26);
    for (const f of G.foes) if (passive(f)) hole(f.x, f.y, f.r * 2.4);
    for (const b of G.bricks) if (b.alive && NIGHT_LIGHTS.has(b.type)) hole(b.x + b.w / 2, b.y + b.h / 2, 36);
    const fade = c.createLinearGradient(0, top + hgt - 70, 0, top + hgt);
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = fade; c.fillRect(0, top + hgt - 70, W, 70);
    ctx.drawImage(nightC, 0, top, W, hgt);
  }

  let tAcc = 0;
  function draw(t) {
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, offX * dpr, offY * dpr);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    drawBg(t);
    if (!G) { ctx.drawImage(vignette(), -padX, -padY, W + 2 * padX, H + 2 * padY); return; }
    const playing = mode === 'play';
    ctx.save();
    // what is to the left and to the right of the field does not show; what falls below it does
    if (padX > 0) { ctx.beginPath(); ctx.rect(0, -padY, W, H + 2 * padY); ctx.clip(); }
    if (G.shake > 0 && playing) ctx.translate(rand(-G.shake, G.shake) * 0.45, rand(-G.shake, G.shake) * 0.45);
    if (G.cam && G.cam.t > 0 && playing) {
      const z = 1 + 0.3 * Math.sin((G.cam.t / G.cam.T) * Math.PI);
      ctx.translate(G.cam.x, G.cam.y); ctx.scale(z, z); ctx.translate(-G.cam.x, -G.cam.y);
    }
    drawCombo(t);
    if (G.wind) drawWind(t);
    drawPeeks();
    drawBricks(t);
    drawEvents(t);
    drawDistrict(t);
    drawOdd();
    if (G.portals.length) drawPortals(t);
    drawBirds(t);
    drawQuill(t);
    drawMole(t);
    drawRaccoon(t);
    drawFrogs(t);
    drawWalkers();
    drawNet(t);
    drawAim();
    drawWish();
    for (const p of G.pus) drawPU(p, t);
    for (const c of G.coins) drawCoin(c);
    drawShots();
    drawFoes(t);
    drawLoose(t);
    if (G.api) ROUNDS[G.safari].draw(G.api, ctx, t);
    if (special('night') && G.clearT < 0) drawNight();
    drawPins(t);
    drawDrones(t);
    drawOverclocked(t);
    if (!(G.api && ROUNDS[G.safari].hidePaddle)) drawPaddle(t);
    drawBoy(t);
    drawGraves();
    drawGlowPass(t);
    for (const b of G.balls) { drawBall(b); drawSlips(b); }
    drawParts();
    drawTexts();
    ctx.restore();
    drawHUD(t);
    drawPact();
    drawBossBar();
    drawLull();
    drawBanner(t);
    drawFilm(t);
    if (playing && feverOn()) {
      ctx.globalCompositeOperation = 'lighter';
      const a = Math.min(1, G.feverT) * (0.18 + 0.04 * Math.sin(t * 4));
      glow(0, H / 2, 46, rainbow(t), a, H / 2); glow(W, H / 2, 46, rainbow(t, 4), a, H / 2);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
    // a wide window: the margins at the sides are darker, so that the walls of the field show
    if (padX > 0) {
      ctx.fillStyle = 'rgba(5,6,13,0.6)'; ctx.fillRect(-padX, -padY, padX, H + 2 * padY); ctx.fillRect(W, -padY, padX, H + 2 * padY);
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(-1, 0, 1, H); ctx.fillRect(W, 0, 1, H);
    }
    if (G.flash > 0) { ctx.globalAlpha = Math.min(1, G.flash); ctx.fillStyle = G.flashC; fillView(); ctx.globalAlpha = 1; }
    ctx.drawImage(vignette(), -padX, -padY, W + 2 * padX, H + 2 * padY);
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
    tAcc += dt;
    update(dt);
    if (mode === 'tally' && G) celebrate(dt);
    if (run) { hud.coins += (run.coins - hud.coins) * Math.min(1, dt * 12); hud.coinPop = Math.max(0, hud.coinPop - dt * 5); }
    draw(tAcc);
    requestAnimationFrame(frame);
  }

  // debug hook for automated testing (harmless in normal play)
  window.__bb = {
    get mode() { return mode; }, get run() { return run; }, get G() { return G; },
    clear() { if (G) { for (const b of G.bricks) if (b.type !== 'stone') b.alive = false; if (G.boss) G.boss.dead = true; } },
    give(n) { if (run) { run.coins += n; } },
    step(dt) { update(dt); }, draw() { draw(tAcc); },
    paddle, launch() { launch(); },
    buyId(id) { return buy(ITEM_BY_ID[id]); },
    next() { lastSummary = null; startLevel(); },
    skip() { if (mode === 'tally' || mode === 'victory') afterTally(); if (mode === 'relic') takeRelic(relicChoices()[0].id); },
    relic(id) { run.relics[id] = true; }, fever() { startFever(); }, capsule(k) { collectPU({ k, x: paddle.x, y: PADDLE_Y }); },
    blimp(kind) { return spawnBlimp(kind); }, panic() { startPanic(); }, safari(kind) { startSafari(kind); },
    critter(kind) { ({ frog: addFrog, walker: addWalker, peek: addPeek, cameo: startCameo })[kind](); },
    quill() { if (G) startQuill(); },
    mole() { if (G) startMole(); },
    raccoon() { if (G) startRaccoon(); },
    district(id) { return debugDistrict(id); },
    foe(type, x, y) { return spawnFoe(type, x, y); }, superShot(g, l = SUPER_LV) { superShot(g, l); }, boss(kind, alt = 0) { G.boss = makeBoss(kind); G.boss.alt = alt; return G.boss; },
    FROM, toughness(n) { return hpMult(n) * heatMult(); },
    shop() { return ITEMS.filter(unlocked).map((it) => ({ id: it.id, state: itemState(it), cost: itemCost(it), level: lv(it.id) })); },
    get summary() { return lastSummary; },
    price() { return priceIndex(); },
    seals(n) { run.seals += n; run.sealsEver += n; },
    special(id) { run.nextSpecial = id; },
    set(id) { for (const i of SETS.find((s) => s.id === id).items) run.up[i] = maxOf(ITEM_BY_ID[i]); },
    pin() { addPin(); }, pipDrive(sec = PIP_S) { setFx('pip', sec); }, event(id) { EVENTS.find((e) => e.id === id).start(); }, owe(n) { run.quill.debt = n; },
    loose() { if (G) knockHud(); }, slide(b) { landslide(b); },
    starRun(keep) { beginStarRun(keep); }, daily() { beginDaily(); }, victory() { showVictory(); }, ending() { showEnding(); }, get meta() { return meta; },
    hit(b, dmg, ball = true) { return hitBrick(b, dmg, ball); }, hurtBoss(dmg, raw) { damageBoss(dmg, raw); }, ballBoss(dmg) { ballHitBoss(G.balls[0], dmg); },
    levelCount: LEVELS.length, gen(n) { return genLevel(n); }, def(n) { return levelDef(n); }, roll() { rollDeals(); },
    open() { openShop(); }, lose() { loseLife(); }, drop(x, y) { dropCapsule(x, y); }, nemesis(n) { if (n !== undefined) meta.nemesis = n; return meta.nemesis; }, over() { gameOver(); }, pact(id, keep) { beginRun(id, keep); }, relics() { showRelics(); }, kits() { showKits(); }, pacts: PACTS.map((p) => p.id), get deal() { return pactDeal; }, tap(x, y) { canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: offX + x * scale, clientY: offY + y * scale })); },
  };

  showMenu();
  requestAnimationFrame(frame);
})();
