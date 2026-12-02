import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Sparkles, Volume2, Flame, Copy, CheckCircle, Download,
  Loader2, X, History, Moon, Sun, Layout, FileText, ChevronDown,
  MoveVertical, MoveHorizontal, List, Image as ImageIcon, AlertTriangle,
  Film, Play, Pause, RefreshCw, Wand2, Link2, Zap, Mic, Upload,
  Shield, Music, Scissors, FlipHorizontal, EyeOff, Plus, Trash2, Smartphone, Key
} from 'lucide-react';

// =========================================================================
// 📦 CORE UTILITIES (Exponential Backoff & Audio/Video Processing)
// =========================================================================

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const fetchWithExponentialBackoff = async (url, options = {}, maxRetries = 5) => {
  const delays = [1000, 2000, 4000, 8000, 16000];
  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await fetch(url, options);
      if (response.ok) {
        return await response.json();
      }
      if (response.status === 400 || response.status === 401 || response.status === 403 || response.status === 404) {
        throw new Error(`HTTP ${response.status}`);
      }
      throw new Error(`HTTP error ${response.status}`);
    } catch (err) {
      if (
        i === maxRetries - 1 ||
        err.message.includes('HTTP 400') ||
        err.message.includes('HTTP 401') ||
        err.message.includes('HTTP 403') ||
        err.message.includes('HTTP 404')
      ) {
        throw err;
      }
      await sleep(delays[i] || 16000);
    }
  }
};

const callGeminiTextAPI = async (apiKey, payload) => {
  const models = ['gemini-2.5-flash-preview-09-2025'];
  let lastError = null;
  for (const model of models) {
    try {
      return await fetchWithExponentialBackoff(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Gemini API request failed');
};

const fileToBase64 = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result);
    reader.onerror = (error) => reject(error);
  });
};

const handleDownload = (url, fileName) => {
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      if (link.parentNode) document.body.removeChild(link);
    }, 100);
  } catch (error) {
    console.error('Download failed:', error);
  }
};

const handleCanvasDownload = (canvasRef, fileName, setAlertMessage) => {
  if (!canvasRef.current) return;
  try {
    canvasRef.current.toBlob(
      (blob) => {
        if (!blob) {
          if (setAlertMessage) setAlertMessage('ပုံကို Download ဆွဲရန် အဆင်မပြေပါ။ ပြန်လည်ကြိုးစားကြည့်ပါ။');
          return;
        }
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fileName;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
          if (link.parentNode) document.body.removeChild(link);
          URL.revokeObjectURL(blobUrl);
        }, 100);
      },
      'image/png',
      1.0
    );
  } catch (error) {
    if (setAlertMessage) setAlertMessage('ပုံ Download ဆွဲရာတွင် အမှားအယွင်းဖြစ်နေပါသည်။');
  }
};

async function audioBufferToWav(buffer) {
  const numOfChan = buffer.numberOfChannels;
  const length = buffer.length * numOfChan * 2;
  const out = new ArrayBuffer(44 + length);
  const view = new DataView(out);
  const channels = [];
  let sample = 0;
  let offset = 0;
  let pos = 0;

  const setUint16 = (data) => {
    view.setUint16(pos, data, true);
    pos += 2;
  };
  const setUint32 = (data) => {
    view.setUint32(pos, data, true);
    pos += 4;
  };

  setUint32(0x46464952);
  setUint32(36 + length);
  setUint32(0x45564157);
  setUint32(0x20746d66);
  setUint32(16);
  setUint16(1);
  setUint16(numOfChan);
  setUint32(buffer.sampleRate);
  setUint32(buffer.sampleRate * 2 * numOfChan);
  setUint16(numOfChan * 2);
  setUint16(16);
  setUint32(0x61746164);
  setUint32(length);

  for (let i = 0; i < buffer.numberOfChannels; i++) channels.push(buffer.getChannelData(i));

  while (pos < out.byteLength) {
    for (let i = 0; i < numOfChan; i++) {
      sample = Math.max(-1, Math.min(1, channels[i][offset]));
      sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767) | 0;
      view.setInt16(pos, sample, true);
      pos += 2;
    }
    offset++;
    if (offset % 50000 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return new Blob([out], { type: 'audio/wav' });
}

const extractAudioFromVideo = async (file) => {
  let audioContext = null;
  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
    const safeDuration = Math.max(1, Math.min(audioBuffer.duration, 900));
    const offlineContext = new OfflineAudioContext(1, Math.floor(safeDuration * 16000), 16000);
    const source = offlineContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(offlineContext.destination);
    source.start();
    const renderedBuffer = await offlineContext.startRendering();

    const wavBlob = await audioBufferToWav(renderedBuffer);
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.readAsDataURL(wavBlob);
      reader.onload = () => resolve({ base64: reader.result.split(',')[1], mimeType: 'audio/wav' });
    });
  } catch (e) {
    return null;
  } finally {
    if (audioContext && audioContext.state !== 'closed') {
      audioContext.close().catch(() => {});
    }
  }
};

const extractFrameSafely = (file, seekRatio = 0.5) => {
  return new Promise((resolve) => {
    let videoUrl = null;
    try {
      videoUrl = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';

      const timeoutId = setTimeout(() => {
        if (videoUrl) URL.revokeObjectURL(videoUrl);
        resolve(null);
      }, 6000);

      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 2;
        video.currentTime = Math.min(Math.max(0.2, dur * seekRatio), Math.max(0.2, dur - 0.2));
      };

      video.onseeked = () => {
        clearTimeout(timeoutId);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 540;
          canvas.height = 960;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
          if (videoUrl) URL.revokeObjectURL(videoUrl);
          resolve(dataUrl);
        } catch (err) {
          if (videoUrl) URL.revokeObjectURL(videoUrl);
          resolve(null);
        }
      };

      video.onerror = () => {
        clearTimeout(timeoutId);
        if (videoUrl) URL.revokeObjectURL(videoUrl);
        resolve(null);
      };

      video.src = videoUrl;
      video.load();
    } catch (e) {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      resolve(null);
    }
  });
};

const splitTextIntoChunks = (text, maxChars = 350) => {
  const sentences = text.split(/(?<=[။.\n!?”"'])/g);
  const chunks = [];
  let currentChunk = '';
  for (let sentence of sentences) {
    while (sentence.length > maxChars) {
      if (currentChunk.trim()) {
        chunks.push(currentChunk.trim());
        currentChunk = '';
      }
      let breakPoint = sentence.lastIndexOf(' ', maxChars);
      if (breakPoint === -1 || breakPoint === 0) breakPoint = maxChars;
      chunks.push(sentence.substring(0, breakPoint).trim());
      sentence = sentence.substring(breakPoint).trim();
    }
    if ((currentChunk + sentence).length > maxChars) {
      if (currentChunk.trim()) chunks.push(currentChunk.trim());
      currentChunk = sentence;
    } else {
      currentChunk += sentence;
    }
  }
  if (currentChunk.trim()) chunks.push(currentChunk.trim());
  return chunks.filter((c) => c.length > 0);
};

function pcmToWav(pcmData, sampleRate) {
  const evenLength = pcmData.length - (pcmData.length % 2);
  const safePcm = evenLength === pcmData.length ? pcmData : pcmData.subarray(0, evenLength);
  const numChannels = 1;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = safePcm.length;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeString = (offset, string) => {
    for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);
  new Uint8Array(buffer, 44).set(safePcm);
  return new Blob([buffer], { type: 'audio/wav' });
}

function base64ToUint8Array(base64) {
  const binaryString = window.atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
  return bytes;
}

// 📦 TIME & SYNC UTILITIES
const timeStrToSeconds = (timeStr) => {
  const parts = timeStr.split(':').map(Number);
  if (parts.length === 3) return (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
  return (parts[0] || 0) * 60 + (parts[1] || 0);
};

const formatSecLabel = (sec) => {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = Math.floor(s / 60).toString().padStart(2, '0');
  const ss = (s % 60).toString().padStart(2, '0');
  return `${mm}:${ss}`;
};

const parseScriptSegments = (script) => {
  if (!script) return [];
  const lines = script
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.match(/^(?:[-*•]\s+)?\[(\d{1,2}:\d{2}(?::\d{2})?)\]/));

  const parsed = [];
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^(?:[-*•]\s+)?\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)/);
    if (!match) continue;
    const startSec = timeStrToSeconds(match[1]);
    const rawBody = match[2].trim();
    if (!rawBody) continue;
    const dualParts = rawBody.split('||').map((p) => p.trim());
    const text = dualParts[0] || rawBody;
    const originalText = dualParts[1] || '';
    parsed.push({
      id: `seg-${i}-${Date.now()}`,
      startStr: match[1],
      startSec,
      endSec: startSec + 4,
      text,
      originalText
    });
  }
  for (let i = 0; i < parsed.length; i++) {
    if (i < parsed.length - 1) {
      parsed[i].endSec = Math.max(parsed[i].startSec + 1, parsed[i + 1].startSec);
    } else {
      parsed[i].endSec = parsed[i].startSec + 4;
    }
  }
  return parsed;
};

const formatTimeToSRT = (timeStr, secondsToAdd = 0) => {
  let totalSeconds = timeStrToSeconds(timeStr) + secondsToAdd;
  const h = Math.floor(totalSeconds / 3600);
  totalSeconds %= 3600;
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')},000`;
};

const convertToSRT = (script) => {
  if (!script) return '';
  const lines = script
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.match(/^(?:[-*•]\s+)?\[\d{1,2}:\d{2}(?::\d{2})?\]/));
  let srtOutput = '';

  for (let i = 0; i < lines.length; i++) {
    const currentLine = lines[i];
    const match = currentLine.match(/^(?:[-*•]\s+)?\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)/);
    if (!match) continue;

    const timeStr = match[1];
    const text = match[2].split('||')[0].trim();
    const startTime = formatTimeToSRT(timeStr, 0);

    let endTimeStr = '';
    if (i < lines.length - 1) {
      const nextMatch = lines[i + 1].match(/^(?:[-*•]\s+)?\[(\d{1,2}:\d{2}(?::\d{2})?)\]/);
      endTimeStr = nextMatch ? formatTimeToSRT(nextMatch[1], 0) : formatTimeToSRT(timeStr, 3);
    } else {
      endTimeStr = formatTimeToSRT(timeStr, 3);
    }

    srtOutput += `${i + 1}\n${startTime} --> ${endTimeStr}\n${text}\n\n`;
  }
  return srtOutput;
};

const segmentsToSRT = (segments) => {
  if (!segments || segments.length === 0) return '';
  return segments
    .map((seg, idx) => {
      const start = formatTimeToSRT(formatSecLabel(seg.startSec), 0);
      const end = formatTimeToSRT(formatSecLabel(seg.endSec), 0);
      return `${idx + 1}\n${start} --> ${end}\n${seg.text}\n`;
    })
    .join('\n');
};

const resamplePcm16 = (samples, targetLength) => {
  if (samples.length === targetLength || targetLength <= 0) return samples;
  const out = new Int16Array(targetLength);
  const ratio = samples.length / targetLength;
  for (let i = 0; i < targetLength; i++) {
    const srcIdx = Math.min(samples.length - 1, Math.floor(i * ratio));
    out[i] = samples[srcIdx];
  }
  return out;
};

const VOICE_MODELS = {
  Male: [
    {
      id: 'KoKyawViral',
      apiVoice: 'Puck',
      name: '🔥 ကိုကျော် (Viral Recap)',
      desc: 'TikTok လူကြိုက်များ ဟာသ/သွက်လက်သံ',
      stylePrompt:
        'Speak with high energy, witty, expressive, fast-paced viral TikTok movie recap storyteller charisma, full of excitement and natural comedic timing: '
    },
    {
      id: 'ZayYarThriller',
      apiVoice: 'Fenrir',
      name: '⚡ ဇေယျာ (Action & Suspense)',
      desc: 'ဇာတ်ရှိန်မြင့် သည်းထိတ်ရင်ဖို ယောက်ျားသံ',
      stylePrompt:
        'Speak in a bold, gripping, cinematic trailer and suspenseful movie recap voice with strong emphasis and dramatic intensity: '
    },
    {
      id: 'BhoneBhone',
      apiVoice: 'Charon',
      name: '🙏 ဘုန်းဘုန်း',
      desc: 'တရားဟောသံ (Monk Sermon)',
      stylePrompt:
        'Speak slowly, peacefully, deeply, and compassionately with the calm, resonant, dignified cadence and intonation of a respected Myanmar Buddhist monk (Sayadaw) delivering a Dhamma sermon: '
    },
    {
      id: 'MinKhantDeep',
      apiVoice: 'Orus',
      name: '🎙️ မင်းခန့် (Deep Documentary)',
      desc: 'အသံဩဇာပြည့်ဝ ဗဟုသုတ/သမိုင်းကြောင်းသံ',
      stylePrompt:
        'Speak in a rich, authoritative, deep, and captivating viral documentary narrator voice that commands attention: '
    }
  ],
  Female: [
    {
      id: 'KhinThidarViral',
      apiVoice: 'Aoede',
      name: '💎 ခင်သီတာ (Viral Storyteller)',
      desc: 'အချစ်ဇာတ်လမ်း/ဘဝသရုပ်ဖော် ဆွဲဆောင်မှုရှိသံ',
      stylePrompt:
        'Speak with captivating warmth, emotional depth, and smooth viral TikTok storytelling charm that hooks listeners immediately: '
    },
    {
      id: 'NanSuEnergetic',
      apiVoice: 'Kore',
      name: '🌸 နန်းဆု (Trendy & Bright)',
      desc: 'လူငယ်ကြိုက် သွက်လက်ချိုသာ အမျိုးသမီးသံ',
      stylePrompt:
        'Speak in a bright, trendy, upbeat, crystal-clear, and engaging young female TikTok creator voice: '
    },
    {
      id: 'MayMyatDrama',
      apiVoice: 'Leda',
      name: '✨ မေမြတ် (Emotional Drama)',
      desc: 'ဝမ်းနည်းဖွယ်/ရင်နင့်ဖွယ် ဇာတ်လမ်းပြောသံ',
      stylePrompt:
        'Speak gently, soulfully, and deeply emotionally like narrating a touching viral drama story: '
    }
  ]
};

const TONE_MODELS = [
  {
    id: 'ViralHook',
    label: '🔥 Viral TikTok Hook (ဆွဲဆောင်မှုအပြည့်)',
    promptModifier: 'Deliver this with maximum viral social media hook energy, engaging pacing, and expressive vocal inflection: '
  },
  {
    id: 'SuspenseDrama',
    label: '🎬 Cinematic Suspense (ဇာတ်ရှိန်မြင့်)',
    promptModifier: 'Deliver this with dramatic tension, gripping suspense, and cinematic storytelling flair: '
  },
  {
    id: 'FunnyWitty',
    label: '😂 Witty & Funny (ဟာသ/ပေါ့ပါး)',
    promptModifier: 'Deliver this in a playful, humorous, and lively entertaining tone: '
  },
  {
    id: 'EmotionalTouch',
    label: '💖 Deep & Emotional (ရင်ထဲထိစေမည့်အသံ)',
    promptModifier: 'Deliver this warmly, sincerely, and emotionally so it touches the listener heart: '
  },
  {
    id: 'Neutral',
    label: '🎙️ Natural Clear (သဘာဝအတိုင်းကြည်လင်)',
    promptModifier: ''
  }
];

const RECAP_STYLES = [
  { id: 'funny', label: '😂 ကျော်ဝဏ ဟာသ Recap', desc: 'မြန်မာလူငယ်စတိုင် ဟာသဇာတ်ကြောင်းပြန်' },
  { id: 'monk', label: '🙏 ဘုန်းဘုန်း တရားဟောဟန်', desc: 'ဆရာတော်ဘုရား တရားဟောကြားသည့် လေယူလေသိမ်း' },
  { id: 'dramatic', label: '🎬 ရုပ်ရှင်ဇာတ်ရှိန်မြင့်', desc: 'သည်းထိတ်ရင်ဖို စိတ်လှုပ်ရှားဖွယ် Recap' },
  { id: 'concise', label: '⚡ တိုတိုတုတ်တုတ် အနှစ်ချုပ်', desc: 'စက္ကန့်အကွက်အတိုင်း ကွက်တိအနှစ်ချုပ်' }
];

const DEEPCLIP_MODES = [
  { id: 'ai_recap', title: 'AI Recap', desc: 'စကားပြောတဲ့နေရာပဲ ပြောမယ်' },
  { id: 'pro_recap', title: 'Pro AI Recap', desc: 'တိတ်တဲ့အခန်းကျော်၊ ဆက်ပြော', pro: true },
  { id: 'subtitle_mode', title: 'Subtitle Mode', desc: 'မူရင်းအတိုင်း စာတန်းထိုး' }
];

const ASPECT_RATIOS = [
  { id: 'original', label: 'မူရင်း', w: 540, h: 960 },
  { id: '9:16', label: '9:16', w: 540, h: 960 },
  { id: '3:4', label: '3:4', w: 600, h: 800 },
  { id: '16:9', label: '16:9', w: 960, h: 540 },
  { id: '1:1', label: '1:1', w: 720, h: 720 }
];

const OUTPUT_LANGUAGES = [
  { id: 'my', label: 'မြန်မာ', promptName: 'natural colloquial Burmese (မြန်မာဘာသာ)' },
  { id: 'en', label: 'English', promptName: 'engaging viral English' },
  { id: 'th', label: 'ไทย', promptName: 'natural Thai (ภาษาไทย)' }
];

const TK_THEMES = {
  Gold: { color: '#FFD700', shadow: '#B8860B' },
  Toxic: { color: '#39FF14', shadow: '#008000' },
  Crimson: { color: '#FF003F', shadow: '#8B0000' },
  Cyber: { color: '#00FFFF', shadow: '#008B8B' }
};

// =========================================================================
// 🎨 MAIN XENO STUDIO APP (DEEPCLIP AUTO RECAP EDITION)
// =========================================================================

export default function App() {
  const [activeTab, setActiveTab] = useState('recap');
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [alertMessage, setAlertMessage] = useState('');
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [customApiKey, setCustomApiKey] = useState(() => {
    try {
      return localStorage.getItem('xenostudio_api_key') || '';
    } catch {
      return '';
    }
  });

  const apiKey = customApiKey.trim() || '';

  const saveCustomApiKey = (val) => {
    setCustomApiKey(val);
    try {
      localStorage.setItem('xenostudio_api_key', val.trim());
    } catch {}
  };

  const handleCopy = (text, id) => {
    if (!text) return;
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      console.error('Copy failed', err);
    }
    if (ta.parentNode) document.body.removeChild(ta);
  };

  // --- Shared Logo / Watermark State ---
  const [watermarkConfig, setWatermarkConfig] = useState({
    enabled: true,
    imageUrl: null,
    text: '@XenoStudio',
    position: 'top-right',
    size: 64,
    opacity: 0.88
  });
  const watermarkImgRef = useRef(null);

  const handleWatermarkUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (watermarkConfig.imageUrl && watermarkConfig.imageUrl.startsWith('blob:')) {
      URL.revokeObjectURL(watermarkConfig.imageUrl);
    }
    const url = URL.createObjectURL(file);
    setWatermarkConfig((prev) => ({ ...prev, imageUrl: url, enabled: true }));
  };

  const clearWatermarkLogo = () => {
    if (watermarkConfig.imageUrl && watermarkConfig.imageUrl.startsWith('blob:')) {
      URL.revokeObjectURL(watermarkConfig.imageUrl);
    }
    watermarkImgRef.current = null;
    setWatermarkConfig((prev) => ({ ...prev, imageUrl: null }));
  };

  useEffect(() => {
    if (!watermarkConfig.imageUrl) {
      watermarkImgRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      watermarkImgRef.current = img;
    };
    img.src = watermarkConfig.imageUrl;
  }, [watermarkConfig.imageUrl]);

  const drawWatermarkOnCanvas = useCallback(
    (ctx, canvasWidth, canvasHeight) => {
      if (!watermarkConfig.enabled) return;
      const img = watermarkImgRef.current;
      const label = (watermarkConfig.text || '').trim();
      if (!img && !label) return;

      ctx.save();
      ctx.globalAlpha = Math.max(0.1, Math.min(1, watermarkConfig.opacity ?? 0.88));
      const pad = Math.round(canvasWidth * 0.045);
      const logoSize = watermarkConfig.size || 64;
      const fontSize = Math.max(14, Math.round(logoSize * 0.34));
      ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;

      const textMetrics = label ? ctx.measureText(label) : { width: 0 };
      const gap = img && label ? 10 : 0;
      const totalW = (img ? logoSize : 0) + gap + textMetrics.width;
      const totalH = Math.max(img ? logoSize : 0, label ? fontSize + 10 : 0);

      let startX = pad;
      let startY = pad;

      if (watermarkConfig.position === 'top-right') {
        startX = canvasWidth - pad - totalW;
        startY = pad;
      } else if (watermarkConfig.position === 'bottom-left') {
        startX = pad;
        startY = canvasHeight - pad - totalH;
      } else if (watermarkConfig.position === 'bottom-right') {
        startX = canvasWidth - pad - totalW;
        startY = canvasHeight - pad - totalH;
      } else if (watermarkConfig.position === 'center') {
        startX = (canvasWidth - totalW) / 2;
        startY = (canvasHeight - totalH) / 2;
      }

      if (img && img.width > 0) {
        const aspect = img.width / img.height;
        const drawW = aspect >= 1 ? logoSize : logoSize * aspect;
        const drawH = aspect >= 1 ? logoSize / aspect : logoSize;
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 10;
        ctx.drawImage(img, startX, startY + (totalH - drawH) / 2, drawW, drawH);
      }

      if (label) {
        const textX = startX + (img ? logoSize + gap : 0);
        const textY = startY + totalH / 2 + fontSize * 0.35;
        ctx.textAlign = 'left';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 8;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(label, textX, textY);
      }

      ctx.restore();
    },
    [watermarkConfig]
  );

  // --- DeepClip Auto Recap Settings ---
  const [deepClipTab, setDeepClipTab] = useState('video');
  const [deepClipMode, setDeepClipMode] = useState('ai_recap');
  const [aspectRatio, setAspectRatio] = useState('original');
  const [tiktokHd1080p, setTiktokHd1080p] = useState(false);
  const [bgFitMode, setBgFitMode] = useState('fill');
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const [isDraggingCrop, setIsDraggingCrop] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const [outputLang, setOutputLang] = useState('my');

  // --- PRO CREATOR FEATURES ---
  const [copyrightBypass, setCopyrightBypass] = useState({
    autoZoom: true,
    zoomLevel: 1.08,
    mirrorFlip: false,
    blurOldSubtitles: false,
    blurBoxTopPct: 76,
    blurBoxHeightPct: 12,
    colorBoost: true
  });

  const [bgmUrl, setBgmUrl] = useState(null);
  const [bgmName, setBgmName] = useState('');
  const [audioMix, setAudioMix] = useState({
    voiceVolume: 1.0,
    originalVolume: 0.15,
    bgmVolume: 0.25
  });
  const bgmAudioRef = useRef(null);

  const [videoDurationSec, setVideoDurationSec] = useState(0);
  const [trimRange, setTrimRange] = useState({ start: 0, end: 0 });
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);

  const [hookBanner, setHookBanner] = useState({
    enabled: false,
    text: '🔥 မယုံနိုင်စရာ ဇာတ်သိမ်းပိုင်း!',
    showOutro: true,
    outroText: 'နောက်အပိုင်းတွေ ဆက်ကြည့်ဖို့ Follow နှိပ်ထားပါ ❤️'
  });

  const handleBgmUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (bgmUrl && bgmUrl.startsWith('blob:')) URL.revokeObjectURL(bgmUrl);
    setBgmUrl(URL.createObjectURL(file));
    setBgmName(file.name);
    setAlertMessage(`🎵 BGM "${file.name}" ကို ထည့်သွင်းပြီးပါပြီ။`);
  };

  // --- Link Import & Auto Recap State ---
  const [videoLinkUrl, setVideoLinkUrl] = useState('');
  const [isFetchingLink, setIsFetchingLink] = useState(false);
  const [fetchedLinkMeta, setFetchedLinkMeta] = useState(null);
  const [isAutoRecapping, setIsAutoRecapping] = useState(false);
  const [autoRecapStep, setAutoRecapStep] = useState('');

  // --- TTS State ---
  const [ttsText, setTtsText] = useState('');
  const [ttsSpeed, setTtsSpeed] = useState(1);
  const [ttsAudioUrl, setTtsAudioUrl] = useState(null);
  const [isGeneratingTTS, setIsGeneratingTTS] = useState(false);
  const [ttsStatus, setTtsStatus] = useState('');
  const [ttsHistory, setTtsHistory] = useState([]);
  const audioRef = useRef(null);
  const [activeVoice, setActiveVoice] = useState(VOICE_MODELS.Male[0]);
  const [activeTone, setActiveTone] = useState(TONE_MODELS[0]);
  const [isVoiceDropdownOpen, setIsVoiceDropdownOpen] = useState(false);
  const [isToneDropdownOpen, setIsToneDropdownOpen] = useState(false);

  // --- Microphone Voiceover Recorder & AI Voice Cloning State ---
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [micRecordSeconds, setMicRecordSeconds] = useState(0);
  const [recordedMicBlob, setRecordedMicBlob] = useState(null);
  const [recordedMicUrl, setRecordedMicUrl] = useState(null);
  const [isConvertingMicToAi, setIsConvertingMicToAi] = useState(false);
  const mediaRecorderRef = useRef(null);
  const micStreamRef = useRef(null);
  const micTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (micTimerRef.current) clearInterval(micTimerRef.current);
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const [clonedVoices, setClonedVoices] = useState(() => {
    try {
      const saved = localStorage.getItem('xenostudio_cloned_voices');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [cloneSampleFile, setCloneSampleFile] = useState(null);
  const [cloneSampleUrl, setCloneSampleUrl] = useState(null);
  const [cloneProfileName, setCloneProfileName] = useState('');
  const [cloneBaseVoice] = useState('Charon');
  const [cloneStyleNote, setCloneStyleNote] = useState('');
  const [isCloningVoice, setIsCloningVoice] = useState(false);

  useEffect(() => {
    try {
      const serializable = clonedVoices.map(({ sampleUrl, ...rest }) => rest);
      localStorage.setItem('xenostudio_cloned_voices', JSON.stringify(serializable));
    } catch (e) {
      console.warn('Unable to persist cloned voices', e);
    }
  }, [clonedVoices]);

  const startMicRecording = async (syncWithPreviewVideo = false) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (recordedMicUrl) URL.revokeObjectURL(recordedMicUrl);
        const url = URL.createObjectURL(blob);
        setRecordedMicBlob(blob);
        setRecordedMicUrl(url);
        if (micStreamRef.current) {
          micStreamRef.current.getTracks().forEach((t) => t.stop());
          micStreamRef.current = null;
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecordingMic(true);
      setMicRecordSeconds(0);
      if (syncWithPreviewVideo && recapVideoRef.current) {
        recapVideoRef.current.currentTime = 0;
        recapVideoRef.current.muted = true;
        recapVideoRef.current.play().catch(() => {});
        setIsRecapPlaying(true);
      }
      micTimerRef.current = setInterval(() => {
        setMicRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setAlertMessage('မိုက်ခရိုဖုန်း (Microphone) ဖွင့်ခွင့်မရပါ။ Browser Permission ကို Allow ပြုလုပ်ပေးပါ။');
    }
  };

  const stopMicRecording = () => {
    if (micTimerRef.current) {
      clearInterval(micTimerRef.current);
      micTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (recapVideoRef.current && !recapVideoRef.current.paused) {
      recapVideoRef.current.pause();
      setIsRecapPlaying(false);
    }
    setIsRecordingMic(false);
  };

  const useRecordedMicAsVoiceover = () => {
    if (!recordedMicUrl) return;
    setRecapAudioUrl(recordedMicUrl);
    setRecapAudioMode('recorded_mic');
    setAlertMessage('မိမိအသံ Record ဖိုင်ကို Video Voiceover အဖြစ် ချိတ်ဆက်ပြီးပါပြီ။');
  };

  const handleSyncAudioUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (recapAudioUrl && recapAudioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(recapAudioUrl);
    }
    const url = URL.createObjectURL(file);
    setRecapAudioUrl(url);
    setRecapAudioMode('uploaded_file');
    setAlertMessage(`"${file.name}" အသံဖိုင်ကို Sync Studio တွင် အောင်မြင်စွာ ထည့်သွင်းပြီးပါပြီ။`);
  };

  const convertRecordedMicWithAiVoice = async () => {
    if (!recordedMicBlob) return;
    setIsConvertingMicToAi(true);
    try {
      const base64Audio = (await fileToBase64(recordedMicBlob)).split(',')[1];
      const mimeType = recordedMicBlob.type || 'audio/webm';
      const langObj = OUTPUT_LANGUAGES.find((l) => l.id === outputLang) || OUTPUT_LANGUAGES[0];

      const transcribePayload = {
        contents: [
          {
            parts: [
              {
                text: `Transcribe the spoken narration in this audio into ${langObj.promptName} formatted strictly with timestamps like:\n- [00:00] Spoken sentence...\nOutput ONLY the timestamped lines.`
              },
              { inlineData: { mimeType, data: base64Audio } }
            ]
          }
        ]
      };

      const res = await callGeminiTextAPI(apiKey, transcribePayload);
      const transcribed = res.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (transcribed) {
        setV2sScript(transcribed);
        const parsed = parseScriptSegments(transcribed);
        if (parsed.length > 0) {
          setRecapSegments(parsed);
          await generateSyncedVoiceover(parsed);
        }
      }
    } catch (err) {
      setAlertMessage('မိမိအသံကို AI Voiceover ပြောင်းလဲရာတွင် အမှားအယွင်းဖြစ်နေပါသည်။');
    } finally {
      setIsConvertingMicToAi(false);
    }
  };

  const handleCloneFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (cloneSampleUrl) URL.revokeObjectURL(cloneSampleUrl);
    setCloneSampleFile(file);
    setCloneSampleUrl(URL.createObjectURL(file));
    if (!cloneProfileName) {
      setCloneProfileName(file.name.replace(/\.[^/.]+$/, '').slice(0, 24));
    }
  };

  const createClonedVoiceProfile = async (sourceBlobOrFile = cloneSampleFile, existingUrl = cloneSampleUrl) => {
    const targetMedia = sourceBlobOrFile;
    const profileLabel = cloneProfileName.trim() || `Cloned Voice #${clonedVoices.length + 1}`;
    if (!targetMedia) {
      setAlertMessage('အသံ Clone ပြုလုပ်ရန် အသံဖိုင် (MP3/WAV/M4A) တင်ပါ (သို့) မိမိအသံ Record ယူပါ။');
      return;
    }
    setIsCloningVoice(true);
    try {
      const base64Data = (await fileToBase64(targetMedia)).split(',')[1];
      const mimeType = targetMedia.type || 'audio/wav';
      const analyzePrompt = `Analyze the speaker's vocal timbre, pitch, pacing, emotional tone, and speaking cadence in this audio sample.
Return a JSON object strictly matching:
{
  "baseVoice": "Choose the closest base voice from: Charon, Zephyr, Fenrir, Kore, Aoede, Leda",
  "stylePrompt": "A concise English TTS vocal direction prompt describing exact pitch, speed, warmth, and cadence so TTS mimics this speaker (ending with ': ')",
  "summaryBurmese": "Short 4-word Burmese description of this voice"
}`;
      const payload = {
        contents: [
          {
            parts: [{ text: analyzePrompt }, { inlineData: { mimeType, data: base64Data } }]
          }
        ],
        generationConfig: { responseMimeType: 'application/json' }
      };

      const res = await callGeminiTextAPI(apiKey, payload);

      const raw = res.candidates?.[0]?.content?.parts?.[0]?.text
        ?.replace(/```json\n?/g, '')
        .replace(/```\n?/g, '')
        .trim();
      const analyzed = JSON.parse(raw || '{}');

      const validVoices = ['Charon', 'Zephyr', 'Fenrir', 'Kore', 'Aoede', 'Leda'];
      const chosenApiVoice = validVoices.includes(analyzed.baseVoice) ? analyzed.baseVoice : cloneBaseVoice;
      const customNote = cloneStyleNote.trim() ? ` (${cloneStyleNote.trim()})` : '';
      const finalPrompt =
        analyzed.stylePrompt || `Speak in the exact vocal tone and pacing of ${profileLabel}${customNote}: `;

      const newProfile = {
        id: `clone-${Date.now()}`,
        apiVoice: chosenApiVoice,
        name: profileLabel,
        desc: analyzed.summaryBurmese || 'Cloned Voice Profile',
        stylePrompt: finalPrompt,
        sampleUrl: existingUrl || URL.createObjectURL(targetMedia),
        isCloned: true
      };

      setClonedVoices((prev) => [newProfile, ...prev]);
      setActiveVoice(newProfile);
      setCloneProfileName('');
      setCloneStyleNote('');
      setAlertMessage(`"${newProfile.name}" အသံ Clone Profile ကို အောင်မြင်စွာ Save မှတ်ပြီးပါပြီ!`);
    } catch (err) {
      const fallbackProfile = {
        id: `clone-${Date.now()}`,
        apiVoice: cloneBaseVoice,
        name: profileLabel,
        desc: 'Custom Voice Profile',
        stylePrompt: `Speak naturally matching ${profileLabel} ${cloneStyleNote}: `,
        sampleUrl: existingUrl || (targetMedia ? URL.createObjectURL(targetMedia) : null),
        isCloned: true
      };
      setClonedVoices((prev) => [fallbackProfile, ...prev]);
      setActiveVoice(fallbackProfile);
      setAlertMessage(`"${fallbackProfile.name}" Voice Profile ကို Save မှတ်ပြီးပါပြီ!`);
    } finally {
      setIsCloningVoice(false);
    }
  };

  const deleteClonedProfile = (id) => {
    setClonedVoices((prev) => prev.filter((v) => v.id !== id));
    if (activeVoice?.id === id) {
      setActiveVoice(VOICE_MODELS.Male[0]);
    }
  };

  const generateTTS = async () => {
    if (!ttsText.trim()) return;
    setIsGeneratingTTS(true);
    setTtsAudioUrl(null);
    setTtsStatus('စာသားကို စစ်ဆေးနေပါသည်...');

    try {
      const chunks = splitTextIntoChunks(ttsText, 350);
      let combinedPcmBytes = new Uint8Array(0);
      let finalSampleRate = 24000;

      for (let i = 0; i < chunks.length; i++) {
        const textChunk = chunks[i];
        if (!textChunk) continue;
        setTtsStatus(`အပိုင်း ${i + 1} / ${chunks.length} ကို ဖန်တီးနေပါသည်...`);
        const prefix = activeVoice.stylePrompt || activeTone.promptModifier || '';
        const textToSpeak = prefix ? `${prefix}${textChunk}` : textChunk;

        const payload = {
          contents: [{ parts: [{ text: textToSpeak }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: activeVoice.apiVoice || activeVoice.id }
              }
            }
          }
        };

        try {
          const res = await fetchWithExponentialBackoff(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${apiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            }
          );

          const inlineData = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
          if (inlineData?.data) {
            const match = inlineData.mimeType?.match(/rate=(\d+)/);
            if (match) finalSampleRate = parseInt(match[1], 10);
            const pcmBytes = base64ToUint8Array(inlineData.data);
            const newCombined = new Uint8Array(combinedPcmBytes.length + pcmBytes.length);
            newCombined.set(combinedPcmBytes);
            newCombined.set(pcmBytes, combinedPcmBytes.length);
            combinedPcmBytes = newCombined;
          }
        } catch (chunkErr) {
          setAlertMessage(
            `API Limit ပြည့်သွားသဖြင့် အပိုင်း (${i + 1}) တွင် ရပ်တန့်သွားပါသည်။ ရရှိသလောက်ကို စုစည်းပေးထားပါသည်။`
          );
          break;
        }
        if (i < chunks.length - 1) {
          await sleep(1200);
        }
      }

      if (combinedPcmBytes.length > 0) {
        setTtsStatus('အသံများကို ပြန်လည်ဆက်စပ်နေပါသည်...');
        if (ttsAudioUrl && ttsAudioUrl.startsWith('blob:')) {
          URL.revokeObjectURL(ttsAudioUrl);
        }
        const audioUrl = URL.createObjectURL(pcmToWav(combinedPcmBytes, finalSampleRate));
        setTtsAudioUrl(audioUrl);
        setTtsHistory((prev) => [
          {
            id: Date.now(),
            text: ttsText.substring(0, 40) + '...',
            voice: activeVoice.name,
            tone: activeTone.label,
            url: audioUrl,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          },
          ...prev.slice(0, 14)
        ]);
      } else {
        throw new Error('No audio returned.');
      }
    } catch (err) {
      setAlertMessage('အသံဖန်တီးရာတွင် အမှားအယွင်းဖြစ်နေပါသည်။ အင်တာနက်ချိတ်ဆက်မှုကို စစ်ဆေးပေးပါ။');
    } finally {
      setIsGeneratingTTS(false);
      setTtsStatus('');
    }
  };

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = ttsSpeed;
  }, [ttsSpeed, ttsAudioUrl]);

  // --- V2S & Recap Sync State ---
  const [v2sFile, setV2sFile] = useState(null);
  const [v2sPreview, setV2sPreview] = useState(null);
  const [v2sScript, setV2sScript] = useState(null);
  const [isGeneratingV2S, setIsGeneratingV2S] = useState(false);
  const [v2sProcessStatus, setV2sProcessStatus] = useState('');
  const [v2sExtractedMedia, setV2sExtractedMedia] = useState(null);
  const [v2sInputKey, setV2sInputKey] = useState(`v2s-${Date.now()}`);

  const [recapSegments, setRecapSegments] = useState([]);
  const [recapStyle, setRecapStyle] = useState('funny');
  const [isRewritingRecap, setIsRewritingRecap] = useState(false);
  const [recapAudioUrl, setRecapAudioUrl] = useState(null);
  const [recapAudioMode, setRecapAudioMode] = useState('ai_tts');
  const [isGeneratingRecapAudio, setIsGeneratingRecapAudio] = useState(false);
  const [recapAudioProgress, setRecapAudioProgress] = useState('');
  const [isExportingRecapVideo, setIsExportingRecapVideo] = useState(false);
  const [recapExportProgress, setRecapExportProgress] = useState(0);
  const [exportedRecapUrl, setExportedRecapUrl] = useState(null);
  const [isRecapPlaying, setIsRecapPlaying] = useState(false);
  const [recapCurrentTime, setRecapCurrentTime] = useState(0);
  const [keepOriginalAudio, setKeepOriginalAudio] = useState(false);
  const [showSubtitlesOnRecap, setShowSubtitlesOnRecap] = useState(true);
  const [subFontSize, setSubFontSize] = useState(28);
  const [subColor, setSubColor] = useState('#FFE600');
  const [subBgOpacity, setSubBgOpacity] = useState(0.78);
  const [bilingualSubtitles, setBilingualSubtitles] = useState(false);
  const [subPositionPct, setSubPositionPct] = useState(86);
  const [subStylePreset, setSubStylePreset] = useState('classic_box');
  const [karaokeHighlight, setKaraokeHighlight] = useState(true);

  const recapVideoRef = useRef(null);
  const recapAudioRef = useRef(null);

  const applyVideoFile = (file, previewUrl) => {
    if (v2sPreview && v2sPreview !== previewUrl && v2sPreview.startsWith('blob:')) {
      URL.revokeObjectURL(v2sPreview);
    }
    if (recapAudioUrl && recapAudioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(recapAudioUrl);
    }
    if (exportedRecapUrl && exportedRecapUrl.startsWith('blob:')) {
      URL.revokeObjectURL(exportedRecapUrl);
    }
    setV2sFile(file);
    setV2sPreview(previewUrl);
    setV2sScript(null);
    setV2sProcessStatus('');
    setV2sExtractedMedia(null);
    setRecapSegments([]);
    setRecapAudioUrl(null);
    setExportedRecapUrl(null);
    setCropOffset({ x: 0, y: 0 });
    setVideoDurationSec(0);
    setTrimRange({ start: 0, end: 0 });
  };

  const handleV2sFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500 * 1024 * 1024) {
      setAlertMessage('🙏 ဗီဒီယို Size သည် 500MB ထက်ကျော်လွန်နေပါသည်။');
      setV2sInputKey(`v2s-${Date.now()}`);
      return;
    }
    setFetchedLinkMeta(null);
    applyVideoFile(file, URL.createObjectURL(file));
    setV2sInputKey(`v2s-${Date.now()}`);
  };

  const clearV2sVideo = (e) => {
    if (e) e.stopPropagation();
    setV2sFile(null);
    if (v2sPreview && v2sPreview.startsWith('blob:')) URL.revokeObjectURL(v2sPreview);
    setV2sPreview(null);
    setV2sScript(null);
    setV2sProcessStatus('');
    setV2sExtractedMedia(null);
    setRecapSegments([]);
    setRecapAudioUrl(null);
    setExportedRecapUrl(null);
    setFetchedLinkMeta(null);
    setVideoDurationSec(0);
    setTrimRange({ start: 0, end: 0 });
    setV2sInputKey(`v2s-${Date.now()}`);
  };

  const handlePasteLink = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setVideoLinkUrl(text.trim());
    } catch {
      setAlertMessage('Clipboard မှ ဖတ်မရပါ။ Link ကို အကွက်ထဲသို့ တိုက်ရိုက် Paste ချပေးပါ။');
    }
  };

  const fetchVideoFromLink = async (rawUrl = videoLinkUrl) => {
    const cleanUrl = (rawUrl || '').trim();
    if (!cleanUrl) {
      setAlertMessage('TikTok သို့မဟုတ် YouTube Link ကို အရင်ထည့်ပေးပါ။');
      return null;
    }
    setIsFetchingLink(true);
    setV2sProcessStatus('Link မှ ဗီဒီယို အချက်အလက် ဆွဲယူနေပါသည်...');

    try {
      const isTikTok = /tiktok\.com|vt\.tiktok|vm\.tiktok/i.test(cleanUrl);
      const isYouTube = /youtube\.com|youtu\.be/i.test(cleanUrl);

      if (isTikTok) {
        const res = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(cleanUrl)}&hd=1`);
        const json = await res.json();
        if (json?.code === 0 && json?.data) {
          const videoSrc = json.data.hdplay || json.data.play;
          const title = json.data.title || 'TikTok Video';
          const duration = json.data.duration || 30;
          const cover = json.data.cover || json.data.origin_cover;

          setV2sProcessStatus('TikTok HD ဗီဒီယိုဖိုင် ဒေါင်းယူနေပါသည်...');
          try {
            const vidRes = await fetch(videoSrc);
            if (!vidRes.ok) throw new Error('Stream blocked');
            const blob = await vidRes.blob();
            const file = new File([blob], `TikTok_${Date.now()}.mp4`, { type: 'video/mp4' });
            const objUrl = URL.createObjectURL(file);
            applyVideoFile(file, objUrl);
            const meta = { platform: 'TikTok', title, duration, cover, videoUrl: objUrl, sourceUrl: cleanUrl };
            setFetchedLinkMeta(meta);
            return { file, meta };
          } catch {
            applyVideoFile(null, videoSrc);
            const meta = { platform: 'TikTok', title, duration, cover, videoUrl: videoSrc, sourceUrl: cleanUrl };
            setFetchedLinkMeta(meta);
            return { file: null, meta };
          }
        }
      }

      if (isYouTube) {
        let title = 'YouTube Video';
        try {
          const oembed = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(cleanUrl)}`);
          const ojson = await oembed.json();
          if (ojson?.title) title = ojson.title;
        } catch {}
        const meta = { platform: 'YouTube', title, duration: 60, sourceUrl: cleanUrl };
        setFetchedLinkMeta(meta);
        setAlertMessage('YouTube Link ချိတ်ဆက်ပြီးပါပြီ။ Auto Recap ကို ဆက်လက်လုပ်ဆောင်နိုင်ပါသည် (ဗီဒီယိုဖိုင်ရှိပါက တိုက်ရိုက်တင်၍လည်း Render ထုတ်နိုင်ပါသည်)။');
        return { file: null, meta };
      }

      const meta = { platform: 'Web Video', title: cleanUrl, duration: 45, sourceUrl: cleanUrl };
      setFetchedLinkMeta(meta);
      return { file: null, meta };
    } catch (err) {
      setAlertMessage('Link မှ ဗီဒီယိုဆွဲယူရာတွင် အဆင်မပြေပါ။ Link မှန်ကန်ကြောင်း စစ်ဆေးပါ (သို့) Video ဖိုင်တိုက်ရိုက်တင်ပေးပါ။');
      return null;
    } finally {
      setIsFetchingLink(false);
      setV2sProcessStatus('');
    }
  };

  const generateV2S = async (overrideFile = null, overrideLinkMeta = null) => {
    const fileToUse = overrideFile || v2sFile;
    const linkMetaToUse = overrideLinkMeta || fetchedLinkMeta;
    if (!fileToUse && !linkMetaToUse) return null;

    setIsGeneratingV2S(true);
    setV2sProcessStatus('Extracting media safely...');

    const langObj = OUTPUT_LANGUAGES.find((l) => l.id === outputLang) || OUTPUT_LANGUAGES[0];
    const langInstruction = langObj.promptName;

    try {
      let mediaData = overrideFile ? null : v2sExtractedMedia;
      let modeRule = `Transcribe and translate every spoken line and key visual action accurately into ${langInstruction}.`;
      if (deepClipMode === 'pro_recap') {
        modeRule = `PRO AI RECAP MODE: Skip silent/boring pauses, merge consecutive actions, and create a punchy, fast-paced viral movie recap narration in ${langInstruction} synced to the active scenes.`;
      } else if (deepClipMode === 'ai_recap') {
        modeRule = `AI RECAP MODE: Narrate ONLY the scenes where characters speak or key plot events happen in engaging ${langInstruction}, synced precisely to the video timestamps.`;
      } else if (deepClipMode === 'subtitle_mode') {
        modeRule = bilingualSubtitles
          ? `BILINGUAL SUBTITLE MODE: Transcribe EVERY spoken sentence with exact timestamps. Format each line as: - [MM:SS] Translated ${langInstruction} subtitle || Original spoken language transcription. Keep natural dialogue accuracy.`
          : `SUBTITLE MODE: Transcribe and translate EVERY spoken sentence accurately into natural ${langInstruction} dialogue subtitles with exact timestamps. Do NOT summarize or skip dialogue.`;
      }

      const strictInstructions = `You are a professional video recap & subtitle scriptwriter. Listen and watch the ENTIRE duration from start to finish.
${modeRule}
CRITICAL FORMATTING RULE:
Format your output EXACTLY like this example:
- [00:00] ${deepClipMode === 'subtitle_mode' && bilingualSubtitles ? 'ပထမဆုံး စကားပြော... || First spoken dialogue...' : 'ပထမဆုံး စကားပြော သို့မဟုတ် လှုပ်ရှားမှု...'}
- [00:04] ${deepClipMode === 'subtitle_mode' && bilingualSubtitles ? 'ဒုတိယ စကားပြော... || Second spoken dialogue...' : 'ဒုတိယ စကားပြော...'}
Use the dash (- ) and brackets [MM:SS] for EVERY single line. Keep each segment concise (2.5 to 3.5 words per second) so voiceover syncs 100% with the clip duration. Output ONLY the timestamped lines.`;

      if (fileToUse) {
        if (!mediaData) {
          if (fileToUse.size > 15 * 1024 * 1024) {
            setV2sProcessStatus('500MB အထိ ဖိုင်ကြီးများအတွက် အသံကို လုံခြုံစွာ ချုံ့ထုတ်နေပါသည်...');
            mediaData = await extractAudioFromVideo(fileToUse);
            if (!mediaData) {
              if (fileToUse.size > 45 * 1024 * 1024) {
                setAlertMessage('ဤဗီဒီယိုဖိုင်တွင် အသံလမ်းကြောင်း မပါဝင်သဖြင့် 45MB အောက် ဖိုင်ကိုသာ တိုက်ရိုက်စစ်ဆေးနိုင်ပါသည်။');
                return null;
              }
              setV2sProcessStatus('Uploading Large Video...');
              mediaData = { base64: (await fileToBase64(fileToUse)).split(',')[1], mimeType: fileToUse.type };
            }
          } else {
            setV2sProcessStatus('Uploading Video...');
            mediaData = { base64: (await fileToBase64(fileToUse)).split(',')[1], mimeType: fileToUse.type };
          }
          setV2sExtractedMedia(mediaData);
        }

        const payload = {
          contents: [
            {
              parts: [
                { text: `${strictInstructions} Please begin.` },
                { inlineData: { mimeType: mediaData.mimeType, data: mediaData.base64 } }
              ]
            }
          ],
          systemInstruction: {
            parts: [{ text: 'Strictly follow the - [MM:SS] formatting. Keep generating until the end of the video.' }]
          },
          generationConfig: { maxOutputTokens: 8192 }
        };

        setV2sProcessStatus('AI မှ အချိန်ကိုက် Script ရေးသားနေပါသည်...');
        const res = await callGeminiTextAPI(apiKey, payload);
        const scriptText = res.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
        setV2sScript(scriptText);
        const parsed = parseScriptSegments(scriptText);
        if (parsed.length > 0) setRecapSegments(parsed);
        return scriptText;
      } else if (linkMetaToUse) {
        setV2sProcessStatus('Link မှ အကြောင်းအရာကို AI ဖြင့် Recap Script ရေးသားနေပါသည်...');
        const linkPrompt = `${strictInstructions}
Analyze this ${linkMetaToUse.platform} video:
URL: ${linkMetaToUse.sourceUrl}
Title / Caption: ${linkMetaToUse.title}
Duration: ~${linkMetaToUse.duration || 45} seconds.
Create a complete, engaging timestamped script from [00:00] to [${formatSecLabel(linkMetaToUse.duration || 45)}] with 10 to 15 scene segments in ${langInstruction}.`;

        const payload = {
          contents: [{ parts: [{ text: linkPrompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { maxOutputTokens: 8192 }
        };

        const res = await callGeminiTextAPI(apiKey, payload);
        const scriptText = res.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
        setV2sScript(scriptText);
        const parsed = parseScriptSegments(scriptText);
        if (parsed.length > 0) setRecapSegments(parsed);
        return scriptText;
      }
      return null;
    } catch (err) {
      setAlertMessage('API Limit ပြည့်နေပါသည် (သို့) အင်တာနက် အမှားအယွင်းရှိနေပါသည်။ ခဏစောင့်ပြီး ပြန်ကြိုးစားပါ။');
      return null;
    } finally {
      setIsGeneratingV2S(false);
      setV2sProcessStatus('');
    }
  };

  const continueV2S = async () => {
    if (!v2sScript || !v2sExtractedMedia) return;
    setIsGeneratingV2S(true);
    setV2sProcessStatus('Continuing transcription...');

    try {
      let currentScript = v2sScript.trim();
      const lastNewlineIdx = currentScript.lastIndexOf('\n');
      let lastCompletedLine = currentScript;

      if (lastNewlineIdx !== -1) {
        lastCompletedLine = currentScript.substring(lastNewlineIdx + 1);
        if (!lastCompletedLine.includes(']') || lastCompletedLine.length < 15) {
          currentScript = currentScript.substring(0, lastNewlineIdx).trim();
          lastCompletedLine = currentScript.substring(currentScript.lastIndexOf('\n') + 1);
        }
      }

      const continuePrompt = `You are an expert transcriber. Attached is the media file. You stopped halfway. Here is the exact last completed line you wrote: "${lastCompletedLine}"
CONTINUE the transcription from the EXACT NEXT SCENE after that line. DO NOT repeat that line. Remember the CRITICAL FORMATTING RULE: - [MM:SS] Text... Output ONLY the new bullet points.`;

      const payload = {
        contents: [
          {
            parts: [
              { text: continuePrompt },
              { inlineData: { mimeType: v2sExtractedMedia.mimeType, data: v2sExtractedMedia.base64 } }
            ]
          }
        ],
        generationConfig: { maxOutputTokens: 8192 }
      };

      const res = await callGeminiTextAPI(apiKey, payload);

      const newText = (res.candidates?.[0]?.content?.parts?.[0]?.text || '')
        .trim()
        .replace(/^(Here is|Sure|Continuing).*:\n?/gi, '')
        .trim();
      const merged = currentScript + '\n' + newText;
      setV2sScript(merged);
      const parsed = parseScriptSegments(merged);
      if (parsed.length > 0) setRecapSegments(parsed);
    } catch (err) {
      setAlertMessage('API Limit ပြည့်နေပါသည် (သို့) အင်တာနက် အမှားအယွင်းရှိနေပါသည်။');
    } finally {
      setIsGeneratingV2S(false);
      setV2sProcessStatus('');
    }
  };

  const syncScriptWithTiming = async (sourceScript = v2sScript, overrideStyle = recapStyle) => {
    const raw = sourceScript || v2sScript;
    if (!raw) return [];
    const baseSegments = parseScriptSegments(raw);
    if (baseSegments.length === 0) {
      setAlertMessage('အချိန်မှတ် [MM:SS] ပါဝင်သော စာသားများ မတွေ့ရှိပါ။');
      return [];
    }

    setIsRewritingRecap(true);
    const langObj = OUTPUT_LANGUAGES.find((l) => l.id === outputLang) || OUTPUT_LANGUAGES[0];

    try {
      let styleInstruction =
        'Lively, funny Myanmar movie recap narrator style (like ကျော်ဝဏ style: ဘရိုတို့ရေ..., ဟာ..., လုပ်ချလိုက်ပြီဗျို့...).';
      if (overrideStyle === 'monk') {
        styleInstruction =
          'Respectful, calm, compassionate Myanmar Buddhist monk (ဘုန်းဘုန်း) Dhamma sermon storytelling style (ဒကာတို့ရေ..., လောကသဘာဝကို ဆင်ခြင်ကြည့်ရင်...).';
      } else if (overrideStyle === 'dramatic') {
        styleInstruction = 'Intense, dramatic, suspenseful cinema recap narration.';
      } else if (overrideStyle === 'concise') {
        styleInstruction = 'Ultra-clean, crisp, accurate narration strictly matching the exact spoken duration.';
      }

      if (deepClipMode === 'subtitle_mode') {
        styleInstruction =
          'Accurate, natural subtitle translation without adding narrator commentary. Keep exact dialogue meaning.';
      }

      const segmentSpecs = baseSegments.map((s, idx) => ({
        index: idx,
        time: `${formatSecLabel(s.startSec)} - ${formatSecLabel(s.endSec)}`,
        durationSec: Math.max(1, Math.round(s.endSec - s.startSec)),
        maxWords: Math.max(4, Math.round((s.endSec - s.startSec) * 3.1)),
        originalText: s.text
      }));

      const prompt = `You are a master Video Recap Script & Timing Sync Editor.
Rewrite each scene's script into ${langObj.promptName} using this style: ${styleInstruction}
CRITICAL SYNC RULE:
Each scene has a strict "durationSec" and "maxWords" budget. Your rewritten text for each scene MUST fit naturally when spoken aloud within "durationSec" (roughly 2.5 to 3.2 words per second) so that audio never overlaps or lags behind the video clip!
Return a JSON array of objects strictly matching: [{"index": 0, "syncedText": "..."}]
Input scenes:
${JSON.stringify(segmentSpecs)}`;

      const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' }
      };

      const res = await callGeminiTextAPI(apiKey, payload);

      const rawJson = (res.candidates?.[0]?.content?.parts?.[0]?.text || '[]')
        .replace(/```json\n?/g, '')
        .replace(/```\n?/g, '')
        .trim();
      const rewrittenList = JSON.parse(rawJson);

      const updated = baseSegments.map((seg, idx) => {
        const found = rewrittenList.find((r) => r.index === idx);
        return found && found.syncedText ? { ...seg, text: found.syncedText.trim() } : seg;
      });
      setRecapSegments(updated);
      return updated;
    } catch (err) {
      setRecapSegments(baseSegments);
      return baseSegments;
    } finally {
      setIsRewritingRecap(false);
    }
  };

  const generateSyncedVoiceover = async (segmentsOverride = null) => {
    const targetSegments = segmentsOverride || recapSegments;
    if (!targetSegments || targetSegments.length === 0) return null;
    setIsGeneratingRecapAudio(true);
    setRecapAudioUrl(null);
    setRecapAudioMode('ai_tts');

    try {
      const sampleRate = 24000;
      const lastSeg = targetSegments[targetSegments.length - 1];
      const videoDur =
        recapVideoRef.current && Number.isFinite(recapVideoRef.current.duration) && recapVideoRef.current.duration > 0
          ? recapVideoRef.current.duration
          : videoDurationSec > 0
          ? videoDurationSec
          : lastSeg.endSec + 1;
      const totalDurationSec = Math.max(lastSeg.endSec + 1, videoDur);
      const masterPcm = new Int16Array(Math.ceil(totalDurationSec * sampleRate));

      for (let i = 0; i < targetSegments.length; i++) {
        const seg = targetSegments[i];
        setRecapAudioProgress(
          `အခန်း ${i + 1} / ${targetSegments.length} (${formatSecLabel(seg.startSec)}) အသံသွင်းနေပါသည်...`
        );
        if (!seg.text.trim()) continue;

        const prefix = activeVoice.stylePrompt || activeTone.promptModifier || '';
        const textToSpeak = prefix ? `${prefix}${seg.text}` : seg.text;

        const payload = {
          contents: [{ parts: [{ text: textToSpeak }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: activeVoice.apiVoice || activeVoice.id }
              }
            }
          }
        };

        const res = await fetchWithExponentialBackoff(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          }
        );

        const inlineData = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
        if (inlineData?.data) {
          const rawBytes = base64ToUint8Array(inlineData.data);
          const alignedBuffer = rawBytes.buffer.slice(
            rawBytes.byteOffset,
            rawBytes.byteOffset + Math.floor(rawBytes.byteLength / 2) * 2
          );
          const segSamples = new Int16Array(alignedBuffer);

          const slotDuration = Math.max(0.8, seg.endSec - seg.startSec);
          const maxSlotSamples = Math.floor(slotDuration * sampleRate);
          const startSampleIdx = Math.floor(seg.startSec * sampleRate);

          let finalSegSamples = segSamples;
          if (segSamples.length > maxSlotSamples) {
            const speedRatio = segSamples.length / maxSlotSamples;
            const targetLen =
              speedRatio <= 1.38 ? maxSlotSamples : Math.floor(segSamples.length / 1.32);
            finalSegSamples = resamplePcm16(segSamples, targetLen);
          }

          for (let j = 0; j < finalSegSamples.length; j++) {
            const destIdx = startSampleIdx + j;
            if (destIdx < masterPcm.length) {
              masterPcm[destIdx] = finalSegSamples[j];
            }
          }
        }

        if (i < targetSegments.length - 1) await sleep(500);
      }

      const wavBlob = pcmToWav(new Uint8Array(masterPcm.buffer), sampleRate);
      if (recapAudioUrl && recapAudioUrl.startsWith('blob:')) {
        URL.revokeObjectURL(recapAudioUrl);
      }
      const url = URL.createObjectURL(wavBlob);
      setRecapAudioUrl(url);
      return url;
    } catch (err) {
      setAlertMessage('Time-Synced Voiceover ထုတ်လုပ်ရာတွင် API Limit ပြည့်သွားပါသည်။ ခဏစောင့်ပြီး ထပ်စမ်းကြည့်ပါ။');
      return null;
    } finally {
      setIsGeneratingRecapAudio(false);
      setRecapAudioProgress('');
    }
  };

  // --- ONE-CLICK TIKTOK / VIDEO AUTO RECAP PIPELINE ---
  const runOneClickAutoRecap = async () => {
    setIsAutoRecapping(true);
    try {
      let currentFile = v2sFile;
      let currentMeta = fetchedLinkMeta;

      if (videoLinkUrl.trim() && fetchedLinkMeta?.sourceUrl !== videoLinkUrl.trim()) {
        setAutoRecapStep('၁/၄ • TikTok / YouTube Link မှ ဗီဒီယို ဆွဲယူနေပါသည်...');
        const fetched = await fetchVideoFromLink(videoLinkUrl);
        if (!fetched) {
          setIsAutoRecapping(false);
          setAutoRecapStep('');
          return;
        }
        currentFile = fetched.file;
        currentMeta = fetched.meta;
      }

      if (!currentFile && !currentMeta) {
        setAlertMessage('TikTok / YouTube Link ထည့်ပါ (သို့) Video ဖိုင် ရွေးချယ်ပေးပါ။');
        setIsAutoRecapping(false);
        setAutoRecapStep('');
        return;
      }

      setAutoRecapStep('၂/၄ • ဗီဒီယို အခန်းတိုင်းကို AI ဖြင့် စာသားခွဲထုတ်နေပါသည်...');
      const extractedScript = await generateV2S(currentFile, currentMeta);
      if (!extractedScript) {
        setIsAutoRecapping(false);
        setAutoRecapStep('');
        return;
      }

      setAutoRecapStep('၃/၄ • အချိန်ကိုက် Auto Recap ဇာတ်ညွှန်း ပြန်ရေးနေပါသည်...');
      const syncedSegs =
        deepClipMode === 'subtitle_mode'
          ? parseScriptSegments(extractedScript)
          : await syncScriptWithTiming(extractedScript, recapStyle);

      if (deepClipMode === 'subtitle_mode') {
        setKeepOriginalAudio(true);
      } else if (syncedSegs && syncedSegs.length > 0) {
        setAutoRecapStep('၄/၄ • Sync ဖြစ်သော AI Voiceover အသံသွင်းနေပါသည်...');
        await generateSyncedVoiceover(syncedSegs);
      }

      setActiveTab('sync');
      setAutoRecapStep('');
    } catch (err) {
      setAlertMessage('Auto Recap လုပ်ဆောင်ရာတွင် အမှားအယွင်းဖြစ်နေပါသည်။');
    } finally {
      setIsAutoRecapping(false);
      setAutoRecapStep('');
    }
  };

  const openSyncStudio = () => {
    if (!v2sScript && recapSegments.length === 0) {
      setAlertMessage('အရင်ဆုံး ဗီဒီယိုတင်ပြီး Auto Recap နှိပ်ပါ (သို့) Extract Transcript လုပ်ပါ။');
      return;
    }
    if (recapSegments.length === 0 && v2sScript) {
      const parsed = parseScriptSegments(v2sScript);
      if (parsed.length === 0) {
        setAlertMessage('Timestamp [MM:SS] ပါဝင်သော Script မတွေ့ရှိပါ။');
        return;
      }
      setRecapSegments(parsed);
    }
    setActiveTab('sync');
  };

  const toggleRecapPreviewPlayback = () => {
    const vid = recapVideoRef.current;
    const aud = recapAudioRef.current;
    const bgm = bgmAudioRef.current;
    if (!vid) return;
    if (vid.paused) {
      const startPos = trimRange.start > 0 && vid.currentTime < trimRange.start ? trimRange.start : vid.currentTime;
      vid.currentTime = startPos;
      vid.playbackRate = playbackSpeed;
      vid.volume = keepOriginalAudio ? audioMix.originalVolume : 0;
      if (aud && recapAudioUrl) {
        aud.currentTime = startPos;
        aud.playbackRate = playbackSpeed;
        aud.volume = Math.min(1, audioMix.voiceVolume);
        aud.play().catch(() => {});
      }
      if (bgm && bgmUrl) {
        bgm.volume = Math.min(1, audioMix.bgmVolume);
        bgm.play().catch(() => {});
      }
      vid.play().catch(() => {});
      setIsRecapPlaying(true);
    } else {
      vid.pause();
      if (aud) aud.pause();
      if (bgm) bgm.pause();
      setIsRecapPlaying(false);
    }
  };

  const addNewSceneSegment = () => {
    const lastEnd = recapSegments.length > 0 ? recapSegments[recapSegments.length - 1].endSec : 0;
    const newSeg = {
      id: `seg-custom-${Date.now()}`,
      startStr: formatSecLabel(lastEnd),
      startSec: lastEnd,
      endSec: lastEnd + 4,
      text: 'အခန်းသစ် စာသားရိုက်ထည့်ပါ...',
      originalText: ''
    };
    setRecapSegments((prev) => [...prev, newSeg]);
  };

  const deleteSceneSegment = (idx) => {
    setRecapSegments((prev) => prev.filter((_, i) => i !== idx));
  };

  const exportSyncedRecapVideo = async () => {
    if (!v2sPreview) {
      setAlertMessage('Export ထုတ်ရန် ဗီဒီယိုဖိုင် တင်ထားရန် လိုအပ်ပါသည်။');
      return;
    }
    setIsExportingRecapVideo(true);
    setRecapExportProgress(1);
    setExportedRecapUrl(null);

    const hiddenVid = document.createElement('video');
    hiddenVid.src = v2sPreview;
    hiddenVid.crossOrigin = 'anonymous';
    hiddenVid.playsInline = true;
    hiddenVid.muted = !keepOriginalAudio;
    hiddenVid.playbackRate = playbackSpeed;

    let hiddenAud = null;
    if (recapAudioUrl) {
      hiddenAud = new Audio(recapAudioUrl);
      hiddenAud.crossOrigin = 'anonymous';
      hiddenAud.playbackRate = playbackSpeed;
    }

    let hiddenBgm = null;
    if (bgmUrl) {
      hiddenBgm = new Audio(bgmUrl);
      hiddenBgm.crossOrigin = 'anonymous';
      hiddenBgm.loop = true;
    }

    let audioCtx = null;

    try {
      await new Promise((resolve, reject) => {
        hiddenVid.onloadedmetadata = () => resolve();
        hiddenVid.onerror = () => reject(new Error('Video load failed'));
      });

      const canvas = document.createElement('canvas');
      const ratioObj = ASPECT_RATIOS.find((r) => r.id === aspectRatio) || ASPECT_RATIOS[0];
      const scaleMult = tiktokHd1080p ? 2 : 1.3333;
      if (aspectRatio === 'original') {
        const vw = hiddenVid.videoWidth || 720;
        const vh = hiddenVid.videoHeight || 1280;
        const maxDim = tiktokHd1080p ? 1080 : 720;
        const scale = Math.min(maxDim / Math.min(vw, vh), 1.5);
        canvas.width = Math.round(vw * scale);
        canvas.height = Math.round(vh * scale);
      } else {
        canvas.width = Math.round(ratioObj.w * scaleMult);
        canvas.height = Math.round(ratioObj.h * scaleMult);
      }
      const ctx = canvas.getContext('2d');

      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      const dest = audioCtx.createMediaStreamDestination();

      if (keepOriginalAudio) {
        try {
          const vidSource = audioCtx.createMediaElementSource(hiddenVid);
          const vidGain = audioCtx.createGain();
          vidGain.gain.value = audioMix.originalVolume;
          vidSource.connect(vidGain);
          vidGain.connect(dest);
        } catch (e) {}
      }

      if (hiddenAud) {
        try {
          const audSource = audioCtx.createMediaElementSource(hiddenAud);
          const audGain = audioCtx.createGain();
          audGain.gain.value = audioMix.voiceVolume;
          audSource.connect(audGain);
          audGain.connect(dest);
        } catch (e) {}
      }

      if (hiddenBgm) {
        try {
          const bgmSource = audioCtx.createMediaElementSource(hiddenBgm);
          const bgmGain = audioCtx.createGain();
          bgmGain.gain.value = audioMix.bgmVolume;
          bgmSource.connect(bgmGain);
          bgmGain.connect(dest);
        } catch (e) {}
      }

      const canvasStream = canvas.captureStream(30);
      const combinedTracks = [...canvasStream.getVideoTracks(), ...dest.stream.getAudioTracks()];
      const combinedStream = new MediaStream(combinedTracks);

      const supportedTypes = [
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4;codecs=h264,aac',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm'
      ];
      const mimeType = supportedTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const isMp4Output = mimeType.includes('mp4');

      const recorder = mimeType
        ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: tiktokHd1080p ? 8000000 : 4500000 })
        : new MediaRecorder(combinedStream);

      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const recordingDone = new Promise((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: isMp4Output ? 'video/mp4' : mimeType || 'video/webm' });
          resolve(URL.createObjectURL(blob));
        };
      });

      const safeDur =
        Number.isFinite(hiddenVid.duration) && hiddenVid.duration > 0
          ? hiddenVid.duration
          : videoDurationSec > 0
          ? videoDurationSec
          : 60;
      const startAt = trimRange.start > 0 && trimRange.start < safeDur ? trimRange.start : 0;
      const endAt = trimRange.end > startAt && trimRange.end <= safeDur ? trimRange.end : safeDur;

      let lastPctReported = -1;
      let cachedSegId = null;
      let cachedWrappedLines = [];
      let cachedOrigLines = [];

      recorder.start(250);
      hiddenVid.currentTime = startAt;
      if (hiddenAud) hiddenAud.currentTime = startAt;
      if (hiddenBgm) hiddenBgm.currentTime = 0;

      await hiddenVid.play();
      if (hiddenAud) await hiddenAud.play().catch(() => {});
      if (hiddenBgm) await hiddenBgm.play().catch(() => {});

      const renderLoop = () => {
        if (hiddenVid.paused || hiddenVid.ended || hiddenVid.currentTime >= endAt) {
          if (!hiddenVid.paused && hiddenVid.currentTime >= endAt) {
            hiddenVid.pause();
          }
          return;
        }
        const totalTrimDur = Math.max(0.5, endAt - startAt);
        const pct = Math.min(99, Math.round(((hiddenVid.currentTime - startAt) / totalTrimDur) * 100));
        if (pct !== lastPctReported) {
          lastPctReported = pct;
          setRecapExportProgress(pct);
        }

        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const vw = hiddenVid.videoWidth || canvas.width;
        const vh = hiddenVid.videoHeight || canvas.height;
        const zoomFactor = copyrightBypass.autoZoom ? copyrightBypass.zoomLevel : 1.0;

        ctx.save();
        if (copyrightBypass.colorBoost) {
          ctx.filter = 'contrast(1.06) saturate(1.12)';
        }
        if (copyrightBypass.mirrorFlip) {
          ctx.translate(canvas.width, 0);
          ctx.scale(-1, 1);
        }

        if (bgFitMode === 'blur') {
          ctx.save();
          ctx.filter = 'blur(26px) brightness(0.65)';
          const coverScale = Math.max(canvas.width / vw, canvas.height / vh) * 1.1;
          ctx.drawImage(
            hiddenVid,
            (canvas.width - vw * coverScale) / 2,
            (canvas.height - vh * coverScale) / 2,
            vw * coverScale,
            vh * coverScale
          );
          ctx.restore();

          const containScale = Math.min(canvas.width / vw, canvas.height / vh) * zoomFactor;
          const drawW = vw * containScale;
          const drawH = vh * containScale;
          const flipSign = copyrightBypass.mirrorFlip ? -1 : 1;
          ctx.drawImage(
            hiddenVid,
            (canvas.width - drawW) / 2 + cropOffset.x * flipSign,
            (canvas.height - drawH) / 2 + cropOffset.y,
            drawW,
            drawH
          );
        } else {
          const coverScale = Math.max(canvas.width / vw, canvas.height / vh) * zoomFactor;
          const drawW = vw * coverScale;
          const drawH = vh * coverScale;
          const flipSign = copyrightBypass.mirrorFlip ? -1 : 1;
          ctx.drawImage(
            hiddenVid,
            (canvas.width - drawW) / 2 + cropOffset.x * flipSign,
            (canvas.height - drawH) / 2 + cropOffset.y,
            drawW,
            drawH
          );
        }
        ctx.restore();

        // Blur Mask for Original Subtitles (with iOS Safari fallback)
        if (copyrightBypass.blurOldSubtitles) {
          const maskY = Math.round((copyrightBypass.blurBoxTopPct / 100) * canvas.height);
          const maskH = Math.round((copyrightBypass.blurBoxHeightPct / 100) * canvas.height);
          ctx.save();
          if ('filter' in ctx) {
            ctx.filter = 'blur(18px)';
            ctx.drawImage(canvas, 0, maskY, canvas.width, maskH, 0, maskY, canvas.width, maskH);
            ctx.filter = 'none';
          }
          ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
          ctx.fillRect(0, maskY, canvas.width, maskH);
          ctx.restore();
        }

        drawWatermarkOnCanvas(ctx, canvas.width, canvas.height);

        const now = hiddenVid.currentTime;

        // Viral Intro Hook Banner (First 3.5 seconds)
        if (hookBanner.enabled && now - startAt <= 3.5 && hookBanner.text.trim()) {
          const hFont = Math.round(canvas.width * 0.044);
          ctx.save();
          ctx.font = `900 ${hFont}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'center';
          const bannerY = Math.round(canvas.height * 0.11);
          const bannerH = hFont * 2.1;
          ctx.fillStyle = 'rgba(220, 38, 38, 0.92)';
          ctx.fillRect(canvas.width * 0.06, bannerY, canvas.width * 0.88, bannerH);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(hookBanner.text.trim(), canvas.width / 2, bannerY + bannerH * 0.68);
          ctx.restore();
        }

        // End Outro Call-To-Action Card (Last 3 seconds)
        if (hookBanner.showOutro && endAt - now <= 3.0 && hookBanner.outroText.trim()) {
          const oFont = Math.round(canvas.width * 0.04);
          ctx.save();
          ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.font = `900 ${oFont}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillStyle = '#FFD700';
          ctx.fillText(hookBanner.outroText.trim(), canvas.width / 2, canvas.height * 0.48);
          ctx.restore();
        }

        const activeSeg = recapSegments.find((s) => now >= s.startSec && now <= s.endSec);

        if (showSubtitlesOnRecap && activeSeg && activeSeg.text) {
          const fontSize = Math.round(subFontSize * (canvas.width / 540));
          ctx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'center';

          const padding = Math.round(canvas.width * 0.06);
          const maxWidth = canvas.width - padding * 2;
          if (cachedSegId !== activeSeg.id) {
            cachedSegId = activeSeg.id;
            const wrapText = (txt) => {
              const words = txt.split(' ');
              const out = [];
              let cur = '';
              for (let w of words) {
                const test = cur ? `${cur} ${w}` : w;
                if (ctx.measureText(test).width > maxWidth && cur) {
                  out.push(cur);
                  cur = w;
                } else {
                  cur = test;
                }
              }
              if (cur) out.push(cur);
              return out;
            };
            cachedWrappedLines = wrapText(activeSeg.text);
            cachedOrigLines =
              bilingualSubtitles && activeSeg.originalText ? wrapText(activeSeg.originalText) : [];
          }

          const lines = cachedWrappedLines;
          const origLines = cachedOrigLines;
          const lineHeight = Math.round(fontSize * 1.32);
          const origFontSize = Math.max(14, Math.round(fontSize * 0.72));
          const origLineHeight = Math.round(origFontSize * 1.28);
          const boxH =
            lines.length * lineHeight +
            (origLines.length > 0 ? origLines.length * origLineHeight + 8 : 0) +
            26;
          const centerY = Math.round((subPositionPct / 100) * canvas.height);
          const boxY = Math.max(
            20,
            Math.min(canvas.height - boxH - 16, centerY - Math.round(boxH / 2))
          );

          if (subStylePreset !== 'outline_only' && subBgOpacity > 0.02) {
            ctx.fillStyle =
              subStylePreset === 'pill_dark'
                ? `rgba(15, 23, 42, ${Math.min(0.95, subBgOpacity + 0.1)})`
                : `rgba(0, 0, 0, ${subBgOpacity})`;
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') {
              ctx.roundRect(padding - 10, boxY, maxWidth + 20, boxH, subStylePreset === 'pill_dark' ? 28 : 14);
            } else {
              ctx.rect(padding - 10, boxY, maxWidth + 20, boxH);
            }
            ctx.fill();
          }

          ctx.fillStyle = subColor;
          ctx.shadowColor = 'rgba(0,0,0,0.95)';
          ctx.shadowBlur = subStylePreset === 'neon_glow' ? 16 : 8;
          ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.12));
          ctx.strokeStyle = 'rgba(0,0,0,0.9)';

          lines.forEach((lineItem, idx) => {
            const yPos = boxY + 20 + fontSize + idx * lineHeight;
            if (subStylePreset === 'outline_only') {
              ctx.strokeText(lineItem, canvas.width / 2, yPos);
            }
            ctx.fillText(lineItem, canvas.width / 2, yPos);

            if (karaokeHighlight && activeSeg.endSec > activeSeg.startSec) {
              const progress = Math.max(
                0,
                Math.min(1, (now - activeSeg.startSec) / (activeSeg.endSec - activeSeg.startSec))
              );
              const lineWidth = ctx.measureText(lineItem).width;
              const startX = canvas.width / 2 - lineWidth / 2;
              ctx.save();
              ctx.beginPath();
              ctx.rect(startX, yPos - fontSize, lineWidth * progress, fontSize * 1.35);
              ctx.clip();
              ctx.fillStyle = '#39FF14';
              ctx.fillText(lineItem, canvas.width / 2, yPos);
              ctx.restore();
            }
          });

          if (origLines.length > 0) {
            ctx.font = `700 ${origFontSize}px system-ui, -apple-system, sans-serif`;
            ctx.fillStyle = '#E2E8F0';
            const origStartY = boxY + 22 + lines.length * lineHeight;
            origLines.forEach((oLine, idx) => {
              const yPos = origStartY + origFontSize + idx * origLineHeight;
              if (subStylePreset === 'outline_only') {
                ctx.strokeText(oLine, canvas.width / 2, yPos);
              }
              ctx.fillText(oLine, canvas.width / 2, yPos);
            });
          }
          ctx.shadowBlur = 0;
        }

        requestAnimationFrame(renderLoop);
      };

      requestAnimationFrame(renderLoop);

      await new Promise((resolve) => {
        hiddenVid.onended = () => resolve();
        hiddenVid.onpause = () => resolve();
      });

      if (hiddenAud) hiddenAud.pause();
      if (hiddenBgm) hiddenBgm.pause();
      if (recorder.state !== 'inactive') recorder.stop();
      const outUrl = await recordingDone;
      if (exportedRecapUrl && exportedRecapUrl.startsWith('blob:')) {
        URL.revokeObjectURL(exportedRecapUrl);
      }
      setExportedRecapUrl(outUrl);
      setRecapExportProgress(100);
    } catch (err) {
      setAlertMessage('Recap Video Export ထုတ်ရာတွင် အမှားအယွင်းဖြစ်နေပါသည်။');
    } finally {
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
      setIsExportingRecapVideo(false);
    }
  };

  // --- DIRECT SHARE / POST TO TIKTOK ---
  const [isPostingToTikTok, setIsPostingToTikTok] = useState(false);
  const [tiktokCaptionText, setTiktokCaptionText] = useState('');

  useEffect(() => {
    if (recapSegments.length > 0) {
      setTiktokCaptionText(
        `${recapSegments[0].text} 🔥 #MyanmarRecap #MovieRecap #XenoStudio #Viral`
      );
    }
  }, [recapSegments]);

  const shareRecapDirectlyToTikTok = async () => {
    if (!exportedRecapUrl && !v2sPreview) {
      setAlertMessage('TikTok တင်ရန် "Recap Video တန်းထုတ်မည်" ကို အရင်နှိပ်ပြီး ဗီဒီယိုထုတ်ပေးပါ။');
      return;
    }
    setIsPostingToTikTok(true);
    try {
      const targetUrl = exportedRecapUrl || v2sPreview;
      const autoCaption =
        tiktokCaptionText.trim() ||
        'Auto Recap Video by Xeno Studio 🔥 #MyanmarRecap #XenoStudio #Viral';

      handleCopy(autoCaption, 'tiktok-post-caption');

      const res = await fetch(targetUrl);
      const rawBlob = await res.blob();
      const mp4Blob = new Blob([rawBlob], { type: 'video/mp4' });
      const fileName = `XenoStudio_TikTok_${Date.now()}.mp4`;
      const videoFile = new File([mp4Blob], fileName, { type: 'video/mp4' });

      if (navigator.canShare && navigator.canShare({ files: [videoFile] })) {
        await navigator.share({
          files: [videoFile],
          title: 'Xeno Studio Auto Recap',
          text: autoCaption
        });
        setAlertMessage('TikTok Share Sheet ပွင့်လာပါပြီ—TikTok Icon ကို ရွေးပြီး တိုက်ရိုက်တင်နိုင်ပါပြီ!');
        return;
      }

      handleDownload(targetUrl, fileName);

      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      if (isMobile) {
        setAlertMessage(
          'ဗီဒီယိုဖိုင် (.mp4) ကို ဖုန်းထဲ သိမ်းပေးပြီး Caption ကို Copy ကူးထားပါပြီ! ယခု TikTok App ကို ဖွင့်ပေးပါမည်—(+) နှိပ်ပြီး Upload တင်လိုက်ပါ။'
        );
        setTimeout(() => {
          window.location.href = 'tiktok://';
          setTimeout(() => {
            window.open('https://www.tiktok.com/upload', '_blank', 'noopener,noreferrer');
          }, 1200);
        }, 600);
      } else {
        window.open('https://www.tiktok.com/tiktokstudio/upload', '_blank', 'noopener,noreferrer');
        setAlertMessage(
          'ဗီဒီယိုဖိုင် (.mp4) ကို ဒေါင်းလုဒ်ဆွဲပြီး TikTok Studio Upload စာမျက်နှာကို ဖွင့်ပေးလိုက်ပါပြီ! Caption ကိုလည်း Copy ကူးပေးထားပါသည်။'
        );
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        window.open('https://www.tiktok.com/tiktokstudio/upload', '_blank', 'noopener,noreferrer');
        setAlertMessage('ဗီဒီယိုဖိုင်ကို သိမ်းဆည်းပြီး TikTok Upload စာမျက်နှာသို့ ချိတ်ဆက်ပေးပြီးပါပြီ။');
      }
    } finally {
      setIsPostingToTikTok(false);
    }
  };

  const sendToTTS = () => {
    const sourceText =
      recapSegments.length > 0 ? recapSegments.map((s) => s.text).join(' ') : v2sScript;
    if (!sourceText) return;
    const cleanText = sourceText
      .replace(/\[\d{1,2}:\d{2}(?::\d{2})?\]/g, '')
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, '')
      .replace(/[\*•-]/g, '')
      .replace(/#\w+/g, '')
      .replace(/\n+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    setTtsText(cleanText);
    setActiveTab('tts');
  };

  const downloadSRT = () => {
    const srtContent =
      recapSegments.length > 0 ? segmentsToSRT(recapSegments) : convertToSRT(v2sScript);
    if (!srtContent) {
      setAlertMessage('SRT အဖြစ်ပြောင်းလဲရန် အချိန်မှတ် (Timestamp) များ မတွေ့ရှိပါ။');
      return;
    }
    const blob = new Blob([srtContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    handleDownload(url, `XenoStudio_Subtitle_${Date.now()}.srt`);
    URL.revokeObjectURL(url);
  };

  // --- TikTok Cover Studio State ---
  const [tkFile, setTkFile] = useState(null);
  const [tkPreview, setTkPreview] = useState(null);
  const [isGeneratingTk, setIsGeneratingTk] = useState(false);
  const [isGeneratingAiBg, setIsGeneratingAiBg] = useState(false);
  const [tkStatusMsg, setTkStatusMsg] = useState('');
  const [tkMetadata, setTkMetadata] = useState(null);
  const [tkBaseImage, setTkBaseImage] = useState(null);
  const [tkInputKey, setTkInputKey] = useState(`tk-${Date.now()}`);
  const loadedBgImgRef = useRef(null);
  const canvasRef = useRef(null);
  const animationRef = useRef(null);
  const [tkDesign, setTkDesign] = useState({
    title1: 'ဆွဲဆောင်မှုရှိသော',
    title2: 'ခေါင်းစဉ်',
    subtitle: 'စောင့်ကြည့်ရန်',
    theme: 'Gold',
    title1Size: 60,
    title2Size: 85,
    verticalAlign: 0,
    horizontalAlign: 0,
    lineSpacing: 80
  });

  const handleTkFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (tkPreview && tkPreview.startsWith('blob:')) URL.revokeObjectURL(tkPreview);
    if (file.size > 500 * 1024 * 1024) {
      setAlertMessage('🙏 ဗီဒီယို Size သည် 500MB ထက်ကျော်လွန်နေပါသည်။');
      setTkInputKey(`tk-${Date.now()}`);
      return;
    }
    setTkFile(file);
    setTkPreview(URL.createObjectURL(file));
    setTkBaseImage(null);
    setTkMetadata(null);
    setTkStatusMsg('');
    setTkDesign((prev) => ({ ...prev, title1: 'ဆွဲဆောင်မှုရှိသော', title2: 'ခေါင်းစဉ်' }));
    setTkInputKey(`tk-${Date.now()}`);
    try {
      const frameDataUrl = await extractFrameSafely(file, 0.5);
      if (frameDataUrl) setTkBaseImage(frameDataUrl);
    } catch (error) {
      console.warn('Frame extraction preview error', error);
    }
  };

  const clearTkVideo = (e) => {
    if (e) e.stopPropagation();
    setTkFile(null);
    if (tkPreview && tkPreview.startsWith('blob:')) URL.revokeObjectURL(tkPreview);
    setTkPreview(null);
    setTkBaseImage(null);
    setTkMetadata(null);
    loadedBgImgRef.current = null;
    setTkDesign((prev) => ({ ...prev, title1: 'ဆွဲဆောင်မှုရှိသော', title2: 'ခေါင်းစဉ်' }));
    setTkInputKey(`tk-${Date.now()}`);
  };

  const generateTikTokPack = async () => {
    if (!tkFile) return;
    setIsGeneratingTk(true);
    setTkStatusMsg('Crafting Viral Hooks...');

    try {
      let payloadParts = [];
      const textPrompt = `You are a top-tier Myanmar TikTok/Reels viral content strategist. Create viral metadata in highly natural, local Gen-Z Myanmar writing style. Generate a JSON object strictly matching this format: {"title_line1": "A punchy viral hook title part 1 in Burmese (max 3 words).", "title_line2": "Intriguing follow-up phrase part 2 in Burmese (max 3 words).", "description": "A highly engaging viral description in Burmese. MUST start with a strong HOOK sentence. Use emojis.", "hashtags": ["#tag1", "#tag2", "#tag3", "#tag4", "#tag5"], "cover_prompt": "Describe the most striking scene from the media in high detail for a cinematic image generation prompt. IMPORTANT: ALWAYS WRITE THIS PROMPT IN ENGLISH. NO TEXT ALLOWED."} IMPORTANT: Return EXACTLY 5 hashtags.`;
      payloadParts.push({ text: textPrompt });

      if (tkFile.size > 15 * 1024 * 1024) {
        setTkStatusMsg('Compressing Video safely...');
        const audioData = await extractAudioFromVideo(tkFile);
        if (audioData) payloadParts.push({ inlineData: { mimeType: audioData.mimeType, data: audioData.base64 } });
        const frameData = await extractFrameSafely(tkFile, 0.4);
        if (frameData) payloadParts.push({ inlineData: { mimeType: 'image/jpeg', data: frameData.split(',')[1] } });
        if (payloadParts.length === 1) {
          setTkStatusMsg('Uploading Video...');
          payloadParts.push({ inlineData: { mimeType: tkFile.type, data: (await fileToBase64(tkFile)).split(',')[1] } });
        }
      } else {
        setTkStatusMsg('Uploading Video...');
        payloadParts.push({ inlineData: { mimeType: tkFile.type, data: (await fileToBase64(tkFile)).split(',')[1] } });
      }

      setTkStatusMsg('AI Generating Content...');
      const textPayload = {
        contents: [{ parts: payloadParts }],
        generationConfig: { responseMimeType: 'application/json' }
      };

      const textRes = await callGeminiTextAPI(apiKey, textPayload);

      const meta = JSON.parse(
        (textRes.candidates?.[0]?.content?.parts?.[0]?.text || '{}')
          .replace(/```json\n?/g, '')
          .replace(/```\n?/g, '')
          .trim()
      );
      setTkMetadata(meta);
      setTkDesign((prev) => ({
        ...prev,
        title1: meta?.title_line1 || prev.title1,
        title2: meta?.title_line2 || prev.title2
      }));
    } catch (err) {
      setAlertMessage('TikTok pack ထုတ်လုပ်ရာတွင် အမှားအယွင်းရှိနေပါသည်။ အင်တာနက်ချိတ်ဆက်မှုကို စစ်ဆေးပါ။');
    } finally {
      setIsGeneratingTk(false);
      setTkStatusMsg('');
    }
  };

  const generateAiCoverBackground = async () => {
    setIsGeneratingAiBg(true);
    try {
      const prompt =
        tkMetadata?.cover_prompt ||
        `Cinematic vertical 9:16 dramatic movie scene background for "${tkDesign.title1} ${tkDesign.title2}", ultra-detailed lighting, high contrast, zero text, no words`;
      const payload = {
        instances: [{ prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: '9:16'
        }
      };
      const res = await fetchWithExponentialBackoff(
        `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );
      const b64 = res?.predictions?.[0]?.bytesBase64Encoded;
      if (b64) {
        setTkBaseImage(`data:image/png;base64,${b64}`);
      } else {
        throw new Error('No image returned');
      }
    } catch (err) {
      setAlertMessage('AI Cover ပုံဖန်တီးရာတွင် အဆင်မပြေပါ။ ခဏစောင့်ပြီး ထပ်စမ်းကြည့်ပါ။');
    } finally {
      setIsGeneratingAiBg(false);
    }
  };

  const triggerDraw = useCallback(() => {
    if (!canvasRef.current) return;
    if (animationRef.current) cancelAnimationFrame(animationRef.current);

    animationRef.current = requestAnimationFrame(() => {
      if (!canvasRef.current) return;
      const ctx = canvasRef.current.getContext('2d');
      if (!ctx) return;

      canvasRef.current.width = 540;
      canvasRef.current.height = 960;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 540, 960);

      const img = loadedBgImgRef.current;
      if (img && img.width > 0) {
        const scale = Math.max(canvasRef.current.width / img.width, canvasRef.current.height / img.height);
        const x = canvasRef.current.width / 2 - (img.width / 2) * scale;
        const y = canvasRef.current.height / 2 - (img.height / 2) * scale;
        ctx.drawImage(img, x, y, img.width * scale, img.height * scale);
      }

      const grad = ctx.createLinearGradient(0, 360, 0, 960);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.6, 'rgba(0,0,0,0.6)');
      grad.addColorStop(1, 'rgba(0,0,0,0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 540, 960);

      drawWatermarkOnCanvas(ctx, 540, 960);

      ctx.textAlign = 'center';
      const themeConfig = TK_THEMES[tkDesign.theme] || TK_THEMES.Gold;
      const baseY = 720 + (tkDesign.verticalAlign || 0);
      const baseX = 270 + (tkDesign.horizontalAlign || 0);
      const lineSp = tkDesign.lineSpacing || 80;
      const myanmarFont = 'system-ui, -apple-system, sans-serif';

      ctx.font = `900 ${tkDesign.title1Size || 60}px ${myanmarFont}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 2;
      ctx.fillText(tkDesign.title1 || '', baseX, baseY);

      ctx.font = `900 ${tkDesign.title2Size || 85}px ${myanmarFont}`;
      ctx.fillStyle = themeConfig.color;
      ctx.shadowColor = themeConfig.shadow;
      ctx.shadowBlur = 24;
      ctx.fillText(tkDesign.title2 || '', baseX, baseY + lineSp);

      ctx.font = `bold 24px ${myanmarFont}`;
      ctx.fillStyle = '#E2E8F0';
      ctx.shadowBlur = 8;
      ctx.shadowColor = 'black';
      ctx.fillText(tkDesign.subtitle || '', baseX, baseY + lineSp + 55);
    });
  }, [tkDesign, drawWatermarkOnCanvas]);

  useEffect(() => {
    if (!tkBaseImage) {
      loadedBgImgRef.current = null;
      triggerDraw();
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedBgImgRef.current = img;
      triggerDraw();
    };
    img.onerror = () => {
      triggerDraw();
    };
    img.src = tkBaseImage;
  }, [tkBaseImage, triggerDraw]);

  useEffect(() => {
    triggerDraw();
  }, [triggerDraw, watermarkConfig]);

  const isDark = isDarkMode;
  const bgMain = isDark ? 'bg-[#0B1120]' : 'bg-[#F8FAFC]';
  const bgCard = isDark
    ? 'bg-[#141C2F] border-[#1E293B] shadow-none'
    : 'bg-white border-slate-200/80 shadow-sm';
  const textMain = isDark ? 'text-slate-100' : 'text-slate-800';
  const textSub = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputBg = isDark
    ? 'bg-[#0B1120] border-[#1E293B] text-slate-200'
    : 'bg-slate-50 border-slate-200 text-slate-700';

  const currentActiveSegment = recapSegments.find(
    (s) => recapCurrentTime >= s.startSec && recapCurrentTime <= s.endSec
  );

  const handleCropPointerDown = (e) => {
    setIsDraggingCrop(true);
    dragStartRef.current = { x: e.clientX - cropOffset.x, y: e.clientY - cropOffset.y };
  };

  const handleCropPointerMove = (e) => {
    if (!isDraggingCrop) return;
    const nx = Math.max(-160, Math.min(160, e.clientX - dragStartRef.current.x));
    const ny = Math.max(-160, Math.min(160, e.clientY - dragStartRef.current.y));
    setCropOffset({ x: nx, y: ny });
  };

  const handleCropPointerUp = () => {
    setIsDraggingCrop(false);
  };

  const renderWatermarkOverlay = () => {
    if (!watermarkConfig.enabled) return null;
    if (!watermarkConfig.imageUrl && !(watermarkConfig.text || '').trim()) return null;

    const posClasses = {
      'top-left': 'top-3 left-3',
      'top-right': 'top-3 right-3',
      'bottom-left': 'bottom-14 left-3',
      'bottom-right': 'bottom-14 right-3',
      center: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
    };

    return (
      <div
        className={`absolute z-20 pointer-events-none flex items-center gap-2 select-none ${
          posClasses[watermarkConfig.position] || 'top-3 right-3'
        }`}
        style={{ opacity: watermarkConfig.opacity }}
      >
        {watermarkConfig.imageUrl && (
          <img
            src={watermarkConfig.imageUrl}
            alt="Logo"
            style={{ height: `${Math.round(watermarkConfig.size * 0.55)}px` }}
            className="w-auto object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] rounded"
          />
        )}
        {watermarkConfig.text && (
          <span
            style={{ fontSize: `${Math.max(11, Math.round(watermarkConfig.size * 0.22))}px` }}
            className="font-black text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] tracking-wide"
          >
            {watermarkConfig.text}
          </span>
        )}
      </div>
    );
  };

  const previewTransformStyle = {
    transform: `translate(${cropOffset.x}px, ${cropOffset.y}px) scale(${
      copyrightBypass.autoZoom ? copyrightBypass.zoomLevel : 1
    }) ${copyrightBypass.mirrorFlip ? 'scaleX(-1)' : ''}`,
    filter: copyrightBypass.colorBoost ? 'contrast(1.06) saturate(1.12)' : 'none'
  };

  return (
    <div className={`min-h-screen font-sans transition-colors duration-300 ${bgMain} ${textMain}`}>
      <style
        dangerouslySetInnerHTML={{
          __html: `
          .hide-scrollbar::-webkit-scrollbar { display: none; }
          .hide-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
          audio::-webkit-media-controls-panel { background-color: ${isDark ? '#1E293B' : '#F1F5F9'}; }
        `
        }}
      />

      {alertMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-2xl max-w-sm w-full border border-slate-200 dark:border-slate-700">
            <div className="w-14 h-14 bg-red-100 dark:bg-red-950/40 text-red-500 rounded-full flex items-center justify-center mb-4 mx-auto">
              <AlertTriangle size={28} />
            </div>
            <h3 className="text-xl font-extrabold text-slate-800 dark:text-white mb-2 text-center">အသိပေးချက်</h3>
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300 mb-6 text-center leading-relaxed">
              {alertMessage}
            </p>
            <button
              onClick={() => setAlertMessage('')}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-md transition-all active:scale-95"
            >
              နားလည်ပါပြီ
            </button>
          </div>
        </div>
      )}

      {/* Header Bar */}
      <header
        className={`border-b ${
          isDark ? 'border-[#1E293B] bg-[#0B1120]/90' : 'border-slate-200 bg-white/90'
        } backdrop-blur-md px-4 sm:px-6 h-16 flex items-center justify-between sticky top-0 z-40 transition-colors duration-300`}
      >
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20">
            <Play size={17} fill="currentColor" />
          </div>
          <h1 className="font-extrabold text-lg sm:text-xl tracking-tight">
            Xeno{' '}
            <span className="text-xs bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300 px-2 py-0.5 rounded-full ml-1 font-bold">
              Studio
            </span>
          </h1>
        </div>

        <div
          className={`flex ${
            isDark ? 'bg-[#141C2F]' : 'bg-slate-100/90'
          } p-1.5 rounded-2xl overflow-x-auto hide-scrollbar max-w-[68vw] sm:max-w-none shadow-inner`}
        >
          <button
            onClick={() => setActiveTab('recap')}
            className={`whitespace-nowrap flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all duration-300 ${
              activeTab === 'recap'
                ? isDark
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'bg-white text-indigo-600 shadow-sm'
                : textSub
            }`}
          >
            <Zap size={15} /> Auto Recap
            {recapSegments.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-500 font-extrabold">
                {recapSegments.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('sync')}
            className={`whitespace-nowrap flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all duration-300 ${
              activeTab === 'sync'
                ? isDark
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'bg-white text-emerald-600 shadow-sm'
                : textSub
            }`}
          >
            <Film size={15} /> Sync Studio
          </button>
          <button
            onClick={() => setActiveTab('tiktok')}
            className={`whitespace-nowrap flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all duration-300 ${
              activeTab === 'tiktok'
                ? isDark
                  ? 'bg-orange-600 text-white shadow-md'
                  : 'bg-white text-orange-600 shadow-sm'
                : textSub
            }`}
          >
            <Flame size={15} /> Cover
          </button>
          <button
            onClick={() => setActiveTab('tts')}
            className={`whitespace-nowrap flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all duration-300 ${
              activeTab === 'tts'
                ? isDark
                  ? 'bg-purple-600 text-white shadow-md'
                  : 'bg-white text-purple-600 shadow-sm'
                : textSub
            }`}
          >
            <Volume2 size={15} /> TTS
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsInstallModalOpen(true)}
            className="px-3 py-2 rounded-xl bg-indigo-600/15 hover:bg-indigo-600/25 text-indigo-600 dark:text-indigo-400 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
            title="Install App & API Key"
          >
            <Smartphone size={15} />
            <span className="hidden sm:inline">App သွင်းရန်</span>
          </button>
          <button
            onClick={() => setIsDarkMode(!isDarkMode)}
            className={`p-2.5 rounded-xl transition-colors ${
              isDark
                ? 'bg-[#141C2F] text-yellow-400 hover:bg-slate-800'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            title="Toggle theme"
          >
            {isDark ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </div>
      </header>

      {isInstallModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
          <div className={`${bgCard} border p-6 rounded-3xl shadow-2xl max-w-md w-full space-y-4`}>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold flex items-center gap-2">
                <Smartphone className="text-indigo-500" size={20} /> Xeno Studio App & Settings
              </h3>
              <button
                onClick={() => setIsInstallModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>

            <div className={`p-3.5 rounded-2xl border space-y-2 ${isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <label className="text-xs font-extrabold flex items-center gap-1.5">
                <Key size={14} className="text-amber-500" /> Gemini API Key (ပြင်ပ Browser/App အတွက်)
              </label>
              <input
                type="password"
                value={customApiKey}
                onChange={(e) => saveCustomApiKey(e.target.value)}
                placeholder="AIzaSy... (Canvas ထဲတွင် ထည့်ရန်မလိုပါ)"
                className={`w-full border px-3 py-2 rounded-xl text-xs font-mono outline-none ${inputBg}`}
              />
            </div>

            <div className="space-y-2 text-xs leading-relaxed">
              <div className={`p-3 rounded-2xl border ${isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-indigo-50/60 border-indigo-200'}`}>
                <p className="font-extrabold text-indigo-600 dark:text-indigo-400 mb-1">📱 Android & iPhone တွင် App အဖြစ်သွင်းနည်း</p>
                <p className={textSub}>• <b>Android (Chrome):</b> Menu (⋮) → <b>"Install App"</b> သို့မဟုတ် <b>"Add to Home Screen"</b> နှိပ်ပါ။</p>
                <p className={textSub}>• <b>iPhone (Safari):</b> Share Icon (↑) → <b>"Add to Home Screen"</b> နှိပ်ပါ။</p>
              </div>
              <div className={`p-3 rounded-2xl border ${isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-emerald-50/60 border-emerald-200'}`}>
                <p className="font-extrabold text-emerald-600 dark:text-emerald-400 mb-1">💻 Windows & MacBook တွင် App အဖြစ်သွင်းနည်း</p>
                <p className={textSub}>• <b>Windows (Chrome/Edge):</b> Address Bar ညာဘက်က <b>"Install Xeno Studio"</b> Icon ကိုနှိပ်ပါ။</p>
                <p className={textSub}>• <b>MacBook (Safari):</b> File → <b>"Add to Dock"</b> နှိပ်ပြီး Software တစ်ခုလို သုံးနိုင်ပါသည်။</p>
              </div>
            </div>

            <button
              onClick={() => setIsInstallModalOpen(false)}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-extrabold text-sm"
            >
              ပိတ်မည်
            </button>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto p-3 sm:p-6 lg:p-8">
        {/* ================= TAB 1: DEEPCLIP AUTO RECAP ================= */}
        {activeTab === 'recap' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* LEFT COLUMN: DeepClip Upload + Link Paste + 4 Sub-Tabs */}
            <div className="lg:col-span-6 space-y-5">
              {/* Video File & Link Card */}
              <div className={`${bgCard} border rounded-3xl p-5`}>
                {v2sPreview ? (
                  <div
                    onPointerDown={handleCropPointerDown}
                    onPointerMove={handleCropPointerMove}
                    onPointerUp={handleCropPointerUp}
                    onPointerLeave={handleCropPointerUp}
                    className="relative rounded-2xl overflow-hidden h-72 border border-slate-700 bg-black cursor-grab active:cursor-grabbing select-none"
                  >
                    {bgFitMode === 'blur' && (
                      <video
                        src={v2sPreview}
                        className="absolute inset-0 w-full h-full object-cover blur-xl opacity-55 scale-110 pointer-events-none"
                        muted
                        playsInline
                      />
                    )}
                    <video
                      src={v2sPreview}
                      style={previewTransformStyle}
                      onLoadedMetadata={(e) => {
                        const d = Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0;
                        setVideoDurationSec(d);
                        setTrimRange({ start: 0, end: Math.floor(d) });
                      }}
                      className={`relative z-10 w-full h-full ${
                        bgFitMode === 'blur' ? 'object-contain' : 'object-cover'
                      }`}
                      controls
                      playsInline
                    />
                    {copyrightBypass.blurOldSubtitles && (
                      <div
                        style={{
                          top: `${copyrightBypass.blurBoxTopPct}%`,
                          height: `${copyrightBypass.blurBoxHeightPct}%`
                        }}
                        className="absolute left-0 right-0 z-[15] backdrop-blur-md bg-black/50 pointer-events-none"
                      />
                    )}
                    {renderWatermarkOverlay()}
                    <button
                      onClick={clearV2sVideo}
                      className="absolute top-3 left-3 z-30 bg-red-500/90 hover:bg-red-600 text-white p-2 rounded-full transition-colors shadow-md"
                    >
                      <X size={16} />
                    </button>
                    <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-30 bg-black/60 text-white/90 text-[10px] font-bold px-2.5 py-0.5 rounded-full pointer-events-none">
                      Video ပေါ်မှာ ဆွဲပြီး ကြိုက်တဲ့နေရာကို ရွှေ့ပါ (Free crop)
                    </div>
                  </div>
                ) : (
                  <label
                    className={`border-2 border-dashed rounded-2xl py-8 px-4 flex flex-col items-center justify-center cursor-pointer transition-colors ${
                      isDark
                        ? 'border-slate-700 bg-[#0B1120] hover:border-indigo-500/60'
                        : 'border-slate-300 bg-slate-50/70 hover:border-indigo-400'
                    }`}
                  >
                    <input
                      key={v2sInputKey}
                      type="file"
                      onChange={handleV2sFileUpload}
                      className="hidden"
                      accept="video/mp4, video/webm, video/quicktime, video/*"
                    />
                    <div
                      className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-3 shadow-sm ${
                        isDark ? 'bg-indigo-500/20 text-indigo-400' : 'bg-white text-indigo-600 border border-slate-200'
                      }`}
                    >
                      <Upload size={22} />
                    </div>
                    <p className="font-extrabold text-lg mb-1">Video ဖိုင် ရွေးပါ</p>
                    <p className={`text-xs font-medium ${textSub}`}>MP4, MOV, MKV • 500MB အထိ (၁၅ မိနစ်)</p>
                  </label>
                )}

                {/* Link Input Section */}
                <div className="mt-5">
                  <div className="flex items-center justify-center gap-3 mb-3">
                    <div className={`h-px flex-1 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`}></div>
                    <span className={`text-xs font-bold ${textSub}`}>သို့မဟုတ် Link ထည့်ပါ</span>
                    <div className={`h-px flex-1 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`}></div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div
                      className={`flex-1 flex items-center rounded-2xl border px-3 py-1.5 ${
                        isDark ? 'bg-[#0B1120] border-slate-700' : 'bg-white border-slate-300'
                      }`}
                    >
                      <input
                        type="url"
                        value={videoLinkUrl}
                        onChange={(e) => setVideoLinkUrl(e.target.value)}
                        placeholder="TikTok / YouTube link ကို paste..."
                        className="w-full bg-transparent outline-none text-xs sm:text-sm font-medium pr-2"
                      />
                      <button
                        onClick={handlePasteLink}
                        className={`shrink-0 px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 border transition-colors ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Copy size={12} /> Paste
                      </button>
                    </div>

                    <button
                      onClick={() => fetchVideoFromLink(videoLinkUrl)}
                      disabled={isFetchingLink || !videoLinkUrl.trim()}
                      className="shrink-0 px-4 py-3 rounded-2xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 disabled:opacity-50 transition-all active:scale-95 shadow-sm"
                    >
                      {isFetchingLink ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <Link2 size={15} />
                      )}
                      ဒေါင်းမည်
                    </button>
                  </div>

                  <div className="flex items-center justify-center gap-2 mt-3">
                    <span className={`text-xs font-semibold ${textSub}`}>Link ရနိုင်သည်:</span>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${
                        isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-white border-slate-200'
                      }`}
                    >
                      <span className="w-4 h-4 rounded bg-red-600 text-white inline-flex items-center justify-center text-[9px]">
                        ▶
                      </span>
                      YouTube
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${
                        isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-white border-slate-200'
                      }`}
                    >
                      <span className="w-4 h-4 rounded bg-black text-white inline-flex items-center justify-center text-[9px]">
                        ♪
                      </span>
                      TikTok
                    </span>
                  </div>

                  {fetchedLinkMeta && (
                    <div
                      className={`mt-3 p-3 rounded-2xl border flex items-center justify-between gap-2 ${
                        isDark ? 'bg-indigo-950/30 border-indigo-500/30' : 'bg-indigo-50/80 border-indigo-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-indigo-600 text-white">
                          {fetchedLinkMeta.platform} Ready
                        </span>
                        <p className="text-xs font-bold truncate mt-1">{fetchedLinkMeta.title}</p>
                      </div>
                      <CheckCircle size={18} className="text-emerald-500 shrink-0" />
                    </div>
                  )}
                </div>
              </div>

              {/* 4 Sub-Tab Switcher: ဗီဒီယို | အသံ | စာတန်း | အပို */}
              <div
                className={`grid grid-cols-4 p-1.5 rounded-2xl border ${
                  isDark ? 'bg-[#141C2F] border-slate-800' : 'bg-slate-100 border-slate-200/80'
                }`}
              >
                {[
                  { id: 'video', label: 'ဗီဒီယို' },
                  { id: 'audio', label: 'အသံ' },
                  { id: 'subtitles', label: 'စာတန်း' },
                  { id: 'extra', label: 'အပို' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setDeepClipTab(tab.id)}
                    className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
                      deepClipTab === tab.id
                        ? isDark
                          ? 'bg-indigo-600 text-white shadow'
                          : 'bg-white text-indigo-600 shadow-sm'
                        : textSub
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* SUB-TAB 1: ဗီဒီယို */}
              {deepClipTab === 'video' && (
                <div className={`${bgCard} border rounded-3xl p-5 space-y-5`}>
                  <div>
                    <label className="text-sm font-extrabold mb-2.5 block">ပုံစံ</label>
                    <div className="grid grid-cols-3 gap-2.5">
                      {DEEPCLIP_MODES.map((m) => (
                        <button
                          key={m.id}
                          onClick={() => setDeepClipMode(m.id)}
                          className={`relative text-left p-3 rounded-2xl border transition-all ${
                            deepClipMode === m.id
                              ? isDark
                                ? 'border-indigo-500 bg-indigo-500/15'
                                : 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                              : isDark
                              ? 'border-slate-800 bg-[#0B1120]'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          {m.pro && (
                            <span className="absolute -top-2.5 right-2 bg-slate-900 text-white text-[9px] font-black px-1.5 py-0.5 rounded">
                              PRO
                            </span>
                          )}
                          <div className="font-extrabold text-xs sm:text-sm mb-1">{m.title}</div>
                          <div className={`text-[10px] leading-snug ${textSub}`}>{m.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-sm font-extrabold mb-2.5 block">အချိုး</label>
                    <div
                      className={`grid grid-cols-5 p-1 rounded-2xl border ${
                        isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      {ASPECT_RATIOS.map((r) => (
                        <button
                          key={r.id}
                          onClick={() => setAspectRatio(r.id)}
                          className={`py-2 rounded-xl text-xs font-extrabold transition-all ${
                            aspectRatio === r.id ? 'bg-indigo-600 text-white shadow' : textSub
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div
                    className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-50/80 border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="font-extrabold text-sm">TikTok HD (1080p)</div>
                      <div className={`text-xs ${textSub}`}>TikTok အတွက် ပိုကြည်၊ render နှေး၊ ဖိုင်ကြီး</div>
                    </div>
                    <button
                      onClick={() => setTiktokHd1080p(!tiktokHd1080p)}
                      className={`w-12 h-7 rounded-full p-1 transition-colors ${
                        tiktokHd1080p ? 'bg-indigo-600' : isDark ? 'bg-slate-700' : 'bg-slate-300'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          tiktokHd1080p ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div>
                    <div
                      className={`grid grid-cols-2 p-1 rounded-2xl border ${
                        isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <button
                        onClick={() => setBgFitMode('fill')}
                        className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
                          bgFitMode === 'fill' ? 'bg-indigo-600 text-white shadow' : textSub
                        }`}
                      >
                        ဖြတ်ဖြည့်
                      </button>
                      <button
                        onClick={() => setBgFitMode('blur')}
                        className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
                          bgFitMode === 'blur' ? 'bg-indigo-600 text-white shadow' : textSub
                        }`}
                      >
                        Blur နောက်ခံ
                      </button>
                    </div>
                    <p className={`text-[11px] mt-1.5 ${textSub}`}>
                      Video ပေါ်မှာ ဆွဲပြီး ကြိုက်တဲ့နေရာကို ရွှေ့ပါ (Free crop)
                    </p>
                  </div>

                  <div>
                    <label className="text-sm font-extrabold mb-2.5 block">Output ဘာသာ</label>
                    <div
                      className={`grid grid-cols-3 p-1 rounded-2xl border ${
                        isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      {OUTPUT_LANGUAGES.map((lang) => (
                        <button
                          key={lang.id}
                          onClick={() => setOutputLang(lang.id)}
                          className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
                            outputLang === lang.id ? 'bg-indigo-600 text-white shadow' : textSub
                          }`}
                        >
                          {lang.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* SUB-TAB 2: အသံ */}
              {deepClipTab === 'audio' && (
                <div className={`${bgCard} border rounded-3xl p-5 space-y-5`}>
                  <div>
                    <label className="text-xs font-extrabold uppercase tracking-wider block mb-2">
                      Recap ဇာတ်ကြောင်းပြော စတိုင်
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {RECAP_STYLES.map((st) => (
                        <button
                          key={st.id}
                          onClick={() => setRecapStyle(st.id)}
                          className={`text-left p-3 rounded-xl border transition-all ${
                            recapStyle === st.id
                              ? isDark
                                ? 'border-indigo-500 bg-indigo-500/15'
                                : 'border-indigo-500 bg-indigo-50/70'
                              : isDark
                              ? 'border-slate-800 bg-[#0B1120]'
                              : 'border-slate-200 bg-slate-50/60'
                          }`}
                        >
                          <div className="font-extrabold text-xs sm:text-sm">{st.label}</div>
                          <div className={`text-[11px] mt-0.5 ${textSub}`}>{st.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-extrabold uppercase tracking-wider block mb-2">
                      Voiceover အသံ ရွေးချယ်ရန် (ဘုန်းဘုန်း နှင့် Cloned အသံများ)
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {[...clonedVoices, ...VOICE_MODELS.Male, ...VOICE_MODELS.Female].map((v) => (
                        <button
                          key={v.id}
                          onClick={() => setActiveVoice(v)}
                          className={`p-2.5 rounded-xl border text-left transition-all ${
                            activeVoice.id === v.id
                              ? 'border-indigo-600 bg-indigo-600 text-white shadow'
                              : isDark
                              ? 'border-slate-800 bg-[#0B1120]'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="font-extrabold text-xs truncate">
                            {v.isCloned ? '🧬 ' : ''}
                            {v.name}
                          </div>
                          <div
                            className={`text-[10px] truncate ${
                              activeVoice.id === v.id ? 'text-indigo-100' : textSub
                            }`}
                          >
                            {v.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* မိမိအသံ Record ယူပြီး Voiceover ပြန်လုပ်ခြင်း */}
                  <div
                    className={`p-4 rounded-2xl border ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="font-extrabold text-sm flex items-center gap-2">
                        <Mic size={16} className="text-red-500" /> မိမိအသံ Record ယူရန်
                      </span>
                      {isRecordingMic && (
                        <span className="text-xs font-black text-red-500 animate-pulse">
                          ● REC {formatSecLabel(micRecordSeconds)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {!isRecordingMic ? (
                        <button
                          onClick={() => startMicRecording(false)}
                          className="flex-1 py-2.5 px-3 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <Mic size={14} /> မိမိအသံ စတင်ဖမ်းမည်
                        </button>
                      ) : (
                        <button
                          onClick={stopMicRecording}
                          className="flex-1 py-2.5 px-3 bg-slate-900 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          ⏹ Record ရပ်မည် ({formatSecLabel(micRecordSeconds)})
                        </button>
                      )}
                    </div>

                    {recordedMicUrl && (
                      <div className="mt-3 space-y-2.5">
                        <audio src={recordedMicUrl} controls className="w-full h-9" />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            onClick={useRecordedMicAsVoiceover}
                            className="py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold"
                          >
                            ✓ မိမိအသံအတိုင်း Voiceover သုံးမည်
                          </button>
                          <button
                            onClick={convertRecordedMicWithAiVoice}
                            disabled={isConvertingMicToAi}
                            className="py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1"
                          >
                            {isConvertingMicToAi ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Sparkles size={13} />
                            )}
                            {activeVoice.name} အသံသို့ ပြောင်းမည်
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* AI Voice Cloning & Saved Voice Profiles */}
                  <div
                    className={`p-4 rounded-2xl border space-y-3 ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-purple-50/40 border-purple-200/80'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm flex items-center gap-2">
                        🧬 AI Voice Cloning & Profile Saver
                      </span>
                      <span className={`text-[11px] font-bold ${textSub}`}>
                        {clonedVoices.length} Saved
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label
                        className={`py-2.5 px-3 rounded-xl border border-dashed text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-300 bg-white'
                        }`}
                      >
                        <input
                          type="file"
                          accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg"
                          onChange={handleCloneFileUpload}
                          className="hidden"
                        />
                        <Upload size={14} />{' '}
                        {cloneSampleFile ? cloneSampleFile.name.slice(0, 18) : 'အသံဖိုင် Upload တင်ရန်'}
                      </label>
                      <input
                        type="text"
                        value={cloneProfileName}
                        onChange={(e) => setCloneProfileName(e.target.value)}
                        placeholder="Profile အမည် (ဥပမာ- ဦးကျော်)"
                        className={`border px-3 py-2 rounded-xl text-xs font-bold ${inputBg}`}
                      />
                    </div>

                    {cloneSampleUrl && <audio src={cloneSampleUrl} controls className="w-full h-8" />}

                    <button
                      onClick={() => createClonedVoiceProfile()}
                      disabled={isCloningVoice || !cloneSampleFile}
                      className="w-full py-2.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      {isCloningVoice ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Sparkles size={14} />
                      )}
                      Voice Clone ပွားပြီး Profile Save မည်
                    </button>

                    {clonedVoices.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {clonedVoices.map((cv) => (
                          <div
                            key={cv.id}
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                              activeVoice.id === cv.id
                                ? 'border-purple-500 bg-purple-500/10'
                                : isDark
                                ? 'border-slate-800 bg-slate-900'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <button
                              onClick={() => setActiveVoice(cv)}
                              className="text-left min-w-0 flex-1"
                            >
                              <div className="text-xs font-extrabold truncate">🧬 {cv.name}</div>
                              <div className={`text-[10px] truncate ${textSub}`}>{cv.desc}</div>
                            </button>
                            <button
                              onClick={() => deleteClonedProfile(cv.id)}
                              className="text-red-500 hover:bg-red-500/10 p-1.5 rounded-lg"
                              title="Delete Profile"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SUB-TAB 3: စာတန်း */}
              {deepClipTab === 'subtitles' && (
                <div className={`${bgCard} border rounded-3xl p-5 space-y-4`}>
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-sm">စာတန်းထိုး (Subtitles) ပြသမည်</span>
                    <button
                      onClick={() => setShowSubtitlesOnRecap(!showSubtitlesOnRecap)}
                      className={`w-12 h-7 rounded-full p-1 transition-colors ${
                        showSubtitlesOnRecap ? 'bg-indigo-600' : 'bg-slate-300'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          showSubtitlesOnRecap ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Dual Bilingual Subtitles Toggle */}
                  <div
                    className={`p-3 rounded-2xl border flex items-center justify-between ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-indigo-50/50 border-indigo-200/80'
                    }`}
                  >
                    <div>
                      <div className="font-extrabold text-xs sm:text-sm">🌐 နှစ်ဘာသာတွဲ စာတန်းထိုး (Bilingual)</div>
                      <div className={`text-[11px] ${textSub}`}>
                        ဘာသာပြန်စာတန်း + မူရင်းဘာသာစကား နှစ်ကြောင်းတွဲပြမည်
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setBilingualSubtitles(!bilingualSubtitles);
                        setDeepClipMode('subtitle_mode');
                      }}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                        bilingualSubtitles ? 'bg-indigo-600' : 'bg-slate-300'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          bilingualSubtitles ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Karaoke Word-Highlight Toggle */}
                  <div
                    className={`p-3 rounded-2xl border flex items-center justify-between ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-emerald-50/50 border-emerald-200/80'
                    }`}
                  >
                    <div>
                      <div className="font-extrabold text-xs sm:text-sm">🎤 Karaoke စာလုံး အလင်းတန်းလိုက်စနစ်</div>
                      <div className={`text-[11px] ${textSub}`}>
                        စကားပြောသည့် အရှိန်အတိုင်း စာတန်းအရောင်ပြောင်းပေးမည်
                      </div>
                    </div>
                    <button
                      onClick={() => setKaraokeHighlight(!karaokeHighlight)}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                        karaokeHighlight ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          karaokeHighlight ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Subtitle Box Style Presets */}
                  <div>
                    <label className={`text-xs font-bold block mb-2 ${textSub}`}>စာတန်းထိုး ဒီဇိုင်းပုံစံ</label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[
                        { id: 'classic_box', label: 'Classic Box' },
                        { id: 'pill_dark', label: 'Modern Pill' },
                        { id: 'outline_only', label: 'Clean Outline' },
                        { id: 'neon_glow', label: 'Neon Glow' }
                      ].map((st) => (
                        <button
                          key={st.id}
                          onClick={() => setSubStylePreset(st.id)}
                          className={`py-2 px-1.5 rounded-xl text-[11px] font-extrabold border transition-all ${
                            subStylePreset === st.id
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                              : isDark
                              ? 'bg-[#0B1120] border-slate-800 text-slate-300'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className={`flex justify-between text-xs font-bold mb-1.5 ${textSub}`}>
                        <span>စာလုံး အရွယ်အစား</span>
                        <span>{subFontSize}px</span>
                      </div>
                      <input
                        type="range"
                        min="18"
                        max="44"
                        value={subFontSize}
                        onChange={(e) => setSubFontSize(Number(e.target.value))}
                        className="w-full accent-indigo-600"
                      />
                    </div>

                    <div>
                      <div className={`flex justify-between text-xs font-bold mb-1.5 ${textSub}`}>
                        <span>နောက်ခံ အမည်းအလင်း</span>
                        <span>{Math.round(subBgOpacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={subBgOpacity}
                        onChange={(e) => setSubBgOpacity(Number(e.target.value))}
                        className="w-full accent-indigo-600"
                      />
                    </div>
                  </div>

                  <div>
                    <div className={`flex justify-between text-xs font-bold mb-1.5 ${textSub}`}>
                      <span>စာတန်း အပေါ်/အောက် တည်နေရာ</span>
                      <span>
                        {subPositionPct < 35 ? 'အပေါ်ပိုင်း' : subPositionPct < 65 ? 'အလယ်' : 'အောက်ခြေ'} ({subPositionPct}%)
                      </span>
                    </div>
                    <input
                      type="range"
                      min="15"
                      max="92"
                      value={subPositionPct}
                      onChange={(e) => setSubPositionPct(Number(e.target.value))}
                      className="w-full accent-indigo-600"
                    />
                  </div>

                  <div>
                    <label className={`text-xs font-bold block mb-2 ${textSub}`}>စာတန်း အရောင်</label>
                    <div className="flex gap-2.5">
                      {['#FFE600', '#FFFFFF', '#00FFFF', '#39FF14', '#FF6B6B'].map((col) => (
                        <button
                          key={col}
                          onClick={() => setSubColor(col)}
                          style={{ backgroundColor: col }}
                          className={`w-8 h-8 rounded-full border-2 ${
                            subColor === col ? 'border-indigo-600 scale-110' : 'border-slate-400'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* SUB-TAB 4: အပို */}
              {deepClipTab === 'extra' && (
                <div className={`${bgCard} border rounded-3xl p-5 space-y-5`}>
                  {/* 1. Copyright Bypass Engine */}
                  <div
                    className={`p-4 rounded-2xl border space-y-3 ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-amber-50/50 border-amber-200/80'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm flex items-center gap-2">
                        <Shield size={16} className="text-amber-500" /> Copyright Bypass (TikTok / YT Safe)
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                      <button
                        onClick={() =>
                          setCopyrightBypass((p) => ({ ...p, autoZoom: !p.autoZoom }))
                        }
                        className={`p-2.5 rounded-xl border flex items-center justify-between ${
                          copyrightBypass.autoZoom
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : isDark
                            ? 'bg-slate-900 border-slate-700'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <span>🔍 Auto Zoom ({Math.round(copyrightBypass.zoomLevel * 100)}%)</span>
                        <span>{copyrightBypass.autoZoom ? 'ON' : 'OFF'}</span>
                      </button>

                      <button
                        onClick={() =>
                          setCopyrightBypass((p) => ({ ...p, mirrorFlip: !p.mirrorFlip }))
                        }
                        className={`p-2.5 rounded-xl border flex items-center justify-between ${
                          copyrightBypass.mirrorFlip
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : isDark
                            ? 'bg-slate-900 border-slate-700'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <span className="flex items-center gap-1">
                          <FlipHorizontal size={13} /> ဘယ်ညာလှန်
                        </span>
                        <span>{copyrightBypass.mirrorFlip ? 'ON' : 'OFF'}</span>
                      </button>

                      <button
                        onClick={() =>
                          setCopyrightBypass((p) => ({
                            ...p,
                            blurOldSubtitles: !p.blurOldSubtitles
                          }))
                        }
                        className={`p-2.5 rounded-xl border flex items-center justify-between ${
                          copyrightBypass.blurOldSubtitles
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : isDark
                            ? 'bg-slate-900 border-slate-700'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <span className="flex items-center gap-1">
                          <EyeOff size={13} /> စာတန်းဟောင်းဖျောက်
                        </span>
                        <span>{copyrightBypass.blurOldSubtitles ? 'ON' : 'OFF'}</span>
                      </button>

                      <button
                        onClick={() =>
                          setCopyrightBypass((p) => ({ ...p, colorBoost: !p.colorBoost }))
                        }
                        className={`p-2.5 rounded-xl border flex items-center justify-between ${
                          copyrightBypass.colorBoost
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : isDark
                            ? 'bg-slate-900 border-slate-700'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <span>🎨 Color Filter</span>
                        <span>{copyrightBypass.colorBoost ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>

                    {copyrightBypass.blurOldSubtitles && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <div className={`flex justify-between text-[10px] font-bold mb-1 ${textSub}`}>
                            <span>Blur အပေါ်အောက်</span>
                            <span>{copyrightBypass.blurBoxTopPct}%</span>
                          </div>
                          <input
                            type="range"
                            min="5"
                            max="90"
                            value={copyrightBypass.blurBoxTopPct}
                            onChange={(e) =>
                              setCopyrightBypass((p) => ({
                                ...p,
                                blurBoxTopPct: Number(e.target.value)
                              }))
                            }
                            className="w-full accent-indigo-600"
                          />
                        </div>
                        <div>
                          <div className={`flex justify-between text-[10px] font-bold mb-1 ${textSub}`}>
                            <span>Blur အထူ</span>
                            <span>{copyrightBypass.blurBoxHeightPct}%</span>
                          </div>
                          <input
                            type="range"
                            min="5"
                            max="30"
                            value={copyrightBypass.blurBoxHeightPct}
                            onChange={(e) =>
                              setCopyrightBypass((p) => ({
                                ...p,
                                blurBoxHeightPct: Number(e.target.value)
                              }))
                            }
                            className="w-full accent-indigo-600"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 2. Video Speed & Trim */}
                  <div
                    className={`p-4 rounded-2xl border space-y-3 ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm flex items-center gap-2">
                        <Scissors size={16} className="text-indigo-500" /> Speed & Video Trim
                      </span>
                      <span className="text-xs font-extrabold text-indigo-500">{playbackSpeed}x</span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {[1.0, 1.05, 1.1, 1.2].map((spd) => (
                        <button
                          key={spd}
                          onClick={() => setPlaybackSpeed(spd)}
                          className={`py-1.5 rounded-xl text-xs font-extrabold border ${
                            playbackSpeed === spd
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : isDark
                              ? 'bg-slate-900 border-slate-700'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          {spd}x {spd === 1.1 ? '🔥' : ''}
                        </button>
                      ))}
                    </div>

                    {videoDurationSec > 1 && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <div className={`flex justify-between text-[10px] font-bold mb-1 ${textSub}`}>
                            <span>အစဖြတ် (Start)</span>
                            <span>{formatSecLabel(trimRange.start)}</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max={Math.max(0, Math.floor(videoDurationSec) - 1)}
                            value={trimRange.start}
                            onChange={(e) =>
                              setTrimRange((p) => ({
                                ...p,
                                start: Math.min(Number(e.target.value), Math.max(0, p.end - 1))
                              }))
                            }
                            className="w-full accent-indigo-600"
                          />
                        </div>
                        <div>
                          <div className={`flex justify-between text-[10px] font-bold mb-1 ${textSub}`}>
                            <span>အဆုံးဖြတ် (End)</span>
                            <span>{formatSecLabel(trimRange.end)}</span>
                          </div>
                          <input
                            type="range"
                            min="1"
                            max={Math.floor(videoDurationSec)}
                            value={trimRange.end}
                            onChange={(e) =>
                              setTrimRange((p) => ({
                                ...p,
                                end: Math.max(Number(e.target.value), p.start + 1)
                              }))
                            }
                            className="w-full accent-indigo-600"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 3. BGM & Audio Mixer */}
                  <div
                    className={`p-4 rounded-2xl border space-y-3 ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm flex items-center gap-2">
                        <Music size={16} className="text-pink-500" /> Background Music (BGM) & Mixer
                      </span>
                    </div>

                    <label
                      className={`w-full py-2.5 px-3 rounded-xl border border-dashed text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-300 bg-white'
                      }`}
                    >
                      <input
                        type="file"
                        accept="audio/*"
                        onChange={handleBgmUpload}
                        className="hidden"
                      />
                      <Music size={14} />{' '}
                      {bgmName ? `🎵 ${bgmName.slice(0, 24)}` : 'နောက်ခံတေးဂီတ (BGM MP3/WAV) ထည့်ရန်'}
                    </label>

                    <div className="grid grid-cols-3 gap-2.5 pt-1">
                      <div>
                        <div className={`flex justify-between text-[10px] font-bold mb-1 ${textSub}`}>
                          <span>Voice</span>
                          <span>{Math.round(audioMix.voiceVolume * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1.5"
                          step="0.05"
                          value={audioMix.voiceVolume}
                          onChange={(e) =>
                            setAudioMix((p) => ({ ...p, voiceVolume: Number(e.target.value) }))
                          }
                          className="w-full accent-indigo-600"
                        />
                      </div>
                      <div>
                        <div className={`flex justify-between text-[10px] font-bold mb-1 ${textSub}`}>
                          <span>BGM</span>
                          <span>{Math.round(audioMix.bgmVolume * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={audioMix.bgmVolume}
                          onChange={(e) =>
                            setAudioMix((p) => ({ ...p, bgmVolume: Number(e.target.value) }))
                          }
                          className="w-full accent-pink-500"
                        />
                      </div>
                      <div>
                        <div className={`flex justify-between text-[10px] font-bold mb-1 ${textSub}`}>
                          <span>မူရင်းသံ</span>
                          <span>{Math.round(audioMix.originalVolume * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={audioMix.originalVolume}
                          onChange={(e) =>
                            setAudioMix((p) => ({ ...p, originalVolume: Number(e.target.value) }))
                          }
                          className="w-full accent-emerald-500"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 4. Viral Hook Banner & End Outro */}
                  <div
                    className={`p-4 rounded-2xl border space-y-2.5 ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm">🎬 Viral Hook ခေါင်းစဉ် & Outro Card</span>
                      <button
                        onClick={() => setHookBanner((p) => ({ ...p, enabled: !p.enabled }))}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                          hookBanner.enabled ? 'bg-indigo-600' : 'bg-slate-300'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            hookBanner.enabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                    {hookBanner.enabled && (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={hookBanner.text}
                          onChange={(e) => setHookBanner((p) => ({ ...p, text: e.target.value }))}
                          placeholder="အစ ၃ စက္ကန့် Hook စာသား..."
                          className={`w-full border px-3 py-2 rounded-xl text-xs font-bold ${inputBg}`}
                        />
                        <input
                          type="text"
                          value={hookBanner.outroText}
                          onChange={(e) =>
                            setHookBanner((p) => ({ ...p, outroText: e.target.value }))
                          }
                          placeholder="အဆုံး Outro Follow တောင်းဆိုစာ..."
                          className={`w-full border px-3 py-2 rounded-xl text-xs font-bold ${inputBg}`}
                        />
                      </div>
                    )}
                  </div>

                  {/* 5. Channel Logo / Watermark */}
                  <div className="space-y-3 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm flex items-center gap-2">
                        <ImageIcon size={16} className="text-indigo-500" /> Channel Logo / Watermark
                      </span>
                      <button
                        onClick={() =>
                          setWatermarkConfig((prev) => ({ ...prev, enabled: !prev.enabled }))
                        }
                        className={`w-12 h-7 rounded-full p-1 transition-colors ${
                          watermarkConfig.enabled ? 'bg-indigo-600' : 'bg-slate-300'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            watermarkConfig.enabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label
                        className={`py-2.5 px-3 rounded-xl border border-dashed text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          isDark ? 'border-slate-700 bg-[#0B1120]' : 'border-slate-300 bg-slate-50'
                        }`}
                      >
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleWatermarkUpload}
                          className="hidden"
                        />
                        <ImageIcon size={14} />{' '}
                        {watermarkConfig.imageUrl ? 'Logo ပုံ ပြောင်းရန်' : 'Logo ပုံ (PNG/JPG) တင်ရန်'}
                      </label>
                      <input
                        type="text"
                        value={watermarkConfig.text}
                        onChange={(e) =>
                          setWatermarkConfig((prev) => ({ ...prev, text: e.target.value }))
                        }
                        placeholder="@ChannelName"
                        className={`border px-3 py-2 rounded-xl text-xs font-bold ${inputBg}`}
                      />
                    </div>

                    {watermarkConfig.imageUrl && (
                      <button
                        onClick={clearWatermarkLogo}
                        className="text-xs text-red-500 font-bold hover:underline"
                      >
                        ✕ တင်ထားသော Logo ပုံဖျက်မည်
                      </button>
                    )}

                    <div className="grid grid-cols-5 gap-1.5">
                      {[
                        { id: 'top-left', label: 'အပေါ်ဘယ်' },
                        { id: 'top-right', label: 'အပေါ်ညာ' },
                        { id: 'center', label: 'အလယ်' },
                        { id: 'bottom-left', label: 'အောက်ဘယ်' },
                        { id: 'bottom-right', label: 'အောက်ညာ' }
                      ].map((pos) => (
                        <button
                          key={pos.id}
                          onClick={() =>
                            setWatermarkConfig((prev) => ({ ...prev, position: pos.id }))
                          }
                          className={`py-2 rounded-xl text-[10px] font-extrabold border ${
                            watermarkConfig.position === pos.id
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : isDark
                              ? 'border-slate-800 bg-[#0B1120]'
                              : 'border-slate-200 bg-slate-50'
                          }`}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className={`flex justify-between text-[11px] font-bold mb-1 ${textSub}`}>
                          <span>Size</span>
                          <span>{watermarkConfig.size}px</span>
                        </div>
                        <input
                          type="range"
                          min="28"
                          max="140"
                          value={watermarkConfig.size}
                          onChange={(e) =>
                            setWatermarkConfig((prev) => ({
                              ...prev,
                              size: Number(e.target.value)
                            }))
                          }
                          className="w-full accent-indigo-600"
                        />
                      </div>
                      <div>
                        <div className={`flex justify-between text-[11px] font-bold mb-1 ${textSub}`}>
                          <span>Opacity</span>
                          <span>{Math.round(watermarkConfig.opacity * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0.2"
                          max="1"
                          step="0.05"
                          value={watermarkConfig.opacity}
                          onChange={(e) =>
                            setWatermarkConfig((prev) => ({
                              ...prev,
                              opacity: Number(e.target.value)
                            }))
                          }
                          className="w-full accent-indigo-600"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ONE-CLICK AUTO RECAP ACTION BUTTONS */}
              <div className="space-y-2.5">
                <button
                  onClick={runOneClickAutoRecap}
                  disabled={
                    isAutoRecapping ||
                    isGeneratingV2S ||
                    isFetchingLink ||
                    (!v2sFile && !videoLinkUrl.trim() && !fetchedLinkMeta)
                  }
                  className="w-full py-4 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 hover:opacity-95 text-white rounded-2xl font-extrabold text-base sm:text-lg flex justify-center gap-2.5 items-center disabled:opacity-50 transition-all shadow-lg active:scale-[0.98]"
                >
                  {isAutoRecapping ? (
                    <>
                      <Loader2 className="animate-spin" size={20} />
                      <span className="text-xs sm:text-sm">{autoRecapStep || 'Auto Recap လုပ်နေပါသည်...'}</span>
                    </>
                  ) : (
                    <>
                      <Zap size={20} /> TikTok / Video Auto Recap တန်းလုပ်မည်
                    </>
                  )}
                </button>

                <button
                  onClick={() => generateV2S()}
                  disabled={isGeneratingV2S || isAutoRecapping || (!v2sFile && !fetchedLinkMeta)}
                  className={`w-full py-3 rounded-2xl font-bold text-sm flex justify-center gap-2 items-center border disabled:opacity-50 transition-colors ${
                    isDark
                      ? 'bg-[#141C2F] border-slate-700 text-slate-200 hover:bg-slate-800'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {isGeneratingV2S ? (
                    <>
                      <Loader2 className="animate-spin" size={16} />{' '}
                      {v2sProcessStatus || 'Analyzing...'}
                    </>
                  ) : (
                    <>
                      <Sparkles size={16} /> စာသား (Transcript) သီးသန့်ထုတ်မည်
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* RIGHT COLUMN: Timestamped Transcript & Quick Export */}
            <div className="lg:col-span-6">
              <div className={`${bgCard} border rounded-3xl p-5 sm:p-6 flex flex-col h-[740px]`}>
                <div className="flex justify-between items-center mb-4">
                  <h3 className="font-extrabold text-lg sm:text-xl flex items-center gap-2">
                    <FileText className={isDark ? 'text-indigo-400' : 'text-indigo-600'} /> ထွက်ရှိလာသော စာသား
                  </h3>
                  {v2sScript && (
                    <button
                      onClick={() => handleCopy(v2sScript, 'v2s-full')}
                      className={`text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors ${
                        copiedId === 'v2s-full' ? 'text-green-500' : textSub
                      }`}
                    >
                      {copiedId === 'v2s-full' ? <CheckCircle size={16} /> : <Copy size={16} />}{' '}
                      အားလုံးကူးယူမည်
                    </button>
                  )}
                </div>

                {v2sScript ? (
                  <div
                    className={`flex flex-col h-full rounded-2xl p-4 sm:p-5 border overflow-hidden ${
                      isDark ? 'bg-[#0B1120] border-[#1E293B]' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex-1 overflow-auto whitespace-pre-wrap text-sm sm:text-base leading-relaxed mb-4 hide-scrollbar">
                      {v2sScript}
                    </div>

                    <div
                      className={`flex flex-col gap-2.5 pt-4 border-t ${
                        isDark ? 'border-slate-800' : 'border-slate-200'
                      }`}
                    >
                      <button
                        onClick={openSyncStudio}
                        className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl font-extrabold flex justify-center gap-2 items-center transition-all shadow-md"
                      >
                        <Film size={18} /> Sync Studio မှာ ဗီဒီယိုတန်းထုတ်မည်
                      </button>

                      {v2sExtractedMedia && (
                        <button
                          onClick={continueV2S}
                          disabled={isGeneratingV2S}
                          className={`w-full py-2.5 rounded-xl font-bold text-xs sm:text-sm flex justify-center gap-2 items-center transition-colors ${
                            isDark
                              ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                              : 'bg-white text-slate-700 border hover:bg-slate-100'
                          }`}
                        >
                          {isGeneratingV2S ? (
                            <>
                              <Loader2 className="animate-spin" size={16} /> ဆက်လက်ရေးနေပါသည်...
                            </>
                          ) : (
                            <>
                              <RefreshCw size={15} /> ဆက်လက်ထုတ်ယူရန် (Continue)
                            </>
                          )}
                        </button>
                      )}

                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          onClick={downloadSRT}
                          disabled={isGeneratingV2S}
                          className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs sm:text-sm font-bold flex justify-center gap-1.5 items-center transition-colors"
                        >
                          <Download size={16} /> SRT ဒေါင်းလုဒ်
                        </button>
                        <button
                          onClick={sendToTTS}
                          disabled={isGeneratingV2S}
                          className="w-full py-3 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs sm:text-sm font-bold flex justify-center gap-1.5 items-center transition-colors"
                        >
                          <Volume2 size={16} /> TTS သို့ ပို့မည်
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`flex-1 rounded-2xl border-2 border-dashed flex flex-col justify-center items-center gap-3 p-8 text-center ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <FileText size={44} className="opacity-20" />
                    <p className={`font-bold text-sm ${textSub}`}>
                      TikTok / YouTube Link ထည့်ပြီး Auto Recap နှိပ်လိုက်ရုံဖြင့် အချိန်ကိုက် စာသားနှင့် အသံများ ဤနေရာတွင် ပေါ်လာပါမည်
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 2: RECAP SYNC STUDIO ================= */}
        {activeTab === 'sync' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* LEFT: Live Synced Video Player & Export */}
            <div className="xl:col-span-5 space-y-5">
              <div className={`${bgCard} border rounded-3xl p-5`}>
                <div className="flex justify-between items-center mb-3">
                  <h2 className="text-lg font-extrabold flex items-center gap-2">
                    <Film className="text-emerald-500" size={20} /> Live Sync Preview
                  </h2>
                  <span className={`text-xs font-mono font-bold ${textSub}`}>
                    {formatSecLabel(recapCurrentTime)}
                  </span>
                </div>

                <div className="relative rounded-2xl overflow-hidden bg-black aspect-[9/16] max-h-[460px] mx-auto border border-slate-700 flex items-center justify-center">
                  {v2sPreview ? (
                    <>
                      {bgFitMode === 'blur' && (
                        <video
                          src={v2sPreview}
                          className="absolute inset-0 w-full h-full object-cover blur-xl opacity-55 scale-110 pointer-events-none"
                          muted
                          playsInline
                        />
                      )}
                      <video
                        ref={recapVideoRef}
                        src={v2sPreview}
                        style={previewTransformStyle}
                        className={`relative z-10 w-full h-full ${
                          bgFitMode === 'blur' ? 'object-contain' : 'object-cover'
                        }`}
                        muted={!keepOriginalAudio}
                        playsInline
                        onTimeUpdate={(e) => {
                          const t = e.currentTarget.currentTime;
                          if (Math.abs(t - recapCurrentTime) >= 0.12) {
                            setRecapCurrentTime(t);
                          }
                          if (trimRange.end > trimRange.start && t >= trimRange.end && !e.currentTarget.paused) {
                            e.currentTarget.pause();
                            if (recapAudioRef.current) recapAudioRef.current.pause();
                            if (bgmAudioRef.current) bgmAudioRef.current.pause();
                            setIsRecapPlaying(false);
                          }
                          if (
                            recapAudioRef.current &&
                            recapAudioUrl &&
                            Math.abs(recapAudioRef.current.currentTime - t) > 0.35
                          ) {
                            recapAudioRef.current.currentTime = t;
                          }
                        }}
                        onEnded={() => {
                          setIsRecapPlaying(false);
                          if (recapAudioRef.current) recapAudioRef.current.pause();
                          if (bgmAudioRef.current) bgmAudioRef.current.pause();
                        }}
                      />
                      {copyrightBypass.blurOldSubtitles && (
                        <div
                          style={{
                            top: `${copyrightBypass.blurBoxTopPct}%`,
                            height: `${copyrightBypass.blurBoxHeightPct}%`
                          }}
                          className="absolute left-0 right-0 z-[15] backdrop-blur-md bg-black/50 pointer-events-none"
                        />
                      )}
                      {hookBanner.enabled &&
                        recapCurrentTime - trimRange.start <= 3.5 &&
                        hookBanner.text.trim() && (
                          <div className="absolute top-10 left-3 right-3 z-[25] bg-red-600/95 text-white text-xs font-black py-1.5 px-3 rounded-lg text-center shadow-lg pointer-events-none">
                            {hookBanner.text}
                          </div>
                        )}
                      {renderWatermarkOverlay()}
                    </>
                  ) : (
                    <div className="text-slate-400 text-xs text-center p-6">
                      Auto Recap တက်ဘ်တွင် ဗီဒီယိုဖိုင် အရင်တင်ပေးပါ
                    </div>
                  )}

                  {showSubtitlesOnRecap && currentActiveSegment && (
                    <div
                      style={{ top: `${subPositionPct}%` }}
                      className="absolute left-3 right-3 -translate-y-1/2 z-20 flex justify-center pointer-events-none"
                    >
                      <div
                        style={{
                          backgroundColor:
                            subStylePreset === 'outline_only'
                              ? 'transparent'
                              : `rgba(0,0,0,${subBgOpacity})`,
                          color: subColor,
                          fontSize: `${Math.max(13, Math.round(subFontSize * 0.58))}px`,
                          textShadow:
                            subStylePreset === 'outline_only'
                              ? '0 2px 4px #000, 0 -2px 4px #000, 2px 0 4px #000, -2px 0 4px #000'
                              : subStylePreset === 'neon_glow'
                              ? `0 0 12px ${subColor}`
                              : '0 1px 4px rgba(0,0,0,0.9)'
                        }}
                        className={`px-3.5 py-2 font-extrabold text-center leading-snug ${
                          subStylePreset === 'pill_dark' ? 'rounded-full' : 'rounded-xl'
                        } ${subStylePreset !== 'outline_only' ? 'shadow-lg' : ''}`}
                      >
                        <div>{currentActiveSegment.text}</div>
                        {bilingualSubtitles && currentActiveSegment.originalText && (
                          <div className="text-[11px] font-semibold text-slate-200 mt-0.5 opacity-95">
                            {currentActiveSegment.originalText}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-center gap-3">
                  <button
                    onClick={toggleRecapPreviewPlayback}
                    disabled={!v2sPreview}
                    className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-extrabold text-sm flex items-center gap-2 disabled:opacity-50 shadow"
                  >
                    {isRecapPlaying ? <Pause size={16} /> : <Play size={16} />}
                    {isRecapPlaying ? 'Pause Sync' : 'Play Sync Preview'}
                  </button>
                </div>

                {bgmUrl && <audio ref={bgmAudioRef} src={bgmUrl} loop className="hidden" />}

                {recapAudioUrl && (
                  <div className="mt-4">
                    <div className="flex justify-between items-center mb-1.5">
                      <span className="text-xs font-bold text-emerald-500">
                        ✓ {recapAudioMode === 'recorded_mic' ? 'မိမိအသံ Record' : recapAudioMode === 'uploaded_file' ? 'Upload တင်ထားသော အသံဖိုင်' : `${activeVoice.name} Voiceover`} Sync ပြီးပါပြီ
                      </span>
                      <button
                        onClick={() => handleDownload(recapAudioUrl, `XenoStudio_Voiceover_${Date.now()}.wav`)}
                        className="text-xs font-bold text-indigo-500 hover:underline flex items-center gap-1"
                      >
                        <Download size={12} /> Audio WAV
                      </button>
                    </div>
                    <audio ref={recapAudioRef} src={recapAudioUrl} controls className="w-full h-10" />
                  </div>
                )}

                <div className="mt-4">
                  <label
                    className={`w-full py-2.5 px-3 rounded-xl border border-dashed text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                      isDark
                        ? 'border-indigo-500/40 bg-[#0B1120] text-indigo-400 hover:border-indigo-400'
                        : 'border-indigo-300 bg-indigo-50/60 text-indigo-700 hover:bg-indigo-50'
                    }`}
                  >
                    <input
                      type="file"
                      accept="audio/*,.mp3,.wav,.m4a,.ogg"
                      onChange={handleSyncAudioUpload}
                      className="hidden"
                    />
                    <Upload size={15} /> ပြင်ပ အသံဖိုင် Upload တင်ပြီး Sync တွဲမည် (MP3 / WAV / M4A)
                  </label>
                </div>

                <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={keepOriginalAudio}
                        onChange={(e) => setKeepOriginalAudio(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      မူရင်းနောက်ခံအသံ တိုးတိုးထည့်မည်
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showSubtitlesOnRecap}
                        onChange={(e) => setShowSubtitlesOnRecap(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      စာတန်းထိုးပြမည်
                    </label>
                  </div>

                  <button
                    onClick={exportSyncedRecapVideo}
                    disabled={isExportingRecapVideo || !v2sPreview}
                    className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-2xl font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 disabled:opacity-50 shadow-md"
                  >
                    {isExportingRecapVideo ? (
                      <>
                        <Loader2 className="animate-spin" size={18} /> Rendering ({recapExportProgress}%)...
                      </>
                    ) : (
                      <>
                        <Download size={18} /> Recap Video တန်းထုတ်မည်
                      </>
                    )}
                  </button>

                  {exportedRecapUrl && (
                    <div
                      className={`p-3.5 rounded-2xl border ${
                        isDark ? 'bg-emerald-950/30 border-emerald-500/30' : 'bg-emerald-50 border-emerald-200'
                      }`}
                    >
                      <video
                        src={exportedRecapUrl}
                        controls
                        playsInline
                        className="w-full rounded-xl max-h-56 bg-black mb-2.5"
                      />
                      <button
                        onClick={() =>
                          handleDownload(exportedRecapUrl, `XenoStudio_Recap_${Date.now()}.mp4`)
                        }
                        className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2"
                      >
                        <Download size={16} /> ဗီဒီယိုဖိုင် (.MP4) သိမ်းဆည်းမည်
                      </button>

                      <div className="mt-2.5 p-2.5 rounded-xl bg-black/10 dark:bg-black/30 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-extrabold">TikTok Caption & Hashtags</span>
                          <button
                            onClick={() => handleCopy(tiktokCaptionText, 'tk-cap-box')}
                            className="text-[11px] font-bold text-indigo-500 hover:underline flex items-center gap-1"
                          >
                            {copiedId === 'tk-cap-box' ? <CheckCircle size={12} /> : <Copy size={12} />}
                            {copiedId === 'tk-cap-box' ? 'ကူးပြီး' : 'Copy'}
                          </button>
                        </div>
                        <input
                          type="text"
                          value={tiktokCaptionText}
                          onChange={(e) => setTiktokCaptionText(e.target.value)}
                          className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none ${inputBg}`}
                        />
                      </div>

                      <button
                        onClick={shareRecapDirectlyToTikTok}
                        disabled={isPostingToTikTok}
                        className="w-full mt-2 py-3 bg-gradient-to-r from-[#010101] via-[#18181b] to-[#fe2c55] hover:opacity-95 text-white rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg transition-all active:scale-[0.98]"
                      >
                        {isPostingToTikTok ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <span className="w-5 h-5 rounded-full bg-[#25F4EE] text-black inline-flex items-center justify-center text-xs font-black">
                            ♪
                          </span>
                        )}
                        TikTok ကို တိုက်ရိုက် တန်းတင်မည် (Post Now)
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT: Scene-by-Scene Timing Sync Timeline */}
            <div className="xl:col-span-7 space-y-5">
              <div className={`${bgCard} border rounded-3xl p-5 sm:p-6`}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h3 className="font-extrabold text-lg flex items-center gap-2">
                    <Wand2 className="text-indigo-500" size={19} /> Scene-by-Scene Sync Editor
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => syncScriptWithTiming()}
                      disabled={isRewritingRecap || recapSegments.length === 0}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isRewritingRecap ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Wand2 size={14} />
                      )}
                      AI Sync Rewrite
                    </button>
                    <button
                      onClick={() => generateSyncedVoiceover()}
                      disabled={isGeneratingRecapAudio || recapSegments.length === 0}
                      className="px-3.5 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isGeneratingRecapAudio ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Volume2 size={14} />
                      )}
                      {isGeneratingRecapAudio
                        ? recapAudioProgress || 'Generating...'
                        : `${activeVoice.name} ဖြင့် အသံသွင်းမည်`}
                    </button>
                    <button
                      onClick={downloadSRT}
                      className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold flex items-center gap-1"
                    >
                      <Download size={13} /> SRT
                    </button>
                    <button
                      onClick={addNewSceneSegment}
                      className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-extrabold flex items-center gap-1"
                    >
                      <Plus size={13} /> အခန်းထပ်တိုး
                    </button>
                  </div>
                </div>

                {recapSegments.length > 0 ? (
                  <div className="space-y-3 max-h-[580px] overflow-y-auto pr-1 hide-scrollbar">
                    {recapSegments.map((seg, idx) => {
                      const dur = Math.max(1, Math.round(seg.endSec - seg.startSec));
                      const isCurrent =
                        recapCurrentTime >= seg.startSec && recapCurrentTime <= seg.endSec;
                      return (
                        <div
                          key={seg.id}
                          className={`p-3.5 rounded-2xl border transition-all ${
                            isCurrent
                              ? 'border-emerald-500 bg-emerald-500/10'
                              : isDark
                              ? 'bg-[#0B1120] border-slate-800'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <button
                              onClick={() => {
                                if (recapVideoRef.current) {
                                  recapVideoRef.current.currentTime = seg.startSec;
                                  setRecapCurrentTime(seg.startSec);
                                }
                              }}
                              className="text-xs font-mono font-extrabold px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-500 hover:bg-indigo-500/25"
                            >
                              #{idx + 1} • {formatSecLabel(seg.startSec)} → {formatSecLabel(seg.endSec)} ({dur}s)
                            </button>
                            <div className="flex items-center gap-2">
                              <span className={`text-[11px] font-bold ${textSub}`}>
                                {seg.text.split(/\s+/).filter(Boolean).length} စကားလုံး
                              </span>
                              <button
                                onClick={() => deleteSceneSegment(idx)}
                                className="p-1 text-red-500 hover:bg-red-500/10 rounded-lg"
                                title="အခန်းဖျက်မည်"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                          <textarea
                            rows={2}
                            value={seg.text}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRecapSegments((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, text: val } : item))
                              );
                            }}
                            className={`w-full resize-none rounded-xl border p-2.5 text-sm font-medium outline-none ${inputBg}`}
                          />
                          {(bilingualSubtitles || seg.originalText) && (
                            <input
                              type="text"
                              value={seg.originalText || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setRecapSegments((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, originalText: val } : item
                                  )
                                );
                              }}
                              placeholder="မူရင်းဘာသာစကား စာတန်း (Original Subtitle)..."
                              className={`w-full mt-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium outline-none opacity-85 ${inputBg}`}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    className={`rounded-2xl border-2 border-dashed p-10 text-center ${
                      isDark ? 'bg-[#0B1120] border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <p className={`text-sm font-bold ${textSub}`}>
                      Auto Recap တက်ဘ်မှ ဗီဒီယိုတင်ပြီး Auto Recap နှိပ်လိုက်ပါက အခန်းတစ်ခုချင်းစီကို ဤနေရာတွင် အချိန်ကိုက် ပြင်ဆင်နိုင်ပါမည်။
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 3: TIKTOK COVER STUDIO ================= */}
        {activeTab === 'tiktok' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 lg:gap-8">
            <div className="xl:col-span-5 space-y-6">
              <div className={`${bgCard} border rounded-3xl p-6`}>
                <div className="mb-5">
                  <h2 className="text-2xl font-extrabold mb-1 flex items-center gap-2">
                    <Flame className="text-orange-500" /> Viral Cover Studio
                  </h2>
                  <p className={`text-sm ${textSub}`}>
                    TikTok နှင့် Reels အတွက် ဆွဲဆောင်မှုရှိသော ခေါင်းစဉ်နှင့် Cover ဖန်တီးပါ။
                  </p>
                </div>

                <div className="relative mb-6">
                  {tkPreview ? (
                    <div className="relative rounded-2xl overflow-hidden bg-black h-56">
                      <video
                        src={tkPreview}
                        className="w-full h-full object-cover opacity-90"
                        controls
                        playsInline
                      />
                      <button
                        onClick={clearTkVideo}
                        className="absolute top-3 right-3 bg-red-500 text-white p-2 rounded-full hover:bg-red-600 transition-colors"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ) : (
                    <label
                      className={`border-2 border-dashed rounded-2xl h-56 flex flex-col items-center justify-center cursor-pointer transition-colors ${
                        isDark
                          ? 'border-slate-700 bg-[#0B1120] hover:border-orange-500/50'
                          : 'border-slate-300 bg-slate-50 hover:border-orange-400'
                      }`}
                    >
                      <input
                        key={tkInputKey}
                        type="file"
                        onChange={handleTkFileUpload}
                        className="hidden"
                        accept="video/mp4, video/webm, video/quicktime, video/*"
                      />
                      <div
                        className={`w-16 h-16 rounded-full flex items-center justify-center mb-3 ${
                          isDark ? 'bg-orange-500/20 text-orange-400' : 'bg-orange-100 text-orange-600'
                        }`}
                      >
                        <Flame size={28} />
                      </div>
                      <p className="font-extrabold text-base mb-1">ဗီဒီယို ရွေးချယ်ပါ</p>
                      <span
                        className={`text-[10px] font-bold uppercase px-3 py-1 rounded-full ${
                          isDark ? 'bg-orange-500/20 text-orange-400' : 'bg-orange-100 text-orange-700'
                        } mt-2`}
                      >
                        Max 500MB
                      </span>
                    </label>
                  )}
                </div>

                <button
                  onClick={generateTikTokPack}
                  disabled={isGeneratingTk || !tkFile}
                  className="w-full py-4 bg-gradient-to-r from-orange-500 to-pink-600 hover:from-orange-400 hover:to-pink-500 text-white disabled:opacity-50 rounded-2xl font-extrabold text-lg flex justify-center gap-3 items-center shadow-md transition-all active:scale-[0.98]"
                >
                  {isGeneratingTk ? (
                    <>
                      <Loader2 className="animate-spin" size={22} /> {tkStatusMsg || 'Analyzing...'}
                    </>
                  ) : (
                    <>
                      <Sparkles size={22} /> Generate Viral Pack
                    </>
                  )}
                </button>
              </div>

              <div className={`${bgCard} border rounded-3xl p-6`}>
                <h3 className="font-extrabold text-lg flex items-center gap-2 mb-5">
                  <Layout className={isDark ? 'text-pink-400' : 'text-pink-600'} /> စာလုံးဒီဇိုင်း ပြင်ဆင်ရန်
                </h3>
                <div className="space-y-4">
                  <div>
                    <label className={`text-[10px] font-extrabold uppercase ${textSub} mb-1 block`}>
                      အပေါ် စာကြောင်း
                    </label>
                    <input
                      type="text"
                      value={tkDesign.title1}
                      onChange={(e) => setTkDesign({ ...tkDesign, title1: e.target.value })}
                      className={`w-full border p-3 rounded-xl text-sm font-bold ${inputBg}`}
                    />
                  </div>
                  <div>
                    <label className={`text-[10px] font-extrabold uppercase ${textSub} mb-1 block`}>
                      အောက် စာကြောင်း (အရောင်ဖြင့်)
                    </label>
                    <input
                      type="text"
                      value={tkDesign.title2}
                      onChange={(e) => setTkDesign({ ...tkDesign, title2: e.target.value })}
                      className={`w-full border p-3 rounded-xl text-sm font-bold ${inputBg}`}
                    />
                  </div>
                  <div>
                    <label className={`text-[10px] font-extrabold uppercase ${textSub} mb-1 block`}>
                      ခေါ်ဆိုချက် (Call to Action)
                    </label>
                    <input
                      type="text"
                      value={tkDesign.subtitle}
                      onChange={(e) => setTkDesign({ ...tkDesign, subtitle: e.target.value })}
                      className={`w-full border p-3 rounded-xl text-sm font-bold ${inputBg}`}
                    />
                  </div>

                  <div className="pt-2">
                    <label className={`text-[10px] font-extrabold uppercase ${textSub} mb-2 block`}>
                      အရောင် ပုံစံ
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {Object.keys(TK_THEMES).map((theme) => (
                        <button
                          key={theme}
                          onClick={() => setTkDesign({ ...tkDesign, theme })}
                          className={`py-2 rounded-xl border flex flex-col items-center gap-1 text-xs font-bold transition-colors ${
                            tkDesign.theme === theme
                              ? isDark
                                ? 'border-pink-500 bg-pink-500/15'
                                : 'border-pink-500 bg-pink-50 text-pink-700'
                              : isDark
                              ? 'border-slate-700 hover:bg-slate-800'
                              : 'border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <div
                            className="w-4 h-4 rounded-full"
                            style={{ backgroundColor: TK_THEMES[theme].color }}
                          ></div>
                          {theme}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div
                    className={`pt-5 mt-5 border-t ${
                      isDark ? 'border-slate-800' : 'border-slate-100'
                    } space-y-5`}
                  >
                    <div>
                      <div className={`flex justify-between text-xs font-bold mb-2 ${textSub}`}>
                        <span>အပေါ်စာလုံး အရွယ်အစား</span>
                        <span>{tkDesign.title1Size}px</span>
                      </div>
                      <input
                        type="range"
                        min="30"
                        max="100"
                        value={tkDesign.title1Size}
                        onChange={(e) =>
                          setTkDesign({ ...tkDesign, title1Size: parseInt(e.target.value, 10) || 0 })
                        }
                        className="w-full accent-orange-500"
                      />
                    </div>

                    <div>
                      <div className={`flex justify-between text-xs font-bold mb-2 ${textSub}`}>
                        <span>အောက်စာလုံး အရွယ်အစား</span>
                        <span>{tkDesign.title2Size}px</span>
                      </div>
                      <input
                        type="range"
                        min="40"
                        max="120"
                        value={tkDesign.title2Size}
                        onChange={(e) =>
                          setTkDesign({ ...tkDesign, title2Size: parseInt(e.target.value, 10) || 0 })
                        }
                        className="w-full accent-orange-500"
                      />
                    </div>

                    <div>
                      <div
                        className={`flex justify-between text-xs font-bold mb-2 flex items-center gap-1.5 ${textSub}`}
                      >
                        <MoveHorizontal size={14} /> ဘေးဘယ်ညာ အနေအထား
                      </div>
                      <input
                        type="range"
                        min="-250"
                        max="250"
                        value={tkDesign.horizontalAlign}
                        onChange={(e) =>
                          setTkDesign({
                            ...tkDesign,
                            horizontalAlign: parseInt(e.target.value, 10) || 0
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>

                    <div>
                      <div
                        className={`flex justify-between text-xs font-bold mb-2 flex items-center gap-1.5 ${textSub}`}
                      >
                        <MoveVertical size={14} /> အပေါ်အောက် အနေအထား
                      </div>
                      <input
                        type="range"
                        min="-300"
                        max="100"
                        value={tkDesign.verticalAlign}
                        onChange={(e) =>
                          setTkDesign({
                            ...tkDesign,
                            verticalAlign: parseInt(e.target.value, 10) || 0
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>

                    <div>
                      <div
                        className={`flex justify-between text-xs font-bold mb-2 flex items-center gap-1.5 ${textSub}`}
                      >
                        <List size={14} /> စာကြောင်းအကွာအဝေး
                      </div>
                      <input
                        type="range"
                        min="40"
                        max="150"
                        value={tkDesign.lineSpacing}
                        onChange={(e) =>
                          setTkDesign({
                            ...tkDesign,
                            lineSpacing: parseInt(e.target.value, 10) || 0
                          })
                        }
                        className="w-full accent-orange-500"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="xl:col-span-7 space-y-6">
              <div className={`${bgCard} border rounded-3xl p-6`}>
                <div className="flex flex-wrap justify-between items-center gap-2 mb-5">
                  <h3 className="font-extrabold text-xl flex items-center gap-2">
                    <ImageIcon className={isDark ? 'text-orange-400' : 'text-orange-500'} /> TikTok Cover Preview
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={generateAiCoverBackground}
                      disabled={isGeneratingAiBg}
                      className="bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex gap-1.5 items-center disabled:opacity-50 shadow"
                    >
                      {isGeneratingAiBg ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <Wand2 size={15} />
                      )}
                      AI Cover ပုံဖန်တီးမည်
                    </button>
                    <button
                      onClick={() =>
                        handleCanvasDownload(canvasRef, 'XenoStudio_TikTok_Cover.png', setAlertMessage)
                      }
                      className="bg-gradient-to-r from-orange-500 to-pink-600 text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex gap-2 items-center hover:opacity-90 transition-opacity shadow-md"
                    >
                      <Download size={16} /> Export HD
                    </button>
                  </div>
                </div>
                <div
                  className={`rounded-2xl flex items-center justify-center p-4 min-h-[500px] overflow-hidden relative ${
                    isDark ? 'bg-[#0B1120]' : 'bg-slate-100'
                  }`}
                >
                  <canvas
                    ref={canvasRef}
                    className="max-h-[620px] w-auto rounded-xl shadow-2xl object-contain"
                  ></canvas>
                </div>
              </div>

              {tkMetadata && (
                <div className={`${bgCard} border rounded-3xl p-6 space-y-4`}>
                  <div className="flex justify-between items-center">
                    <h3 className="font-extrabold text-lg">Viral Description & Hashtags</h3>
                    <button
                      onClick={() =>
                        handleCopy(
                          `${tkMetadata.description || ''}\n\n${(tkMetadata.hashtags || []).join(' ')}`,
                          'tk-meta'
                        )
                      }
                      className="text-xs font-bold text-orange-500 flex items-center gap-1"
                    >
                      {copiedId === 'tk-meta' ? <CheckCircle size={14} /> : <Copy size={14} />}
                      {copiedId === 'tk-meta' ? 'ကူးပြီး' : 'Copy All'}
                    </button>
                  </div>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{tkMetadata.description}</p>
                  <div className="flex flex-wrap gap-2">
                    {(tkMetadata.hashtags || []).map((tag, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold bg-orange-500/15 text-orange-500"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 4: AI VOICEOVER (TTS) STUDIO ================= */}
        {activeTab === 'tts' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-6">
              <div className={`${bgCard} border rounded-3xl p-6`}>
                <div className="flex justify-between items-center mb-4">
                  <h2 className="text-xl font-extrabold flex items-center gap-2">
                    <Volume2 className="text-purple-500" /> AI Voiceover Studio
                  </h2>
                  <span className={`text-xs font-bold ${textSub}`}>{ttsText.length} စာလုံး</span>
                </div>
                <textarea
                  rows={8}
                  value={ttsText}
                  onChange={(e) => setTtsText(e.target.value)}
                  placeholder="အသံထုတ်လိုသော မြန်မာစာသားများကို ဤနေရာတွင် ရိုက်ထည့်ပါ (သို့) Auto Recap မှ ပို့ပေးပါ..."
                  className={`w-full rounded-2xl border p-4 text-sm sm:text-base leading-relaxed outline-none resize-none ${inputBg}`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="relative">
                  <div
                    className={`${bgCard} border rounded-2xl p-4 cursor-pointer hover:border-purple-500/50 transition-colors h-full group`}
                    onClick={() => {
                      setIsVoiceDropdownOpen(!isVoiceDropdownOpen);
                      setIsToneDropdownOpen(false);
                    }}
                  >
                    <label
                      className={`flex items-center gap-2 text-xs font-bold uppercase tracking-wider mb-2 ${textSub} group-hover:text-purple-500`}
                    >
                      <Layout size={14} /> Voice Model
                    </label>
                    <div className="flex items-center justify-between font-bold text-lg">
                      <span className="truncate">{activeVoice.name}</span>
                      <ChevronDown size={16} className={textSub} />
                    </div>
                  </div>
                  {isVoiceDropdownOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setIsVoiceDropdownOpen(false)}
                      ></div>
                      <div
                        className={`absolute top-full left-0 mt-2 w-full sm:w-[280px] z-50 rounded-2xl shadow-xl border overflow-hidden ${
                          isDark ? 'bg-[#1E293B] border-slate-700' : 'bg-white border-slate-200'
                        }`}
                      >
                        <div
                          className={`px-4 py-2 text-xs font-bold uppercase tracking-wider ${
                            isDark ? 'bg-[#0B1120] text-slate-400' : 'bg-slate-50 text-slate-500'
                          }`}
                        >
                          Male & Cloned Voices
                        </div>
                        {[...clonedVoices, ...VOICE_MODELS.Male].map((voice) => (
                          <div
                            key={voice.id}
                            onClick={() => {
                              setActiveVoice(voice);
                              setIsVoiceDropdownOpen(false);
                            }}
                            className={`px-4 py-3 flex items-center justify-between cursor-pointer transition-colors ${
                              activeVoice.id === voice.id
                                ? isDark
                                  ? 'bg-purple-500/20 text-purple-400'
                                  : 'bg-purple-50 text-purple-700'
                                : isDark
                                ? 'hover:bg-slate-800'
                                : 'hover:bg-slate-50'
                            }`}
                          >
                            <span className="font-bold">
                              {voice.isCloned ? '🧬 ' : ''}
                              {voice.name} <span className="text-xs font-normal opacity-70">({voice.desc})</span>
                            </span>
                            {activeVoice.id === voice.id && (
                              <CheckCircle size={16} className={isDark ? 'text-purple-400' : 'text-purple-600'} />
                            )}
                          </div>
                        ))}
                        <div
                          className={`px-4 py-2 text-xs font-bold uppercase tracking-wider border-t ${
                            isDark
                              ? 'bg-[#0B1120] text-slate-400 border-slate-700'
                              : 'bg-slate-50 text-slate-500 border-slate-100'
                          }`}
                        >
                          Female Voices
                        </div>
                        {VOICE_MODELS.Female.map((voice) => (
                          <div
                            key={voice.id}
                            onClick={() => {
                              setActiveVoice(voice);
                              setIsVoiceDropdownOpen(false);
                            }}
                            className={`px-4 py-3 flex items-center justify-between cursor-pointer transition-colors ${
                              activeVoice.id === voice.id
                                ? isDark
                                  ? 'bg-purple-500/20 text-purple-400'
                                  : 'bg-purple-50 text-purple-700'
                                : isDark
                                ? 'hover:bg-slate-800'
                                : 'hover:bg-slate-50'
                            }`}
                          >
                            <span className="font-bold">
                              {voice.name}{' '}
                              <span className="text-xs font-normal opacity-70">({voice.desc})</span>
                            </span>
                            {activeVoice.id === voice.id && (
                              <CheckCircle size={16} className={isDark ? 'text-purple-400' : 'text-purple-600'} />
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                <div className="relative">
                  <div
                    className={`${bgCard} border rounded-2xl p-4 cursor-pointer hover:border-purple-500/50 transition-colors h-full group`}
                    onClick={() => {
                      setIsToneDropdownOpen(!isToneDropdownOpen);
                      setIsVoiceDropdownOpen(false);
                    }}
                  >
                    <label
                      className={`flex items-center gap-2 text-xs font-bold uppercase tracking-wider mb-2 ${textSub} group-hover:text-purple-500`}
                    >
                      <Sparkles size={14} /> Speaking Tone
                    </label>
                    <div className="flex items-center justify-between font-bold text-lg">
                      <span className="truncate">{activeTone.label}</span>
                      <ChevronDown size={16} className={textSub} />
                    </div>
                  </div>
                  {isToneDropdownOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setIsToneDropdownOpen(false)}
                      ></div>
                      <div
                        className={`absolute top-full left-0 sm:left-auto sm:right-0 mt-2 w-full sm:w-[260px] z-50 rounded-2xl shadow-xl border overflow-hidden ${
                          isDark ? 'bg-[#1E293B] border-slate-700' : 'bg-white border-slate-200'
                        }`}
                      >
                        {TONE_MODELS.map((tone) => (
                          <div
                            key={tone.id}
                            onClick={() => {
                              setActiveTone(tone);
                              setIsToneDropdownOpen(false);
                            }}
                            className={`px-4 py-3 flex items-center justify-between cursor-pointer transition-colors ${
                              activeTone.id === tone.id
                                ? isDark
                                  ? 'bg-purple-500/20 text-purple-400'
                                  : 'bg-purple-50 text-purple-700'
                                : isDark
                                ? 'hover:bg-slate-800'
                                : 'hover:bg-slate-50'
                            }`}
                          >
                            <span className="font-bold">{tone.label}</span>
                            {activeTone.id === tone.id && (
                              <CheckCircle size={16} className={isDark ? 'text-purple-400' : 'text-purple-600'} />
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                <div className={`${bgCard} border rounded-2xl p-4 h-full flex flex-col justify-center`}>
                  <label
                    className={`flex items-center gap-2 text-xs font-bold uppercase tracking-wider mb-3 ${textSub}`}
                  >
                    <History size={14} /> Speed ({ttsSpeed}x)
                  </label>
                  <input
                    type="range"
                    min="0.5"
                    max="2"
                    step="0.1"
                    value={ttsSpeed}
                    onChange={(e) => setTtsSpeed(parseFloat(e.target.value))}
                    className="w-full accent-purple-600"
                  />
                </div>
              </div>

              <button
                onClick={generateTTS}
                disabled={isGeneratingTTS || !ttsText.trim()}
                className="w-full py-4 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-2xl font-extrabold text-lg flex items-center justify-center gap-3 disabled:opacity-50 transition-all shadow-md active:scale-[0.98]"
              >
                {isGeneratingTTS ? (
                  <>
                    <Loader2 className="animate-spin" /> {ttsStatus || 'Synthesizing...'}
                  </>
                ) : (
                  <>
                    <Volume2 size={24} /> Synthesize Audio
                  </>
                )}
              </button>
            </div>

            <div className="space-y-6">
              <div className={`${bgCard} border rounded-3xl p-6 flex flex-col`}>
                <div className="flex justify-between items-center mb-5">
                  <h3 className="font-extrabold text-lg flex items-center gap-2">
                    <Volume2 className={isDark ? 'text-purple-400' : 'text-purple-600'} /> အသံဖိုင် ရလဒ်
                  </h3>
                  {ttsAudioUrl && (
                    <button
                      onClick={() => handleDownload(ttsAudioUrl, `XenoStudio_${activeVoice.name}.wav`)}
                      className={`px-3 py-1.5 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors ${
                        isDark
                          ? 'bg-purple-500/20 text-purple-400 hover:bg-purple-500/30'
                          : 'bg-purple-50 text-purple-700 hover:bg-purple-100'
                      }`}
                    >
                      <Download size={14} /> Download
                    </button>
                  )}
                </div>
                <div
                  className={`border-2 border-dashed rounded-2xl flex items-center justify-center p-4 min-h-[140px] transition-colors ${
                    ttsAudioUrl
                      ? isDark
                        ? 'bg-[#0B1120] border-purple-500/30'
                        : 'bg-purple-50/50 border-purple-200'
                      : isDark
                      ? 'bg-[#0B1120] border-slate-700'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  {ttsAudioUrl ? (
                    <div className="w-full flex flex-col gap-4">
                      <div className="flex gap-2">
                        <span
                          className={`text-xs px-2.5 py-1 rounded-md font-bold uppercase ${
                            isDark
                              ? 'bg-purple-500/20 text-purple-400'
                              : 'bg-purple-100 text-purple-700'
                          }`}
                        >
                          {activeVoice.name} • {activeTone.label}
                        </span>
                      </div>
                      <audio ref={audioRef} controls src={ttsAudioUrl} className="w-full h-11" />
                    </div>
                  ) : (
                    <div className={`text-center flex flex-col items-center gap-3 ${textSub}`}>
                      <Volume2 size={32} className="opacity-25" />
                      <p className="text-sm font-medium">
                        အသံထုတ်လုပ်ပြီးပါက ဤနေရာတွင် နားထောင်နိုင်ပါသည်
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className={`${bgCard} border rounded-3xl p-6 h-[350px] flex flex-col`}>
                <div className="flex justify-between items-center mb-4">
                  <h3 className="font-extrabold text-lg flex items-center gap-2">
                    <History className={isDark ? 'text-slate-400' : 'text-slate-500'} /> မှတ်တမ်းဟောင်းများ
                  </h3>
                </div>
                <div className="flex-1 overflow-y-auto space-y-3 pr-1 hide-scrollbar">
                  {ttsHistory.length > 0 ? (
                    ttsHistory.map((item) => (
                      <div
                        key={item.id}
                        className={`border rounded-2xl p-4 ${
                          isDark ? 'bg-[#0B1120] border-slate-700' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex justify-between items-start mb-2">
                          <span className="text-xs font-bold text-purple-500">
                            {item.voice} ({item.tone})
                          </span>
                          <span className={`text-[10px] ${textSub}`}>{item.time}</span>
                        </div>
                        <p className="text-sm font-semibold mb-3 line-clamp-2">{item.text}</p>
                        <audio src={item.url} controls className="w-full h-8" />
                      </div>
                    ))
                  ) : (
                    <div
                      className={`h-full flex flex-col justify-center items-center text-center text-sm gap-2 opacity-50 ${textSub}`}
                    >
                      <History size={28} className="opacity-40" />
                      <p>မကြာသေးမီက ပြုလုပ်ထားသော အသံမှတ်တမ်း မရှိသေးပါ</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}