import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { Eraser, PenLine } from 'lucide-react';
import { isSignatureValid, type AttendanceSignature, type Stroke } from '@/lib/attendanceSecurity';

interface AttendanceSignaturePadProps {
  onChange: (signature: AttendanceSignature) => void;
  disabled?: boolean;
}

const WIDTH = 600;
const HEIGHT = 240;
const MAX_POINTS = 5000;
const MAX_STROKES = 32;

export default function AttendanceSignaturePad({ onChange, disabled = false }: AttendanceSignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<AttendanceSignature>([]);
  const pointerRef = useRef<number | null>(null);
  const pointCountRef = useRef(0);
  const [hasMarks, setHasMarks] = useState(false);
  const [valid, setValid] = useState(false);
  const helpId = useId();

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    if (context) {
      context.strokeStyle = '#111827';
      context.lineWidth = 2.5;
      context.lineCap = 'round';
      context.lineJoin = 'round';
    }
  }, []);

  const pointFromEvent = (event: { clientX: number; clientY: number; timeStamp: number }, canvas: HTMLCanvasElement): Stroke => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(WIDTH, (event.clientX - rect.left) * WIDTH / rect.width)),
      y: Math.max(0, Math.min(HEIGHT, (event.clientY - rect.top) * HEIGHT / rect.height)),
      t: Math.round(event.timeStamp),
    };
  };

  const publish = () => {
    const strokes = strokesRef.current.map((stroke) => stroke.map((point) => ({ ...point })));
    setHasMarks(strokes.length > 0);
    setValid(isSignatureValid(strokes));
    onChange(strokes);
  };

  const redraw = () => {
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, WIDTH, HEIGHT);
    for (const stroke of strokesRef.current) {
      context.beginPath();
      context.moveTo(stroke[0].x, stroke[0].y);
      for (const point of stroke.slice(1)) context.lineTo(point.x, point.y);
      context.stroke();
    }
  };

  const startStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || pointerRef.current !== null || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    // Reserve at least two points: a final singleton must never consume the budget.
    if (pointCountRef.current + 2 > MAX_POINTS || strokesRef.current.length >= MAX_STROKES) return;
    pointerRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    strokesRef.current.push([pointFromEvent(event, event.currentTarget)]);
    pointCountRef.current += 1;
    setHasMarks(true);
    setValid(false);
    // A partially drawn signature must not be committed until pointer-up.
    onChange([]);
  };

  const appendPoint = (point: Stroke) => {
    const stroke = strokesRef.current[strokesRef.current.length - 1];
    if (!stroke || pointCountRef.current >= MAX_POINTS) return;
    const previous = stroke[stroke.length - 1];
    if (Math.hypot(point.x - previous.x, point.y - previous.y) < 0.5) return;
    stroke.push(point);
    pointCountRef.current += 1;
    const context = canvasRef.current?.getContext('2d');
    if (context) {
      context.beginPath();
      context.moveTo(previous.x, previous.y);
      context.lineTo(point.x, point.y);
      context.stroke();
    }
  };

  const moveStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || pointerRef.current !== event.pointerId) return;
    event.preventDefault();
    const samples = event.nativeEvent.getCoalescedEvents?.() || [];
    for (const sample of samples) appendPoint(pointFromEvent(sample, event.currentTarget));
    appendPoint(pointFromEvent(event, event.currentTarget));
  };

  const endStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    if (pointerRef.current !== event.pointerId) return;
    if (event.type === 'pointerup') appendPoint(pointFromEvent(event, event.currentTarget));
    const stroke = strokesRef.current[strokesRef.current.length - 1];
    const length = stroke.slice(1).reduce((sum, point, index) =>
      sum + Math.hypot(point.x - stroke[index].x, point.y - stroke[index].y), 0);
    // Taps draw no pixels. Also roll back tiny marks and interrupted strokes so
    // no single-point/stationary or partially captured stroke can be submitted.
    if (event.type !== 'pointerup' || stroke.length < 2 || length < 1) {
      strokesRef.current.pop();
      pointCountRef.current -= stroke.length;
      if (stroke.length > 1) redraw();
    }
    pointerRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    publish();
  };

  const clear = () => {
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, WIDTH, HEIGHT);
    const pointerId = pointerRef.current;
    strokesRef.current = [];
    pointerRef.current = null;
    pointCountRef.current = 0;
    if (pointerId !== null && canvas?.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    setHasMarks(false);
    setValid(false);
    onChange([]);
  };

  return (
    <div className="space-y-3">
      <p id={helpId} className="text-sm text-gray-600">Draw your full signature below with your finger, mouse or stylus. Uploaded signatures are not accepted. Use the same signature you enrolled for attendance.</p>
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} aria-label="Draw your attendance signature" aria-describedby={helpId}
        className={`block aspect-[5/2] w-full touch-none rounded-xl border-2 border-dashed border-blue-200 bg-white ${disabled ? 'opacity-50' : 'cursor-crosshair'}`}
        style={{ touchAction: 'none' }}
        onPointerDown={startStroke} onPointerMove={moveStroke} onPointerUp={endStroke}
        onPointerCancel={endStroke} onLostPointerCapture={endStroke} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className={`flex items-center gap-1.5 text-xs ${valid ? 'text-emerald-700' : 'text-gray-500'}`}><PenLine className="h-3.5 w-3.5" />{valid ? 'Signature ready to submit' : hasMarks ? 'Continue drawing a full signature; short marks cannot be submitted.' : 'Signature required — draw in the box above.'}</p>
        <button type="button" onClick={clear} disabled={disabled || !hasMarks} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"><Eraser className="h-3.5 w-3.5" /> Clear signature</button>
      </div>
    </div>
  );
}
