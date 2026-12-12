import { useEffect, useRef, useState } from 'react';
import { Provider, useAtom, useAtomValue, useStore } from 'jotai';
import { boons, boonChoices, boonDescription } from '../content/boons';
import { dungeonRooms } from '../content/rooms';
import { enemyTypes } from '../content/enemies';
import { disciplines, skillMoves, type Discipline } from '../content/skills';
import { ROLL_COST, STAMINA_MAX } from '../content/weapons';
import { GameRuntime } from '../runtime';
import { art } from '../view/art';
import {
  createUiBridge, hpAtom, poiseAtom, staminaAtom, weaponAtom, combatPromptAtom, disciplineAtom, skillAtom,
  goldAtom, enemiesAtom, boonsAtom, roomAtom, floorAtom, waveAtom, hintAtom,
  bossHpAtom, phaseAtom, pausedAtom, startedAtom, mutedAtom, computedStatsAtom,
  touchActiveAtom, touchPrefAtom, riposteReadyAtom, returnRatioAtom,
} from './store';

const techniques = { frost: '踏冰追斩', dragon: '长按扫火', fang: '再按折返' };

function skillCost(id: Discipline) {
  const cost = skillMoves[id].cost;
  if (id === 'dragon') return `${cost} 精力起`;
  if (id === 'fang') return `${cost} + ${skillMoves.return.cost} 精力`;
  return `${cost} 精力`;
}

function Vitality() {
  const hp = useAtomValue(hpAtom);
  const stamina = useAtomValue(staminaAtom);
  const poise = useAtomValue(poiseAtom);
  return (
    <div className="flex items-center">
      <img className="portrait" src={art.portrait.src} alt="" />
      <div className="vitals grid">
        {([['生命', hp, 100], ['精力', stamina, STAMINA_MAX], ['韧性', poise, 40]] as const).map(([label, value, max]) => (
          <div className="flex items-center gap-2" key={label}>
            <span>{label}</span>
            <div className="track grow" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
              <div style={{ width: `${value / max * 100}%` }} />
            </div>
            <span className="w-[2em] text-right tabular-nums">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Journey() {
  const room = useAtomValue(roomAtom);
  const floor = useAtomValue(floorAtom);
  const enemies = useAtomValue(enemiesAtom);
  const wave = useAtomValue(waveAtom);
  return (
    <div className="text-right">
      <div className="room-title">{room}</div>
      <div className="mt-0.5 flex items-center justify-end gap-3">
        <div className="steps flex gap-1.5" aria-label={`第 ${floor + 1} 间，共 ${dungeonRooms.length} 间`}>
          {dungeonRooms.map((entry, index) => <i key={entry.id} className={index <= floor ? 'filled' : ''} />)}
        </div>
        <span>{wave} · 敌人 {enemies}</span>
      </div>
    </div>
  );
}

function BossBar() {
  const bossHp = useAtomValue(bossHpAtom);
  const boss = enemyTypes[3];
  if (bossHp <= 0) return null;
  return (
    <div className="boss-bar absolute">
      <div className="flex justify-between">
        <span>{boss.name}{bossHp < boss.hp / 2 && ' · 狂怒'}</span>
        <span>{Math.ceil(bossHp)}</span>
      </div>
      <div className="track"><div style={{ width: `${bossHp / boss.hp * 100}%` }} /></div>
    </div>
  );
}

function CombatCaption() {
  const touch = useAtomValue(touchActiveAtom);
  const hint = useAtomValue(hintAtom);
  const prompt = useAtomValue(combatPromptAtom);
  const { id, skill } = useAtomValue(disciplineAtom);
  const action = useAtomValue(skillAtom);
  const stamina = useAtomValue(staminaAtom);
  const ready = action === 'ready';
  const cost = ready ? skillMoves.return.cost : skillMoves[id].cost;
  let cue = techniques[id];
  if (ready) cue = stamina >= cost ? '瞄准，按下折返' : '精力不足，无法折返';
  else if (action === 'fang') cue = touch ? '准备折返' : '松开，准备折返';
  else if (action === 'return') cue = '折返追击';
  else if (action === 'dragon') cue = touch ? '按住拖动扫火' : '移动鼠标扫火';
  else if (action === 'frost') cue = '接一剑碎冰';
  return (
    <div className="caption text-center">
      <div className={`combat-hint ${prompt ? 'prompt' : ''}`}>{prompt || hint}</div>
      <div className={`skill-hint ${ready ? 'ready' : ''}`}>
        {!touch && <kbd>右键 / F</kbd>} {skill} · {cue}
        <span className={stamina < cost ? 'text-red-300' : ''}>{ready ? `${cost} 精力` : skillCost(id)}</span>
      </div>
    </div>
  );
}

function Inventory() {
  const touch = useAtomValue(touchActiveAtom);
  const gold = useAtomValue(goldAtom);
  const ids = useAtomValue(boonsAtom);
  const stats = useAtomValue(computedStatsAtom);
  const { id, name } = useAtomValue(disciplineAtom);
  const focus = useAtomValue(weaponAtom) === 'focus';
  return (
    <div className="inventory">
      <div className="flex items-center gap-2">
        {ids.map((boonId) => {
          const boon = boons.find((entry) => entry.id === boonId)!;
          return <img className="relic" title={boonDescription(boon, id)} alt={boon.name} key={boonId} src={art[boonId].src} />;
        })}
      </div>
      <div className="flex items-center gap-3">
        <div className="weapon-icon"><img src={art[focus ? 'focus' : `${id}-blade`].src} alt="" /></div>
        <div>
          <div className="flex items-center gap-2">
            {focus ? `灵弹 ${stats.damage} × ${stats.shots}` : name}{!touch && <kbd>Q</kbd>}
          </div>
          <div className="mt-0.5 text-[#ffda8a]">✧ {gold} 碎光</div>
        </div>
      </div>
    </div>
  );
}

function Controls({ runtime }: { runtime: GameRuntime }) {
  const store = useStore();
  const muted = useAtomValue(mutedAtom);
  const touch = useAtomValue(touchActiveAtom);
  // 按住摇杆时，另一根手指点暂停或静音不会产生 click。
  const activate = (action: () => void) => touch ? { onPointerDown: action } : { onClick: action };
  return (
    <div className="controls flex items-center gap-3">
      <button
        aria-label={muted ? '开启声音' : '静音'}
        {...activate(() => {
          runtime.audio.muted = !muted;
          store.set(mutedAtom, !muted);
        })}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M4 9h4l5-4v14l-5-4H4z" />
          <path d={muted ? 'M16 9l6 6m0-6-6 6' : 'M16 9q3 3 0 6m3-9q6 6 0 12'} />
        </svg>
      </button>
      <button {...activate(() => runtime.pause(true))}>{!touch && <kbd>Esc</kbd>} 暂停</button>
    </div>
  );
}

function TouchControls() {
  const { id } = useAtomValue(disciplineAtom);
  const focus = useAtomValue(weaponAtom) === 'focus';
  const stamina = useAtomValue(staminaAtom);
  const ratio = useAtomValue(returnRatioAtom);
  const riposte = useAtomValue(riposteReadyAtom);
  const blade = art[`${id}-blade`];
  return (
    <>
      <div data-touch="stick" aria-label="移动摇杆"><i><b /></i></div>
      <div className="touch-actions">
        <button data-touch="attack" data-ready={riposte}>
          <img className="blade" src={(focus && !riposte ? art.focus : blade).src} alt="" />
          {riposte ? '处决' : '普攻'}
        </button>
        <button data-touch="charge"><img src={art['dash-shot'].src} alt="" />蓄力</button>
        <button data-touch="skill" data-ready={ratio > 0} aria-disabled={stamina < skillMoves[ratio ? 'return' : id].cost}>
          <img src={art[id].src} alt="" />{ratio ? '折返' : '战技'}
          {ratio > 0 && (
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="47" pathLength="1" strokeDasharray={`${ratio} 1`} />
            </svg>
          )}
          <i />
        </button>
        <button data-touch="dash" aria-disabled={stamina < ROLL_COST}><img src={art['reset-dash'].src} alt="" />翻滚</button>
      </div>
      <button data-touch="swap" aria-label={focus ? '切换主武器' : '切换灵弹'}>
        <img className="blade" src={(focus ? blade : art.focus).src} alt="" />{focus ? '主武器' : '灵弹'}
      </button>
      <span className="rotate-hint">横屏体验更佳</span>
    </>
  );
}

function Reward({ runtime }: { runtime: GameRuntime }) {
  const owned = useAtomValue(boonsAtom);
  const floor = useAtomValue(floorAtom);
  const discipline = useAtomValue(disciplineAtom);
  const choices = boonChoices(owned, floor, discipline.id, runtime.simulation.seed);
  return (
    <div className="overlay">
      <section className="reward-panel w-full max-w-4xl text-center">
        <div className="eyebrow">{discipline.name} · {discipline.skill}</div>
        <h1>选择你的祝福</h1>
        <p>生命恢复 12 点 · 下一站 {dungeonRooms[floor + 1]?.name}</p>
        <div className="boon-grid flex justify-center">
          {choices.map((boon) => (
            <button
              className="boon-card flex flex-col items-center"
              data-specialty={boon.discipline}
              key={boon.id}
              onClick={() => {
                runtime.simulation.chooseBoon(boon.id);
                runtime.pause(false);
              }}
            >
              <img src={art[boon.id].src} alt="" />
              <strong>{boon.name}</strong>
              <span className="grow">{boonDescription(boon, discipline.id)}</span>
              <small>✧　{boon.discipline ? `${discipline.name}专属` : boon.route}　✧</small>
            </button>
          ))}
        </div>
        {!choices.length && (
          <button
            className="primary"
            onClick={() => {
              runtime.simulation.continueJourney();
              runtime.pause(false);
            }}
          >继续深入</button>
        )}
      </section>
    </div>
  );
}

function Screen({ runtime }: { runtime: GameRuntime | null }) {
  const started = useAtomValue(startedAtom);
  const phase = useAtomValue(phaseAtom);
  const paused = useAtomValue(pausedAtom);
  const touch = useAtomValue(touchActiveAtom);
  if (phase === 'reward') return runtime && <Reward runtime={runtime} />;
  if (started && runtime && phase === 'playing' && !paused) {
    return (
      <div className="hud pointer-events-none absolute inset-0">
        <header className="flex items-center justify-between"><Vitality /><BossBar /><Journey /></header>
        <footer className="absolute grid items-end">
          <Inventory />
          <CombatCaption />
          <Controls runtime={runtime} />
        </footer>
        {touch && <TouchControls />}
      </div>
    );
  }
  const title = { playing: '苔光地牢', dead: '微光暂熄', won: '长夜破晓' }[phase];
  return <Armory runtime={runtime} title={title} canResume={started && phase === 'playing'} />;
}

function Armory({ runtime, title, canResume }: { runtime: GameRuntime | null; title: string; canResume: boolean }) {
  const equipped = useAtomValue(disciplineAtom);
  const touch = useAtomValue(touchActiveAtom);
  const [preference, setPreference] = useAtom(touchPrefAtom);
  const [selected, select] = useState<(typeof disciplines)[number]>(disciplines[0]);
  const [choosing, setChoosing] = useState(!canResume);
  const current = choosing ? selected : equipped;
  return (
    <div className={choosing ? 'overlay title-screen' : 'overlay pause-screen'}>
      <section className="welcome text-center">
        <div className="crest" aria-hidden="true">
          <svg viewBox="0 0 88 48" fill="none" stroke="currentColor" strokeWidth="1.25">
            <path d="M44 3c-6 13-4 24-17 32l17 6 17-6C48 27 50 16 44 3ZM24 20l6 4-6 4-6-4zM64 20l6 4-6 4-6-4zM9 24h9m52 0h9M32 9l4 6m20-6-4 6" />
            <path fill="currentColor" d="M44 19l-3 13 3 3 3-3zM44 44l1 1-1 1-1-1z" />
          </svg>
        </div>
        <h1>{choosing ? title : '稍作停留'}</h1>
        {choosing && canResume ? <p className="warning">进入地牢将放弃本局</p> : <div className="eyebrow">DUNGEON WEAVER</div>}
        {choosing ? (
          <div className="armory grid grid-cols-3" role="group" aria-label="选择兵器">
            {disciplines.map((weapon) => (
              <button
                key={weapon.id}
                aria-label={weapon.name}
                aria-description={touch ? weapon.touch : weapon.description}
                aria-pressed={weapon === selected}
                onClick={() => select(weapon)}
              >
                <img src={art[weapon.id].src} alt="" />
                <strong>{weapon.name}</strong>
                <small>{weapon.melee}</small>
              </button>
            ))}
          </div>
        ) : (
          <div className="equipped">
            <img src={art[current.id].src} alt="" />
            <strong>{current.name}</strong>
          </div>
        )}
        <div className="technique" aria-live="polite">
          <div>{!touch && <kbd>右键 / F</kbd>}<strong>{current.skill}</strong>{skillCost(current.id)}</div>
          <p>{touch ? current.touch : current.description}</p>
        </div>
        {!choosing && (
          <div className="touch-preference" role="group" aria-label="触控按键">
            触控按键：
            {([['auto', '自动'], ['on', '开启'], ['off', '关闭']] as const).map(([value, label]) => (
              <button key={value} aria-pressed={preference === value} onClick={() => setPreference(value)}>{label}</button>
            ))}
          </div>
        )}
        {choosing && (
          <button
            className="primary"
            disabled={!runtime}
            onClick={() => {
              if (!runtime) return;
              runtime.reset(crypto.getRandomValues(new Uint32Array(1))[0], 'moss-hall', selected.id);
              runtime.start();
            }}
          >{runtime ? '进入地牢' : '正在载入'}</button>
        )}
        {canResume && (
          <>
            <button className={choosing ? 'secondary' : 'primary'} onClick={() => runtime?.pause(false)}>继续探索</button>
            {!choosing && <button className="secondary" onClick={() => setChoosing(true)}>重选兵器</button>}
          </>
        )}
      </section>
      {touch ? (
        <div className="instructions absolute flex flex-wrap justify-center">
          <span>左侧拖动移动</span><span>按住普攻连斩</span><span>松开再点处决</span>
          <span>长按蓄力，松手重击</span><span>翻滚 · {ROLL_COST} 精力</span><span>轻点图标换武器</span>
        </div>
      ) : (
        <div className="instructions absolute flex flex-wrap justify-center">
          <span><kbd>WASD</kbd>移动</span>
          <span><kbd>左键</kbd>按住连斩 / 点按处决</span>
          <span><kbd>右键 / F</kbd>战技</span>
          <span><kbd>E</kbd>按住蓄力</span>
          <span><kbd>空格</kbd>翻滚 · {ROLL_COST} 精力</span>
          <span><kbd>Q</kbd>主武器 / 灵弹</span>
        </div>
      )}
    </div>
  );
}

export default function Game() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [bridge] = useState(createUiBridge);
  const touch = useAtomValue(touchActiveAtom, { store: bridge.store });
  const [runtime, setRuntime] = useState<GameRuntime | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let game: GameRuntime | undefined;
    let cleanupDebug: (() => void) | undefined;
    let disposed = false;
    async function load() {
      await Promise.all(Object.values(art).map((image) => image.decode()));
      if (disposed) return;
      game = new GameRuntime(canvas.current!, bridge);
      setRuntime(game);
      if (import.meta.env.DEV) {
        const { installDebug } = await import('../debug');
        if (!disposed) cleanupDebug = installDebug(game);
      }
    }
    void load().catch((error) => setError(String(error)));
    return () => {
      disposed = true;
      cleanupDebug?.();
      game?.dispose();
    };
  }, [bridge]);
  return (
    <Provider store={bridge.store}>
      <main className={`game-shell relative overflow-hidden${touch ? ' touch' : ''}`}>
        <canvas ref={canvas} aria-label="苔光地牢战斗场景" />
        {error ? <div className="overlay" role="alert">画面初始化失败　{error}</div> : <Screen runtime={runtime} />}
      </main>
    </Provider>
  );
}
