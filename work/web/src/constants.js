// 《神墓》 Web/HTML5 Port — Constants & Tables
(function (global) {
  'use strict';

  const TILE_SIZE = 16;
  const SCREEN_W = 240;
  const SCREEN_H = 320;

  // 8-direction vectors matching eg.mod: 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW
  const DIR_DX = [0, 1, 1, 1, 0, -1, -1, -1];
  const DIR_DY = [-1, -1, 0, 1, 1, 1, 0, -1];
  const DIR_NAMES = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];

  // Entity stat indices (from eg.mod GetStat/SetStat/AddStat & sample save)
  const STAT = {
    HP: 0,
    MAX_HP: 2,
    HUNGER: 4,
    STRENGTH: 5, // 力量 (eg.mod offset 0x14 -> ATK / 3, 大力丸/神力符)
    STAMINA: 6,  // 体力 (eg.mod offset 0x18 -> MAX_HP & DEF / 5, 聚元丹)
    ATK: 7,
    DEF: 8,
    WEAPON_ATK: 9,
    ARMOR_DEF: 10,
    EQUIP_PACKED: 11, // (weaponId << 16) | armorId
    EXP: 15,
    LEVEL: 16,
    STAT_POINTS: 18,
    GOLD: 19,
    RANGE_MASK: 20,   // 0=1-tile, 8=3-dir, 16=2-tile, 24=2-tile+3-dir
    AI_MODE: 21,      // (interval << 16) | mode: 0=idle, 1=wander, 2=default, 3=approach, 4=flee
    DISGUISE_SPR: 21, // alias kept for compatibility
    LAST_HP_DELTA: 25,
  };

  // Scene / GameState IDs matching op_de (eg.mod:0x0de48)
  const SCENE = {
    TITLE: 0,
    MAIN_MENU: 1,
    GAME_MENU: 2,
    TOWN: 3,
    MAZE: 4,
    CUTSCENE: 5,
    STATUS: 6,
    SKILL: 7,
    SYSTEM: 8,
    BAG: 10,
    SHOP_BUY: 11,
    SHOP_SELL: 12,
    STORE: 13,
    TAKE: 14,
    TREASURE: 15,
    MINIMAP: 16,
  };

  // Maze generation constants from eg.mod:0x1a29c..0x1a2d4
  const DUNGEON_MAX_FLOORS = [1, 3, 5, 1, 6, 7, 0];
  const DUNGEON_TILESETS = [4, 0, 2, 46, 3, 45, 4];
  const DUNGEON_BASE_DIFF = [10, 15, 12, 13, 13, 14, 0];
  const DUNGEON_NAMES = [
    '吴家古墓',
    '雪山',
    '天泪之城一层',
    '天泪之城二层',
    '天泪之城三层',
    '天泪之城(逆时)',
    '隐藏墓地',
  ];

  // Treasure room 7 colored floor tile indices (eg.mod:0x1a6fa)
  const TREASURE_TILES = [1, 2, 3, 4, 8, 12, 16];

  // Boss NPC IDs
  const BOSS_NPC_IDS = new Set([12, 15, 18, 21]);

  // Item 17 (鬼画符) fixed disguise DBSI pool (eg.mod:0x1a2f0)
  const DISGUISE_DBSI_POOL = [16, 10, 8, 14, 13, 7, 23];

  // Buff slot names
  const BUFF = {
    SLEEP: 0,
    POISON: 1,
    STUN: 2,
    BURN: 3,
    PUPPET: 4,    // 傀儡娃娃
    STA_UP: 5,    // 聚元丹
    STA_BONUS: 6,
    STR_UP: 7,    // 大力丸/神力符
    TAIJI: 8,     // 太极符
    LURE: 9,      // 招魂符
    DISGUISE: 10, // 鬼画符
  };

  // Maze tile IDs (1-based indexing into 4x6 tileset)
  const MTILE = {
    WALL_SOLID: 18,
    FLOOR_ALT: 19,
    FLOOR: 20,
    CHEST: 21,
    STAIRS_WHITE: 22,
    EXIT: 23,
  };

  global.ShenmuConst = {
    TILE_SIZE,
    SCREEN_W,
    SCREEN_H,
    DIR_DX,
    DIR_DY,
    DIR_NAMES,
    STAT,
    SCENE,
    DUNGEON_MAX_FLOORS,
    DUNGEON_TILESETS,
    DUNGEON_BASE_DIFF,
    DUNGEON_NAMES,
    TREASURE_TILES,
    BOSS_NPC_IDS,
    DISGUISE_DBSI_POOL,
    BUFF,
    MTILE,
  };
})(window);
