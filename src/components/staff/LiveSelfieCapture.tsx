import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Loader2, RefreshCw } from 'lucide-react';

interface LiveSelfieCaptureProps {
  onCapture: (selfie: string) => void;
  disabled?: boolean;
}

export default function LiveSelfieCapture({ onCapture, disabled = false }: LiveSelfieCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setError('');
    setStarting(true);
    if (disabled) {
      stopCamera();
      setStarting(false);
      return;
    }
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('A live camera requires a supported browser and a secure HTTPS connection.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) { stopCamera(); return; }
        video.srcObject = stream;
        await video.play();
      } catch (err) {
        if (cancelled) return;
        stopCamera();
        const name = (err as { name?: string })?.name;
        setError(name === 'NotAllowedError' || name === 'SecurityError'
          ? 'Camera permission is required. Allow camera access in your browser settings and try again.'
          : name === 'NotFoundError'
            ? 'No camera was found. Use a device with a working front camera.'
            : name === 'NotReadableError'
              ? 'Your camera is busy or unavailable. Close other camera apps and try again.'
              : err instanceof Error ? err.message : 'Could not start the camera. Please try again.');
        setStarting(false);
      }
    };
    void start();
    return () => { cancelled = true; stopCamera(); };
  }, [attempt, disabled, stopCamera]);

  const capture = () => {
    const video = videoRef.current;
    if (disabled || !ready || !video?.videoWidth || !video.videoHeight || video.readyState < 2) return;
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser cannot capture a camera image.');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const selfie = canvas.toDataURL('image/jpeg', 0.85);
      stopCamera();
      setReady(false);
      onCapture(selfie);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The capture failed. Please try again.');
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">Face the camera in good light. Take a new selfie now; uploaded photos are not accepted. The image is captured for authorized School Admin review, not automated face or liveness matching.</p>
      <div className="relative overflow-hidden rounded-xl border border-gray-200 bg-gray-900">
        <video ref={videoRef} autoPlay playsInline muted className="aspect-[4/3] w-full object-contain [transform:scaleX(-1)]"
          onCanPlay={() => { setReady(true); setStarting(false); }} />
        {starting && <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white"><Loader2 className="h-5 w-5 animate-spin" /> Starting camera…</div>}
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={capture} disabled={disabled || !ready} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300"><Camera className="h-4 w-4" /> Capture new selfie</button>
        {error && <button type="button" onClick={() => setAttempt((value) => value + 1)} disabled={disabled} className="inline-flex items-center gap-2 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 disabled:opacity-50"><RefreshCw className="h-4 w-4" /> Retry camera</button>}
      </div>
    </div>
  );
}
