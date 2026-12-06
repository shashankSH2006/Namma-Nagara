import 'leaflet/dist/leaflet.css';
import L from './leafletGlobal.js';
import 'leaflet.heat';
import { useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, Circle, CircleMarker, Popup, useMap, useMapEvents } from 'react-leaflet';
import { Link } from 'react-router-dom';
import { STATUS_STYLES } from '../../lib/format.js';
import { StatusBadge } from '../ui.jsx';
import { usePaths } from '../../lib/paths.js';

export const DEFAULT_CENTER = { lat: 12.9716, lng: 77.5946 };

export function pinIcon(color, { size = 30, highlight = false } = {}) {
  const ring = highlight ? `<circle cx="16" cy="14" r="13" fill="none" stroke="#0b2545" stroke-width="2.5"/>` : '';
  return L.divIcon({
    className: 'nn-pin',
    iconSize: [size, size * 1.25],
    iconAnchor: [size / 2, size * 1.2],
    popupAnchor: [0, -size],
    html: `<svg viewBox="0 0 32 40" width="${size}" height="${size * 1.25}" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.3))">
      <path d="M16 1C8.3 1 2 7.1 2 14.7 2 25 16 39 16 39s14-14 14-24.3C30 7.1 23.7 1 16 1z" fill="${color}" stroke="#fff" stroke-width="2"/>
      <circle cx="16" cy="14.5" r="5" fill="#fff"/>${ring}</svg>`,
  });
}

export const statusColor = (s) => STATUS_STYLES[s]?.dot || '#64748b';

const TILES = {
  osm: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  esri: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
  },
};

/**
 * OpenStreetMap tiles. OSM serves an "Access blocked" image when a request has no Referer, so the tile
 * requests explicitly send the site origin. If OSM tiles fail to load, it switches to Esri street tiles.
 */
function SmartTiles() {
  const [provider, setProvider] = useState('osm');
  const errors = useRef(0);
  const t = TILES[provider];
  return (
    <TileLayer
      key={provider}
      url={t.url}
      attribution={t.attribution}
      maxZoom={19}
      referrerPolicy="strict-origin-when-cross-origin"
      eventHandlers={{
        tileerror: () => {
          if (provider === 'osm' && ++errors.current >= 3) setProvider('esri');
        },
      }}
    />
  );
}

/** Leaflet must be told when its box changes size, otherwise it draws grey/missing tiles. */
function AutoResize() {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    const fix = () => map.invalidateSize({ pan: false });
    const t = setTimeout(fix, 150);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fix) : null;
    ro?.observe(el);
    window.addEventListener('resize', fix);
    return () => { clearTimeout(t); ro?.disconnect(); window.removeEventListener('resize', fix); };
  }, [map]);
  return null;
}

/** Base map with tiles and the dashed service-area boundary. */
export function BaseMap({ center, radius, zoom = 11, height = 480, children, className = '' }) {
  const c = center || DEFAULT_CENTER;
  return (
    <div className={`relative isolate overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 ${className}`} style={{ height }}>
      <MapContainer center={[c.lat, c.lng]} zoom={zoom} minZoom={2} scrollWheelZoom={false} className="h-full w-full">
        <SmartTiles />
        <AutoResize />
        <EnableScrollZoomOnFocus />
        {radius && (
          <Circle center={[c.lat, c.lng]} radius={radius} interactive={false}
            pathOptions={{ color: '#0d8276', weight: 1.5, dashArray: '6 6', fillColor: '#14a191', fillOpacity: 0.03 }} />
        )}
        {children}
      </MapContainer>
    </div>
  );
}

/** Scroll-zoom only after the user clicks the map, so scrolling the page never gets "stuck" in a map. */
function EnableScrollZoomOnFocus() {
  const map = useMap();
  useEffect(() => {
    const on = () => map.scrollWheelZoom.enable();
    const off = () => map.scrollWheelZoom.disable();
    map.on('click', on);
    map.on('mouseout', off);
    return () => { map.off('click', on); map.off('mouseout', off); };
  }, [map]);
  return null;
}

/** Complaint markers as clean coloured dots (pins overlapped badly when many complaints share a spot). */
export function ComplaintMarkers({ items, highlightCode, catLabel }) {
  const paths = usePaths();
  return items.map((it) => {
    const strong = it.mine || it.complaint_code === highlightCode;
    return (
    <CircleMarker key={it.complaint_code} center={[it.latitude, it.longitude]} radius={strong ? 9 : 7}
      pathOptions={{ color: strong ? '#0b2545' : '#ffffff', weight: strong ? 3 : 2, fillColor: statusColor(it.status), fillOpacity: 0.95 }}>
      <Popup>
        <div className="min-w-[200px] space-y-1.5 font-sans">
          <p className="text-xs font-bold tracking-wide text-navy-700">{it.complaint_code}</p>
          {it.title && <p className="text-sm font-semibold text-slate-800">{it.title}</p>}
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={it.status} />
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{it.category_label || catLabel?.(it.category)}</span>
          </div>
          <p className="text-xs text-slate-500">{it.location_text}</p>
          {it.department_name && <p className="text-xs text-slate-500">Dept: {it.department_name}</p>}
          {it.is_synthetic ? <p className="text-[11px] text-slate-400">Sample data · approximate location</p> : null}
          {it.can_open ? (
            <Link to={paths.complaint(it.complaint_code)} className="inline-block pt-1 text-xs font-bold text-brand-600">
              View details →
            </Link>
          ) : (
            <p className="pt-1 text-[11px] text-slate-400">Details are private to the reporter.</p>
          )}
        </div>
      </Popup>
    </CircleMarker>
    );
  });
}

export function HeatLayer({ points, gradient, radius = 30 }) {
  const map = useMap();
  useEffect(() => {
    if (!points.length) return undefined;
    const layer = L.heatLayer(points, { radius, blur: 22, maxZoom: 17, minOpacity: 0.35, gradient });
    layer.addTo(map);
    return () => map.removeLayer(layer);
  }, [map, points, gradient, radius]);
  return null;
}

export function ClickToPick({ onPick }) {
  useMapEvents({ click: (e) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }) });
  return null;
}

export function FlyTo({ point, zoom }) {
  const map = useMap();
  useEffect(() => {
    if (point) map.flyTo([point.lat, point.lng], zoom || map.getZoom(), { duration: 0.6 });
  }, [map, point, zoom]);
  return null;
}

export function Legend({ statuses }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
      {statuses.map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: statusColor(s) }} /> {s}
        </span>
      ))}
    </div>
  );
}
