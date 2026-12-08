import React, { useState, useEffect, useRef, useCallback } from 'react';
import JSZip from 'jszip';
import toast from 'react-hot-toast';
import {
  Image as ImageIcon,
  Plus,
  Trash2,
  Copy,
  Download,
  Archive,
  Sparkles,
  Globe,
  Upload,
  ChevronLeft,
  ChevronRight,
  Eye,
  Smartphone,
  Sliders,
  Type,
  Palette,
  Layout,
  RefreshCw
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { decodeHtmlEntities } from '../lib/format';
import { findProject, getProjectUrlSegment } from '../lib/projectUtils';

const STORE_SIZES = [
  { id: 'iphone-69', label: 'iPhone 6.9"', width: 1320, height: 2868 },
  { id: 'iphone-67', label: 'iPhone 6.7"', width: 1290, height: 2796 },
  { id: 'ipad-13', label: 'iPad 13"', width: 2064, height: 2752 },
  { id: 'gplay-phone', label: 'Google Play Phone', width: 1080, height: 1920 }
];

const TEMPLATES = [
  { id: 'top-center', label: 'Top + Centered' },
  { id: 'bottom-bleed', label: 'Bottom + Bleed' },
  { id: 'tilt-hero', label: 'Tilted Hero' },
  { id: 'frameless', label: 'Frameless Card' }
];

const BG_PRESETS = [
  { name: 'Indigo Glow', type: 'gradient', color1: '#1e1b4b', color2: '#4338ca', angle: 135 },
  { name: 'Oceanic', type: 'gradient', color1: '#0f172a', color2: '#0284c7', angle: 150 },
  { name: 'Sunset', type: 'gradient', color1: '#7c2d12', color2: '#db2777', angle: 135 },
  { name: 'Emerald', type: 'gradient', color1: '#064e3b', color2: '#10b981', angle: 145 },
  { name: 'Midnight', type: 'gradient', color1: '#09090b', color2: '#27272a', angle: 180 },
  { name: 'Clean Light', type: 'solid', color1: '#f8fafc', color2: '#e2e8f0', angle: 180 },
  { name: 'Violet Pop', type: 'gradient', color1: '#4c1d95', color2: '#ec4899', angle: 120 },
  { name: 'Amber Gold', type: 'gradient', color1: '#451a03', color2: '#d97706', angle: 135 }
];

const FONTS = [
  'Inter, system-ui, sans-serif',
  'system-ui, -apple-system, sans-serif',
  'Georgia, serif',
  'Menlo, monospace',
  'Trebuchet MS, sans-serif',
  'Verdana, sans-serif'
];

const LANGUAGES = [
  'Spanish', 'French', 'German', 'Japanese', 'Korean',
  'Portuguese', 'Chinese Simplified', 'Italian', 'Arabic'
];

const DEFAULT_SLIDES = [
  {
    id: 'slide-1',
    headline: 'Track Every Metric',
    subheadline: 'Real-time installs, ratings, and store growth in one view',
    template: 'top-center',
    bgType: 'gradient',
    color1: '#1e1b4b',
    color2: '#4338ca',
    angle: 135,
    textColor: '#ffffff',
    fontFamily: FONTS[0],
    headlineSize: 96,
    subheadlineSize: 44,
    showSubheadline: true,
    showBezel: true,
    deviceScale: 0.78,
    cornerRadius: 48,
    imageDataUrl: null
  },
  {
    id: 'slide-2',
    headline: 'Spot ASO Gaps Fast',
    subheadline: 'Optimize titles, keywords, and conversions effortlessly',
    template: 'tilt-hero',
    bgType: 'gradient',
    color1: '#0f172a',
    color2: '#0284c7',
    angle: 150,
    textColor: '#ffffff',
    fontFamily: FONTS[0],
    headlineSize: 96,
    subheadlineSize: 44,
    showSubheadline: true,
    showBezel: true,
    deviceScale: 0.78,
    cornerRadius: 48,
    imageDataUrl: null
  },
  {
    id: 'slide-3',
    headline: 'Ship With Confidence',
    subheadline: 'Monitor releases and reviews across every market',
    template: 'bottom-bleed',
    bgType: 'gradient',
    color1: '#4c1d95',
    color2: '#ec4899',
    angle: 120,
    textColor: '#ffffff',
    fontFamily: FONTS[0],
    headlineSize: 96,
    subheadlineSize: 44,
    showSubheadline: true,
    showBezel: true,
    deviceScale: 0.82,
    cornerRadius: 48,
    imageDataUrl: null
  }
];

function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function renderSlideToCanvas(canvas, slide, size, loadedImg) {
  const { width, height } = size;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // 1. Background
  if (slide.bgType === 'gradient') {
    const rad = ((slide.angle ?? 135) * Math.PI) / 180;
    const cx = width / 2;
    const cy = height / 2;
    const len = Math.sqrt(width * width + height * height) / 2;
    const grad = ctx.createLinearGradient(
      cx - Math.cos(rad) * len,
      cy - Math.sin(rad) * len,
      cx + Math.cos(rad) * len,
      cy + Math.sin(rad) * len
    );
    grad.addColorStop(0, slide.color1 || '#1e1b4b');
    grad.addColorStop(1, slide.color2 || '#4338ca');
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = slide.color1 || '#0f172a';
  }
  ctx.fillRect(0, 0, width, height);

  // Subtle top radial highlight for depth
  const glow = ctx.createRadialGradient(width * 0.5, height * 0.15, 0, width * 0.5, height * 0.15, width * 0.9);
  glow.addColorStop(0, 'rgba(255,255,255,0.10)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Scale factor relative to 1290px baseline width
  const s = width / 1290;
  const padX = 110 * s;
  const textMaxW = width - padX * 2;
  const isBottomText = slide.template === 'bottom-bleed';

  // 2. Device Frame Geometry
  const deviceW = width * (slide.deviceScale || 0.78);
  const deviceAspect = size.id === 'ipad-13' ? 1.33 : 2.16;
  const deviceH = deviceW * deviceAspect;
  const bezelPad = slide.showBezel && slide.template !== 'frameless' ? 24 * s : 0;
  const outerW = deviceW + bezelPad * 2;
  const outerH = deviceH + bezelPad * 2;
  const outerR = (slide.cornerRadius ?? 48) * s + bezelPad * 0.5;
  const innerR = (slide.cornerRadius ?? 48) * s;

  let deviceCenterX = width / 2;
  let deviceCenterY = isBottomText ? height * 0.36 : height * 0.63;
  let tiltAngle = 0;

  if (slide.template === 'tilt-hero') {
    tiltAngle = -0.07; // ~ -4 deg
    deviceCenterY = height * 0.64;
  } else if (slide.template === 'bottom-bleed') {
    deviceCenterY = outerH * 0.42;
  } else if (slide.template === 'frameless') {
    deviceCenterY = height * 0.61;
  }

  ctx.save();
  ctx.translate(deviceCenterX, deviceCenterY);
  if (tiltAngle !== 0) ctx.rotate(tiltAngle);

  const dx = -outerW / 2;
  const dy = -outerH / 2;

  // Drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 70 * s;
  ctx.shadowOffsetY = 36 * s;
  drawRoundedRect(ctx, dx, dy, outerW, outerH, outerR);
  ctx.fillStyle = slide.showBezel && slide.template !== 'frameless' ? '#0f172a' : 'rgba(15,23,42,0.9)';
  ctx.fill();
  ctx.restore();

  // Outer bezel stroke
  if (slide.showBezel && slide.template !== 'frameless') {
    drawRoundedRect(ctx, dx, dy, outerW, outerH, outerR);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.lineWidth = 4 * s;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.stroke();
  }

  // Screen area
  const sx = dx + bezelPad;
  const sy = dy + bezelPad;
  ctx.save();
  drawRoundedRect(ctx, sx, sy, deviceW, deviceH, innerR);
  ctx.clip();

  if (loadedImg) {
    // Cover fit
    const imgRatio = loadedImg.width / loadedImg.height;
    const boxRatio = deviceW / deviceH;
    let drawW = deviceW;
    let drawH = deviceH;
    let offsetX = sx;
    let offsetY = sy;
    if (imgRatio > boxRatio) {
      drawW = deviceH * imgRatio;
      offsetX = sx - (drawW - deviceW) / 2;
    } else {
      drawH = deviceW / imgRatio;
      offsetY = sy - (drawH - deviceH) / 2;
    }
    ctx.drawImage(loadedImg, offsetX, offsetY, drawW, drawH);
  } else {
    // Placeholder screen
    const screenGrad = ctx.createLinearGradient(sx, sy, sx, sy + deviceH);
    screenGrad.addColorStop(0, '#1e293b');
    screenGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = screenGrad;
    ctx.fillRect(sx, sy, deviceW, deviceH);

    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.font = `600 ${Math.round(38 * s)}px ${slide.fontFamily || FONTS[0]}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Upload App Screenshot', 0, -20 * s);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.font = `500 ${Math.round(28 * s)}px ${slide.fontFamily || FONTS[0]}`;
    ctx.fillText(`${width} × ${height}`, 0, 32 * s);
  }

  // Dynamic Island pill for bezel mode
  if (slide.showBezel && slide.template !== 'frameless' && size.id !== 'ipad-13') {
    const pillW = deviceW * 0.26;
    const pillH = 26 * s;
    drawRoundedRect(ctx, -pillW / 2, sy + 20 * s, pillW, pillH, pillH / 2);
    ctx.fillStyle = '#09090b';
    ctx.fill();
  }

  ctx.restore();
  ctx.restore();

  // 3. Text Overlay
  const headlineSize = Math.round((slide.headlineSize || 96) * s);
  const subSize = Math.round((slide.subheadlineSize || 44) * s);
  const font = slide.fontFamily || FONTS[0];

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = slide.textColor || '#ffffff';

  ctx.font = `800 ${headlineSize}px ${font}`;
  const headlineLines = wrapText(ctx, slide.headline, textMaxW);
  const headlineLineH = headlineSize * 1.12;

  ctx.font = `500 ${subSize}px ${font}`;
  const subLines = slide.showSubheadline ? wrapText(ctx, slide.subheadline, textMaxW) : [];
  const subLineH = subSize * 1.3;

  const totalTextH = headlineLines.length * headlineLineH + (subLines.length ? 22 * s + subLines.length * subLineH : 0);
  let textY = isBottomText ? height - totalTextH - 120 * s : 130 * s;

  // Draw subtle readability scrim for bottom-bleed
  if (isBottomText) {
    const scrim = ctx.createLinearGradient(0, textY - 120 * s, 0, height);
    scrim.addColorStop(0, 'rgba(0,0,0,0)');
    scrim.addColorStop(0.45, 'rgba(0,0,0,0.55)');
    scrim.addColorStop(1, 'rgba(0,0,0,0.78)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, textY - 120 * s, width, height - (textY - 120 * s));
  }

  ctx.fillStyle = slide.textColor || '#ffffff';
  ctx.font = `800 ${headlineSize}px ${font}`;
  for (const line of headlineLines) {
    ctx.fillText(line, width / 2, textY);
    textY += headlineLineH;
  }

  if (subLines.length > 0) {
    textY += 22 * s;
    ctx.save();
    ctx.globalAlpha = 0.84;
    ctx.font = `500 ${subSize}px ${font}`;
    for (const line of subLines) {
      ctx.fillText(line, width / 2, textY);
      textY += subLineH;
    }
    ctx.restore();
  }
}

export default function Screenshots({
  projects = [],
  selectedProjectIndex,
  setSelectedProjectIndex,
  platform,
  setPlatformAndProject,
  authToken,
  isStaticMode
}) {
  const activeProject = findProject(projects, selectedProjectIndex, platform);
  const projectKey = activeProject?.packageName || activeProject?.bundleId || activeProject?.appId || 'default';
  const storageKey = `apprankly_screenshots_v1_${projectKey}`;

  const [sizeId, setSizeId] = useState(() => {
    const plat = activeProject?.platform || platform;
    return plat === 'google' ? 'gplay-phone' : STORE_SIZES[0].id;
  });

  // Sync default device frame size when switching between iOS and Android apps
  useEffect(() => {
    const plat = activeProject?.platform || platform;
    if (plat === 'google') {
      setSizeId(prev => (prev.startsWith('iphone') || prev.startsWith('ipad')) ? 'gplay-phone' : prev);
    } else if (plat === 'apple') {
      setSizeId(prev => prev === 'gplay-phone' ? 'iphone-69' : prev);
    }
  }, [activeProject?.platform, platform]);
  const [slides, setSlides] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_SLIDES;
  });
  const [activeIdx, setActiveIdx] = useState(0);
  const [showStorePreview, setShowStorePreview] = useState(false);
  const [aiKeywords, setAiKeywords] = useState('');
  const [targetLang, setTargetLang] = useState('Spanish');
  const [aiBusy, setAiBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [storeContext, setStoreContext] = useState(null);
  const [contextLoading, setContextLoading] = useState(false);

  const canvasRef = useRef(null);
  const imageCacheRef = useRef(new Map());
  const fileInputRef = useRef(null);

  const activeSize = STORE_SIZES.find(s => s.id === sizeId) || STORE_SIZES[0];
  const activeSlide = slides[activeIdx] || slides[0];

  // Reload project slides when project changes
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSlides(parsed);
          setActiveIdx(0);
          return;
        }
      }
    } catch {
      // ignore
    }
    setSlides(DEFAULT_SLIDES);
    setActiveIdx(0);
  }, [storageKey]);

  // Pull cached scraped store context + ASO keywords when selected app changes
  const fetchStoreContext = useCallback(async (forceScrape = false) => {
    const pkg = activeProject?.packageName || activeProject?.bundleId || activeProject?.appId;
    if (!pkg) {
      setStoreContext(null);
      return;
    }
    setContextLoading(true);
    try {
      const [detailsRes, asoRes] = await Promise.all([
        apiFetch('/api/store-details', {
          method: 'POST',
          body: JSON.stringify({
            packageName: pkg,
            platform: activeProject?.platform || platform,
            cacheOnly: !forceScrape
          })
        }, authToken, isStaticMode).catch(() => null),
        apiFetch('/api/aso/overview', {
          method: 'POST',
          body: JSON.stringify({
            packageName: pkg,
            platform: activeProject?.platform || platform,
            projectIndex: selectedProjectIndex
          })
        }, authToken, isStaticMode).catch(() => null)
      ]);

      const details = detailsRes?.ok ? await detailsRes.json() : null;
      const aso = asoRes?.ok ? await asoRes.json() : null;

      const kwList = Array.isArray(aso?.keywords)
        ? aso.keywords.map(k => (typeof k === 'string' ? k : k?.keyword || k?.term)).filter(Boolean).slice(0, 12)
        : [];

      const nextCtx = details ? {
        title: details.title || activeProject?.title || activeProject?.name || pkg,
        summary: details.summary || details.subtitle || '',
        description: details.description || '',
        icon: details.icon || details.artworkUrl512 || activeProject?.icon || null,
        keywords: kwList
      } : (kwList.length > 0 || activeProject ? {
        title: activeProject?.title || activeProject?.name || pkg,
        summary: '',
        description: activeProject?.description || '',
        icon: activeProject?.icon || null,
        keywords: kwList
      } : null);

      setStoreContext(nextCtx);
      if (kwList.length > 0) {
        setAiKeywords(prev => prev || kwList.slice(0, 6).join(', '));
      }
      if (forceScrape) {
        if (details) toast.success(`Pulled store context for ${nextCtx.title}`);
        else toast.error('Could not scrape store details for this app');
      }
    } catch {
      if (forceScrape) toast.error('Failed to pull store context');
    } finally {
      setContextLoading(false);
    }
  }, [activeProject, platform, selectedProjectIndex, authToken, isStaticMode]);

  useEffect(() => {
    setStoreContext(null);
    fetchStoreContext(false);
  }, [fetchStoreContext]);

  const handleSelectApp = (val) => {
    if (!val) return;
    const [plat, ...rest] = val.includes(':') ? val.split(':') : [platform, val];
    const seg = rest.join(':');
    const proj = findProject(projects, seg, plat) || projects.find(p => getProjectUrlSegment(p) === seg && (!plat || p.platform === plat));
    if (setPlatformAndProject && proj) {
      setPlatformAndProject(proj.platform || plat || 'google', getProjectUrlSegment(proj));
    } else if (setSelectedProjectIndex) {
      setSelectedProjectIndex(seg);
    }
  };

  // Persist slides
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(slides));
    } catch {
      // ignore quota errors if user uploads huge images
    }
  }, [slides, storageKey]);

  const loadImage = useCallback((dataUrl) => {
    if (!dataUrl) return Promise.resolve(null);
    const cached = imageCacheRef.current.get(dataUrl);
    if (cached) return Promise.resolve(cached);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        imageCacheRef.current.set(dataUrl, img);
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }, []);

  // Re-render live preview canvas
  useEffect(() => {
    let cancelled = false;
    if (!canvasRef.current || !activeSlide) return;
    loadImage(activeSlide.imageDataUrl).then((img) => {
      if (!cancelled && canvasRef.current) {
        renderSlideToCanvas(canvasRef.current, activeSlide, activeSize, img);
      }
    });
    return () => { cancelled = true; };
  }, [activeSlide, activeSize, loadImage]);

  const updateSlide = (patch) => {
    setSlides(prev => prev.map((s, idx) => (idx === activeIdx ? { ...s, ...patch } : s)));
  };

  const addSlide = () => {
    if (slides.length >= 8) {
      toast.error('Max 8 slides per set');
      return;
    }
    const base = activeSlide || DEFAULT_SLIDES[0];
    const next = {
      ...base,
      id: `slide-${Date.now()}`,
      headline: 'New Feature Highlight',
      subheadline: 'Describe the key benefit in one crisp line',
      imageDataUrl: null
    };
    setSlides(prev => [...prev, next]);
    setActiveIdx(slides.length);
  };

  const duplicateSlide = () => {
    if (slides.length >= 8) {
      toast.error('Max 8 slides per set');
      return;
    }
    const copy = { ...activeSlide, id: `slide-${Date.now()}` };
    const next = [...slides];
    next.splice(activeIdx + 1, 0, copy);
    setSlides(next);
    setActiveIdx(activeIdx + 1);
  };

  const deleteSlide = (idx) => {
    if (slides.length <= 1) {
      toast.error('Keep at least 1 slide');
      return;
    }
    setSlides(prev => prev.filter((_, i) => i !== idx));
    setActiveIdx(prev => Math.max(0, prev >= idx ? prev - 1 : prev));
  };

  const moveSlide = (dir) => {
    const target = activeIdx + dir;
    if (target < 0 || target >= slides.length) return;
    const next = [...slides];
    [next[activeIdx], next[target]] = [next[target], next[activeIdx]];
    setSlides(next);
    setActiveIdx(target);
  };

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateSlide({ imageDataUrl: reader.result });
      toast.success('Screenshot attached');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAiGenerate = async () => {
    setAiBusy(true);
    try {
      const keywords = aiKeywords.split(',').map(k => k.trim()).filter(Boolean);
      const res = await apiFetch('/api/aso/screenshots/ai-copy', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'generate',
          appName: storeContext?.title || activeProject?.title || activeProject?.name || 'My App',
          description: storeContext?.description || storeContext?.summary || activeProject?.description || '',
          keywords: keywords.length > 0 ? keywords : (storeContext?.keywords || []),
          count: slides.length
        })
      }, authToken, isStaticMode);

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI generation failed');
      if (!Array.isArray(data.slides) || data.slides.length === 0) {
        throw new Error('AI returned no captions');
      }

      setSlides(prev => prev.map((s, idx) => ({
        ...s,
        headline: data.slides[idx]?.headline || s.headline,
        subheadline: data.slides[idx]?.subheadline || s.subheadline
      })));
      toast.success('Generated ASO screenshot captions');
    } catch (err) {
      toast.error(err.message || 'Failed to generate captions');
    } finally {
      setAiBusy(false);
    }
  };

  const handleAiTranslate = async () => {
    setAiBusy(true);
    try {
      const payloadSlides = slides.map(s => ({
        headline: s.headline,
        subheadline: s.subheadline
      }));
      const res = await apiFetch('/api/aso/screenshots/ai-copy', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'translate',
          slides: payloadSlides,
          targetLanguage: targetLang
        })
      }, authToken, isStaticMode);

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Translation failed');
      if (!Array.isArray(data.slides) || data.slides.length === 0) {
        throw new Error('AI returned no translations');
      }

      setSlides(prev => prev.map((s, idx) => ({
        ...s,
        headline: data.slides[idx]?.headline || s.headline,
        subheadline: data.slides[idx]?.subheadline || s.subheadline
      })));
      toast.success(`Translated slides to ${targetLang}`);
    } catch (err) {
      toast.error(err.message || 'Failed to translate captions');
    } finally {
      setAiBusy(false);
    }
  };

  const exportSinglePng = async () => {
    if (!canvasRef.current) return;
    const img = await loadImage(activeSlide.imageDataUrl);
    renderSlideToCanvas(canvasRef.current, activeSlide, activeSize, img);
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${String(activeIdx + 1).padStart(2, '0')}-${activeSize.id}.png`;
    a.click();
    toast.success('PNG exported');
  };

  const exportAllZip = async () => {
    setExporting(true);
    try {
      const zip = new JSZip();
      const offscreen = document.createElement('canvas');
      for (let i = 0; i < slides.length; i++) {
        const s = slides[i];
        const img = await loadImage(s.imageDataUrl);
        renderSlideToCanvas(offscreen, s, activeSize, img);
        const blob = await new Promise(resolve => offscreen.toBlob(resolve, 'image/png'));
        if (blob) {
          zip.file(`${String(i + 1).padStart(2, '0')}-${activeSize.id}.png`, blob);
        }
      }
      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${projectKey}-${activeSize.id}-screenshots.zip`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${slides.length} slides as ZIP`);
    } catch (err) {
      toast.error(err.message || 'ZIP export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          {storeContext?.icon ? (
            <img src={storeContext.icon} alt="" className="w-10 h-10 rounded-2xl border border-white/10 object-cover" />
          ) : (
            <div className="p-2.5 rounded-2xl bg-accent-blue/20 text-accent-blue border border-accent-blue/30">
              <ImageIcon size={22} />
            </div>
          )}
          <div>
            <h1 className="text-xl font-bold text-white">Screenshot Studio</h1>
            <p className="text-xs text-slate-400">
              {storeContext?.title || activeProject?.title || activeProject?.name || 'Select an app'} · {activeSize.width} × {activeSize.height}px
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {projects.length > 0 && (
            <select
              value={activeProject ? `${activeProject.platform}:${getProjectUrlSegment(activeProject)}` : ''}
              onChange={(e) => handleSelectApp(e.target.value)}
              className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-blue max-w-[220px]"
              title="Select app (updates page URL slug)"
            >
              {!activeProject && <option value="" className="bg-slate-900">Select app...</option>}
              {projects.map((p) => {
                const seg = getProjectUrlSegment(p);
                return (
                  <option key={`${p.platform}-${seg}`} value={`${p.platform}:${seg}`} className="bg-slate-900">
                    {p.name || p.title || p.packageName} ({p.platform === 'apple' ? 'iOS' : 'Android'})
                  </option>
                );
              })}
            </select>
          )}

          {activeProject && (
            <button
              onClick={() => fetchStoreContext(true)}
              disabled={contextLoading}
              className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50"
              title="Pull live store title, description & icon"
            >
              <RefreshCw size={14} className={contextLoading ? 'animate-spin' : ''} />
              <span>{contextLoading ? 'Pulling...' : 'Pull Context'}</span>
            </button>
          )}

          <select
            value={sizeId}
            onChange={(e) => setSizeId(e.target.value)}
            className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-blue"
          >
            {STORE_SIZES.map(sz => (
              <option key={sz.id} value={sz.id} className="bg-slate-900">
                {sz.label} ({sz.width}×{sz.height})
              </option>
            ))}
          </select>

          <button
            onClick={() => setShowStorePreview(prev => !prev)}
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 transition-colors"
          >
            <Eye size={15} />
            <span>{showStorePreview ? 'Hide Store Preview' : 'Store Preview'}</span>
          </button>

          <button
            onClick={exportSinglePng}
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 transition-colors"
          >
            <Download size={15} />
            <span>PNG</span>
          </button>

          <button
            onClick={exportAllZip}
            disabled={exporting}
            className="flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-accent-blue hover:bg-accent-blue/90 text-xs font-semibold text-white shadow-lg shadow-accent-blue/20 transition-colors disabled:opacity-50"
          >
            <Archive size={15} />
            <span>{exporting ? 'Zipping...' : 'Export ZIP'}</span>
          </button>
        </div>
      </div>

      {/* Store Listing Preview Strip */}
      {showStorePreview && (
        <div className="glass-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Store Listing Preview · {activeProject?.title || activeProject?.name || 'App'}
            </span>
            <span className="text-xs text-slate-500">{slides.length} screenshots</span>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2 custom-scrollbar">
            {slides.map((s, idx) => (
              <button
                key={s.id}
                onClick={() => setActiveIdx(idx)}
                className={`shrink-0 rounded-2xl p-2 border transition-all text-left w-40 ${
                  idx === activeIdx ? 'border-accent-blue bg-accent-blue/10' : 'border-white/10 bg-white/5 hover:bg-white/10'
                }`}
              >
                <div
                  className="w-full aspect-[9/19] rounded-xl p-2.5 flex flex-col justify-between overflow-hidden"
                  style={{
                    background: s.bgType === 'gradient'
                      ? `linear-gradient(${s.angle}deg, ${s.color1}, ${s.color2})`
                      : s.color1
                  }}
                >
                  <div className="text-[10px] font-bold leading-tight text-center truncate" style={{ color: s.textColor }}>
                    {s.headline}
                  </div>
                  <div className="w-4/5 mx-auto flex-1 mt-2 rounded-lg bg-slate-900/80 border border-white/20 overflow-hidden flex items-center justify-center">
                    {s.imageDataUrl ? (
                      <img src={s.imageDataUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Smartphone size={18} className="text-white/30" />
                    )}
                  </div>
                </div>
                <div className="mt-1.5 text-[11px] font-semibold text-slate-300 truncate">
                  {idx + 1}. {s.headline}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Workspace: Sticky device canvas on left, scrollable inspector controls on right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Sticky Live Canvas + Slide Strip */}
        <div className="lg:col-span-5 xl:col-span-6 lg:sticky lg:top-24 space-y-4">
          <div className="glass-card p-4 sm:p-6 flex flex-col items-center justify-center min-h-[440px] lg:min-h-[520px]">
            <div className="relative flex items-center justify-center w-full">
              <canvas
                ref={canvasRef}
                className="max-h-[520px] lg:max-h-[calc(100vh-260px)] max-w-full w-auto h-auto rounded-2xl shadow-2xl border border-white/10"
              />
            </div>
          </div>

          {/* Slide Strip */}
          <div className="glass-card p-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 overflow-x-auto py-1">
              {slides.map((s, idx) => (
                <div
                  key={s.id}
                  onClick={() => setActiveIdx(idx)}
                  className={`group flex items-center space-x-2 px-3 py-2 rounded-xl border cursor-pointer text-xs font-semibold transition-all ${
                    idx === activeIdx
                      ? 'bg-accent-blue/20 border-accent-blue text-white'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <span>#{idx + 1}</span>
                  <span className="max-w-[110px] truncate">{s.headline}</span>
                  {slides.length > 1 && (
                    <button
                      onClick={(e) => { e.stopPropagation(); deleteSlide(idx); }}
                      className="opacity-60 hover:opacity-100 text-rose-400"
                      title="Delete slide"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button onClick={() => moveSlide(-1)} disabled={activeIdx === 0} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 disabled:opacity-30" title="Move left">
                <ChevronLeft size={15} />
              </button>
              <button onClick={() => moveSlide(1)} disabled={activeIdx === slides.length - 1} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 disabled:opacity-30" title="Move right">
                <ChevronRight size={15} />
              </button>
              <button onClick={duplicateSlide} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300" title="Duplicate slide">
                <Copy size={15} />
              </button>
              <button onClick={addSlide} className="flex items-center space-x-1 px-3 py-2 rounded-xl bg-accent-blue/20 hover:bg-accent-blue/30 text-accent-blue text-xs font-semibold">
                <Plus size={15} />
                <span>Add</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Scrollable Inspector Controls */}
        <div className="lg:col-span-7 xl:col-span-6 space-y-4">
          {/* AI Copy & Translation */}
          <div className="glass-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-indigo-300">
                <Sparkles size={15} />
                <span>AI Copy & Localization</span>
              </div>
              {storeContext?.description && (
                <span className="text-[11px] text-emerald-400 font-medium">
                  Store context loaded
                </span>
              )}
            </div>
            {storeContext?.description && (
              <p className="text-[11px] text-slate-400 bg-white/5 border border-white/10 rounded-xl px-3 py-2 line-clamp-2">
                {decodeHtmlEntities(storeContext.summary || storeContext.description)}
              </p>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={aiKeywords}
                onChange={(e) => setAiKeywords(e.target.value)}
                placeholder="Optional ASO keywords (comma-separated)"
                className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-blue"
              />
              <button
                onClick={handleAiGenerate}
                disabled={aiBusy}
                className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50"
              >
                {aiBusy ? 'Working...' : 'Generate Copy'}
              </button>
            </div>
            <div className="flex gap-2">
              <select
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
                className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-blue"
              >
                {LANGUAGES.map(lang => (
                  <option key={lang} value={lang} className="bg-slate-900">{lang}</option>
                ))}
              </select>
              <button
                onClick={handleAiTranslate}
                disabled={aiBusy}
                className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50"
              >
                <Globe size={14} />
                <span>Translate All</span>
              </button>
            </div>
          </div>

          {/* Screenshot Image & Template */}
          <div className="glass-card p-5 space-y-4">
            <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Layout size={15} />
              <span>Screen & Layout</span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              className="hidden"
            />
            <div className="flex gap-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 flex items-center justify-center space-x-2 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-dashed border-white/20 text-xs font-semibold text-slate-200"
              >
                <Upload size={15} />
                <span>{activeSlide.imageDataUrl ? 'Replace App Screenshot' : 'Upload App Screenshot'}</span>
              </button>
              {activeSlide.imageDataUrl && (
                <button
                  onClick={() => updateSlide({ imageDataUrl: null })}
                  className="px-3 py-2 rounded-xl bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 text-xs font-semibold"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {TEMPLATES.map(tpl => (
                <button
                  key={tpl.id}
                  onClick={() => updateSlide({ template: tpl.id })}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left transition-all ${
                    activeSlide.template === tpl.id
                      ? 'bg-accent-blue/20 border-accent-blue text-white'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {tpl.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400 flex justify-between">
                  <span>Device Scale</span>
                  <span>{Math.round((activeSlide.deviceScale || 0.78) * 100)}%</span>
                </span>
                <input
                  type="range"
                  min="0.55"
                  max="0.92"
                  step="0.01"
                  value={activeSlide.deviceScale || 0.78}
                  onChange={(e) => updateSlide({ deviceScale: parseFloat(e.target.value) })}
                  className="w-full accent-accent-blue"
                />
              </label>

              <label className="flex items-center justify-between bg-white/5 border border-white/10 rounded-xl px-3 py-2 cursor-pointer">
                <span className="text-xs text-slate-300 font-medium">Device Bezel</span>
                <input
                  type="checkbox"
                  checked={activeSlide.showBezel !== false}
                  onChange={(e) => updateSlide({ showBezel: e.target.checked })}
                  className="accent-accent-blue"
                />
              </label>
            </div>
          </div>

          {/* Text Controls */}
          <div className="glass-card p-5 space-y-3">
            <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Type size={15} />
              <span>Headline & Subheadline</span>
            </div>

            <input
              type="text"
              value={activeSlide.headline}
              onChange={(e) => updateSlide({ headline: e.target.value })}
              placeholder="Headline"
              className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm font-semibold text-white focus:outline-none focus:border-accent-blue"
            />

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={activeSlide.subheadline}
                onChange={(e) => updateSlide({ subheadline: e.target.value })}
                disabled={!activeSlide.showSubheadline}
                placeholder="Subheadline"
                className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-blue disabled:opacity-40"
              />
              <label className="flex items-center space-x-1.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeSlide.showSubheadline !== false}
                  onChange={(e) => updateSlide({ showSubheadline: e.target.checked })}
                  className="accent-accent-blue"
                />
                <span>Show</span>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <select
                value={activeSlide.fontFamily}
                onChange={(e) => updateSlide({ fontFamily: e.target.value })}
                className="col-span-2 bg-white/5 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none"
              >
                {FONTS.map(f => (
                  <option key={f} value={f} className="bg-slate-900">{f.split(',')[0]}</option>
                ))}
              </select>
              <div className="flex items-center justify-between bg-white/5 border border-white/10 rounded-xl px-2.5 py-1.5">
                <span className="text-[11px] text-slate-400">Text</span>
                <input
                  type="color"
                  value={activeSlide.textColor || '#ffffff'}
                  onChange={(e) => updateSlide({ textColor: e.target.value })}
                  className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Background Controls */}
          <div className="glass-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                <Palette size={15} />
                <span>Background</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  onClick={() => updateSlide({ bgType: 'gradient' })}
                  className={`px-2.5 py-1 rounded-lg ${activeSlide.bgType === 'gradient' ? 'bg-accent-blue text-white' : 'bg-white/5 text-slate-400'}`}
                >
                  Gradient
                </button>
                <button
                  onClick={() => updateSlide({ bgType: 'solid' })}
                  className={`px-2.5 py-1 rounded-lg ${activeSlide.bgType === 'solid' ? 'bg-accent-blue text-white' : 'bg-white/5 text-slate-400'}`}
                >
                  Solid
                </button>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {BG_PRESETS.map(p => (
                <button
                  key={p.name}
                  onClick={() => updateSlide({
                    bgType: p.type,
                    color1: p.color1,
                    color2: p.color2,
                    angle: p.angle,
                    textColor: p.name === 'Clean Light' ? '#0f172a' : '#ffffff'
                  })}
                  className="h-9 rounded-xl border border-white/15 hover:scale-105 transition-transform"
                  title={p.name}
                  style={{
                    background: p.type === 'gradient'
                      ? `linear-gradient(${p.angle}deg, ${p.color1}, ${p.color2})`
                      : p.color1
                  }}
                />
              ))}
            </div>

            <div className="flex items-center gap-3 pt-1">
              <label className="flex items-center space-x-2 bg-white/5 border border-white/10 rounded-xl px-3 py-1.5">
                <span className="text-[11px] text-slate-400">Color 1</span>
                <input
                  type="color"
                  value={activeSlide.color1}
                  onChange={(e) => updateSlide({ color1: e.target.value })}
                  className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                />
              </label>

              {activeSlide.bgType === 'gradient' && (
                <>
                  <label className="flex items-center space-x-2 bg-white/5 border border-white/10 rounded-xl px-3 py-1.5">
                    <span className="text-[11px] text-slate-400">Color 2</span>
                    <input
                      type="color"
                      value={activeSlide.color2}
                      onChange={(e) => updateSlide({ color2: e.target.value })}
                      className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                    />
                  </label>
                  <label className="flex-1 flex items-center space-x-2">
                    <Sliders size={13} className="text-slate-400" />
                    <input
                      type="range"
                      min="0"
                      max="360"
                      value={activeSlide.angle ?? 135}
                      onChange={(e) => updateSlide({ angle: parseInt(e.target.value, 10) })}
                      className="w-full accent-accent-blue"
                    />
                  </label>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
