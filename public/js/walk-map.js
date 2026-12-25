// Lightweight zero-dependency Slippy Tile Map (Amap @2x Chinese street/park tiles + OSM fallback)
// Supports real GPS tracking, glowing route polyline, smooth touch pan, zoom, and 1-tap Amap/Baidu nearby park navigation.

const TILE_SIZE = 256;

function lngToTileX(lng, zoom) {
  return ((lng + 180) / 360) * Math.pow(2, zoom);
}

function latToTileY(lat, zoom) {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, zoom);
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// WGS-84 to GCJ-02 (Mars coordinates) so GPS pin aligns accurately on Amap Chinese tiles!
export function wgs84ToGcj02(lat, lng) {
  if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271) {
    return { lat, lng };
  }
  const a = 6378245.0;
  const ee = 0.00669342162296594323;
  const x = lng - 105.0;
  const y = lat - 35.0;
  let dLat = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  dLat += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  dLat += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  dLat += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;

  let dLng = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  dLng += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  dLng += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  dLng += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;

  const radLat = (lat / 180.0) * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - ee * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((a * (1 - ee)) / (magic * sqrtMagic)) * Math.PI);
  dLng = (dLng * 180.0) / ((a / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return { lat: lat + dLat, lng: lng + dLng };
}

export class WalkMapView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    // Default centered on Shanghai Changning park belt until real GPS locks
    this.center = { lat: 31.2135, lng: 121.4185 };
    this.userPos = null;
    this.zoom = 16;
    this.pathPoints = [];
    this.tileCache = new Map();
    this.dragging = false;
    this.dragStart = null;
    this.centerStart = null;
    this._bindInteractions();
    this.resize();
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  setCenter(lat, lng, zoom = this.zoom) {
    this.center = { lat, lng };
    this.zoom = Math.max(13, Math.min(18, zoom));
    this.render();
  }

  setUserPosition(lat, lng, recenter = false) {
    this.userPos = { lat, lng };
    if (recenter) this.center = { lat, lng };
    this.render();
  }

  setPath(points) {
    this.pathPoints = points || [];
    this.render();
  }

  zoomBy(delta) {
    this.zoom = Math.max(13, Math.min(18, this.zoom + delta));
    this.render();
  }

  _tileUrl(x, y, z) {
    const sub = ((x + y) % 4) + 1;
    // Amap crisp @2x vector map tile (loads instantaneously in China, zero key)
    return `https://webrd0${sub}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x=${x}&y=${y}&z=${z}`;
  }

  _getTile(x, y, z) {
    const key = `${z}/${x}/${y}`;
    if (this.tileCache.has(key)) return this.tileCache.get(key);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const entry = { img, loaded: false };
    this.tileCache.set(key, entry);
    if (this.tileCache.size > 120) {
      const firstKey = this.tileCache.keys().next().value;
      this.tileCache.delete(firstKey);
    }
    img.onload = () => {
      entry.loaded = true;
      this.render();
    };
    img.onerror = () => {
      // Fallback to OSM tile if Amap unreachable
      if (!img.dataset.fallback) {
        img.dataset.fallback = '1';
        img.src = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
      }
    };
    img.src = this._tileUrl(x, y, z);
    return entry;
  }

  _latLngToScreen(lat, lng) {
    const cx = lngToTileX(this.center.lng, this.zoom);
    const cy = latToTileY(this.center.lat, this.zoom);
    const px = lngToTileX(lng, this.zoom);
    const py = latToTileY(lat, this.zoom);
    return {
      x: this.width / 2 + (px - cx) * TILE_SIZE,
      y: this.height / 2 + (py - cy) * TILE_SIZE,
    };
  }

  render() {
    if (!this.ctx || !this.width || !this.height) return;
    const ctx = this.ctx;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    ctx.fillStyle = isDark ? '#141B29' : '#EBF0F5';
    ctx.fillRect(0, 0, this.width, this.height);

    const cx = lngToTileX(this.center.lng, this.zoom);
    const cy = latToTileY(this.center.lat, this.zoom);
    const halfTilesX = Math.ceil(this.width / TILE_SIZE / 2) + 1;
    const halfTilesY = Math.ceil(this.height / TILE_SIZE / 2) + 1;
    const baseTileX = Math.floor(cx);
    const baseTileY = Math.floor(cy);
    const maxTile = Math.pow(2, this.zoom);

    ctx.save();
    if (isDark) {
      ctx.filter = 'brightness(0.76) contrast(1.06) saturate(0.82)';
    }
    for (let dx = -halfTilesX; dx <= halfTilesX; dx++) {
      for (let dy = -halfTilesY; dy <= halfTilesY; dy++) {
        const tx = ((baseTileX + dx) % maxTile + maxTile) % maxTile;
        const ty = baseTileY + dy;
        if (ty < 0 || ty >= maxTile) continue;
        const drawX = Math.round(this.width / 2 + (baseTileX + dx - cx) * TILE_SIZE);
        const drawY = Math.round(this.height / 2 + (ty - cy) * TILE_SIZE);
        const tile = this._getTile(tx, ty, this.zoom);
        if (tile.loaded) {
          ctx.drawImage(tile.img, drawX, drawY, TILE_SIZE, TILE_SIZE);
        } else {
          ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.05)';
          ctx.strokeRect(drawX, drawY, TILE_SIZE, TILE_SIZE);
        }
      }
    }
    ctx.restore();

    // Draw glowing walk polyline
    if (this.pathPoints.length >= 2) {
      ctx.save();
      ctx.beginPath();
      this.pathPoints.forEach((pt, idx) => {
        const s = this._latLngToScreen(pt.lat, pt.lng);
        if (idx === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.strokeStyle = 'rgba(45, 154, 103, 0.28)';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.strokeStyle = '#2D9A67';
      ctx.lineWidth = 5;
      ctx.stroke();

      // Start marker
      const startPt = this._latLngToScreen(this.pathPoints[0].lat, this.pathPoints[0].lng);
      ctx.beginPath();
      ctx.arc(startPt.x, startPt.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#2D9A67';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    // Draw live user location dot
    const pin = this.userPos || this.center;
    const sp = this._latLngToScreen(pin.lat, pin.lng);
    ctx.save();
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 18, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(75, 123, 245, 0.22)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#4B7BF5';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  _bindInteractions() {
    const startDrag = (clientX, clientY) => {
      this.dragging = true;
      this.dragStart = { x: clientX, y: clientY };
      this.centerStart = {
        tx: lngToTileX(this.center.lng, this.zoom),
        ty: latToTileY(this.center.lat, this.zoom),
      };
    };
    const moveDrag = (clientX, clientY) => {
      if (!this.dragging || !this.dragStart) return;
      const dx = (clientX - this.dragStart.x) / TILE_SIZE;
      const dy = (clientY - this.dragStart.y) / TILE_SIZE;
      const newTx = this.centerStart.tx - dx;
      const newTy = this.centerStart.ty - dy;
      const n = Math.pow(2, this.zoom);
      const lng = (newTx / n) * 360 - 180;
      const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * newTy) / n)));
      const lat = (latRad * 180) / Math.PI;
      this.center = { lat: Math.max(-80, Math.min(80, lat)), lng };
      this.render();
    };
    const endDrag = () => {
      this.dragging = false;
    };

    this.canvas.addEventListener('mousedown', (e) => startDrag(e.clientX, e.clientY));
    window.addEventListener('mousemove', (e) => moveDrag(e.clientX, e.clientY));
    window.addEventListener('mouseup', endDrag);

    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1) {
          startDrag(e.touches[0].clientX, e.touches[0].clientY);
        }
      },
      { passive: true }
    );
    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length === 1 && this.dragging) {
          e.preventDefault();
          moveDrag(e.touches[0].clientX, e.touches[0].clientY);
        }
      },
      { passive: false }
    );
    this.canvas.addEventListener('touchend', endDrag, { passive: true });
  }
}

export const MAP_WALK_PRESETS = [
  { id: 'park', label: '附近公园', keyword: '公园', desc: '晒太阳吸氧 · 降皮质醇' },
  { id: 'greenway', label: '绿道 / 河滨步道', keyword: '绿道 步道', desc: '饭后慢走 20 分钟稳血糖' },
  { id: 'market', label: '附近菜场 / 生鲜', keyword: '菜市场 盒马', desc: '散步顺路买今晚大菜' },
];

export async function fetchLiveAirAndWeather(lat, lng) {
  try {
    const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lng}&current=pm2_5,us_aqi`;
    const wUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,wind_speed_10m`;
    const [aq, w] = await Promise.all([
      fetch(aqUrl).then((r) => r.json()),
      fetch(wUrl).then((r) => r.json()),
    ]);
    const pm25 = aq?.current?.pm2_5 != null ? Math.round(aq.current.pm2_5 * 10) / 10 : null;
    const aqi = aq?.current?.us_aqi != null ? Math.round(aq.current.us_aqi) : null;
    const temp = w?.current?.temperature_2m != null ? Math.round(w.current.temperature_2m * 10) / 10 : null;

    let grade = '良';
    let advice = '适合去附近公园或滨水步道走 15–20 分钟';
    if (pm25 != null) {
      if (pm25 <= 20) {
        grade = '优';
        advice = '空气很干净！非常适合出门大步走晒太阳';
      } else if (pm25 <= 35) {
        grade = '良';
        advice = '空气良好，优先选附近树多水多的公园避开主干道';
      } else if (pm25 <= 55) {
        grade = '轻度敏感';
        advice = '空气略沉，建议选绿化密集公园短走 15 分钟';
      } else {
        grade = '偏高';
        advice = '今日 PM2.5 偏高，建议戴口罩或改室内拉伸';
      }
    }
    return { ok: true, pm25, aqi, temp, grade, advice };
  } catch {
    return { ok: false };
  }
}

export function openNearbyInMapApp(keyword, provider = 'amap') {
  const isMobile = /Android|iPhone|iPad|iPod|HarmonyOS/i.test(navigator.userAgent);
  const enc = encodeURIComponent(keyword);
  if (provider === 'baidu') {
    const url = isMobile
      ? `baidumap://map/place/search?query=${enc}&src=com.dashuikitchen.app`
      : `https://map.baidu.com/search/${enc}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  // Amap (高德地图)
  const url = isMobile
    ? `androidamap://arroundpoi?sourceApplication=dashuikitchen&keywords=${enc}&dev=0`
    : `https://ditu.amap.com/search?query=${enc}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}
