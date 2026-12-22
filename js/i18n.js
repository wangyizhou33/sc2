/* i18n.js — English / Chinese strings for every control, readout and label.
 *
 * Static elements carry data-i18n="key" (text), data-i18n-html="key" (markup)
 * or data-i18n-title="key". Narrative blocks are written twice in index.html
 * as lang="en" / lang="zh" siblings; CSS hides the inactive one.
 */
(function () {
  'use strict';

  const S = {
    en: {
      'doc.title': 'How StarCraft II Finds Its Way: an interactive reconstruction',
      'lang.switch': '中文',
      now: 'Now:', follow: 'Follow the storyline',
      'sl.label': 'Storyline', 'sl.followTip': 'On: the sandbox switches to each chapter\'s scene as you scroll. Off: explore freely.',
      'sl.chapter': 'Chapter {n}', 'sl.of': 'Chapter {n} of {total}', 'sl.jump': 'Jump to chapter {n}: {title}',
      'sl.badge': 'Storyline · Chapter {n}: {title}', 'sl.free': 'Free exploration', 'sl.reset': '↺ Reset scene', 'sl.back': '↩ Back to the storyline', pause: 'Pause', play: 'Play', speed: 'Simulation speed',
      'stat.mesh': 'Mesh', 'stat.path': 'Path', 'stat.sim': 'Sim',
      'panel.layers': 'Layers', 'panel.tool': 'Tool', 'panel.size': 'Unit type',
      'panel.step': 'Step through', 'panel.steer': 'Steering', 'panel.map': 'Map',
      'tool.command': 'Command', 'tool.building': 'Building', 'tool.blocker': 'Blocker',
      'tool.erase': 'Erase', 'tool.spawn': 'Spawn units', 'tool.probe': 'Path probe',
      'layer.terrain': 'Terrain', 'layer.cdt': 'CDT triangles', 'layer.clearance': 'Inflated clearance',
      'layer.search': 'A* search', 'layer.funnel': 'Funnel', 'layer.path': 'Paths',
      'layer.cache': 'Path cache',
      'cg.keep': 'reused old corridor: {k} of {n} triangles', 'cg.searched': 'repair search: {n} nodes', 'cg.piece': 'new piece: {n} triangles', 'cg.old': 'old path and old goal',
      'cg.this': 'This re-plan: {n} nodes expanded · {ms} ms', 'cg.full': 'Full A* from scratch: {n} nodes · {ms} ms', 'cg.len': 'Path length {a} (full search: {b})',
      'cg.mode.hit': 'Cache hit: new goal is on the old corridor, no search', 'cg.mode.repair': 'Cache repair: search back from the new goal to the old corridor',
      'cg.mode.fallback': 'Repair gave up (over {b} nodes): full A*', 'cg.mode.full': 'Full A* (nothing cached yet)',
      'toast.nocache': 'No suitable goal found here',
      'layer.units': 'Units', 'layer.steering': 'Steering',
      'hint.command': 'Drag to select, right-click to move. <kbd>S</kbd> stops, <kbd>Del</kbd> removes the selection.',
      'hint.building': 'Click to place, right-click a building or blocker to remove it.',
      'hint.blocker': 'Click corners (they snap to the grid). Close the shape by clicking the first corner, double-clicking or pressing <kbd>Enter</kbd>. Right-click undoes a corner; <kbd>Esc</kbd> cancels.',
      'hint.erase': 'Click a building or blocker to remove it.',
      'hint.spawn': 'Click to spawn units of the selected type; right-click a unit to remove it.',
      'hint.probe': 'Left-click sets the start, right-click sets the goal; drag either one. The probe plans for the selected unit type.',
      'hint.size': 'Used for spawning, the path probe and the clearance layer (r = <span id="clear-r"></span>). Sizes and speeds approximate the game\'s; icons are our own drawings.',
      'hint.map': 'Loading a map replaces your edits.',
      'hint.sizeTip': 'Used for spawning, the path probe and the clearance layer. Sizes and speeds approximate the game\'s; icons are our own drawings.',
      'hint.zoom': 'Zoom: <b>+</b>/<b>−</b> buttons, <kbd>{mod}</kbd>+scroll or pinch. Pan: drag the minimap, arrow keys, or <kbd>Alt</kbd>-drag.',
      zoomIn: 'Zoom in (+)', zoomOut: 'Zoom out (−)', minimap: 'Click or drag to move the view',
      'wheel.hint': 'Hold {mod} and scroll to zoom the map',
      formation: 'Keep formation (magic box)', selectAll: 'Select all', clearProbe: 'Clear probe',
      load: 'Load', clearUnits: 'Remove all units', resetView: 'Show whole map (0)', replay: 'Replay', radius: 'radius',
      'p.separation': 'Separation', 'p.avoidance': 'Avoidance', 'p.pushing': 'Push priority',
      'p.arrival': 'Group arrival', 'w.sep': 'separation weight', 'w.avoid': 'avoidance weight', 'w.horizon': 'horizon (s)',
      'pb.astar': 'A* search', 'pb.funnel': 'Funnel',
      'pb.showProbe': 'Showing: path probe', 'pb.showUnit': 'Showing: selected unit', 'pb.showNone': 'Showing: nothing yet',
      'map.melee': 'Four-player map', 'map.choke': 'Simple choke', 'map.open': 'Open field', 'map.maze': 'Maze', 'map.empty': 'Empty',
      'unit.zergling': 'Zergling', 'unit.marine': 'Marine', 'unit.zealot': 'Zealot', 'unit.ultralisk': 'Ultralisk', 'unit.thor': 'Thor',
      'faction.Zerg': 'Zerg', 'faction.Terran': 'Terran', 'faction.Protoss': 'Protoss',
      'unit.sub': '{faction} · r ≈ {r} · speed {speed}',
      'err.outside': 'Outside the map', 'err.selfcross': 'Shape crosses itself', 'err.overlap': 'Overlaps another obstacle',
      'toast.noroom': 'No room there', 'toast.need3': 'A blocker needs at least 3 corners', 'toast.cdtfail': 'Triangulation failed: {msg}',
      'stat.meshLine': '{v} vertices · {t} triangles ({w} walkable) · rebuilt in {ms} ms',
      'stat.pathLine': '{src}, r {r}: {n} nodes expanded · corridor {c} triangles · {wp} waypoints · length {len}{unreach} · {ms} ms',
      'src.probe': 'probe', 'src.unit': 'unit', 'stat.unreach': ' · goal unreachable, stopping short',
      'stat.nopath': 'no path yet: select a unit and right-click, or use the path probe',
      'stat.simLine': '{n} units · {sel} selected · {ms} ms per tick',
      'si.same': 'Start and goal are in the same triangle: no search needed.',
      'si.step0': 'Step 0: the open edges of the start triangle join the frontier ({n} nodes).',
      'si.step': 'Step {n}: expand the frontier node with the lowest f = g {g} + h {h} = {f}.',
      'si.goal': ' Its edge leads into the goal triangle, so the search is done.',
      'si.adds': ' Adds {n} new node(s) to the frontier',
      'si.rejects': ', rejects {n} exit(s) as too narrow',
      'si.end': '.',
      'si.unreach': ' Frontier empty: the goal is unreachable at this size, so the unit walks to the closest point instead.',
      'lbl.done': 'A* done: {n} expansions, {c} triangles in the corridor',
      'lbl.unreach': 'Unreachable at r {r}: stopping at the closest triangle',
      'lbl.start': 'Start: open edges of the start triangle join the frontier',
      'lbl.step': 'step {n}:  g {g} + h {h} = f {f}',
      'lg.tree': 'search tree (node → node)', 'lg.closed': 'expanded node (edge midpoint)',
      'lg.open': 'frontier: waiting, lowest f goes next', 'lg.x': 'exit too narrow for this unit',
      'lg.g': 'g: cost so far', 'lg.h': 'h: straight line to goal', 'lg.res': 'result: midpoint path + corridor',
    },
    zh: {
      'doc.title': '星际争霸 II 如何寻路：一份可交互的复原',
      'lang.switch': 'English',
      now: '当前：', follow: '跟随故事线',
      'sl.label': '故事线', 'sl.followTip': '开：滚动正文时，沙盒自动切换到每一章的场景。关：自由探索。',
      'sl.chapter': '第 {n} 章', 'sl.of': '第 {n} 章 · 共 {total} 章', 'sl.jump': '跳到第 {n} 章：{title}',
      'sl.badge': '故事线 · 第 {n} 章：{title}', 'sl.free': '自由探索', 'sl.reset': '↺ 重置本章场景', 'sl.back': '↩ 回到故事线', pause: '暂停', play: '继续', speed: '模拟速度',
      'stat.mesh': '网格', 'stat.path': '路径', 'stat.sim': '模拟',
      'panel.layers': '图层', 'panel.tool': '工具', 'panel.size': '单位类型',
      'panel.step': '逐步查看', 'panel.steer': '转向', 'panel.map': '地图',
      'tool.command': '指挥', 'tool.building': '建筑', 'tool.blocker': '地形障碍',
      'tool.erase': '擦除', 'tool.spawn': '生成单位', 'tool.probe': '路径探针',
      'layer.terrain': '地形', 'layer.cdt': 'CDT 三角形', 'layer.clearance': '膨胀间隙',
      'layer.search': 'A* 搜索', 'layer.funnel': '漏斗', 'layer.path': '路径',
      'layer.cache': '路径缓存',
      'cg.keep': '复用的旧走廊：{n} 个三角形中的 {k} 个', 'cg.searched': '修补搜索：{n} 个节点', 'cg.piece': '新接上的走廊：{n} 个三角形', 'cg.old': '旧路线和旧目的地',
      'cg.this': '本次重规划：展开 {n} 个节点 · {ms} 毫秒', 'cg.full': '从头做完整 A*：{n} 个节点 · {ms} 毫秒', 'cg.len': '路线长度 {a}（完整搜索：{b}）',
      'cg.mode.hit': '缓存命中：新目的地就在旧走廊上，不用搜索', 'cg.mode.repair': '缓存修补：从新目的地往回搜到旧走廊',
      'cg.mode.fallback': '修补放弃（超过 {b} 个节点）：改做完整 A*', 'cg.mode.full': '完整 A*（还没有缓存）',
      'toast.nocache': '这里找不到合适的目的地',
      'layer.units': '单位', 'layer.steering': '转向力',
      'hint.command': '拖动框选，右键移动。<kbd>S</kbd> 停止，<kbd>Del</kbd> 删除所选单位。',
      'hint.building': '左键放置，右键点击建筑或地形障碍将其移除。',
      'hint.blocker': '依次点击顶点（自动对齐网格）。点击第一个顶点、双击或按 <kbd>Enter</kbd> 闭合形状。右键撤销上一个顶点，<kbd>Esc</kbd> 取消。',
      'hint.erase': '点击建筑或地形障碍将其移除。',
      'hint.spawn': '左键生成所选类型的单位，右键点击单位将其移除。',
      'hint.probe': '左键设置起点，右键设置终点，两者都可拖动。探针按所选单位类型规划路径。',
      'hint.size': '用于生成单位、路径探针和间隙图层（r = <span id="clear-r"></span>）。尺寸和速度近似游戏数值；图标是我们自己画的。',
      'hint.map': '加载地图会覆盖你的修改。',
      'hint.sizeTip': '用于生成单位、路径探针和间隙图层。尺寸和速度近似游戏数值；图标是我们自己画的。',
      'hint.zoom': '缩放：<b>+</b>/<b>−</b> 按钮、<kbd>{mod}</kbd>+滚轮或双指捏合。平移：拖动小地图、方向键，或按住 <kbd>Alt</kbd> 拖动。',
      zoomIn: '放大 (+)', zoomOut: '缩小 (−)', minimap: '点击或拖动以移动视野',
      'wheel.hint': '按住 {mod} 再滚动即可缩放地图',
      formation: '保持阵型（魔法框）', selectAll: '全选', clearProbe: '清除探针',
      load: '加载', clearUnits: '移除所有单位', resetView: '显示整张地图 (0)', replay: '重放', radius: '半径',
      'p.separation': '分离', 'p.avoidance': '前瞻避让', 'p.pushing': '推挤优先级',
      'p.arrival': '群体到达', 'w.sep': '分离权重', 'w.avoid': '避让权重', 'w.horizon': '前瞻时间（秒）',
      'pb.astar': 'A* 搜索', 'pb.funnel': '漏斗',
      'pb.showProbe': '显示：路径探针', 'pb.showUnit': '显示：选中的单位', 'pb.showNone': '显示：暂无',
      'map.melee': '四人地图', 'map.choke': '简单狭口', 'map.open': '开阔地', 'map.maze': '迷宫', 'map.empty': '空地图',
      'unit.zergling': '跳虫', 'unit.marine': '陆战队员', 'unit.zealot': '狂热者', 'unit.ultralisk': '雷兽', 'unit.thor': '雷神',
      'faction.Zerg': '虫族', 'faction.Terran': '人类', 'faction.Protoss': '星灵',
      'unit.sub': '{faction} · 半径 ≈ {r} · 速度 {speed}',
      'err.outside': '超出地图范围', 'err.selfcross': '形状自相交', 'err.overlap': '与其他障碍重叠',
      'toast.noroom': '这里放不下', 'toast.need3': '地形障碍至少需要 3 个顶点', 'toast.cdtfail': '三角剖分失败：{msg}',
      'stat.meshLine': '{v} 个顶点 · {t} 个三角形（{w} 个可行走）· 重建耗时 {ms} 毫秒',
      'stat.pathLine': '{src}，半径 {r}：展开 {n} 个节点 · 走廊 {c} 个三角形 · {wp} 个路径点 · 长度 {len}{unreach} · {ms} 毫秒',
      'src.probe': '探针', 'src.unit': '单位', 'stat.unreach': ' · 目标不可达，停在最近处',
      'stat.nopath': '尚无路径：选中单位后右键，或使用路径探针',
      'stat.simLine': '{n} 个单位 · 已选 {sel} 个 · 每步 {ms} 毫秒',
      'si.same': '起点和终点在同一个三角形内，无需搜索。',
      'si.step0': '第 0 步：起始三角形的开放边加入前沿（{n} 个节点）。',
      'si.step': '第 {n} 步：从前沿中取出 f 最小的节点展开，f = g {g} + h {h} = {f}。',
      'si.goal': '它的边通向目标三角形，搜索完成。',
      'si.adds': '向前沿加入 {n} 个新节点',
      'si.rejects': '，因过窄拒绝 {n} 个出口',
      'si.end': '。',
      'si.unreach': '前沿已空：该尺寸无法到达目标，单位改为走到最近的点。',
      'lbl.done': 'A* 完成：展开 {n} 次，走廊含 {c} 个三角形',
      'lbl.unreach': '半径 {r} 无法到达：停在最近的三角形',
      'lbl.start': '起点：起始三角形的开放边加入前沿',
      'lbl.step': '第 {n} 步：g {g} + h {h} = f {f}',
      'lg.tree': '搜索树（节点 → 节点）', 'lg.closed': '已展开的节点（边的中点）',
      'lg.open': '前沿：等待中，f 最小者先展开', 'lg.x': '出口对该单位过窄',
      'lg.g': 'g：已走过的代价', 'lg.h': 'h：到终点的直线距离', 'lg.res': '结果：中点路径 + 走廊',
    },
  };

  let lang = 'zh';   // default; a saved choice wins
  try { const saved = localStorage.getItem('sc2nav.lang'); if (saved === 'zh' || saved === 'en') lang = saved; } catch (e) { /* file:// may block storage */ }

  const MOD = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl';
  function t(key, params) {
    let s = (S[lang] && S[lang][key]) ?? S.en[key] ?? key;
    if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined ? params[k] : m));
    return s.replace(/\{mod\}/g, MOD);
  }

  function apply(next) {
    if (next) lang = next;
    try { localStorage.setItem('sc2nav.lang', lang); } catch (e) { /* ignore */ }
    const root = document.documentElement;
    root.dataset.lang = lang;
    root.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = t('doc.title');
    document.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });
    document.querySelectorAll('[data-i18n-html]').forEach((n) => { n.innerHTML = t(n.dataset.i18nHtml); });
    document.querySelectorAll('[data-i18n-title]').forEach((n) => { n.title = t(n.dataset.i18nTitle); });
    window.dispatchEvent(new CustomEvent('langchange', { detail: lang }));
  }

  window.NAV = window.NAV || {};
  window.NAV.i18n = { t, apply, get lang() { return lang; } };
  window.NAV.t = t;
})();
