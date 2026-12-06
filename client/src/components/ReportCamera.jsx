import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';

import { tagJpeg } from '../lib/geotag.js';

export default function ReportCamera({ onCapture, hasPhoto }) {
  const video = useRef(null);
  const stream = useRef(null);
  const active = useRef(true);
  const busy = useRef(false);
  const [stage, setStage] = useState('idle');
  const [error, setError] = useState('');
  function stop() {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
  }
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; stop(); };
  }, []);
  async function open() {
    if (busy.current) return;
    busy.current = true;
    setError(''); setStage('opening');
    try {
      if (!navigator.mediaDevices?.getUserMedia || !navigator.geolocation)
        throw Error('Open the site over HTTPS or localhost to use the camera and location.');
      const feed = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!active.current) { feed.getTracks().forEach(track => track.stop()); return; }
      stream.current = feed;
      video.current.srcObject = feed;
      video.current.play().catch(() => {});
      setStage('camera');
    } catch (e) { stop(); if (active.current) { setStage('idle'); setError(e.name === 'NotAllowedError' ? 'Allow Camera in this site’s browser permissions, then tap Take photo again.' : e.name === 'NotReadableError' ? 'Close other apps using the camera, then retry.' : e.message || 'Camera unavailable. Check permissions.'); } }
    finally { busy.current = false; }
  }
  async function capture() {
    if (busy.current) return;
    busy.current = true;
    setStage('locating'); setError('');
    try {
      const frame = video.current;
      if (!frame.videoWidth) throw Error('Wait for the camera preview and try again.');
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1600 / Math.max(frame.videoWidth, frame.videoHeight));
      canvas.width = Math.round(frame.videoWidth * scale);
      canvas.height = Math.round(frame.videoHeight * scale);
      canvas.getContext('2d').drawImage(frame, 0, 0, canvas.width, canvas.height);
      const capturedAt = new Date().toISOString();
      const pos = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve,
        err => reject(Error(err.code === 1 ? 'Allow Location in site permissions, then capture again.' : 'No location fix yet. Enable device location and capture again.')),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }));
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .85));
      if (!active.current) return;
      if (!blob) throw Error('Could not save the camera frame. Try again.');
      onCapture(tagJpeg(blob, pos.coords.latitude, pos.coords.longitude), {
        lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy,
        capturedAt,
      });
      stop(); setStage('idle');
    } catch (e) { if (active.current) { setError(e.message); setStage('camera'); } }
    finally { busy.current = false; }
  }
  return <div className="space-y-2">
    <video ref={video} muted playsInline hidden={stage === 'idle'} aria-label="Live camera preview" className="max-h-72 w-full rounded-xl object-contain" />
    {stage === 'idle' ? <button type="button" className="btn-outline" onClick={open}><Camera className="h-4 w-4" /> {hasPhoto ? 'Retake photo' : 'Take photo'}</button>
      : <button type="button" className="btn-brand" disabled={stage !== 'camera'} onClick={capture}>{stage === 'locating' ? 'Getting capture location…' : stage === 'opening' ? 'Opening camera…' : 'Capture photo'}</button>}
    {error && <p role="alert" className="field-error">{error}</p>}
  </div>;
}
