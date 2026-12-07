import * as THREE from 'three';
import {
  CrossComFeedMode,
  KillFeedEntry,
  MissionDef,
  MissionStats,
  MultiplayerMode,
  MultiplayerTeam,
  ObjectiveState,
  RemotePlayerEntity,
  RoomState,
  SmokeCloud,
  SoldierEntity,
  WeaponId,
  WeaponRuntime,
} from './types';
import { getLoadoutSlots, WEAPON_SPECS } from './weapons';

interface WorldMarkerItem {
  id: string;
  kind: 'ghost' | 'enemy' | 'objective' | 'order' | 'grenade';
  worldPos: THREE.Vector3;
  label: string;
}

export class HUDController {
  private hudEl = document.getElementById('hud')!;
  private worldLayer = document.getElementById('world-markers-layer')!;
  private compassTicks = document.getElementById('compass-ticks')!;
  private compassHeading = document.getElementById('compass-heading')!;
  private objectiveText = document.getElementById('objective-text')!;
  private ccFeedTitle = document.getElementById('cc-feed-title')!;
  private ccTelemetry = document.getElementById('cc-telemetry')!;
  private ccViewportBox = document.getElementById('cc-viewport-box')!;
  private radioFeed = document.getElementById('radio-feed')!;
  private crosshairEl = document.getElementById('crosshair')!;
  private hitmarkerEl = document.getElementById('hitmarker')!;
  private contextHint = document.getElementById('context-hint')!;
  private squadCards = document.getElementById('squad-cards')!;
  private squadSelectedLabel = document.getElementById('squad-selected-label')!;
  private stanceEl = document.getElementById('stance-indicator')!;
  private healthVal = document.getElementById('health-val')!;
  private healthFill = document.getElementById('health-fill')!;
  private medkitCount = document.getElementById('medkit-count')!;
  private weaponSlotsEl = document.getElementById('weapon-slots')!;
  private weaponNameEl = document.getElementById('weapon-name')!;
  private fireModeBadge = document.getElementById('fire-mode-badge')!;
  private grenadeBadge = document.getElementById('grenade-badge')!;
  private smokeBadge = document.getElementById('smoke-badge')!;
  private ammoMagEl = document.getElementById('ammo-mag')!;
  private ammoReserveEl = document.getElementById('ammo-reserve')!;
  private reloadBar = document.getElementById('reload-bar')!;
  private reloadFill = document.getElementById('reload-fill')!;
  private hudHostiles = document.getElementById('hud-hostiles')!;
  private hudKills = document.getElementById('hud-kills')!;
  private hudFps = document.getElementById('hud-fps')!;
  private hudPing = document.getElementById('hud-ping')!;
  private miniRadarBox = document.getElementById('mini-radar-box')!;
  private miniRadarCanvas = document.getElementById('mini-radar-canvas') as HTMLCanvasElement;
  private miniRadarCtx = this.miniRadarCanvas.getContext('2d')!;
  private supUav = document.getElementById('sup-uav')!;
  private supUavStatus = document.getElementById('sup-uav-status')!;
  private supArty = document.getElementById('sup-arty')!;
  private supArtyStatus = document.getElementById('sup-arty-status')!;
  private supNvg = document.getElementById('sup-nvg')!;
  private supNvgStatus = document.getElementById('sup-nvg-status')!;
  private damageOverlay = document.getElementById('damage-overlay')!;
  private damageArc = document.getElementById('damage-arc')!;
  private scopeOverlay = document.getElementById('scope-overlay')!;
  private scopeRangeLabel = document.getElementById('scope-range-label')!;
  private nvgOverlay = document.getElementById('nvg-overlay')!;
  private tacmapOverlay = document.getElementById('tacmap-overlay')!;
  private tacmapCanvas = document.getElementById('tacmap-canvas') as HTMLCanvasElement;
  private tacmapCtx = this.tacmapCanvas.getContext('2d')!;
  private tacmapMissionName = document.getElementById('tacmap-mission-name')!;
  private tacmapObjectives = document.getElementById('tacmap-objectives')!;
  private tacmapSquadBtns = document.getElementById('tacmap-squad-btns')!;

  private markerPool = new Map<string, HTMLDivElement>();
  private hitmarkerTimeout = 0;
  private damageFlash = 0;
  private damageArcTimer = 0;
  private damageArcAngle = 0;
  private radioItems: { el: HTMLDivElement; life: number }[] = [];
  private killFeedItems: { el: HTMLDivElement; life: number }[] = [];
  private killFeedEl = document.getElementById('kill-feed')!;
  private mpScoreBanner = document.getElementById('mp-score-banner')!;
  private respawnOverlay = document.getElementById('respawn-overlay')!;
  private respawnTimerEl = document.getElementById('respawn-timer')!;
  private respawnKillerEl = document.getElementById('respawn-killer')!;
  private tacScoreboardEl = document.getElementById('tacmap-scoreboard')!;
  private squadPanelEl = document.getElementById('squad-panel')!;

  constructor() {
    this.initCompassStrip();
    this.initWeaponSlots();
  }

  private initCompassStrip(): void {
    // 16 marks per 360 deg, each exactly 36px wide = 576px per 360 deg (1.6 px/deg)
    const labels = ['N', '·', 'NE', '·', 'E', '·', 'SE', '·', 'S', '·', 'SW', '·', 'W', '·', 'NW', '·'];
    const triple = [...labels, ...labels, ...labels];
    this.compassTicks.innerHTML = triple
      .map((l) => `<span class="compass-tick ${l !== '·' ? 'cardinal' : ''}">${l}</span>`)
      .join('');
  }

  private initWeaponSlots(): void {
    this.setLoadoutSlots(getLoadoutSlots('scarl'));
  }

  public setLoadoutSlots(slots: WeaponId[]): void {
    this.weaponSlotsEl.innerHTML = slots
      .map((id, i) => {
        const s = WEAPON_SPECS[id];
        return `<div class="wslot" data-wslot="${id}">[${i + 1}] ${s.shortName}</div>`;
      })
      .join('');
  }

  public setMiniRadarVisible(show: boolean): void {
    this.miniRadarBox?.classList.toggle('hidden', !show);
  }

  public updateTelemetry(fps: number, pingText: string): void {
    if (this.hudFps) this.hudFps.textContent = `${Math.round(fps)} FPS`;
    if (this.hudPing) this.hudPing.textContent = pingText;
  }

  public setVisible(v: boolean): void {
    this.hudEl.classList.toggle('hidden', !v);
    this.worldLayer.classList.toggle('hidden', !v);
  }

  public getCrossComViewportRect(): DOMRect {
    return this.ccViewportBox.getBoundingClientRect();
  }

  public setNvgActive(on: boolean): void {
    this.nvgOverlay.classList.toggle('hidden', !on);
    this.supNvg.classList.toggle('active', on);
    this.supNvgStatus.textContent = on ? 'ACTIVE' : 'OFF';
  }

  public setScopeOverlay(visible: boolean, rangeMeters?: number): void {
    this.scopeOverlay.classList.toggle('hidden', !visible);
    this.crosshairEl.classList.toggle('hidden', visible);
    if (visible && rangeMeters !== undefined) {
      this.scopeRangeLabel.textContent = `RNG ${Math.round(rangeMeters)}M`;
    }
  }

  public flashHitmarker(headshot: boolean): void {
    this.hitmarkerEl.classList.remove('hidden');
    this.hitmarkerEl.classList.toggle('headshot', headshot);
    this.hitmarkerTimeout = 0.14;
  }

  public flashDamage(attackerAngleRad: number): void {
    this.damageFlash = 0.85;
    this.damageArcTimer = 0.9;
    this.damageArcAngle = attackerAngleRad;
  }

  public pushRadio(speaker: string, text: string, tone: 'cyan' | 'amber' | 'red' = 'cyan'): void {
    const el = document.createElement('div');
    el.className = `radio-msg ${tone === 'cyan' ? '' : tone}`;
    el.innerHTML = `<b>${speaker}:</b> ${text}`;
    this.radioFeed.appendChild(el);
    this.radioItems.push({ el, life: 6.5 });
    while (this.radioItems.length > 4) {
      const old = this.radioItems.shift();
      old?.el.remove();
    }
  }

  public clearRadio(): void {
    this.radioFeed.innerHTML = '';
    this.radioItems = [];
    if (this.killFeedEl) this.killFeedEl.innerHTML = '';
    this.killFeedItems = [];
  }

  public pushKillFeed(entry: KillFeedEntry): void {
    if (!this.killFeedEl) return;
    const el = document.createElement('div');
    el.className = 'kf-item';
    const wShort = WEAPON_SPECS[entry.weaponId]?.shortName ?? entry.weaponId.toUpperCase();
    const kCls = entry.killerTeam === 'ghost' ? 'kf-ghost' : 'kf-rebel';
    const vCls = entry.victimTeam === 'ghost' ? 'kf-ghost' : 'kf-rebel';
    const hs = entry.headshot ? '<span class="kf-hs">HS</span>' : '';
    el.innerHTML = `<span class="${kCls}">${entry.killerCallsign}</span> <span class="kf-wpn">[${wShort}]${hs}</span> <span class="${vCls}">${entry.victimCallsign}</span>`;
    this.killFeedEl.appendChild(el);
    this.killFeedItems.push({ el, life: 6.5 });
    while (this.killFeedItems.length > 5) {
      const old = this.killFeedItems.shift();
      old?.el.remove();
    }
  }

  public setRespawnState(active: boolean, secondsLeft: number, killerCallsign: string, isDownedCoop = false): void {
    if (!this.respawnOverlay) return;
    this.respawnOverlay.classList.toggle('hidden', !active);
    if (!active) return;
    this.respawnKillerEl.textContent = isDownedCoop
      ? 'CRITICAL INJURY — AWAITING TEAMMATE REVIVE [H]'
      : `NEUTRALIZED BY ${killerCallsign}`;
    this.respawnTimerEl.textContent = isDownedCoop
      ? `AUTO-STABILIZE IN ${Math.ceil(secondsLeft)}s`
      : `REDEPLOYING IN ${secondsLeft.toFixed(1)}s`;
  }

  public setMpScoreBanner(room: RoomState | null, mpMode: MultiplayerMode | null): void {
    if (!this.mpScoreBanner) return;
    if (!room || !mpMode || mpMode === 'coop') {
      this.mpScoreBanner.classList.add('hidden');
      return;
    }
    this.mpScoreBanner.classList.remove('hidden');
    if (mpMode === 'tdm') {
      this.mpScoreBanner.innerHTML = `
        <span class="mp-sc-ghost">GHOSTS <b>${room.scores.ghost}</b></span>
        <span class="mp-sc-goal">GOAL ${room.scoreLimit}</span>
        <span class="mp-sc-rebel"><b>${room.scores.rebel}</b> REBELS</span>
      `;
    } else {
      const top = [...room.players].sort((a, b) => b.kills - a.kills)[0];
      this.mpScoreBanner.innerHTML = `
        <span class="mp-sc-ghost">FREE-FOR-ALL</span>
        <span class="mp-sc-goal">LEADER: ${top ? `${top.callsign} (${top.kills})` : '—'}</span>
        <span class="mp-sc-rebel">GOAL ${room.scoreLimit}</span>
      `;
    }
  }

  public updateCrosshairSpread(spreadPx: number): void {
    this.crosshairEl.style.setProperty('--gap', `${Math.max(4, Math.min(34, spreadPx))}px`);
  }

  public setContextHint(text: string | null): void {
    if (!text) {
      this.contextHint.classList.add('hidden');
    } else {
      this.contextHint.classList.remove('hidden');
      this.contextHint.textContent = text;
    }
  }

  public updateFrame(params: {
    dt: number;
    playerYaw: number;
    playerPos: THREE.Vector3;
    playerHp: number;
    playerMaxHp: number;
    stance: string;
    medkits: number;
    weapon: WeaponRuntime;
    grenades: number;
    smokes?: number;
    ghosts: SoldierEntity[];
    selectedGhost: string | 'all';
    enemies: SoldierEntity[];
    objectives: ObjectiveState[];
    kills: number;
    uavActive: boolean;
    uavTimer: number;
    uavCooldown: number;
    artyCooldown: number;
    ccFeedMode: CrossComFeedMode;
    camera: THREE.PerspectiveCamera;
    orderMarkerPos: THREE.Vector3 | null;
    orderMarkerLabel: string;
    remotePlayers?: RemotePlayerEntity[];
    mpMode?: MultiplayerMode | null;
    localTeam?: MultiplayerTeam;
    roomState?: RoomState | null;
    dangerGrenades?: THREE.Vector3[];
    mission?: MissionDef;
    smokeClouds?: SmokeCloud[];
    pvpBots?: (SoldierEntity & { mpTeam: MultiplayerTeam })[];
  }): void {
    const { dt } = params;

    // Radio TTL
    for (let i = this.radioItems.length - 1; i >= 0; i--) {
      this.radioItems[i].life -= dt;
      if (this.radioItems[i].life <= 0) {
        this.radioItems[i].el.remove();
        this.radioItems.splice(i, 1);
      }
    }

    // Kill feed TTL
    for (let i = this.killFeedItems.length - 1; i >= 0; i--) {
      this.killFeedItems[i].life -= dt;
      if (this.killFeedItems[i].life <= 0) {
        this.killFeedItems[i].el.remove();
        this.killFeedItems.splice(i, 1);
      }
    }

    // Hitmarker decay
    if (this.hitmarkerTimeout > 0) {
      this.hitmarkerTimeout -= dt;
      if (this.hitmarkerTimeout <= 0) {
        this.hitmarkerEl.classList.add('hidden');
      }
    }

    // Damage vignette & directional arc
    const lowHpBias = params.playerHp < 35 ? (35 - params.playerHp) / 55 : 0;
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
    this.damageOverlay.style.opacity = String(Math.min(0.95, Math.max(this.damageFlash, lowHpBias)));
    if (this.damageArcTimer > 0) {
      this.damageArcTimer -= dt;
      this.damageArc.style.opacity = String(Math.min(1, this.damageArcTimer * 1.4));
      this.damageArc.style.transform = `rotate(${(this.damageArcAngle * 180) / Math.PI}deg)`;
    } else {
      this.damageArc.style.opacity = '0';
    }

    // Compass heading (0° = North = -Z); each 360° cycle = 16 * 36px = 576px (1.6 px/deg)
    let deg = ((-params.playerYaw * 180) / Math.PI) % 360;
    if (deg < 0) deg += 360;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const card = dirs[Math.round(deg / 45) % 8];
    this.compassHeading.textContent = `${String(Math.round(deg)).padStart(3, '0')}° ${card}`;
    const pxPerDeg = 576 / 360;
    // Center of first 'N' in the middle cycle (index 16) is 16*36 + 18 = 594px; strip center is 150px
    this.compassTicks.style.transform = `translateX(${150 - (594 + deg * pxPerDeg)}px)`;

    // Active Objective Banner
    const activeObj = params.objectives.find((o) => o.active && !o.completed);
    if (params.mpMode === 'tdm') {
      this.objectiveText.textContent = `TEAM DEATHMATCH — ${params.localTeam === 'ghost' ? 'GHOST TEAM' : 'AGUILA REBELS'}`;
    } else if (params.mpMode === 'ffa') {
      this.objectiveText.textContent = 'FREE-FOR-ALL — ELIMINATE ALL OPERATORS';
    } else {
      this.objectiveText.textContent = activeObj ? activeObj.def.title : 'ALL OBJECTIVES COMPLETE';
    }
    this.setMpScoreBanner(params.roomState ?? null, params.mpMode ?? null);

    // Cross-Com PiP header
    const staticFeeds: Record<string, [string, string]> = {
      uav: ['CROSS-COM // UAV CYPHER', params.uavActive ? 'ALT 38M // THERMAL SCAN ACTIVE' : 'ALT 38M // PASSIVE ORBIT'],
      allen: ['CROSS-COM // GHOST-2 ALLEN', 'HELMET CAM // RIFLEMAN'],
      brown: ['CROSS-COM // GHOST-3 BROWN', 'HELMET CAM // GRENADIER'],
      kirkland: ['CROSS-COM // GHOST-4 KIRKLAND', 'HELMET CAM // MARKSMAN'],
    };
    const remoteFeed = (params.remotePlayers || []).find((rp) => rp.id === params.ccFeedMode);
    const [ft, tele] = remoteFeed
      ? [`CROSS-COM // ${remoteFeed.callsign}`, 'LIVE HELMET CAM // PLAYER LINK']
      : staticFeeds[params.ccFeedMode] || staticFeeds.uav;
    this.ccFeedTitle.textContent = ft;
    this.ccTelemetry.textContent = tele;

    // Support status
    if (params.uavActive) {
      this.supUav.className = 'support-row active';
      this.supUavStatus.textContent = `${Math.ceil(params.uavTimer)}S`;
    } else if (params.uavCooldown > 0) {
      this.supUav.className = 'support-row cooldown';
      this.supUavStatus.textContent = `${Math.ceil(params.uavCooldown)}S`;
    } else {
      this.supUav.className = 'support-row';
      this.supUavStatus.textContent = 'READY';
    }

    if (params.artyCooldown > 0) {
      this.supArty.className = 'support-row cooldown';
      this.supArtyStatus.textContent = `${Math.ceil(params.artyCooldown)}S`;
    } else {
      this.supArty.className = 'support-row';
      this.supArtyStatus.textContent = 'READY';
    }

    const aliveEnemies =
      params.mpMode === 'tdm' || params.mpMode === 'ffa'
        ? (params.remotePlayers || []).filter(
            (rp) => rp.alive && (params.mpMode === 'ffa' || rp.team !== params.localTeam)
          ).length
        : params.enemies.filter((e) => e.alive).length;
    this.hudHostiles.textContent = String(aliveEnemies);
    this.hudKills.textContent = String(params.kills);

    // Vitals
    this.stanceEl.textContent = params.stance;
    const hpPct = Math.max(0, Math.round((params.playerHp / params.playerMaxHp) * 100));
    this.healthVal.textContent = `${hpPct}%`;
    this.healthFill.style.width = `${hpPct}%`;
    this.healthFill.style.background =
      hpPct > 50
        ? 'linear-gradient(90deg, #3bc8ff, #7df0ff)'
        : hpPct > 25
        ? 'linear-gradient(90deg, #ff9922, #ffcf44)'
        : 'linear-gradient(90deg, #e62626, #ff6655)';
    this.medkitCount.textContent = String(params.medkits);

    // Weapon panel
    const w = params.weapon;
    this.weaponNameEl.textContent = w.spec.name;
    this.fireModeBadge.textContent = `${w.fireMode.toUpperCase()} [B]`;
    this.grenadeBadge.textContent = `FRAG [G] x${params.grenades}`;
    if (this.smokeBadge) this.smokeBadge.textContent = `SMOKE [Z] x${params.smokes ?? 0}`;
    this.ammoMagEl.textContent = String(w.mag);
    this.ammoReserveEl.textContent = String(w.reserve);
    this.reloadBar.classList.toggle('hidden', !w.reloading);
    if (w.reloading) {
      this.reloadFill.style.width = `${Math.min(100, (w.reloadProgress / w.spec.reloadTime) * 100)}%`;
    }
    this.weaponSlotsEl.querySelectorAll<HTMLElement>('.wslot').forEach((el) => {
      el.classList.toggle('active', el.dataset.wslot === w.spec.id);
    });

    // Squad panel (shows AI Ghosts in SP, or human squadmates in MP!)
    const isMp = !!params.mpMode;
    const mpTeammates = (params.remotePlayers || []).filter(
      (rp) => params.mpMode === 'coop' || (params.mpMode === 'tdm' && rp.team === params.localTeam)
    );
    if (isMp && params.ghosts.length === 0) {
      this.squadPanelEl.classList.toggle('hidden', params.mpMode === 'ffa');
      this.squadSelectedLabel.textContent = `MP // ${params.roomState?.code ?? ''} [ENTER CHAT]`;
      this.squadCards.innerHTML =
        mpTeammates.length > 0
          ? mpTeammates
              .map((rp) => {
                const hpP = Math.max(0, Math.round(rp.hp));
                const cls = `squad-card ${rp.downed || !rp.alive ? 'downed' : ''}`;
                const st = rp.downed ? 'DOWNED' : rp.alive ? 'ONLINE' : 'KIA';
                return `<div class="${cls}">
                  <span class="sc-key">OP</span>
                  <div>
                    <div class="sc-name"><span>${rp.callsign}</span><span class="sc-role">${rp.weaponId.toUpperCase()}</span></div>
                    <div class="sc-hp-bar"><div class="sc-hp-fill" style="width:${hpP}%"></div></div>
                  </div>
                  <span class="sc-order">${st}</span>
                </div>`;
              })
              .join('')
          : `<div class="squad-card"><span class="sc-key">OP</span><div><div class="sc-name"><span>WAITING FOR TEAMMATES</span></div></div><span class="sc-order">LIVE</span></div>`;
    } else {
      this.squadPanelEl.classList.remove('hidden');
      const selLabel =
        params.selectedGhost === 'all'
          ? 'CMD: ALL [F1-F4]'
          : `CMD: ${params.ghosts.find((g) => g.id === params.selectedGhost)?.callsign ?? 'ALL'}`;
      this.squadSelectedLabel.textContent = selLabel;

      this.squadCards.innerHTML = params.ghosts
        .map((g, i) => {
          const isSel = params.selectedGhost === 'all' || params.selectedGhost === g.id;
          const hpP = Math.max(0, Math.round((g.hp / g.maxHp) * 100));
          const cls = `squad-card ${isSel ? 'selected' : ''} ${g.downed ? 'downed' : ''}`;
          const ordLabel = g.downed ? 'DOWNED' : g.order.toUpperCase();
          return `<div class="${cls}">
            <span class="sc-key">F${i + 2}</span>
            <div>
              <div class="sc-name"><span>${g.callsign}</span><span class="sc-role">${g.role.toUpperCase()}</span></div>
              <div class="sc-hp-bar"><div class="sc-hp-fill" style="width:${hpP}%"></div></div>
            </div>
            <span class="sc-order">${ordLabel}</span>
          </div>`;
        })
        .join('');
    }

    // Project 3D Cross-Com World Diamonds & render Mini-Radar!
    this.updateWorldMarkers(params);
    if (params.mission && !this.miniRadarBox.classList.contains('hidden')) {
      this.renderMiniRadar(params);
    }
  }

  private renderMiniRadar(params: {
    mission?: MissionDef;
    playerPos: THREE.Vector3;
    playerYaw: number;
    ghosts: SoldierEntity[];
    enemies: SoldierEntity[];
    objectives: ObjectiveState[];
    uavActive: boolean;
    remotePlayers?: RemotePlayerEntity[];
    mpMode?: MultiplayerMode | null;
    localTeam?: MultiplayerTeam;
    smokeClouds?: SmokeCloud[];
    pvpBots?: (SoldierEntity & { mpTeam: MultiplayerTeam })[];
  }): void {
    const m = params.mission;
    if (!m) return;
    const ctx = this.miniRadarCtx;
    const size = this.miniRadarCanvas.width;
    const half = size / 2;
    const range = 46; // meters visible from center to edge
    const scale = (half - 6) / range;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = 'rgba(4, 14, 24, 0.85)';
    ctx.fillRect(0, 0, size, size);

    // Range rings
    ctx.strokeStyle = 'rgba(87, 214, 255, 0.16)';
    ctx.lineWidth = 1;
    for (const frac of [0.35, 0.68]) {
      ctx.beginPath();
      ctx.arc(half, half, (half - 4) * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotate world so UP on radar is player's forward look direction!
    const cos = Math.cos(params.playerYaw);
    const sin = Math.sin(params.playerYaw);
    const toRadar = (wx: number, wz: number): [number, number] => {
      const dx = wx - params.playerPos.x;
      const dz = wz - params.playerPos.z;
      const rx = dx * cos - dz * sin;
      const ry = dx * sin + dz * cos;
      return [half + rx * scale, half + ry * scale];
    };

    // Nearby buildings
    ctx.fillStyle = 'rgba(54, 118, 152, 0.42)';
    for (const b of m.buildings) {
      if (Math.hypot(b.x - params.playerPos.x, b.z - params.playerPos.z) > range + Math.max(b.w, b.d)) continue;
      ctx.save();
      const [bx, by] = toRadar(b.x, b.z);
      ctx.translate(bx, by);
      ctx.rotate(params.playerYaw);
      ctx.fillRect((-b.w / 2) * scale, (-b.d / 2) * scale, b.w * scale, b.d * scale);
      ctx.restore();
    }

    // Smoke clouds
    for (const sm of params.smokeClouds || []) {
      const [sx, sy] = toRadar(sm.position.x, sm.position.z);
      ctx.fillStyle = 'rgba(200, 215, 224, 0.35)';
      ctx.beginPath();
      ctx.arc(sx, sy, sm.radius * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // UAV sweep ring
    if (params.uavActive) {
      const r = ((performance.now() * 0.055) % (half - 4)) + 4;
      ctx.strokeStyle = 'rgba(88, 255, 149, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(half, half, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Active Objectives
    for (const o of params.objectives) {
      if (!o.active || o.completed) continue;
      const [ox, oy] = toRadar(o.def.position[0], o.def.position[2]);
      const dist = Math.hypot(ox - half, oy - half);
      const clampedX = dist > half - 9 ? half + ((ox - half) / dist) * (half - 9) : ox;
      const clampedY = dist > half - 9 ? half + ((oy - half) / dist) * (half - 9) : oy;
      ctx.fillStyle = '#ffbe46';
      ctx.beginPath();
      ctx.arc(clampedX, clampedY, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Friendly Ghosts & Teammates
    for (const g of params.ghosts) {
      if (!g.alive) continue;
      const [gx, gy] = toRadar(g.position.x, g.position.z);
      ctx.fillStyle = g.downed ? '#ff4747' : '#57d6ff';
      ctx.beginPath();
      ctx.arc(gx, gy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Spotted AI Enemies
    for (const e of params.enemies) {
      if (!e.alive || !e.spotted) continue;
      const [ex, ey] = toRadar(e.position.x, e.position.z);
      ctx.fillStyle = '#ff4747';
      ctx.fillRect(ex - 2.6, ey - 2.6, 5.2, 5.2);
    }

    // PvP Bots
    for (const b of params.pvpBots || []) {
      if (!b.alive) continue;
      const friendly = params.mpMode === 'tdm' && b.mpTeam === params.localTeam;
      if (!friendly && !b.spotted) continue;
      const [bx, by] = toRadar(b.position.x, b.position.z);
      ctx.fillStyle = friendly ? '#57d6ff' : '#ff4747';
      ctx.beginPath();
      ctx.arc(bx, by, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Remote Human Operators
    for (const rp of params.remotePlayers || []) {
      if (!rp.alive && !rp.downed) continue;
      const friendly = params.mpMode === 'coop' || (params.mpMode === 'tdm' && rp.team === params.localTeam);
      if (!friendly && !rp.spotted) continue;
      const [rx, ry] = toRadar(rp.position.x, rp.position.z);
      ctx.fillStyle = friendly ? '#58ff95' : '#ff4747';
      ctx.beginPath();
      ctx.arc(rx, ry, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player FOV cone & arrow at center
    ctx.fillStyle = 'rgba(87, 214, 255, 0.16)';
    ctx.beginPath();
    ctx.moveTo(half, half);
    ctx.arc(half, half, 34, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(half, half - 6);
    ctx.lineTo(half + 4.5, half + 4);
    ctx.lineTo(half - 4.5, half + 4);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  private updateWorldMarkers(params: {
    camera: THREE.PerspectiveCamera;
    playerPos: THREE.Vector3;
    ghosts: SoldierEntity[];
    enemies: SoldierEntity[];
    objectives: ObjectiveState[];
    orderMarkerPos: THREE.Vector3 | null;
    orderMarkerLabel: string;
    remotePlayers?: RemotePlayerEntity[];
    mpMode?: MultiplayerMode | null;
    localTeam?: MultiplayerTeam;
    dangerGrenades?: THREE.Vector3[];
    pvpBots?: (SoldierEntity & { mpTeam: MultiplayerTeam })[];
  }): void {
    const items: WorldMarkerItem[] = [];

    for (const g of params.ghosts) {
      if (!g.alive) continue;
      items.push({
        id: `m_${g.id}`,
        kind: 'ghost',
        worldPos: g.position.clone().add(new THREE.Vector3(0, 2.15, 0)),
        label: g.downed ? `${g.callsign} [REVIVE H]` : g.callsign,
      });
    }

    for (const rp of params.remotePlayers || []) {
      if (!rp.alive && !rp.downed) continue;
      const isFriendly =
        params.mpMode === 'coop' || (params.mpMode === 'tdm' && rp.team === params.localTeam);
      if (isFriendly) {
        items.push({
          id: `m_rp_${rp.id}`,
          kind: 'ghost',
          worldPos: rp.position.clone().add(new THREE.Vector3(0, 2.15, 0)),
          label: rp.downed ? `${rp.callsign} [REVIVE H]` : rp.callsign,
        });
      } else if (rp.spotted) {
        items.push({
          id: `m_rp_${rp.id}`,
          kind: 'enemy',
          worldPos: rp.position.clone().add(new THREE.Vector3(0, 2.15, 0)),
          label: rp.callsign,
        });
      }
    }

    for (const e of params.enemies) {
      if (!e.alive || !e.spotted) continue;
      items.push({
        id: `m_${e.id}`,
        kind: 'enemy',
        worldPos: e.position.clone().add(new THREE.Vector3(0, 2.05, 0)),
        label: e.role === 'sniper' ? 'SNIPER' : e.role === 'heavy' ? 'HEAVY' : 'HOSTILE',
      });
    }

    for (const obj of params.objectives) {
      if (!obj.active || obj.completed) continue;
      items.push({
        id: `m_obj_${obj.def.id}`,
        kind: 'objective',
        worldPos: new THREE.Vector3(obj.def.position[0], obj.def.position[1] + 2.2, obj.def.position[2]),
        label: obj.def.kind === 'extract' ? 'EXTRACT LZ' : 'OBJECTIVE',
      });
    }

    if (params.orderMarkerPos) {
      items.push({
        id: 'm_order',
        kind: 'order',
        worldPos: params.orderMarkerPos.clone().add(new THREE.Vector3(0, 2.6, 0)),
        label: params.orderMarkerLabel,
      });
    }

    for (const b of params.pvpBots || []) {
      if (!b.alive) continue;
      const friendly = params.mpMode === 'tdm' && b.mpTeam === params.localTeam;
      if (friendly || b.spotted) {
        items.push({
          id: `m_bot_${b.id}`,
          kind: friendly ? 'ghost' : 'enemy',
          worldPos: b.position.clone().add(new THREE.Vector3(0, 2.1, 0)),
          label: b.callsign,
        });
      }
    }

    (params.dangerGrenades || []).forEach((gp, idx) => {
      if (params.playerPos.distanceTo(gp) < 16) {
        items.push({
          id: `m_frag_${idx}`,
          kind: 'grenade',
          worldPos: gp.clone().add(new THREE.Vector3(0, 0.55, 0)),
          label: 'FRAG!',
        });
      }
    });

    const activeIds = new Set<string>();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const camDir = new THREE.Vector3();
    params.camera.getWorldDirection(camDir);

    for (const item of items) {
      activeIds.add(item.id);
      let el = this.markerPool.get(item.id);
      if (!el) {
        el = document.createElement('div');
        el.className = `world-marker ${item.kind}`;
        el.innerHTML = `<div class="wm-diamond"></div><div class="wm-label"></div>`;
        this.worldLayer.appendChild(el);
        this.markerPool.set(item.id, el);
      }

      const toObj = item.worldPos.clone().sub(params.camera.position);
      const inFront = toObj.dot(camDir) > 0.1;
      const proj = item.worldPos.clone().project(params.camera);
      const dist = Math.round(params.playerPos.distanceTo(item.worldPos));

      if (!inFront || proj.x < -1.05 || proj.x > 1.05 || proj.y < -1.05 || proj.y > 1.05) {
        // Keep active objectives clamped to screen edge so player always knows where to go!
        if (item.kind === 'objective') {
          let sx = proj.x;
          let sy = proj.y;
          if (!inFront) {
            sx = -sx;
            sy = -0.92;
          }
          const cx = Math.max(40, Math.min(w - 40, (sx * 0.5 + 0.5) * w));
          const cy = Math.max(60, Math.min(h - 60, (-sy * 0.5 + 0.5) * h));
          el.style.display = 'flex';
          el.style.left = `${cx}px`;
          el.style.top = `${cy}px`;
          el.querySelector('.wm-label')!.textContent = `${item.label} ${dist}M`;
        } else {
          el.style.display = 'none';
        }
        continue;
      }

      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h;
      el.style.display = 'flex';
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.querySelector('.wm-label')!.textContent = `${item.label} ${dist}M`;
    }

    // Prune unused markers
    for (const [id, el] of this.markerPool.entries()) {
      if (!activeIds.has(id)) {
        el.remove();
        this.markerPool.delete(id);
      }
    }
  }

  public setTacMapOpen(
    open: boolean,
    mission: MissionDef,
    selectedGhost: string | 'all',
    ghosts: SoldierEntity[],
    onSelectGhost: (id: string | 'all') => void
  ): void {
    this.tacmapOverlay.classList.toggle('hidden', !open);
    if (!open) return;
    this.tacmapMissionName.textContent = `${mission.code}: ${mission.title}`;

    const btnList: { id: string | 'all'; label: string }[] = [
      { id: 'all', label: 'ALL GHOSTS' },
      ...ghosts.map((g) => ({ id: g.id, label: g.callsign })),
    ];
    this.tacmapSquadBtns.innerHTML = btnList
      .map(
        (b) =>
          `<button class="tac-cmd-btn ${selectedGhost === b.id ? 'active' : ''}" data-sel-ghost="${b.id}">${b.label}</button>`
      )
      .join('');
    this.tacmapSquadBtns.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => {
        onSelectGhost(btn.dataset.selGhost as string | 'all');
        this.tacmapSquadBtns.querySelectorAll('button').forEach((x) => x.classList.remove('active'));
        btn.classList.add('active');
      };
    });
  }

  public renderTacMap(
    mission: MissionDef,
    playerPos: THREE.Vector3,
    playerYaw: number,
    ghosts: SoldierEntity[],
    enemies: SoldierEntity[],
    objectives: ObjectiveState[],
    uavActive: boolean,
    remotePlayers: RemotePlayerEntity[] = [],
    mpMode: MultiplayerMode | null = null,
    localTeam: MultiplayerTeam = 'ghost',
    roomState: RoomState | null = null
  ): void {
    if (this.tacmapOverlay.classList.contains('hidden')) return;
    const ctx = this.tacmapCtx;
    const cw = this.tacmapCanvas.width;
    const ch = this.tacmapCanvas.height;
    const { minX, maxX, minZ, maxZ } = mission.bounds;

    const toMapX = (x: number) => ((x - minX) / (maxX - minX)) * cw;
    const toMapY = (z: number) => ((z - minZ) / (maxZ - minZ)) * ch;

    ctx.fillStyle = '#05101a';
    ctx.fillRect(0, 0, cw, ch);

    // Tactical grid lines
    ctx.strokeStyle = 'rgba(87,214,255,0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 10; i++) {
      const p = (i / 10) * cw;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, ch);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(cw, p);
      ctx.stroke();
    }

    // Roads
    ctx.fillStyle = 'rgba(87, 150, 185, 0.16)';
    for (const r of mission.roads) {
      const rx = toMapX(r.x - r.w / 2);
      const ry = toMapY(r.z - r.d / 2);
      const rw = (r.w / (maxX - minX)) * cw;
      const rd = (r.d / (maxZ - minZ)) * ch;
      ctx.fillRect(rx, ry, rw, rd);
    }

    // Buildings
    ctx.fillStyle = 'rgba(42, 92, 122, 0.55)';
    ctx.strokeStyle = 'rgba(87, 214, 255, 0.5)';
    ctx.lineWidth = 1.5;
    for (const b of mission.buildings) {
      const bx = toMapX(b.x - b.w / 2);
      const by = toMapY(b.z - b.d / 2);
      const bw = (b.w / (maxX - minX)) * cw;
      const bd = (b.d / (maxZ - minZ)) * ch;
      ctx.fillRect(bx, by, bw, bd);
      ctx.strokeRect(bx, by, bw, bd);
    }

    // UAV radar sweep ring
    if (uavActive) {
      const rad = ((performance.now() * 0.18) % 320) + 10;
      ctx.strokeStyle = 'rgba(88, 255, 149, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cw / 2, ch / 2, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Objectives
    for (const obj of objectives) {
      if (obj.completed) continue;
      const ox = toMapX(obj.def.position[0]);
      const oy = toMapY(obj.def.position[2]);
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = obj.active ? '#ffbe46' : 'rgba(255,190,70,0.4)';
      ctx.fillRect(-7, -7, 14, 14);
      ctx.restore();
    }

    // Spotted Enemies
    for (const e of enemies) {
      if (!e.alive || !e.spotted) continue;
      const ex = toMapX(e.position.x);
      const ey = toMapY(e.position.z);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ff4747';
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
    }

    // Ghosts + order lines
    for (const g of ghosts) {
      if (!g.alive) continue;
      const gx = toMapX(g.position.x);
      const gy = toMapY(g.position.z);
      if (g.targetPos) {
        ctx.strokeStyle = 'rgba(87, 214, 255, 0.65)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(toMapX(g.targetPos.x), toMapY(g.targetPos.z));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = g.downed ? '#ff4747' : '#57d6ff';
      ctx.beginPath();
      ctx.arc(gx, gy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d6f5ff';
      ctx.font = '11px monospace';
      ctx.fillText(g.callsign, gx + 9, gy + 4);
    }

    // Remote Multiplayer Operators
    for (const rp of remotePlayers) {
      if (!rp.alive && !rp.downed) continue;
      const isFriendly = mpMode === 'coop' || (mpMode === 'tdm' && rp.team === localTeam);
      if (!isFriendly && !rp.spotted) continue;
      const rx = toMapX(rp.position.x);
      const ry = toMapY(rp.position.z);
      if (isFriendly) {
        ctx.fillStyle = rp.downed ? '#ff4747' : '#58ff95';
        ctx.beginPath();
        ctx.arc(rx, ry, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e8fff0';
        ctx.font = '11px monospace';
        ctx.fillText(rp.callsign, rx + 9, ry + 4);
      } else {
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#ff4747';
        ctx.fillRect(-6, -6, 12, 12);
        ctx.restore();
      }
    }

    // Player cone + marker
    const px = toMapX(playerPos.x);
    const py = toMapY(playerPos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 56, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 7);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Update sidebar objective list & MP Scoreboard
    this.tacmapObjectives.innerHTML =
      objectives.length > 0
        ? objectives.map((o) => `<li class="${o.completed ? 'done' : ''}">${o.def.title}</li>`).join('')
        : `<li>${mpMode === 'tdm' ? 'TEAM DEATHMATCH' : 'FREE-FOR-ALL'} — GOAL: ${roomState?.scoreLimit ?? 15} KILLS</li>`;

    if (this.tacScoreboardEl) {
      if (roomState) {
        const sorted = [...roomState.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
        this.tacScoreboardEl.classList.remove('hidden');
        this.tacScoreboardEl.innerHTML =
          `<h3>MULTIPLAYER SCOREBOARD (${roomState.code})</h3>` +
          `<div class="sb-table">` +
          `<div class="sb-row sb-head"><span>OPERATOR</span><span>K</span><span>D</span><span>HS</span></div>` +
          sorted
            .map(
              (p) =>
                `<div class="sb-row ${p.team === 'rebel' ? 'sb-rebel' : 'sb-ghost'}"><span>${p.callsign}</span><span>${p.kills}</span><span>${p.deaths}</span><span>${p.headshots}</span></div>`
            )
            .join('') +
          `</div>`;
      } else {
        this.tacScoreboardEl.classList.add('hidden');
      }
    }
  }

  public mapCanvasPointToWorld(mission: MissionDef, clientX: number, clientY: number): THREE.Vector3 {
    const rect = this.tacmapCanvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    const x = mission.bounds.minX + nx * (mission.bounds.maxX - mission.bounds.minX);
    const z = mission.bounds.minZ + ny * (mission.bounds.maxZ - mission.bounds.minZ);
    return new THREE.Vector3(x, 0, z);
  }

  public showDebrief(stats: MissionStats, hasNextMission: boolean): void {
    const overlay = document.getElementById('debrief-overlay')!;
    overlay.classList.remove('hidden');
    document.getElementById('debrief-eyebrow')!.textContent = stats.victory
      ? 'OPERATION COMPLETE // GHOST RECON'
      : 'OPERATION FAILED // KIA';
    document.getElementById('debrief-title')!.textContent = stats.victory
      ? 'MISSION ACCOMPLISHED'
      : 'CAPTAIN MITCHELL DOWN';
    document.getElementById('debrief-desc')!.textContent = stats.victory
      ? 'Mexico City sector secured. All Ghost Recon tactical objectives confirmed complete.'
      : 'Ghost Lead neutralized in action. Reassess cover routes and squad suppression before redeploying.';

    const acc = stats.shotsFired > 0 ? Math.round((stats.shotsHit / stats.shotsFired) * 100) : 0;
    const mins = Math.floor(stats.timeSeconds / 60);
    const secs = Math.floor(stats.timeSeconds % 60);
    document.getElementById('debrief-stats')!.innerHTML = `
      <div class="stat-box"><div class="st-lbl">HOSTILES NEUTRALIZED</div><div class="st-val">${stats.kills}</div></div>
      <div class="stat-box"><div class="st-lbl">HEADSHOTS</div><div class="st-val">${stats.headshots}</div></div>
      <div class="stat-box"><div class="st-lbl">ACCURACY</div><div class="st-val">${acc}%</div></div>
      <div class="stat-box"><div class="st-lbl">MISSION TIME</div><div class="st-val">${mins}:${String(secs).padStart(2, '0')}</div></div>
      <div class="stat-box"><div class="st-lbl">OBJECTIVES</div><div class="st-val">${stats.objectivesDone}/${stats.objectivesTotal}</div></div>
      <div class="stat-box"><div class="st-lbl">GHOSTS STANDING</div><div class="st-val">${stats.ghostsStanding}/3</div></div>
    `;
    const nextBtn = document.getElementById('btn-next-mission')!;
    nextBtn.classList.toggle('hidden', !stats.victory || !hasNextMission);
  }

  public showMpMatchOver(
    title: string,
    subtitle: string,
    players: RoomState['players']
  ): void {
    const overlay = document.getElementById('debrief-overlay')!;
    overlay.classList.remove('hidden');
    document.getElementById('debrief-eyebrow')!.textContent = 'MULTIPLAYER AFTER ACTION REPORT';
    document.getElementById('debrief-title')!.textContent = title;
    document.getElementById('debrief-desc')!.textContent = subtitle;
    const sorted = [...players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    document.getElementById('debrief-stats')!.innerHTML = `
      <div class="sb-table" style="grid-column: 1 / -1">
        <div class="sb-row sb-head"><span>OPERATOR</span><span>TEAM</span><span>K</span><span>D</span><span>HS</span></div>
        ${sorted
          .map(
            (p) =>
              `<div class="sb-row ${p.team === 'rebel' ? 'sb-rebel' : 'sb-ghost'}"><span>${p.callsign}</span><span>${p.team.toUpperCase()}</span><span>${p.kills}</span><span>${p.deaths}</span><span>${p.headshots}</span></div>`
          )
          .join('')}
      </div>
    `;
    document.getElementById('btn-next-mission')!.classList.add('hidden');
  }
}
